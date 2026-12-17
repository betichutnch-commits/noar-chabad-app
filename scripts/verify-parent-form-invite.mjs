/**
 * Live API + DB checks for parent-form invites.
 * Creates its own synth invites; does not touch UNOPENED manual invites.
 *
 *   MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 node scripts/verify-parent-form-invite.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";

function loadEnvLocal() {
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
    }
  } catch {
    /* optional */
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
if (url.includes("ehndiifaaobawrnlcqld") && process.env.MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC !== "1") {
  console.error("Set MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 for existing project");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

function token() {
  return randomBytes(24).toString("base64url");
}
function hash(t) {
  return createHash("sha256").update(t, "utf8").digest("hex");
}
function cookieName(inviteId) {
  return `pm_sess_${inviteId.replace(/-/g, "").slice(0, 16)}`;
}

const results = [];
function pass(name, detail = "") {
  results.push({ ok: true, name, detail });
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(name, detail) {
  results.push({ ok: false, name, detail });
  console.error(`FAIL  ${name} — ${detail}`);
}

function parseSetCookie(res) {
  // Node fetch may expose getSetCookie()
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

function cookieJarFrom(setCookies) {
  const jar = new Map();
  for (const raw of setCookies) {
    const part = raw.split(";")[0];
    const eq = part.indexOf("=");
    if (eq > 0) jar.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return jar;
}

function cookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function api(method, path, { jar, body, headers } = {}) {
  const init = {
    method,
    headers: {
      ...(jar?.size ? { cookie: cookieHeader(jar) } : {}),
      ...(headers || {}),
    },
    redirect: "manual",
  };
  if (body !== undefined) {
    if (body instanceof FormData) {
      init.body = body;
    } else {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
  }
  const res = await fetch(`${appOrigin}${path}`, init);
  const setCookies = parseSetCookie(res);
  if (jar && setCookies.length) {
    for (const [k, v] of cookieJarFrom(setCookies)) jar.set(k, v);
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, setCookies };
}

function minimalAnswers(firstName = "סינתטית") {
  return {
    fields: {
      filler_name: "הורה סינתטי",
      filler_phone: "0501234567",
      first_name: firstName,
      last_name: "לבדיקה",
      consent_raw: "מאשר/ת שיתוף עם הצוות",
      has_allergy_yes_no: "לא",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: "0501234567",
    },
    unknown_fields: [],
    other_conditions: [],
    attachments: [],
  };
}

async function ensureYouth() {
  const knownId = "8dc24395-9c9d-47ae-adb0-d83b0453a680";
  const { data: existing } = await supabase
    .from("youth_participants")
    .select("id, first_name")
    .eq("id", knownId)
    .maybeSingle();
  if (existing?.id) return { youthId: existing.id, firstName: existing.first_name || "סינתטית" };

  const { data: created, error } = await supabase
    .from("youth_participants")
    .insert({
      first_name: "סינתטית",
      last_name: "לבדיקה",
      identity_number: null,
      identity_match_status: "needs_review",
      identity_review_notes: "SYNTH-PARENT-FORM verify",
    })
    .select("id, first_name")
    .single();
  if (error || !created) throw new Error(error?.message || "youth create failed");
  await supabase.from("youth_affiliations").insert({
    youth_id: created.id,
    department: "כללי",
    branch_raw: "סינתטי",
    branch_key: "synth",
    grade: null,
    is_active: true,
  });
  await supabase.from("medical_case_state").upsert({
    youth_id: created.id,
    treatment_status: "new",
    freshness_status: "not_verified",
    share_status: "unclear",
    updated_at: new Date().toISOString(),
  });
  return { youthId: created.id, firstName: created.first_name };
}

async function createInvite(youthId, firstName, overrides = {}) {
  const raw = token();
  const expires = new Date(Date.now() + 14 * 86400000).toISOString();
  const { data, error } = await supabase
    .from("medical_parent_invites")
    .insert({
      youth_id: youthId,
      token_hash: hash(raw),
      status: "created",
      expires_at: expires,
      staff_note: "SYNTH verify-parent-form",
      draft_payload: {
        fields: { first_name: firstName },
        unknown_fields: [],
        other_conditions: [],
        attachments: [],
      },
      source_label: "parent_form",
      ...overrides,
    })
    .select("id, status, session_binding_hash, processing_at, submitted_report_id")
    .single();
  if (error) throw new Error(error.message);
  return { invite: data, rawToken: raw };
}

async function reloadInvite(id) {
  const { data } = await supabase
    .from("medical_parent_invites")
    .select(
      "id, status, session_binding_hash, opened_at, processing_at, submitted_report_id, draft_saved_at, draft_payload",
    )
    .eq("id", id)
    .single();
  return data;
}

async function countReports(inviteId, youthId) {
  const { data } = await supabase
    .from("medical_parent_reports")
    .select("id")
    .eq("youth_id", youthId)
    .eq("source_label", `parent_form:${inviteId}`);
  return data?.length || 0;
}

// --- tests ---

const { youthId, firstName } = await ensureYouth();

// 1) Peek (GET) must not bind session
{
  const { invite, rawToken } = await createInvite(youthId, firstName);
  const jar = new Map();
  const peek1 = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, { jar });
  const afterPeek = await reloadInvite(invite.id);
  if (
    peek1.status === 200 &&
    peek1.json?.needs_explicit_start === true &&
    peek1.json?.answers == null &&
    !afterPeek.session_binding_hash &&
    !jar.has(cookieName(invite.id))
  ) {
    pass("peek_no_bind", "GET left invite unbound and returned no draft");
  } else {
    fail(
      "peek_no_bind",
      `status=${peek1.status} needs_start=${peek1.json?.needs_explicit_start} bound=${!!afterPeek.session_binding_hash} cookie=${jar.has(cookieName(invite.id))}`,
    );
  }

  // Second peek (WhatsApp-like) still unbound
  const peek2 = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, { jar: new Map() });
  const afterPeek2 = await reloadInvite(invite.id);
  if (peek2.status === 200 && !afterPeek2.session_binding_hash && peek2.json?.needs_explicit_start) {
    pass("preview_repeat_no_bind", "second GET still unbound");
  } else {
    fail("preview_repeat_no_bind", JSON.stringify({ status: peek2.status, row: afterPeek2 }));
  }

  // Explicit start binds
  const startJar = new Map();
  const start = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, {
    jar: startJar,
    body: {},
  });
  const afterStart = await reloadInvite(invite.id);
  if (
    start.status === 200 &&
    start.json?.session_ready !== false &&
    afterStart.session_binding_hash &&
    startJar.has(cookieName(invite.id))
  ) {
    pass("explicit_start_binds", `status=${afterStart.status}`);
  } else {
    fail("explicit_start_binds", JSON.stringify({ status: start.status, body: start.json, row: afterStart }));
  }

  // Same session: draft save + re-peek returns answers
  const draftPayload = {
    answers: {
      ...minimalAnswers(firstName),
      fields: { ...minimalAnswers(firstName).fields, filler_name: "שמירה באותו סשן" },
    },
  };
  const draft = await api("PUT", `/api/parent-medical/${encodeURIComponent(rawToken)}/draft`, {
    jar: startJar,
    body: draftPayload,
  });
  const peekSame = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, {
    jar: startJar,
  });
  const draftRow = await reloadInvite(invite.id);
  if (
    draft.status === 200 &&
    draftRow.status === "draft" &&
    peekSame.status === 200 &&
    peekSame.json?.session_ready === true &&
    peekSame.json?.answers?.fields?.filler_name === "שמירה באותו סשן"
  ) {
    pass("same_session_save_reload", "draft persisted and readable in same session");
  } else {
    fail(
      "same_session_save_reload",
      JSON.stringify({ draft: draft.status, peek: peekSame.status, answers: peekSame.json?.answers?.fields?.filler_name }),
    );
  }

  // Other session blocked
  const otherJar = new Map();
  const peekOther = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, {
    jar: otherJar,
  });
  const startOther = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, {
    jar: otherJar,
    body: {},
  });
  const draftOther = await api("PUT", `/api/parent-medical/${encodeURIComponent(rawToken)}/draft`, {
    jar: otherJar,
    body: draftPayload,
  });
  if (
    peekOther.status === 403 &&
    peekOther.json?.continuation_blocked &&
    startOther.status === 403 &&
    draftOther.status === 403
  ) {
    pass("other_session_blocked", "peek/start/draft all 403");
  } else {
    fail(
      "other_session_blocked",
      JSON.stringify({ peek: peekOther.status, start: startOther.status, draft: draftOther.status }),
    );
  }
}

// 2) Wrong / cancelled / expired tokens
{
  const wrong = await api("GET", `/api/parent-medical/${encodeURIComponent("not-a-real-token-xxxxx")}`);
  if (wrong.status === 404) pass("wrong_token", "404");
  else fail("wrong_token", `status=${wrong.status}`);

  const cancelledRaw = token();
  await supabase.from("medical_parent_invites").insert({
    youth_id: youthId,
    token_hash: hash(cancelledRaw),
    status: "cancelled",
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    cancelled_at: new Date().toISOString(),
    staff_note: "SYNTH verify cancelled",
    draft_payload: {},
    source_label: "parent_form",
  });
  const cancelled = await api("GET", `/api/parent-medical/${encodeURIComponent(cancelledRaw)}`);
  if (cancelled.status === 410) pass("cancelled_token", "410");
  else fail("cancelled_token", `status=${cancelled.status} body=${JSON.stringify(cancelled.json)}`);

  const expiredRaw = token();
  await supabase.from("medical_parent_invites").insert({
    youth_id: youthId,
    token_hash: hash(expiredRaw),
    status: "expired",
    expires_at: new Date(Date.now() - 86400000).toISOString(),
    staff_note: "SYNTH verify expired",
    draft_payload: {},
    source_label: "parent_form",
  });
  const expired = await api("GET", `/api/parent-medical/${encodeURIComponent(expiredRaw)}`);
  if (expired.status === 410) pass("expired_token", "410");
  else fail("expired_token", `status=${expired.status}`);
}

// 3) Upload + double submit
{
  const { invite, rawToken } = await createInvite(youthId, firstName);
  const jar = new Map();
  await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, { jar, body: {} });

  const form = new FormData();
  form.append(
    "file",
    new Blob([Buffer.from("%PDF-1.4 synth")], { type: "application/pdf" }),
    "synth-doc.pdf",
  );
  const upload = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/upload`, {
    jar,
    body: form,
  });
  const att = upload.json?.attachment;
  if (
    upload.status === 200 &&
    att?.storage_path?.startsWith(`parent-form/${invite.id}/`) &&
    upload.json?.public_url == null
  ) {
    pass("upload_scoped_private", att.storage_path);
  } else {
    fail("upload_scoped_private", JSON.stringify({ status: upload.status, body: upload.json }));
  }

  const answers = {
    ...minimalAnswers(firstName),
    attachments: att
      ? [
          {
            id: att.id,
            file_name: att.file_name,
            storage_path: att.storage_path,
            size: att.size,
            content_type: att.content_type,
          },
        ]
      : [],
  };

  const submit1 = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
    jar,
    body: { answers },
  });
  const submit2 = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
    jar,
    body: { answers },
  });
  const row = await reloadInvite(invite.id);
  const reportCount = await countReports(invite.id, youthId);
  const docs = await supabase
    .from("medical_documents")
    .select("id")
    .eq("youth_id", youthId)
    .eq("storage_path", att?.storage_path || "");
  if (
    submit1.status === 200 &&
    submit1.json?.report_id &&
    submit2.status === 200 &&
    submit2.json?.already_finalized === true &&
    submit2.json?.report_id === submit1.json.report_id &&
    reportCount === 1 &&
    row.submitted_report_id === submit1.json.report_id &&
    !row.processing_at &&
    (docs.data?.length || 0) >= 1
  ) {
    pass("double_submit_idempotent", `report=${submit1.json.report_id} count=${reportCount}`);
  } else {
    fail(
      "double_submit_idempotent",
      JSON.stringify({
        s1: submit1.status,
        s2: submit2.status,
        reportCount,
        row,
        docs: docs.data?.length,
        body1: submit1.json,
        body2: submit2.json,
      }),
    );
  }
}

// 4) Mid-submit failure: stuck processing + partial report → release, no orphan, safe retry
{
  const { invite, rawToken } = await createInvite(youthId, firstName);
  const jar = new Map();
  const start = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, {
    jar,
    body: {},
  });
  if (start.status !== 200) {
    fail("mid_submit_recovery", `start failed ${start.status}`);
  } else {
    const sessionHash = (await reloadInvite(invite.id)).session_binding_hash;

    // Simulate claim without finalize
    await supabase
      .from("medical_parent_invites")
      .update({ processing_at: new Date().toISOString(), status: "draft" })
      .eq("id", invite.id);

    // Simulate partial report left behind (as if write crashed after insert)
    const { data: batch } = await supabase
      .from("medical_import_batches")
      .insert({
        file_name: `parent-form-partial-${invite.id}`,
        department: "parent_form",
        period_label: null,
        imported_by: null,
        stats: { source: "parent_form", invite_id: invite.id, partial: true },
      })
      .select("id")
      .single();

    const contentHash = createHash("sha256")
      .update(`partial-${invite.id}-${Date.now()}`, "utf8")
      .digest("hex");
    const { data: partialReport, error: prErr } = await supabase
      .from("medical_parent_reports")
      .insert({
        youth_id: youthId,
        batch_id: batch.id,
        parent_filled_at: new Date().toISOString(),
        filler_name: "חלקי",
        filler_phone: "0501234567",
        consent_raw: "מאשר",
        consent_share_status: "granted",
        raw_answers: { note: "partial-synth" },
        normalized: { via: "parent_form", invite_id: invite.id, partial: true },
        source_label: `parent_form:${invite.id}`,
        content_hash: contentHash,
        identity_time_content_conflict: false,
      })
      .select("id")
      .single();

    if (prErr || !partialReport) {
      fail("mid_submit_recovery", `partial insert failed: ${prErr?.message}`);
    } else {
      // Fresh claim while processing_at is recent should fail at RPC — submit clears stale via releaseProcessing first
      const answers = minimalAnswers(firstName);
      const retry = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
        jar,
        body: { answers },
      });
      const row = await reloadInvite(invite.id);
      const reportCount = await countReports(invite.id, youthId);

      // Recovery path finalizes existing report (does not delete it when found before insert)
      // OR releases and creates one. Either way: one report, submitted, processing null.
      if (
        retry.status === 200 &&
        row.submitted_report_id &&
        !row.processing_at &&
        (row.status === "submitted" || row.status === "needs_completion") &&
        reportCount === 1
      ) {
        pass(
          "mid_submit_recovery",
          `recovered report=${row.submitted_report_id} processing_cleared session=${Boolean(sessionHash)}`,
        );
      } else {
        fail(
          "mid_submit_recovery",
          JSON.stringify({
            status: retry.status,
            body: retry.json,
            row,
            reportCount,
          }),
        );
      }
    }
  }
}

// 5) Mid-submit: claim alone then crash before report — retry must not stick in processing
{
  const { invite, rawToken } = await createInvite(youthId, firstName);
  const jar = new Map();
  await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, { jar, body: {} });
  const bound = await reloadInvite(invite.id);

  // Claim via RPC then leave processing set with no report
  const { data: claimed } = await supabase.rpc("medical_parent_invite_claim_submit", {
    p_invite_id: invite.id,
    p_youth_id: youthId,
    p_session_hash: bound.session_binding_hash,
  });
  const afterClaim = await reloadInvite(invite.id);
  if (!claimed || !afterClaim.processing_at) {
    fail("claim_only_retry", `claim did not set processing: claimed=${!!claimed}`);
  } else {
    const retry = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
      jar,
      body: { answers: minimalAnswers(firstName) },
    });
    const row = await reloadInvite(invite.id);
    const reportCount = await countReports(invite.id, youthId);
    if (
      retry.status === 200 &&
      !row.processing_at &&
      row.submitted_report_id &&
      reportCount === 1
    ) {
      pass("claim_only_retry", "released processing and completed single report");
    } else {
      fail(
        "claim_only_retry",
        JSON.stringify({ status: retry.status, body: retry.json, row, reportCount }),
      );
    }
  }
}

// 6) Write without start must fail
{
  const { rawToken } = await createInvite(youthId, firstName);
  const draft = await api("PUT", `/api/parent-medical/${encodeURIComponent(rawToken)}/draft`, {
    jar: new Map(),
    body: { answers: minimalAnswers(firstName) },
  });
  if (draft.status === 403 && (draft.json?.needs_explicit_start || draft.json?.error)) {
    pass("write_requires_explicit_start", String(draft.json?.error || "403"));
  } else {
    fail("write_requires_explicit_start", JSON.stringify(draft));
  }
}

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      summary: { passed: results.filter((r) => r.ok).length, failed: failed.length, total: results.length },
      failed: failed.map((f) => ({ name: f.name, detail: f.detail })),
      youth_id: youthId,
      note: "Verify uses SYNTH verify-* invites only; seed UNOPENED invite left untouched.",
    },
    null,
    2,
  ),
);

process.exit(failed.length ? 1 : 0);
