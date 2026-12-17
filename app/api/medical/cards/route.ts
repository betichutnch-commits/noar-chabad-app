import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const grants = await loadMedicalGrantsForUser(user, supabase);
  if (!hasAnyMedicalAccess(grants)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ cards: [], persistence: "demo_memory" });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") || null;

  const { data, error } = await supabase.rpc("medical_list_published_staff_cards", {
    p_query: query,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const rawCards = Array.isArray(data) ? data : [];

  // Enrich with real approver / reviewer names & roles from medical_card_versions + profiles
  const versionIds = rawCards
    .map((r) => r.approved_version_id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);

  const versionMetaById = new Map<
    string,
    { approved_by: string | null; version_number: number | null }
  >();
  if (versionIds.length > 0) {
    const { data: versions } = await supabase
      .from("medical_card_versions")
      .select("id, approved_by, version_number")
      .in("id", versionIds);
    for (const v of versions ?? []) {
      versionMetaById.set(v.id as string, {
        approved_by: (v.approved_by as string | null) ?? null,
        version_number: typeof v.version_number === "number" ? v.version_number : null,
      });
    }
  }

  const actorIds = Array.from(
    new Set(
      Array.from(versionMetaById.values())
        .map((m) => m.approved_by)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const roleLabels: Record<string, string> = {
    tech_admin: "מנהל/ת מערכת",
    manager: "מנהל/ת תחום",
    hq: "צוות מטה",
    coordinator: "רכז/ת",
    branch_manager: "מנהל/ת סניף",
  };

  const profileDisplayById = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, official_name, last_name, role")
      .in("id", actorIds);
    for (const p of profiles ?? []) {
      const fullName =
        (typeof p.full_name === "string" && p.full_name.trim()) ||
        [p.official_name, p.last_name].filter(Boolean).join(" ").trim();
      const roleHe =
        typeof p.role === "string" && roleLabels[p.role]
          ? roleLabels[p.role]
          : "מאשר/ת מורשה/ית";
      if (fullName) {
        profileDisplayById.set(p.id as string, `${fullName} (${roleHe})`);
      }
    }
  }

  const cards = rawCards.map((row) => {
    const meta = versionMetaById.get(row.approved_version_id);
    const approverDisplay = meta?.approved_by
      ? profileDisplayById.get(meta.approved_by) ?? null
      : null;
    return {
      youth_id: row.youth_id,
      approved_version_id: row.approved_version_id,
      approved_at: row.approved_at,
      version_number: meta?.version_number ? String(meta.version_number) : undefined,
      approver_name: approverDisplay,
      reviewer_name: approverDisplay,
      snapshot: row.snapshot,
    };
  });

  // Audit staff card view (best-effort; never leaks non-approved data)
  if (cards.length > 0) {
    await supabase.from("medical_audit_log").insert({
      actor_id: user.id,
      action: "view_staff_card",
      target_type: "medical_staff_cards",
      youth_id: cards.length === 1 ? cards[0].youth_id : null,
      meta: { count: cards.length, query: query || null },
    });
  }

  return NextResponse.json({ cards, persistence: "database" });
}
