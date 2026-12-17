import { NextResponse } from "next/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabaseService";
import { resolveParentFormAccess } from "@/lib/medical/parentForm/access";
import { asParentFormAnswers, recordInviteEvent } from "@/lib/medical/parentForm/inviteServer";
import { sanitizeParentFormAnswers } from "@/lib/medical/parentForm/types";

type RouteContext = { params: Promise<{ token: string }> };

export async function PUT(request: Request, { params }: RouteContext) {
  const { token } = await params;
  const admin = createSupabaseServiceRoleClient();
  if (!admin) {
    return NextResponse.json({ error: "שירות ההזמנות אינו מוגדר" }, { status: 503 });
  }

  const access = await resolveParentFormAccess({
    supabase: admin,
    token: decodeURIComponent(token),
    requireSessionForWrite: true,
  });
  if (!access.ok) {
    return NextResponse.json(
      {
        error: access.error,
        continuation_blocked: access.continuation_blocked,
        continuation_limit: access.continuation_limit,
      },
      { status: access.status || 403 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const answers = sanitizeParentFormAnswers(asParentFormAnswers(body?.answers));
  const now = new Date().toISOString();

  const { data, error } = await admin
    .from("medical_parent_invites")
    .update({
      draft_payload: answers,
      draft_saved_at: now,
      status: "draft",
    })
    .eq("id", access.invite.id)
    .eq("youth_id", access.invite.youth_id)
    .eq("session_binding_hash", access.sessionHash)
    .in("status", ["created", "opened", "draft"])
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "שמירת טיוטה נכשלה" }, { status: 400 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "לא ניתן לשמור — ההזמנה אינה פתוחה בסשן זה" },
      { status: 409 },
    );
  }

  await recordInviteEvent(admin, access.invite.id, "draft_saved", {});
  return NextResponse.json({ ok: true, status: "draft", draft_saved_at: now });
}
