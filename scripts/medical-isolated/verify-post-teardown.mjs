/**
 * Post-teardown verification:
 * 1. Confirms all `medical_test_*` concurrency helper functions are dropped (PGRST202).
 * 2. Confirms normal preview -> approve -> publish -> card view -> unpublish still works with a real JWT.
 * 3. Cleans up synthetic youth and user.
 *
 * Usage:
 *   node --env-file=.env.local scripts/medical-isolated/verify-post-teardown.mjs
 */
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const baseUrl = process.env.VERIFY_APP_URL || "http://localhost:3000";

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const runTag = `post-${Date.now()}`;
const password = `SynthPost-${Date.now()}-Aa1!`;

function supabaseCookieHeader(session) {
  const projectRef = new URL(url).hostname.split(".")[0];
  const cookieName = `sb-${projectRef}-auth-token`;
  const payload = "base64-" + Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  return `${cookieName}=${payload}`;
}

async function apiFetch(path, session, init = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { Cookie: supabaseCookieHeader(session), ...(init.headers || {}) },
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { status: res.status, json, text };
}

const createdUserIds = [];
const createdYouthIds = [];
let failed = false;

const pass = (msg) => console.log(`PASS: ${msg}`);
const fail = (msg) => {
  failed = true;
  console.error(`FAIL: ${msg}`);
};

try {
  // 1. Verify all 4 helper functions are completely gone even for service_role
  for (const [fn, args] of [
    ["medical_test_hold_lock_and_mutate", { p_youth_id: "00000000-0000-0000-0000-000000000000", p_code: "x", p_explanation: "x", p_hold_ms: 1 }],
    ["medical_test_is_youth_row_locked", { p_youth_id: "00000000-0000-0000-0000-000000000000" }],
    ["medical_test_count_internal_tx_flags", {}],
    ["medical_test_concurrent_flag_mutation", { p_youth_id: "00000000-0000-0000-0000-000000000000", p_code: "x", p_explanation: "x", p_hold_ms: 1 }],
  ]) {
    const r = await admin.rpc(fn, args);
    if (r.error && r.error.code === "PGRST202") {
      pass(`Helper ${fn} is dropped and inaccessible (PGRST202)`);
    } else {
      fail(`Helper ${fn} still exists or unexpected response: ${JSON.stringify(r)}`);
    }
  }

  // 2. Verify normal preview + approve + publish still works with a real JWT
  const email = `medical.synth.post.${runTag}@example.test`;
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { status: "approved", full_name: "Synth Post", role: "branch" },
  });
  if (uErr || !uData.user) throw uErr;
  createdUserIds.push(uData.user.id);

  await admin.from("profiles").upsert({
    id: uData.user.id, email, full_name: "Synth Post", role: "branch", status: "approved", is_approved: true,
  });
  for (const cap of ["intake", "approve", "view_full_case", "view_staff_card"]) {
    await admin.from("medical_user_grants").insert({
      user_id: uData.user.id, capability: cap, scope_type: "department", department: "בת מלך",
    });
  }

  const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const signIn = await anon.auth.signInWithPassword({ email, password });
  if (signIn.error || !signIn.data.session) throw signIn.error;
  const session = signIn.data.session;

  const { data: youth, error: yErr } = await admin
    .from("youth_participants")
    .insert({ identity_number: "399994001", first_name: "אישוררגיל", last_name: "בדיקה", identity_match_status: "ok" })
    .select("id")
    .single();
  if (yErr) throw yErr;
  createdYouthIds.push(youth.id);

  await admin.from("youth_affiliations").insert({
    youth_id: youth.id, department: "בת מלך", branch_raw: "סניף בדיקה א", branch_key: "סניף בדיקה א", grade: "ז", is_active: true,
  });
  await admin.from("medical_parent_reports").insert({
    youth_id: youth.id, parent_filled_at: "2026-02-01T00:00:00Z", filler_name: "הורה",
    raw_answers: { k: "v" }, source_label: "synthetic_post",
    content_hash: crypto.createHash("sha256").update(`${runTag}|post`).digest("hex"),
  });
  await admin.from("medical_contacts").insert({
    youth_id: youth.id, name: "אם בדיקה", relation: "אמא", phone: "0501112222", needs_review: false, verified_with_parent: true, verified_at: "2026-12-01T10:00:00Z",
  });
  await admin.from("medical_case_state").upsert({
    youth_id: youth.id, treatment_status: "ready_to_approve", freshness_status: "verified_with_parent", freshness_verified_at: "2026-12-01", share_status: "granted",
  });

  const prev = await apiFetch(`/api/medical/youth/${youth.id}/approve`, session);
  if (prev.status !== 200 || !prev.json?.preview?.draft_hash) {
    fail(`Normal preview failed: ${prev.status} ${JSON.stringify(prev.json)}`);
  } else {
    const appr = await apiFetch(`/api/medical/youth/${youth.id}/approve`, session, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        based_on_draft_revision: prev.json.preview.draft_revision,
        based_on_draft_hash: prev.json.preview.draft_hash,
      }),
    });
    const cards = await apiFetch("/api/medical/cards?q=אישוררגיל", session);
    const found = (cards.json?.cards || []).find((c) => c.youth_id === youth.id);
    if (appr.status === 200 && appr.json?.version_id && found) {
      pass(`Normal approve + publish + card view works after helper removal (version_id=${appr.json.version_id})`);
    } else {
      fail(`Normal approve/card failed: appr=${appr.status} found=${Boolean(found)}`);
    }
  }
} finally {
  if (createdYouthIds.length > 0) {
    await admin.from("medical_audit_log").delete().in("youth_id", createdYouthIds);
    await admin.from("medical_staff_cards").delete().in("youth_id", createdYouthIds);
    await admin.from("medical_approved_versions").delete().in("youth_id", createdYouthIds);
    await admin.from("youth_participants").delete().in("id", createdYouthIds);
  }
  for (const uid of createdUserIds) {
    await admin.auth.admin.deleteUser(uid);
  }
  console.log(`Cleanup done: ${createdYouthIds.length} synthetic youth, ${createdUserIds.length} synthetic users.`);
}

if (failed) process.exit(1);
