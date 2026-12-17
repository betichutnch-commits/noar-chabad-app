import { NextResponse } from "next/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabaseService";
import { startParentFormSession } from "@/lib/medical/parentForm/access";
import { PARENT_INVITE_STATUS_LABELS } from "@/lib/medical/parentForm/types";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * Explicit user action only — binds httpOnly session. Not for crawlers/previews.
 */
export async function POST(_request: Request, { params }: RouteContext) {
  const { token } = await params;
  const admin = createSupabaseServiceRoleClient();
  if (!admin) {
    return NextResponse.json({ error: "שירות ההזמנות אינו מוגדר" }, { status: 503 });
  }

  const access = await startParentFormSession({
    supabase: admin,
    token: decodeURIComponent(token),
  });

  if (!access.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: access.error,
        continuation_blocked: Boolean(access.continuation_blocked),
        continuation_limit: access.continuation_limit || CONTINUATION_LIMIT_HE,
        youth: access.youth,
      },
      { status: access.status || 403 },
    );
  }

  return NextResponse.json({
    ok: true,
    invite_id: access.invite.id,
    status: access.invite.status,
    status_label: PARENT_INVITE_STATUS_LABELS[access.invite.status],
    expires_at: access.invite.expires_at,
    youth: access.youth,
    answers: access.answers,
    continuation_limit: access.continuation_limit,
    can_edit: true,
  });
}
