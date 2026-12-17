import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { grantMatchesScope } from "@/lib/medical/grants";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import { loadMedicalYouthFileFromDb } from "@/lib/medical/db/loadCase";
import type { StaffCardPreviewPayload, StaffCardSnapshot } from "@/lib/medical/staffCard";

type RouteContext = { params: Promise<{ id: string }> };

function canApproveInScope(
  grants: Awaited<ReturnType<typeof loadMedicalGrantsForUser>>,
  scope: { department: string | null; branch_key: string | null } | null,
): boolean {
  return grants.some((g) => g.capability === "approve" && grantMatchesScope(g, scope));
}

export async function GET(_request: Request, { params }: RouteContext) {
  const { id: youthId } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ error: "אישור ופרסום זמינים במצב database בלבד" }, { status: 503 });
  }

  const grants = await loadMedicalGrantsForUser(user, supabase);
  const file = await loadMedicalYouthFileFromDb(supabase, youthId);
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const active = file.affiliations.find((a) => a.is_active) || null;
  const scope = active ? { department: active.department, branch_key: active.branch_key } : null;
  if (!canApproveInScope(grants, scope)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Authoritative preview + hash + revision come directly from PostgreSQL
  const { data: rpcData, error: rpcError } = await supabase.rpc("medical_get_approval_preview", {
    p_youth_id: youthId,
  });

  if (rpcError) {
    const msg = String(rpcError.message || "");
    if (msg.includes("forbidden")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const preview: StaffCardPreviewPayload = {
    youth_id: youthId,
    draft_revision: Number(row.draft_revision),
    draft_hash: String(row.draft_hash),
    snapshot: row.snapshot as StaffCardSnapshot,
    sources: Array.isArray(row.sources) ? row.sources : [],
    freshness_status: row.freshness_status,
    share_status: row.share_status,
    open_flags: Array.isArray(row.open_flags) ? row.open_flags : [],
    publish_blockers: Array.isArray(row.publish_blockers) ? row.publish_blockers : [],
  };

  return NextResponse.json({
    ok: true,
    preview,
    approved_card: file.approved_card || null,
    has_pending_update: Boolean(file.has_pending_update),
    is_published: Boolean(file.has_approved_summary),
  });
}

export async function POST(request: Request, { params }: RouteContext) {
  const { id: youthId } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ error: "אישור ופרסום זמינים במצב database בלבד" }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const basedOnHash = String(body?.based_on_draft_hash || "").trim();
  const rawRevision = body?.based_on_draft_revision;
  const basedOnRevision =
    typeof rawRevision === "number" || (typeof rawRevision === "string" && rawRevision.trim() !== "")
      ? Number(rawRevision)
      : NaN;

  if (!basedOnHash || !Number.isInteger(basedOnRevision) || basedOnRevision < 1) {
    return NextResponse.json(
      { error: "חסרים מזהה גרסת טיוטה או hash לאימות האישור", code: "STALE_DRAFT" },
      { status: 409 },
    );
  }

  // Client snapshot is NEVER accepted; DB locks youth_participants FOR UPDATE,
  // verifies draft_revision + recomputed draft_hash, and builds the snapshot atomically.
  const { data, error } = await supabase.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: basedOnRevision,
    p_expected_draft_hash: basedOnHash,
  });

  if (error) {
    const msg = String(error.message || "");
    if (msg.includes("publish_blocked:")) {
      let blockers: unknown[] = [];
      try {
        const raw = msg.slice(msg.indexOf("publish_blocked:") + "publish_blocked:".length).trim();
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) blockers = parsed;
      } catch {
        blockers = [];
      }
      return NextResponse.json(
        {
          error: "לא ניתן לפרסם את הכרטיס לפני השלמת כל תנאי הפרסום",
          code: "PUBLISH_BLOCKED",
          blockers,
        },
        { status: 422 },
      );
    }
    if (msg.includes("stale_draft")) {
      return NextResponse.json(
        {
          error: "הטיוטה השתנתה מאז שנפתחה לאישור — יש לבדוק מחדש ולאשר שוב",
          code: "STALE_DRAFT",
        },
        { status: 409 },
      );
    }
    if (msg.includes("forbidden")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (msg.includes("not_found")) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const row = Array.isArray(data) ? data[0] : data;
  const versionId = row?.version_id ? String(row.version_id) : "";
  let snapshot: StaffCardSnapshot | null = null;
  if (versionId) {
    const { data: ver } = await supabase
      .from("medical_approved_versions")
      .select("snapshot")
      .eq("id", versionId)
      .maybeSingle();
    snapshot = (ver?.snapshot as StaffCardSnapshot | null) || null;
  }

  return NextResponse.json({
    ok: true,
    version_id: versionId,
    approved_at: row?.approved_at,
    based_on_draft_revision: Number(row?.draft_revision ?? basedOnRevision),
    based_on_draft_hash: String(row?.draft_hash ?? basedOnHash),
    snapshot,
  });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const { id: youthId } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ error: "הסרה מפרסום זמינה במצב database בלבד" }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const reason = String(body?.reason || "").trim();
  if (!reason) {
    return NextResponse.json({ error: "נדרש נימוק להסרה מפרסום" }, { status: 400 });
  }

  const grants = await loadMedicalGrantsForUser(user, supabase);
  const file = await loadMedicalYouthFileFromDb(supabase, youthId);
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const active = file.affiliations.find((a) => a.is_active) || null;
  const scope = active ? { department: active.department, branch_key: active.branch_key } : null;
  if (!canApproveInScope(grants, scope)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data, error } = await supabase.rpc("medical_unpublish_staff_card", {
    p_youth_id: youthId,
    p_reason: reason,
  });

  if (error) {
    const msg = String(error.message || "");
    if (msg.includes("forbidden")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (msg.includes("reason_required")) {
      return NextResponse.json({ error: "נדרש נימוק להסרה מפרסום" }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  return NextResponse.json({ ok: true, unpublished: Boolean(data), reason });
}
