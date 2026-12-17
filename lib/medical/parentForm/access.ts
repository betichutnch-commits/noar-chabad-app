import type { SupabaseClient } from "@supabase/supabase-js";
import type { InviteRow } from "@/lib/medical/parentForm/inviteServer";
import {
  asParentFormAnswers,
  isInviteUsable,
  loadInviteByToken,
  loadYouthPublicLabel,
  recordInviteEvent,
} from "@/lib/medical/parentForm/inviteServer";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";
import {
  generateSessionSecret,
  hashSessionSecret,
  readInviteSessionSecret,
  sessionSecretsMatch,
  writeInviteSessionCookie,
} from "@/lib/medical/parentForm/session";
import { emptyParentFormAnswers, type ParentFormAnswers } from "@/lib/medical/parentForm/types";

export type ParentPeekResult =
  | {
      ok: true;
      invite: InviteRow;
      youth: { first_name: string; last_name_initial: string };
      continuation_limit: string;
      /** True when a matching httpOnly session already exists. */
      session_ready: boolean;
      /** True when parent must click explicit start (link previews must not bind). */
      needs_explicit_start: boolean;
      answers: ParentFormAnswers | null;
      can_edit: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
      continuation_blocked?: boolean;
      continuation_limit?: string;
      youth?: { first_name: string; last_name_initial: string };
      expires_at?: string;
      invite_status?: string;
    };

export type ParentAccessOk = {
  ok: true;
  invite: InviteRow;
  sessionHash: string;
  youth: { first_name: string; last_name_initial: string };
  answers: ParentFormAnswers;
  continuation_limit: string;
  can_edit: true;
};

export type ParentAccessBlocked = {
  ok: false;
  status: number;
  error: string;
  continuation_blocked?: boolean;
  continuation_limit?: string;
  youth?: { first_name: string; last_name_initial: string };
  expires_at?: string;
  invite_status?: string;
  needs_explicit_start?: boolean;
};

async function loadUsableInvite(
  supabase: SupabaseClient,
  token: string,
  opts?: { allowFinalizedForIdempotentSubmit?: boolean },
): Promise<{ invite: InviteRow } | ParentAccessBlocked> {
  const invite = await loadInviteByToken(supabase, token);
  if (!invite) {
    return { ok: false, status: 404, error: "קישור לא תקין או לא נמצא" };
  }

  const finalized =
    invite.status === "submitted" || invite.status === "needs_completion";
  if (finalized && opts?.allowFinalizedForIdempotentSubmit) {
    // Same-session double-submit / retry must reach submitParentFormAnswers.
    return { invite };
  }

  const usable = isInviteUsable(invite);
  if (usable.expired && invite.status !== "expired") {
    await supabase
      .from("medical_parent_invites")
      .update({ status: "expired" })
      .eq("id", invite.id)
      .eq("youth_id", invite.youth_id);
  }
  if (!usable.ok) {
    return {
      ok: false,
      status: 410,
      error: usable.reason || "ההזמנה אינה זמינה",
      invite_status: usable.expired ? "expired" : invite.status,
      expires_at: invite.expires_at,
      youth: await loadYouthPublicLabel(supabase, invite.youth_id),
      continuation_limit: CONTINUATION_LIMIT_HE,
    };
  }
  return { invite };
}

/**
 * Safe peek for GET / crawlers / WhatsApp preview.
 * Never binds session_binding_hash. Never returns medical draft without matching session.
 */
export async function peekParentFormAccess(params: {
  supabase: SupabaseClient;
  token: string;
}): Promise<ParentPeekResult> {
  const loaded = await loadUsableInvite(params.supabase, params.token);
  if ("ok" in loaded && loaded.ok === false) return loaded;

  const invite = (loaded as { invite: InviteRow }).invite;
  const youth = await loadYouthPublicLabel(params.supabase, invite.youth_id);
  const cookieSecret = await readInviteSessionSecret(invite.id);
  const cookieHash = cookieSecret ? hashSessionSecret(cookieSecret) : null;
  const bound = Boolean(invite.session_binding_hash);

  if (bound && cookieHash && sessionSecretsMatch(cookieHash, invite.session_binding_hash || "")) {
    return {
      ok: true,
      invite,
      youth,
      continuation_limit: CONTINUATION_LIMIT_HE,
      session_ready: true,
      needs_explicit_start: false,
      answers: asParentFormAnswers(invite.draft_payload, youth.first_name),
      can_edit: true,
    };
  }

  if (bound) {
    return {
      ok: false,
      status: 403,
      error: "המשך מילוי חסום בסשן זה",
      continuation_blocked: true,
      continuation_limit: CONTINUATION_LIMIT_HE,
      youth,
      expires_at: invite.expires_at,
      invite_status: invite.status,
    };
  }

  // Unbound: preview-safe. No medical draft. No session bind.
  return {
    ok: true,
    invite,
    youth,
    continuation_limit: CONTINUATION_LIMIT_HE,
    session_ready: false,
    needs_explicit_start: true,
    answers: null,
    can_edit: false,
  };
}

/**
 * Explicit user action: bind httpOnly session and mark invite opened.
 * Must not be called from passive link previews.
 */
export async function startParentFormSession(params: {
  supabase: SupabaseClient;
  token: string;
}): Promise<ParentAccessOk | ParentAccessBlocked> {
  const loaded = await loadUsableInvite(params.supabase, params.token);
  if ("ok" in loaded && loaded.ok === false) return loaded;

  const invite = (loaded as { invite: InviteRow }).invite;
  const youth = await loadYouthPublicLabel(params.supabase, invite.youth_id);
  const cookieSecret = await readInviteSessionSecret(invite.id);
  const cookieHash = cookieSecret ? hashSessionSecret(cookieSecret) : null;

  if (
    invite.session_binding_hash &&
    cookieHash &&
    sessionSecretsMatch(cookieHash, invite.session_binding_hash)
  ) {
    return {
      ok: true,
      invite,
      sessionHash: invite.session_binding_hash,
      youth,
      answers: asParentFormAnswers(invite.draft_payload, youth.first_name),
      continuation_limit: CONTINUATION_LIMIT_HE,
      can_edit: true,
    };
  }

  if (invite.session_binding_hash) {
    return {
      ok: false,
      status: 403,
      error: "המשך מילוי חסום בסשן זה",
      continuation_blocked: true,
      continuation_limit: CONTINUATION_LIMIT_HE,
      youth,
      expires_at: invite.expires_at,
      invite_status: invite.status,
    };
  }

  const secret = generateSessionSecret();
  const sessionHash = hashSessionSecret(secret);
  const now = new Date().toISOString();
  const { data: updated, error } = await params.supabase
    .from("medical_parent_invites")
    .update({
      session_binding_hash: sessionHash,
      status: invite.status === "created" ? "opened" : invite.status,
      opened_at: invite.opened_at || now,
    })
    .eq("id", invite.id)
    .eq("youth_id", invite.youth_id)
    .is("session_binding_hash", null)
    .in("status", ["created", "opened", "draft"])
    .select("*")
    .maybeSingle();

  if (error || !updated) {
    return {
      ok: false,
      status: 403,
      error: "המשך מילוי חסום בסשן זה",
      continuation_blocked: true,
      continuation_limit: CONTINUATION_LIMIT_HE,
      youth,
      expires_at: invite.expires_at,
    };
  }

  await writeInviteSessionCookie({
    inviteId: invite.id,
    secret,
    expiresAt: invite.expires_at,
  });
  await recordInviteEvent(params.supabase, invite.id, "session_started", {});

  return {
    ok: true,
    invite: updated as InviteRow,
    sessionHash,
    youth,
    answers: emptyParentFormAnswers({ first_name: youth.first_name }),
    continuation_limit: CONTINUATION_LIMIT_HE,
    can_edit: true,
  };
}

/** Resolve matching session for write ops (draft/submit/upload). */
export async function resolveParentFormAccess(params: {
  supabase: SupabaseClient;
  token: string;
  requireSessionForWrite?: boolean;
  /** When true, already-submitted invites with matching session can pass (idempotent submit). */
  allowFinalizedForIdempotentSubmit?: boolean;
}): Promise<ParentAccessOk | ParentAccessBlocked> {
  const loaded = await loadUsableInvite(params.supabase, params.token, {
    allowFinalizedForIdempotentSubmit: params.allowFinalizedForIdempotentSubmit,
  });
  if ("ok" in loaded && loaded.ok === false) return loaded;

  const invite = (loaded as { invite: InviteRow }).invite;
  const youth = await loadYouthPublicLabel(params.supabase, invite.youth_id);
  const cookieSecret = await readInviteSessionSecret(invite.id);
  const cookieHash = cookieSecret ? hashSessionSecret(cookieSecret) : null;
  const sessionMatches = Boolean(
    invite.session_binding_hash &&
      cookieHash &&
      sessionSecretsMatch(cookieHash, invite.session_binding_hash),
  );

  if (sessionMatches) {
    return {
      ok: true,
      invite,
      sessionHash: invite.session_binding_hash as string,
      youth,
      answers: asParentFormAnswers(invite.draft_payload, youth.first_name),
      continuation_limit: CONTINUATION_LIMIT_HE,
      can_edit: true,
    };
  }

  if (invite.session_binding_hash) {
    return {
      ok: false,
      status: 403,
      error: "המשך מילוי חסום בסשן זה",
      continuation_blocked: true,
      continuation_limit: CONTINUATION_LIMIT_HE,
      youth,
      expires_at: invite.expires_at,
      invite_status: invite.status,
    };
  }

  return {
    ok: false,
    status: 403,
    error: "יש להתחיל מילוי במפורש לפני שמירה",
    needs_explicit_start: true,
    continuation_limit: CONTINUATION_LIMIT_HE,
    youth,
    expires_at: invite.expires_at,
  };
}

export function assertInviteYouthScope(params: {
  invite: InviteRow;
  youthId: string;
  sessionHash: string;
}): void {
  if (params.invite.youth_id !== params.youthId) {
    throw new Error("חריגה מגבולות ההזמנה");
  }
  if (!params.invite.session_binding_hash || params.invite.session_binding_hash !== params.sessionHash) {
    throw new Error("סשן ההזמנה אינו תואם");
  }
}
