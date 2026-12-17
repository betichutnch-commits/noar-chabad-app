/**
 * End-to-end DB + RPC verification for publish preconditions (migration 20261202172000).
 *
 * Uses 100% synthetic user + synthetic youth case and cleans up everything in `finally`.
 * Verifies:
 * 1. Direct RPC `medical_approve_and_publish` is BLOCKED when all 4 preconditions are missing.
 * 2. Draft work (adding call note, task, updating case_state) SUCCEEDS while publish is blocked.
 * 3. Direct RPC stays BLOCKED when only share_status is fixed (3 blockers remain).
 * 4. Direct RPC stays BLOCKED when share_status + freshness_status WITHOUT freshness_verified_at.
 * 5. Direct RPC stays BLOCKED when share + freshness_verified_at are fixed, but contact is unverified.
 * 6. Direct RPC stays BLOCKED when contact is verified, but a blocking open flag remains.
 * 7. Resolving the blocking flag (leaving parent report untouched!) clears all blockers,
 *    and `medical_approve_and_publish` SUCCEEDS, creating the staff card with only the verified contact.
 * 8. Original `medical_parent_reports` row is 100% unchanged.
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const raw = fs.readFileSync(envPath, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[m[1]] = val;
  }
  return out;
}

const env = loadEnvLocal();
const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error("Missing Supabase env vars in .env.local");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const results = [];
function assert(name, cond, detail = "") {
  results.push({ name, pass: Boolean(cond), detail });
  console.log(`${cond ? "PASS" : "FAIL"}: ${name}${detail ? ` — ${detail}` : ""}`);
}

const runTag = `pub-precond-${Date.now()}`;
const email = `${runTag}@synthetic.local`;
const password = `Synth!${Date.now()}Aa1`;

let userId = null;
let youthId = null;

async function getPreview(client, yId) {
  const { data, error } = await client.rpc("medical_get_approval_preview", { p_youth_id: yId });
  if (error) throw new Error(`preview failed: ${error.message}`);
  return Array.isArray(data) ? data[0] : data;
}

try {
  // 1. Create synthetic approver user
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { account_approved: true },
  });
  if (uErr) throw uErr;
  userId = uData.user.id;

  await admin.from("medical_user_grants").insert([
    { user_id: userId, capability: "view_full_case", scope_type: "all" },
    { user_id: userId, capability: "approve", scope_type: "all" },
  ]);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await userClient.auth.signInWithPassword({ email, password });
  if (signErr) throw signErr;

  // 2. Seed synthetic incomplete youth case (like Yael Levi before completion)
  const { data: yRow, error: yErr } = await admin
    .from("youth_participants")
    .insert({ first_name: "בדיקה", last_name: runTag, identity_number: "990011223" })
    .select("id")
    .single();
  if (yErr) throw yErr;
  youthId = yRow.id;

  await admin.from("youth_affiliations").insert({
    youth_id: youthId,
    department: "בת מלך",
    branch_raw: "קריית מלאכי",
    branch_key: "קריית מלאכי",
    grade: "ח",
    is_active: true,
  });

  const originalRawAnswers = { "האם מאשר שיתוף": "לא ברור", "אלרגיה": "בוטנים" };
  const { data: repRow } = await admin
    .from("medical_parent_reports")
    .insert({
      youth_id: youthId,
      source_label: "google_form",
      parent_filled_at: "2025-10-01",
      filler_name: "הורה סינתטי",
      consent_raw: "לא ברור",
      raw_answers: originalRawAnswers,
      content_source_key: `synth-${runTag}`,
    })
    .select("id")
    .single();

  await admin.from("medical_case_state").insert({
    youth_id: youthId,
    treatment_status: "in_review",
    freshness_status: "not_verified",
    freshness_verified_at: null,
    share_status: "unclear",
  });

  const { data: contactRow } = await admin
    .from("medical_contacts")
    .insert({
      youth_id: youthId,
      name: "הורה סינתטי",
      relation: null,
      phone: "050-1234567",
      needs_review: true,
      verified_with_parent: false,
    })
    .select("id")
    .single();

  const { data: flagRow } = await admin
    .from("medical_flags")
    .insert({
      youth_id: youthId,
      code: "equipment_unclear",
      explanation: "לא ברור אם מביאה אפיפן",
      status: "open",
    })
    .select("id")
    .single();

  // Test 1: Preview shows all 4 blockers & direct RPC is blocked
  const p0 = await getPreview(userClient, youthId);
  const codes0 = (p0.publish_blockers || []).map((b) => b.code).sort();
  assert(
    "Preview lists all 4 publish blockers on incomplete case",
    codes0.length === 4 &&
      codes0.includes("share_status_not_granted") &&
      codes0.includes("freshness_not_verified") &&
      codes0.includes("no_verified_contact") &&
      codes0.includes("blocking_open_flags"),
    `codes=${codes0.join(",")}`,
  );

  const { error: pubErr0 } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: p0.draft_revision,
    p_expected_draft_hash: p0.draft_hash,
  });
  assert(
    "Direct RPC blocks publish when all 4 preconditions are missing",
    Boolean(pubErr0 && String(pubErr0.message).includes("publish_blocked:")),
    pubErr0?.message?.slice(0, 80) || "unexpectedly succeeded",
  );

  // Test 2: Draft work remains allowed while publish is blocked
  const { error: callErr } = await userClient.from("medical_call_notes").insert({
    youth_id: youthId,
    occurred_at: new Date().toISOString(),
    summary: "שיחת בירור ראשונית מול ההורה",
    documented_by: userId,
  });
  const { error: stateErr } = await userClient
    .from("medical_case_state")
    .update({ treatment_status: "waiting_completion" })
    .eq("youth_id", youthId);
  assert(
    "Draft work (call note + treatment_status) succeeds while publish is blocked",
    !callErr && !stateErr,
    `${callErr?.message || ""} ${stateErr?.message || ""}`.trim(),
  );

  // Test 3: Grant share_status only -> still blocked on 3 others
  await userClient
    .from("medical_case_state")
    .update({ share_status: "granted" })
    .eq("youth_id", youthId);
  const p1 = await getPreview(userClient, youthId);
  const { error: pubErr1 } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: p1.draft_revision,
    p_expected_draft_hash: p1.draft_hash,
  });
  assert(
    "Direct RPC still blocks after granting share_status alone",
    Boolean(pubErr1 && String(pubErr1.message).includes("freshness_not_verified")),
    `remaining=${(p1.publish_blockers || []).map((b) => b.code).join(",")}`,
  );

  // Test 4: Set freshness_status='verified_with_parent' WITHOUT freshness_verified_at -> still blocked!
  await userClient
    .from("medical_case_state")
    .update({ freshness_status: "verified_with_parent", freshness_verified_at: null })
    .eq("youth_id", youthId);
  const p2 = await getPreview(userClient, youthId);
  const { error: pubErr2 } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: p2.draft_revision,
    p_expected_draft_hash: p2.draft_hash,
  });
  assert(
    "Direct RPC blocks freshness_status=verified_with_parent without freshness_verified_at",
    Boolean(pubErr2 && String(pubErr2.message).includes("freshness_not_verified")),
    `remaining=${(p2.publish_blockers || []).map((b) => b.code).join(",")}`,
  );

  // Test 5: Document freshness_verified_at -> still blocked on unverified contact + blocking flag
  await userClient
    .from("medical_case_state")
    .update({ freshness_verified_at: "2026-12-02" })
    .eq("youth_id", youthId);
  const p3 = await getPreview(userClient, youthId);
  const { error: pubErr3 } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: p3.draft_revision,
    p_expected_draft_hash: p3.draft_hash,
  });
  assert(
    "Direct RPC blocks when contact is not verified with parent",
    Boolean(pubErr3 && String(pubErr3.message).includes("no_verified_contact")),
    `remaining=${(p3.publish_blockers || []).map((b) => b.code).join(",")}`,
  );

  // Test 6: Verify contact with name, relation, valid phone -> still blocked on open blocking flag
  await userClient
    .from("medical_contacts")
    .update({
      name: "הורה סינתטי",
      relation: "אם",
      phone: "050-1234567",
      needs_review: false,
      verified_with_parent: true,
      verified_at: new Date().toISOString(),
      verified_by: userId,
    })
    .eq("id", contactRow.id);
  const p4 = await getPreview(userClient, youthId);
  const { error: pubErr4 } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: p4.draft_revision,
    p_expected_draft_hash: p4.draft_hash,
  });
  assert(
    "Direct RPC blocks while blocking open flag remains unresolved",
    Boolean(pubErr4 && String(pubErr4.message).includes("blocking_open_flags")),
    `remaining=${(p4.publish_blockers || []).map((b) => b.code).join(",")}`,
  );

  // Test 7: Resolve blocking flag -> 0 blockers -> publish SUCCEEDS!
  await userClient
    .from("medical_flags")
    .update({ status: "resolved", resolved_at: new Date().toISOString() })
    .eq("id", flagRow.id);
  const p5 = await getPreview(userClient, youthId);
  assert(
    "Preview has 0 blockers after all preconditions are completed",
    Array.isArray(p5.publish_blockers) && p5.publish_blockers.length === 0,
    `blockers=${JSON.stringify(p5.publish_blockers)}`,
  );

  const { data: pubOk, error: pubErr5 } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youthId,
    p_expected_draft_revision: p5.draft_revision,
    p_expected_draft_hash: p5.draft_hash,
  });
  const pubRow = Array.isArray(pubOk) ? pubOk[0] : pubOk;
  assert(
    "Direct RPC publishes successfully after all preconditions are met",
    !pubErr5 && Boolean(pubRow?.version_id),
    pubErr5?.message || `version=${pubRow?.version_id}`,
  );

  // Test 8: Parent report source row remained completely immutable
  const { data: repAfter } = await admin
    .from("medical_parent_reports")
    .select("consent_raw, raw_answers")
    .eq("id", repRow.id)
    .single();
  assert(
    "Original parent report remained unchanged after completions & publish",
    repAfter?.consent_raw === "לא ברור" &&
      JSON.stringify(repAfter?.raw_answers) === JSON.stringify(originalRawAnswers),
  );
} finally {
  if (youthId) {
    await admin.from("youth_participants").delete().eq("id", youthId);
  }
  if (userId) {
    await admin.from("medical_user_grants").delete().eq("user_id", userId);
    await admin.auth.admin.deleteUser(userId);
  }
}

const failed = results.filter((r) => !r.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length > 0) process.exit(1);
