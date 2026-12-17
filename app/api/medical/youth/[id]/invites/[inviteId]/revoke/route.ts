import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canViewFullCase, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import { recordInviteEvent } from "@/lib/medical/parentForm/inviteServer";

type RouteContext = { params: Promise<{ id: string; inviteId: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  const { id: youthId, inviteId } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const grants = await loadMedicalGrantsForUser(user);
  if (!hasAnyMedicalAccess(grants)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: aff } = await supabase
    .from("youth_affiliations")
    .select("department, branch_key")
    .eq("youth_id", youthId)
    .eq("is_active", true)
    .maybeSingle();
  if (!canViewFullCase(grants, aff ? { department: aff.department, branch_key: aff.branch_key } : null)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ error: "שמירה למסד כבויה" }, { status: 400 });
  }

  const { data: row, error } = await supabase
    .from("medical_parent_invites")
    .select("id, status, youth_id")
    .eq("id", inviteId)
    .eq("youth_id", youthId)
    .maybeSingle();
  if (error || !row) {
    return NextResponse.json({ error: "הזמנה לא נמצאה" }, { status: 404 });
  }
  if (row.status === "submitted" || row.status === "needs_completion") {
    return NextResponse.json(
      { error: "לא ניתן לבטל הזמנה שכבר נשלחה — ניתן לפתוח הזמנה חדשה" },
      { status: 400 },
    );
  }

  const now = new Date().toISOString();
  const { error: updErr } = await supabase
    .from("medical_parent_invites")
    .update({ status: "cancelled", cancelled_at: now })
    .eq("id", inviteId);
  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 400 });
  }
  await recordInviteEvent(supabase, inviteId, "cancelled", { by: user.id });
  return NextResponse.json({ ok: true, status: "cancelled" });
}
