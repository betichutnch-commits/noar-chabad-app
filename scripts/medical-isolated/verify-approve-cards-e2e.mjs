/**
 * E2E verification for approve + publish + staff cards + unpublish + stale draft + audit.
 * Uses ONLY synthetic Auth users & real JWTs. Cleans up ONLY synthetic rows/users it creates.
 *
 * Usage (after applying 20261202160000_medical_approve_publish_rpc.sql):
 *   node --env-file=.env.local scripts/medical-isolated/verify-approve-cards-e2e.mjs
 */
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";
import https from "node:https";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const baseUrl = process.env.VERIFY_APP_URL || "http://localhost:3000";

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const runTag = `appr-${Date.now()}`;
const password = `SynthAppr-${Date.now()}-Aa1!`;

const specs = [
  {
    key: "approver",
    email: `medical.synth.approver.${runTag}@example.test`,
    grants: [
      { capability: "intake", scope_type: "department", department: "בת מלך" },
      { capability: "approve", scope_type: "department", department: "בת מלך" },
      { capability: "view_full_case", scope_type: "department", department: "בת מלך" },
    ],
  },
  {
    key: "intakeOnly",
    email: `medical.synth.intakeonly.${runTag}@example.test`,
    grants: [
      { capability: "intake", scope_type: "department", department: "בת מלך" },
      { capability: "view_full_case", scope_type: "department", department: "בת מלך" },
    ],
  },
  {
    key: "cardBranchA",
    email: `medical.synth.carda.${runTag}@example.test`,
    grants: [
      {
        capability: "view_staff_card",
        scope_type: "branch",
        department: "בת מלך",
        branch_raw: "סניף בדיקה א",
        branch_key: "סניף בדיקה א",
      },
    ],
  },
  {
    key: "cardBranchB",
    email: `medical.synth.cardb.${runTag}@example.test`,
    grants: [
      {
        capability: "view_staff_card",
        scope_type: "branch",
        department: "בת מלך",
        branch_raw: "סניף בדיקה ב",
        branch_key: "סניף בדיקה ב",
      },
    ],
  },
];

const createdUserIds = [];
const createdYouthIds = [];

function supabaseCookieHeader(session) {
  const projectRef = new URL(url).hostname.split(".")[0];
  const cookieName = `sb-${projectRef}-auth-token`;
  const payload = "base64-" + Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  return `${cookieName}=${payload}`;
}

/** Dedicated TCP connection RPC call (avoids Node fetch HTTP/2 stream serialization). */
function isolatedHttpsRpc(fnName, body, bearerKey) {
  return new Promise((resolve, reject) => {
    const u = new URL(`${url}/rest/v1/rpc/${fnName}`);
    const payload = JSON.stringify(body);
    const agent = new https.Agent({ keepAlive: false });
    const req = https.request(
      {
        hostname: u.hostname,
        port: 443,
        path: u.pathname,
        method: "POST",
        agent,
        headers: {
          apikey: bearerKey,
          Authorization: `Bearer ${bearerKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode || 0, data: parsed });
        });
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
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

const results = [];
const pass = (name, detail = "") => {
  results.push({ name, ok: true, detail });
  console.log(`PASS: ${name}${detail ? " — " + detail : ""}`);
};
const fail = (name, detail = "") => {
  results.push({ name, ok: false, detail });
  console.error(`FAIL: ${name}${detail ? " — " + detail : ""}`);
};

try {
  const sessions = {};
  for (const spec of specs) {
    const { data, error } = await admin.auth.admin.createUser({
      email: spec.email,
      password,
      email_confirm: true,
      user_metadata: { status: "approved", full_name: `Synth ${spec.key}`, role: "branch" },
    });
    if (error || !data.user) throw new Error(`createUser ${spec.key}: ${error?.message}`);
    createdUserIds.push(data.user.id);
    await admin.from("profiles").upsert({
      id: data.user.id, email: spec.email, full_name: `Synth ${spec.key}`, role: "branch", status: "approved", is_approved: true,
    });
    for (const g of spec.grants) {
      await admin.from("medical_user_grants").insert({
        user_id: data.user.id, capability: g.capability, scope_type: g.scope_type,
        department: g.department ?? null, branch_raw: g.branch_raw ?? null, branch_key: g.branch_key ?? null,
      });
    }
    const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email: spec.email, password });
    if (signIn.error || !signIn.data.session) throw new Error(`signIn ${spec.key}: ${signIn.error?.message}`);
    sessions[spec.key] = signIn.data.session;
  }

  // Seed one synthetic youth in Branch A with parent report + 1 parent condition + 1 internal_note condition
  const { data: youth, error: yErr } = await admin
    .from("youth_participants")
    .insert({ identity_number: "399992001", first_name: "חניךכרטיס", last_name: "בדיקה", identity_match_status: "ok" })
    .select("id")
    .single();
  if (yErr) throw yErr;
  createdYouthIds.push(youth.id);

  await admin.from("youth_affiliations").insert({
    youth_id: youth.id, department: "בת מלך", branch_raw: "סניף בדיקה א", branch_key: "סניף בדיקה א", grade: "ז", is_active: true,
  });
  await admin.from("medical_parent_reports").insert({
    youth_id: youth.id, parent_filled_at: "2026-02-01T00:00:00Z", filler_name: "הורה בדיקה",
    raw_answers: { secret_raw: "raw-only-do-not-leak" }, source_label: "synthetic_approve",
    content_hash: crypto.createHash("sha256").update(`${runTag}|r1`).digest("hex"),
  });
  const { error: cErr } = await admin.from("medical_conditions").insert([
    { youth_id: youth.id, condition_kind: "allergy", description_raw: "אלרגיה לבוטנים", life_threatening: "yes", equipment_needed: "yes", brings_own_equipment: "yes", provenance: "parent_said" },
    { youth_id: youth.id, condition_kind: "other_sensitivity", description_raw: "הערה פנימית סודית", life_threatening: "not_provided", equipment_needed: "not_provided", brings_own_equipment: "not_provided", provenance: "internal_note" },
  ]);
  if (cErr) throw cErr;
  await admin.from("medical_contacts").insert({
    youth_id: youth.id, name: "אם בדיקה", relation: "אמא", phone: "0501112222", needs_review: false, verified_with_parent: true, verified_at: "2026-12-01T10:00:00Z",
  });
  await admin.from("medical_case_state").upsert({
    youth_id: youth.id, treatment_status: "ready_to_approve", freshness_status: "verified_with_parent", freshness_verified_at: "2026-12-01", share_status: "granted",
  });

  // 1. Unauthorized approve (intakeOnly without approve grant) -> 403
  const unauthPreview = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.intakeOnly);
  if (unauthPreview.status === 403) pass("Unauthorized approve preview blocked (403)");
  else fail("Unauthorized approve preview", `expected 403, got ${unauthPreview.status}`);

  // 2. Authorized preview -> gets draft_revision + draft_hash + sanitized snapshot (no internal_note, no raw_answers)
  const previewRes = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver);
  const draftHash = previewRes.json?.preview?.draft_hash;
  const draftRevision = previewRes.json?.preview?.draft_revision;
  const conds = previewRes.json?.preview?.snapshot?.conditions || [];
  if (previewRes.status === 200 && draftHash && Number.isInteger(draftRevision) && conds.length === 1 && conds[0].description_raw === "אלרגיה לבוטנים") {
    pass("Authorized approve preview returns DB draft_revision + draft_hash & sanitized snapshot", `rev=${draftRevision}`);
  } else {
    fail("Authorized approve preview", JSON.stringify(previewRes.json));
  }

  // 3. Stale draft rejected (409) — even if client tries to spoof current_draft_hash or actor_id
  const staleRes = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      based_on_draft_revision: draftRevision,
      based_on_draft_hash: "stale-wrong-hash",
      current_draft_hash: "stale-wrong-hash",
      actor_id: sessions.intakeOnly.user.id,
    }),
  });
  if (staleRes.status === 409 && staleRes.json?.code === "STALE_DRAFT") {
    pass("Stale draft hash rejected (409 STALE_DRAFT) even with spoofed current_draft_hash");
  } else {
    fail("Stale draft check", `status=${staleRes.status} body=${JSON.stringify(staleRes.json)}`);
  }

  // 3b. Verify old 4-arg RPC signature (that accepted p_snapshot) is completely gone
  const intakeOnlySb = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${sessions.intakeOnly.access_token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const approverSb = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${sessions.approver.access_token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const oldRpcAttempt = await approverSb.rpc("medical_approve_and_publish", {
    p_youth_id: youth.id,
    p_snapshot: { first_name: "זיוף" },
    p_based_on_draft_hash: draftHash,
    p_current_draft_hash: draftHash,
  });
  if (oldRpcAttempt.error && oldRpcAttempt.error.code === "PGRST202") {
    pass("Old 4-arg medical_approve_and_publish(p_snapshot) signature is dropped (PGRST202)");
  } else {
    fail("Old RPC signature check", JSON.stringify(oldRpcAttempt));
  }

  // 3c. Verify user cannot directly tamper with draft_revision or access medical_internal_tx_flags
  const tamperRev = await intakeOnlySb
    .from("youth_participants")
    .update({ draft_revision: 999999 })
    .eq("id", youth.id);
  const flagTableAttempt = await intakeOnlySb
    .from("medical_internal_tx_flags")
    .insert({ backend_pid: 1, txid: 1, flag: "in_approve_publish" });
  if (
    tamperRev.error &&
    String(tamperRev.error.message || "").includes("draft_revision_immutable") &&
    flagTableAttempt.error
  ) {
    pass("Direct draft_revision tamper & internal tx flag table blocked by DB");
  } else {
    fail("draft_revision tamper check", `tamper=${JSON.stringify(tamperRev.error)} flag=${JSON.stringify(flagTableAttempt.error)}`);
  }

  // 3d. Cross-youth record move bumps draft_revision on BOTH source and target youth
  const { data: youth2, error: y2Err } = await admin
    .from("youth_participants")
    .insert({ identity_number: "399992002", first_name: "חניךיעד", last_name: "בדיקה", identity_match_status: "ok" })
    .select("id, draft_revision")
    .single();
  if (y2Err) throw y2Err;
  createdYouthIds.push(youth2.id);
  await admin.from("youth_affiliations").insert({
    youth_id: youth2.id, department: "בת מלך", branch_raw: "סניף בדיקה א", branch_key: "סניף בדיקה א", grade: "ח", is_active: true,
  });

  const { data: beforeMove } = await admin
    .from("youth_participants")
    .select("id, draft_revision")
    .in("id", [youth.id, youth2.id]);
  const revMapBefore = new Map((beforeMove || []).map((r) => [r.id, Number(r.draft_revision)]));

  const { data: movableCond, error: mcErr } = await intakeOnlySb
    .from("medical_conditions")
    .insert({
      youth_id: youth.id,
      condition_kind: "other_sensitivity",
      description_raw: "רגישות להעברה בין תיקים",
      life_threatening: "no",
      equipment_needed: "no",
      brings_own_equipment: "not_applicable",
      provenance: "parent_said",
    })
    .select("id")
    .single();
  if (mcErr) throw mcErr;

  const { data: midMove } = await admin
    .from("youth_participants")
    .select("id, draft_revision")
    .in("id", [youth.id, youth2.id]);
  const revMapMid = new Map((midMove || []).map((r) => [r.id, Number(r.draft_revision)]));

  // Move condition from youth -> youth2
  const { error: moveErr } = await intakeOnlySb
    .from("medical_conditions")
    .update({ youth_id: youth2.id })
    .eq("id", movableCond.id);
  if (moveErr) throw moveErr;

  const { data: afterMove } = await admin
    .from("youth_participants")
    .select("id, draft_revision")
    .in("id", [youth.id, youth2.id]);
  const revMapAfter = new Map((afterMove || []).map((r) => [r.id, Number(r.draft_revision)]));

  if (
    revMapMid.get(youth.id) === revMapBefore.get(youth.id) + 1 &&
    revMapAfter.get(youth.id) === revMapMid.get(youth.id) + 1 &&
    revMapAfter.get(youth2.id) === revMapMid.get(youth2.id) + 1
  ) {
    pass(
      "Moving child record across youths increments draft_revision on BOTH youths",
      `src:${revMapMid.get(youth.id)}->${revMapAfter.get(youth.id)}, dst:${revMapMid.get(youth2.id)}->${revMapAfter.get(youth2.id)}`,
    );
  } else {
    fail("Cross-youth move revision check", JSON.stringify({ before: Object.fromEntries(revMapBefore), mid: Object.fromEntries(revMapMid), after: Object.fromEntries(revMapAfter) }));
  }

  // 3e. Explicit lock-state verified concurrency test (NO sleep-guessing!):
  // Step 1: Verify regular authenticated user CANNOT call test lock helpers (restricted to service_role).
  const userCallTestHelper = await intakeOnlySb.rpc("medical_test_hold_lock_and_mutate", {
    p_youth_id: youth.id,
    p_code: "equipment_unclear",
    p_explanation: "blocked",
    p_hold_ms: 10,
  });
  if (!userCallTestHelper.error) {
    fail("Security check: authenticated user could call medical_test_hold_lock_and_mutate");
  } else {
    pass("Test helper medical_test_hold_lock_and_mutate denied to authenticated users");
  }

  // Step 2: Approver fetches preview (rev R, hash H).
  const preRacePreview = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver);
  const raceRev = preRacePreview.json?.preview?.draft_revision;
  const raceHash = preRacePreview.json?.preview?.draft_hash;

  // Step 3: Start writer TX over an isolated TCP connection (inserts child flag -> acquires row lock on youth_participants).
  const writerPromise = isolatedHttpsRpc(
    "medical_test_hold_lock_and_mutate",
    {
      p_youth_id: youth.id,
      p_code: "equipment_unclear",
      p_explanation: "נכתב תוך החזקת נעילת שורה מוכחת ב-FOR UPDATE NOWAIT",
      p_hold_ms: 2500,
    },
    serviceKey,
  );

  // Step 4: Poll explicit lock-state probe `medical_test_is_youth_row_locked` (`FOR UPDATE NOWAIT`)
  // over separate TCP connections until Postgres confirms `lock_not_available` -> `true`.
  let lockProvenHeld = false;
  const pollDeadline = Date.now() + 4000;
  while (Date.now() < pollDeadline) {
    const probe = await isolatedHttpsRpc(
      "medical_test_is_youth_row_locked",
      { p_youth_id: youth.id },
      serviceKey,
    );
    if (probe.status === 200 && probe.data === true) {
      lockProvenHeld = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 80));
  }

  if (!lockProvenHeld) {
    await writerPromise;
    fail("Lock acquisition verification", "Probe never observed active row lock on youth_participants");
  } else {
    // Step 5: ONLY AFTER Postgres proved the row lock is held (`probe.data === true`),
    // dispatch approver's POST /approve with (R, H). It MUST block on `SELECT ... FOR UPDATE`
    // until writerPromise commits, then fail with 409 STALE_DRAFT.
    const approveWhileLockedPromise = apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        based_on_draft_revision: raceRev,
        based_on_draft_hash: raceHash,
        snapshot: { first_name: "זיוף", last_name: "מהלקוח", conditions: [] },
      }),
    });

    const [writerRes, lockedApproveRes] = await Promise.all([writerPromise, approveWhileLockedPromise]);
    if (
      writerRes.status === 200 &&
      lockedApproveRes.status === 409 &&
      lockedApproveRes.json?.code === "STALE_DRAFT"
    ) {
      pass(
        "Proven row-lock contention (verified via FOR UPDATE NOWAIT): approve blocked on active lock & rejected 409 STALE_DRAFT",
        `newRev=${writerRes.data}`,
      );
    } else {
      fail(
        "Proven row-lock contention check",
        `writerStatus=${writerRes.status} status=${lockedApproveRes.status} body=${JSON.stringify(lockedApproveRes.json)}`,
      );
    }
  }

  // 4. Fresh preview after mutation -> atomic approve + publish succeeds without intervening change
  // (also sends forged snapshot & spoofed actor_id — DB must ignore both and persist authoritative snapshot + auth.uid())
  const freshPreviewRes = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver);
  const freshHash = freshPreviewRes.json?.preview?.draft_hash;
  const freshRev = freshPreviewRes.json?.preview?.draft_revision;

  const approveRes = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      based_on_draft_revision: freshRev,
      based_on_draft_hash: freshHash,
      actor_id: sessions.intakeOnly.user.id,
      snapshot: { first_name: "זיוף", last_name: "מהלקוח", conditions: [] },
    }),
  });
  const { data: verRow } = await admin
    .from("medical_approved_versions")
    .select("approved_by, based_on_draft_revision, snapshot")
    .eq("id", approveRes.json?.version_id)
    .single();
  if (
    approveRes.status === 200 &&
    approveRes.json?.version_id &&
    verRow?.approved_by === sessions.approver.user.id &&
    Number(verRow?.based_on_draft_revision) === freshRev &&
    verRow?.snapshot?.first_name === "חניךכרטיס" &&
    (verRow?.snapshot?.conditions || []).length === 1
  ) {
    pass(
      "Fresh approve without intervening change succeeded; forged client snapshot & spoofed actor_id ignored",
      `version_id=${approveRes.json.version_id} rev=${freshRev}`,
    );
  } else {
    fail("Atomic approve + publish", `status=${approveRes.status} ver=${JSON.stringify(verRow)}`);
  }

  // 4a-2. Verify medical_internal_tx_flags does NOT accumulate rows after bumps + successful approve
  const { data: leftoverFlags, error: lfErr } = await admin.rpc("medical_test_count_internal_tx_flags");
  if (!lfErr && Number(leftoverFlags) === 0) {
    pass("medical_internal_tx_flags has 0 leftover rows after child bumps & successful approve");
  } else {
    fail("medical_internal_tx_flags cleanup check", `err=${JSON.stringify(lfErr)} count=${leftoverFlags}`);
  }

  // 4b. Direct DB audit spoof check: cannot insert medical_audit_log with another user's actor_id
  const { error: spoofErr } = await approverSb.from("medical_audit_log").insert({
    actor_id: sessions.intakeOnly.user.id,
    action: "spoof_test",
    target_type: "medical_staff_cards",
    youth_id: youth.id,
  });
  if (spoofErr) pass("Direct DB RLS blocks spoofed actor_id in medical_audit_log");
  else fail("Direct DB RLS allowed spoofed actor_id in medical_audit_log");

  // 5. cardBranchA sees published card (sanitized) & direct DB blocks internal tables
  const cardsA = await apiFetch("/api/medical/cards?q=חניךכרטיס", sessions.cardBranchA);
  const foundA = (cardsA.json?.cards || []).find((c) => c.youth_id === youth.id);
  const snapshotStr = JSON.stringify(foundA?.snapshot || {});
  const cardASb = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${sessions.cardBranchA.access_token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: directReports } = await cardASb.from("medical_parent_reports").select("id").eq("youth_id", youth.id);
  const { data: directCalls } = await cardASb.from("medical_call_notes").select("id").eq("youth_id", youth.id);
  if (
    cardsA.status === 200 &&
    foundA &&
    !snapshotStr.includes("raw-only-do-not-leak") &&
    !snapshotStr.includes("הערה פנימית סודית") &&
    (directReports || []).length === 0 &&
    (directCalls || []).length === 0
  ) {
    pass("card-only (Branch A) sees published card; direct DB returns 0 reports & 0 call notes");
  } else {
    fail("card-only (Branch A) view", `status=${cardsA.status} directReports=${directReports?.length} directCalls=${directCalls?.length}`);
  }

  // 6. cardBranchB (out of branch) sees 0 cards for this youth
  const cardsB = await apiFetch("/api/medical/cards?q=חניךכרטיס", sessions.cardBranchB);
  const foundB = (cardsB.json?.cards || []).find((c) => c.youth_id === youth.id);
  if (cardsB.status === 200 && !foundB) {
    pass("card-only (Branch B) blocked from Branch A card");
  } else {
    fail("card-only (Branch B) isolation", JSON.stringify(cardsB.json));
  }

  // 7. New report does NOT overwrite approved card; sets has_pending_update=true
  await admin.from("medical_parent_reports").insert({
    youth_id: youth.id, parent_filled_at: "2026-03-01T00:00:00Z", filler_name: "הורה בדיקה",
    raw_answers: { newer: "update" }, source_label: "synthetic_approve",
    content_hash: crypto.createHash("sha256").update(`${runTag}|r2`).digest("hex"),
  });
  const afterNewReport = await apiFetch(`/api/medical/youth/${youth.id}`, sessions.approver);
  if (afterNewReport.status === 200 && afterNewReport.json?.file?.has_approved_summary === true && afterNewReport.json?.file?.has_pending_update === true) {
    pass("New report does not overwrite approved card & triggers has_pending_update");
  } else {
    fail("Pending update check", JSON.stringify(afterNewReport.json?.file?.has_pending_update));
  }

  // 8. Unpublish with reason removes card from cardBranchA (API + direct DB) & writes audit log
  const unpubRes = await apiFetch(`/api/medical/youth/${youth.id}/approve`, sessions.approver, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "בדיקת הסרה מפרסום" }),
  });
  const cardsAAfter = await apiFetch("/api/medical/cards?q=חניךכרטיס", sessions.cardBranchA);
  const foundAAfter = (cardsAAfter.json?.cards || []).find((c) => c.youth_id === youth.id);
  const { data: directUnpubVers } = await cardASb.from("medical_approved_versions").select("id").eq("youth_id", youth.id);
  const { data: audits } = await admin.from("medical_audit_log").select("action").eq("youth_id", youth.id);
  const actions = (audits || []).map((a) => a.action);
  if (
    unpubRes.status === 200 &&
    !foundAAfter &&
    (directUnpubVers || []).length === 0 &&
    actions.includes("approve_version") &&
    actions.includes("publish_staff_card") &&
    actions.includes("unpublish_staff_card")
  ) {
    pass("Unpublish hides card (API + direct DB 0 unpublished versions) & audit log recorded", actions.join(", "));
  } else {
    fail("Unpublish + audit check", `unpub=${unpubRes.status} foundAfter=${Boolean(foundAAfter)} directUnpubVers=${directUnpubVers?.length} actions=${actions.join(",")}`);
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

if (results.some((r) => !r.ok)) process.exit(1);
