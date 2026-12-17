import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canViewFullCase, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import { createParentInvite } from "@/lib/medical/parentForm/inviteServer";
import { PARENT_INVITE_STATUS_LABELS } from "@/lib/medical/parentForm/types";

type RouteContext = { params: Promise<{ id: string }> };

async function assertCanManageInvites(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  youthId: string,
  grants: Awaited<ReturnType<typeof loadMedicalGrantsForUser>>,
) {
  if (!hasAnyMedicalAccess(grants)) return false;
  const { data: aff } = await supabase
    .from("youth_affiliations")
    .select("department, branch_key")
    .eq("youth_id", youthId)
    .eq("is_active", true)
    .maybeSingle();
  return canViewFullCase(
    grants,
    aff ? { department: aff.department, branch_key: aff.branch_key } : null,
  );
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
  const grants = await loadMedicalGrantsForUser(user);
  if (!(await assertCanManageInvites(supabase, youthId, grants))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ invites: [], demo: true });
  }

  const { data, error } = await supabase
    .from("medical_parent_invites")
    .select(
      "id, status, expires_at, created_at, opened_at, draft_saved_at, submitted_at, cancelled_at, submitted_report_id, staff_note",
    )
    .eq("youth_id", youthId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    invites: (data || []).map((row) => ({
      ...row,
      status_label:
        PARENT_INVITE_STATUS_LABELS[row.status as keyof typeof PARENT_INVITE_STATUS_LABELS] ||
        row.status,
    })),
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
  const grants = await loadMedicalGrantsForUser(user);
  if (!(await assertCanManageInvites(supabase, youthId, grants))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json(
      { error: "יצירת הזמנה זמינה במצב שמירה למסד בלבד" },
      { status: 400 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const expiresInDays = Number(body?.expires_in_days || 14);

  const { data: youth, error: youthErr } = await supabase
    .from("youth_participants")
    .select("id, first_name, last_name")
    .eq("id", youthId)
    .maybeSingle();
  if (youthErr || !youth) {
    return NextResponse.json({ error: "חניך לא נמצא" }, { status: 404 });
  }

  try {
    const created = await createParentInvite({
      supabase,
      youthId,
      createdBy: user.id,
      youthFirstName: youth.first_name || "",
      expiresInDays,
      staffNote: body?.staff_note ? String(body.staff_note) : null,
      appOrigin: process.env.NEXT_PUBLIC_APP_URL,
    });

    return NextResponse.json({
      ok: true,
      invite_id: created.invite.id,
      status: created.invite.status,
      status_label: PARENT_INVITE_STATUS_LABELS[created.invite.status],
      expires_at: created.invite.expires_at,
      link: created.link,
      message: created.message,
      token: created.token,
      note: "העתיקו את הקישור והנוסח לשליחה ידנית. המערכת אינה שולחת הודעות בשלב זה.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "יצירת הזמנה נכשלה";
    const isConfig =
      msg.includes("NEXT_PUBLIC_APP_URL") ||
      msg.includes("localhost") ||
      msg.includes("הגדרת");
    return NextResponse.json({ error: msg, code: isConfig ? "APP_URL_MISCONFIGURED" : undefined }, {
      status: isConfig ? 503 : 400,
    });
  }
}
