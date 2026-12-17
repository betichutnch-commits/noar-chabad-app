import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generateParentInviteToken,
  hashParentInviteToken,
  parentFormPublicUrl,
} from "@/lib/medical/parentForm/token";
import { buildParentInviteMessage } from "@/lib/medical/parentForm/inviteMessage";
import {
  emptyParentFormAnswers,
  normalizeParentFormAnswers,
  type ParentFormAnswers,
  type ParentInviteStatus,
} from "@/lib/medical/parentForm/types";

export type InviteRow = {
  id: string;
  youth_id: string;
  token_hash: string;
  session_binding_hash: string | null;
  status: ParentInviteStatus;
  expires_at: string;
  created_by: string | null;
  created_at: string;
  opened_at: string | null;
  draft_saved_at: string | null;
  submitted_at: string | null;
  cancelled_at: string | null;
  processing_at: string | null;
  draft_payload: ParentFormAnswers | Record<string, unknown>;
  submitted_report_id: string | null;
  source_label: string;
  staff_note: string | null;
  message_body: string | null;
};

export function isInviteUsable(row: Pick<InviteRow, "status" | "expires_at">): {
  ok: boolean;
  reason?: string;
  expired: boolean;
} {
  if (row.status === "cancelled") {
    return { ok: false, reason: "ההזמנה בוטלה", expired: false };
  }
  if (row.status === "submitted" || row.status === "needs_completion") {
    return { ok: false, reason: "השאלון כבר נשלח בהזמנה זו", expired: false };
  }
  if (new Date(row.expires_at).getTime() < Date.now() || row.status === "expired") {
    return { ok: false, reason: "תוקף הקישור פג", expired: true };
  }
  return { ok: true, expired: false };
}

export async function recordInviteEvent(
  supabase: SupabaseClient,
  inviteId: string,
  eventType: string,
  detail: Record<string, unknown> = {},
) {
  await supabase.from("medical_parent_invite_events").insert({
    invite_id: inviteId,
    event_type: eventType,
    detail,
  });
}

export async function createParentInvite(params: {
  supabase: SupabaseClient;
  youthId: string;
  createdBy: string;
  youthFirstName: string;
  expiresInDays?: number;
  staffNote?: string | null;
  appOrigin?: string;
}): Promise<{
  invite: InviteRow;
  token: string;
  link: string;
  message: { subject: string; body: string; link: string };
}> {
  const token = generateParentInviteToken();
  const token_hash = hashParentInviteToken(token);
  const days = Math.min(Math.max(params.expiresInDays ?? 14, 1), 60);
  const expires_at = new Date(Date.now() + days * 86400000).toISOString();
  const message = buildParentInviteMessage({
    youthFirstName: params.youthFirstName,
    token,
    expiresAt: expires_at,
    appOrigin: params.appOrigin,
  });

  const { data, error } = await params.supabase
    .from("medical_parent_invites")
    .insert({
      youth_id: params.youthId,
      token_hash,
      status: "created",
      expires_at,
      created_by: params.createdBy,
      staff_note: params.staffNote || null,
      message_body: message.body,
      // Non-medical prefill only; never returned across sessions without binding.
      draft_payload: emptyParentFormAnswers({
        first_name: params.youthFirstName,
      }),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "יצירת הזמנה נכשלה");
  }

  await recordInviteEvent(params.supabase, data.id, "created", {
    expires_at,
    by: params.createdBy,
  });

  return {
    invite: data as InviteRow,
    token,
    link: parentFormPublicUrl(token, params.appOrigin),
    message,
  };
}

export async function loadInviteByToken(
  supabase: SupabaseClient,
  token: string,
): Promise<InviteRow | null> {
  const token_hash = hashParentInviteToken(token);
  const { data } = await supabase
    .from("medical_parent_invites")
    .select("*")
    .eq("token_hash", token_hash)
    .maybeSingle();
  return (data as InviteRow | null) || null;
}

export async function loadYouthPublicLabel(
  supabase: SupabaseClient,
  youthId: string,
): Promise<{ first_name: string; last_name_initial: string }> {
  const { data } = await supabase
    .from("youth_participants")
    .select("first_name, last_name")
    .eq("id", youthId)
    .maybeSingle();
  const first = String(data?.first_name || "").trim() || "חניכה";
  const last = String(data?.last_name || "").trim();
  return {
    first_name: first,
    last_name_initial: last ? `${last.slice(0, 1)}.` : "",
  };
}

export function asParentFormAnswers(raw: unknown, prefillFirstName?: string): ParentFormAnswers {
  return normalizeParentFormAnswers(raw, prefillFirstName);
}
