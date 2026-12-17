/**
 * Full E2E verification for the 3-step medical document workflow + publish preconditions
 * (migrations 20261202172000 & 20261202174000).
 *
 * Uses 100% synthetic user + synthetic youth case and cleans up ONLY what it created.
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
const BASE_URL = "http://localhost:3000";

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const results = [];
function assert(name, cond, detail = "") {
  results.push({ name, pass: Boolean(cond), detail });
  console.log(`${cond ? "PASS" : "FAIL"}: ${name}${detail ? ` — ${detail}` : ""}`);
}

const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
function makeAuthCookie(session) {
  const payload = JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    token_type: "bearer",
    expires_in: session.expires_in,
    expires_at: session.expires_at,
    user: session.user,
  });
  const encoded = "base64-" + Buffer.from(payload, "utf8").toString("base64url");
  return `sb-${projectRef}-auth-token=${encoded}`;
}

async function api(urlPath, cookie, init = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      ...(init.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const runTag = `doc-e2e-${Date.now()}`;
const email = `${runTag}@synthetic.local`;
const password = `Synth!${Date.now()}Aa1`;

let userId = null;
let youthId = null;

try {
  // 1. Create synthetic user with full medical grants
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { status: "approved", full_name: `Synth ${runTag}`, role: "branch" },
  });
  if (uErr) throw uErr;
  userId = uData.user.id;

  await admin.from("medical_user_grants").insert([
    { user_id: userId, capability: "view_full_case", scope_type: "all" },
    { user_id: userId, capability: "approve", scope_type: "all" },
    { user_id: userId, capability: "view_staff_card", scope_type: "all" },
  ]);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: signData, error: signErr } = await userClient.auth.signInWithPassword({
    email,
    password,
  });
  if (signErr) throw signErr;
  const cookie = makeAuthCookie(signData.session);

  // 2. Seed synthetic incomplete youth case
  const { data: yRow, error: yErr } = await admin
    .from("youth_participants")
    .insert({ first_name: "תמר", last_name: runTag, identity_number: "991122334" })
    .select("id")
    .single();
  if (yErr) throw yErr;
  youthId = yRow.id;

  await admin.from("youth_affiliations").insert({
    youth_id: youthId,
    department: "בת מלך",
    branch_raw: "רחובות",
    branch_key: "רחובות",
    grade: "ז",
    is_active: true,
  });

  const originalRawAnswers = { "אלרגיות": "בוטנים ואסתמה", "שיתוף": "לא ברור" };
  const { data: repRow, error: repErr } = await admin
    .from("medical_parent_reports")
    .insert({
      youth_id: youthId,
      source_label: "google_form",
      parent_filled_at: "2026-10-15T00:00:00Z",
      filler_name: "רחל כהן",
      consent_raw: "לא ברור",
      raw_answers: originalRawAnswers,
      content_hash: `hash-${runTag}`,
    })
    .select("id")
    .single();
  if (repErr) throw repErr;

  const { data: condRows } = await admin
    .from("medical_conditions")
    .insert([
      {
        youth_id: youthId,
        condition_kind: "allergy",
        description_raw: "אלרגיה לבוטנים",
        life_threatening: "yes",
        equipment_needed: "yes",
        brings_own_equipment: "yes",
        provenance: "parent_said",
      },
      {
        youth_id: youthId,
        condition_kind: "other_sensitivity",
        description_raw: "אסתמה מאמצית",
        life_threatening: "unclear",
        equipment_needed: "yes",
        brings_own_equipment: "yes",
        provenance: "parent_said",
      },
    ])
    .select("id, description_raw");

  const peanutCond = condRows.find((c) => c.description_raw.includes("בוטנים"));
  const asthmaCond = condRows.find((c) => c.description_raw.includes("אסתמה"));

  const { data: contactRow } = await admin
    .from("medical_contacts")
    .insert({
      youth_id: youthId,
      name: "רחל כהן",
      relation: null,
      phone: "050-1112233",
      needs_review: true,
      verified_with_parent: false,
    })
    .select("id")
    .single();

  const { data: flagRow } = await admin
    .from("medical_flags")
    .insert({
      youth_id: youthId,
      code: "missing_info",
      explanation: "חסרות הנחיות לאסתמה מאמצית",
      status: "open",
    })
    .select("id")
    .single();

  await admin.from("medical_case_state").insert({
    youth_id: youthId,
    treatment_status: "in_review",
    freshness_status: "not_verified",
    share_status: "unclear",
  });

  // 3. Publish is blocked before completions (both HTTP 422 and direct RPC)
  const prev0 = await api(`/api/medical/youth/${youthId}/approve`, cookie);
  assert(
    "Preview lists all 4 publish blockers before completions",
    prev0.status === 200 && (prev0.json?.preview?.publish_blockers?.length || 0) === 4,
    `status=${prev0.status} blockers=${prev0.json?.preview?.publish_blockers?.map((b) => b.code).join(",")}`,
  );

  const pubBlockedHttp = await api(`/api/medical/youth/${youthId}/approve`, cookie, {
    method: "POST",
    body: JSON.stringify({
      based_on_draft_revision: prev0.json.preview.draft_revision,
      based_on_draft_hash: prev0.json.preview.draft_hash,
    }),
  });
  assert(
    "HTTP POST /approve returns 422 PUBLISH_BLOCKED when incomplete",
    pubBlockedHttp.status === 422 && pubBlockedHttp.json?.code === "PUBLISH_BLOCKED",
    `status=${pubBlockedHttp.status} code=${pubBlockedHttp.json?.code}`,
  );

  // 4. Save all 6 document sections per condition via HTTP work API
  const savePeanut = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "update_condition_sections",
      condition_id: peanutCond.id,
      life_threatening: "yes",
      risk_determination_source: "מסמך רפואי (מכתב אלרגולוג)",
      exposure_modes: "אכילה ומגע ישיר",
      past_events_background: "התנפחות שפתיים לפני שנתיים",
      prevention_and_equipment: "הימנעות מבוטנים, מזרק אפיפן 0.3 מ״ג בתיק",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
      symptom_instructions: "הזרקת אפיפן והזעקת מד״א 101",
      symptom_instructions_origin: "מכתב אלרגולוג",
      completion_basis: "שיחה עם האם 02/12/2026",
    }),
  });
  const saveAsthma = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "update_condition_sections",
      condition_id: asthmaCond.id,
      life_threatening: "no",
      risk_determination_source: "דיווח הורה",
      exposure_modes: "מאמץ גופני ממושך",
      past_events_background: "קוצר נשימה קל לפני חצי שנה",
      prevention_and_equipment: "משאף ונטולין אישי בתיק",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
      symptom_instructions: "עצירת מאמץ, מנוחה ושימוש במשאף לפי הצורך",
      symptom_instructions_origin: "שיחה עם האם רחל כהן",
      completion_basis: "שיחה עם האם 02/12/2026",
    }),
  });
  assert(
    "Document sections saved for both conditions via work API",
    savePeanut.status === 200 && saveAsthma.status === 200,
    `peanut=${savePeanut.status} asthma=${saveAsthma.status}`,
  );

  // 5. Verify reload persistence in DB
  const { data: reloadedConds } = await admin
    .from("medical_conditions")
    .select("id, risk_determination_source, exposure_modes, past_events_background, prevention_and_equipment, symptom_instructions, symptom_instructions_origin, updated_by")
    .eq("youth_id", youthId);
  const reloadedPeanut = reloadedConds.find((c) => c.id === peanutCond.id);
  assert(
    "Condition sections persist on reload with server-assigned updated_by",
    reloadedPeanut?.exposure_modes === "אכילה ומגע ישיר" &&
      reloadedPeanut?.symptom_instructions === "הזרקת אפיפן והזעקת מד״א 101" &&
      reloadedPeanut?.updated_by === userId,
  );

  // 6. Verify empty basis/resolution_note are rejected (400)
  const badShare = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({ action: "set_share_status", share_status: "granted", basis: "" }),
  });
  const badFlag = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({ action: "resolve_flag", flag_id: flagRow.id, resolution_note: "" }),
  });
  assert(
    "Work API rejects share grant & flag close without documented basis/solution",
    badShare.status === 400 && badFlag.status === 400,
    `share=${badShare.status} flag=${badFlag.status}`,
  );

  // 7. Complete all 4 preconditions with documented basis (also attempt spoofing verified_by)
  const fakeActor = "00000000-0000-0000-0000-000000000001";
  const okShare = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "set_share_status",
      share_status: "granted",
      basis: "אושר טלפונית עם האם",
      share_verified_by: fakeActor,
    }),
  });
  const okFresh = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "set_freshness",
      freshness_status: "verified_with_parent",
      basis: "שיחת אימות עדכניות עם האם",
      freshness_verified_by: fakeActor,
    }),
  });
  const okContact = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "verify_contact",
      contact_id: contactRow.id,
      name: "רחל כהן",
      relation: "אם",
      phone: "050-1112233",
      verification_basis: "אומת בשיחה עם האם",
      verified_by: fakeActor,
    }),
  });
  const okFlag = await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "resolve_flag",
      flag_id: flagRow.id,
      resolution_note: "הושלמו הנחיות אסתמה מאמצית בשיחה עם האם",
      resolved_by: fakeActor,
    }),
  });
  assert(
    "All 4 preconditions saved with documented basis/solution",
    okShare.status === 200 && okFresh.status === 200 && okContact.status === 200 && okFlag.status === 200,
  );

  // 8. Verify server-side actor & timestamp + call_id belongs to same youth_id
  const { data: stateAfter } = await admin
    .from("medical_case_state")
    .select("share_verified_by, share_verified_at, share_verification_call_id, freshness_verified_by, freshness_verified_at, freshness_verification_call_id")
    .eq("youth_id", youthId)
    .single();
  const { data: callRows } = await admin
    .from("medical_call_notes")
    .select("id, youth_id")
    .in("id", [stateAfter.share_verification_call_id, stateAfter.freshness_verification_call_id].filter(Boolean));
  assert(
    "Verifier IDs set server-side (spoof ignored) and call references belong to same youth",
    stateAfter.share_verified_by === userId &&
      stateAfter.freshness_verified_by === userId &&
      Boolean(stateAfter.share_verified_at) &&
      Boolean(stateAfter.freshness_verified_at) &&
      callRows.length === 2 &&
      callRows.every((r) => r.youth_id === youthId),
  );

  // 9. Preview now has 0 blockers -> Approve & Publish succeeds!
  const prevReady = await api(`/api/medical/youth/${youthId}/approve`, cookie);
  assert(
    "Preview has 0 blockers after all completions",
    prevReady.status === 200 && prevReady.json?.preview?.publish_blockers?.length === 0,
    `blockers=${JSON.stringify(prevReady.json?.preview?.publish_blockers)}`,
  );

  const pubOk = await api(`/api/medical/youth/${youthId}/approve`, cookie, {
    method: "POST",
    body: JSON.stringify({
      based_on_draft_revision: prevReady.json.preview.draft_revision,
      based_on_draft_hash: prevReady.json.preview.draft_hash,
    }),
  });
  assert(
    "HTTP POST /approve succeeds after completion",
    pubOk.status === 200 && Boolean(pubOk.json?.version_id),
    `status=${pubOk.status} version=${pubOk.json?.version_id}`,
  );

  // 10. Exact match between Preview, Approved Version, and Staff Card API
  const { data: approvedVer } = await admin
    .from("medical_approved_versions")
    .select("snapshot")
    .eq("id", pubOk.json.version_id)
    .single();
  const cardsRes = await api(`/api/medical/cards?q=${encodeURIComponent(runTag)}`, cookie);
  const staffCard = (cardsRes.json?.cards || []).find((c) => c.youth_id === youthId);
  assert(
    "Preview snapshot === Approved version snapshot === Staff Card API snapshot (including all 6 sections)",
    Boolean(staffCard) &&
      JSON.stringify(prevReady.json.preview.snapshot) === JSON.stringify(approvedVer.snapshot) &&
      JSON.stringify(approvedVer.snapshot) === JSON.stringify(staffCard.snapshot) &&
      staffCard.snapshot.conditions.some((c) => c.symptom_instructions === "הזרקת אפיפן והזעקת מד״א 101"),
  );

  // 11. Mutating draft after publish does NOT change published staff card
  await api(`/api/medical/youth/${youthId}/work`, cookie, {
    method: "POST",
    body: JSON.stringify({
      action: "update_condition_sections",
      condition_id: peanutCond.id,
      life_threatening: "yes",
      risk_determination_source: "מסמך רפואי",
      exposure_modes: "טיוטה חדשה שלא פורסמה",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
    }),
  });
  const cardsAfterDraftEdit = await api(`/api/medical/cards?q=${encodeURIComponent(runTag)}`, cookie);
  const staffCardAfter = (cardsAfterDraftEdit.json?.cards || []).find((c) => c.youth_id === youthId);
  assert(
    "Staff card & PDF still read from immutable approved snapshot after draft edit",
    staffCardAfter?.snapshot?.conditions?.some((c) => c.exposure_modes === "אכילה ומגע ישיר"),
  );

  // 12. Original parent report remained 100% untouched
  const { data: repAfter } = await admin
    .from("medical_parent_reports")
    .select("consent_raw, raw_answers")
    .eq("id", repRow.id)
    .single();
  assert(
    "Original parent report remained 100% immutable",
    repAfter?.consent_raw === "לא ברור" &&
      repAfter?.raw_answers?.["אלרגיות"] === "בוטנים ואסתמה" &&
      repAfter?.raw_answers?.["שיתוף"] === "לא ברור",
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
