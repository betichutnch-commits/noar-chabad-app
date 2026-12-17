import { NextResponse } from "next/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabaseService";
import { peekParentFormAccess } from "@/lib/medical/parentForm/access";
import { PARENT_INVITE_STATUS_LABELS } from "@/lib/medical/parentForm/types";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * Passive peek — safe for WhatsApp/link previews.
 * Does NOT bind session_binding_hash.
 */
export async function GET(_request: Request, { params }: RouteContext) {
  const { token } = await params;
  const admin = createSupabaseServiceRoleClient();
  if (!admin) {
    return NextResponse.json({ error: "שירות ההזמנות אינו מוגדר" }, { status: 503 });
  }

  const access = await peekParentFormAccess({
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
        expires_at: access.expires_at,
        status: access.invite_status,
        status_label: access.invite_status
          ? PARENT_INVITE_STATUS_LABELS[
              access.invite_status as keyof typeof PARENT_INVITE_STATUS_LABELS
            ] || access.invite_status
          : undefined,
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
    session_ready: access.session_ready,
    needs_explicit_start: access.needs_explicit_start,
    can_edit: access.can_edit,
    continuation_limit: access.continuation_limit,
    scope: {
      medical_history_included: false,
      other_cases_accessible: false,
      staff_notes_accessible: false,
      document_public_urls: false,
      cross_session_draft_readable: false,
      preview_binds_session: false,
    },
  });
}
