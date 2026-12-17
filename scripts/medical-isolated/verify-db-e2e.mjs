/**
 * End-to-end RLS + API + re-import verification using SYNTHETIC Auth users & real JWTs.
 * Never modifies real users or real data. Cleans up ONLY the synthetic users & rows it creates.
 *
 * Usage:
 *   node --env-file=.env.local scripts/medical-isolated/verify-db-e2e.mjs
 */
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const baseUrl = process.env.VERIFY_APP_URL || "http://localhost:3000";

if (!url || !anonKey || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const runTag = `e2e-${Date.now()}`;
const password = `SynthTest-${Date.now()}-Aa1!`;

const specs = [
  {
    key: "intake",
    email: `medical.synth.intake.${runTag}@example.test`,
    grants: [
      { capability: "intake", scope_type: "department", department: "בת מלך" },
      { capability: "view_full_case", scope_type: "department", department: "בת מלך" },
    ],
  },
  {
    key: "branchA",
    email: `medical.synth.branch.${runTag}@example.test`,
    grants: [
      {
        capability: "view_full_case",
        scope_type: "branch",
        department: "בת מלך",
        branch_raw: "סניף בדיקה א",
        branch_key: "סניף בדיקה א",
      },
    ],
  },
  {
    key: "cardOnly",
    email: `medical.synth.card.${runTag}@example.test`,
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
    key: "noGrant",
    email: `medical.synth.nogrant.${runTag}@example.test`,
    grants: [],
  },
];

const createdUserIds = [];
const createdYouthIds = [];
const createdBatchIds = [];

function makeAuthedClient(accessToken) {
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function supabaseCookieHeader(session) {
  const projectRef = new URL(url).hostname.split(".")[0];
  const cookieName = `sb-${projectRef}-auth-token`;
  const payload = "base64-" + Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  return `${cookieName}=${payload}`;
}

async function apiFetch(path, session, init = {}) {
  const headers = {
    Cookie: supabaseCookieHeader(session),
    ...(init.headers || {}),
  };
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* html or redirect */
  }
  return { status: res.status, location: res.headers.get("location"), json, text };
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
  // 1. Create 4 synthetic Auth users + profiles + grants, and sign in with anon key
  const sessions = {};
  const clients = {};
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
      id: data.user.id,
      email: spec.email,
      full_name: `Synth ${spec.key}`,
      role: "branch",
      status: "approved",
      is_approved: true,
    });

    for (const g of spec.grants) {
      const { error: gErr } = await admin.from("medical_user_grants").insert({
        user_id: data.user.id,
        capability: g.capability,
        scope_type: g.scope_type,
        department: g.department ?? null,
        branch_raw: g.branch_raw ?? null,
        branch_key: g.branch_key ?? null,
      });
      if (gErr) throw new Error(`grant ${spec.key}: ${gErr.message}`);
    }

    const anon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signIn = await anon.auth.signInWithPassword({ email: spec.email, password });
    if (signIn.error || !signIn.data.session) {
      throw new Error(`signIn ${spec.key}: ${signIn.error?.message}`);
    }
    sessions[spec.key] = signIn.data.session;
    clients[spec.key] = makeAuthedClient(signIn.data.session.access_token);
  }

  // 2. Seed two synthetic youth via intake user's JWT (Branch A and Branch B in בת מלך)
  const intakeSb = clients.intake;
  const { data: batch, error: bErr } = await intakeSb
    .from("medical_import_batches")
    .insert({ file_name: `synthetic-${runTag}.xlsx`, department: "בת מלך", period_label: "תשפ\"ו", imported_by: sessions.intake.user.id, stats: {} })
    .select("id")
    .single();
  if (bErr) throw new Error("batch insert as intake: " + bErr.message);
  createdBatchIds.push(batch.id);

  const insertYouthWithReport = async (idNum, first, branch) => {
    const { data: y, error: yErr } = await intakeSb
      .from("youth_participants")
      .insert({ identity_number: idNum, first_name: first, last_name: "בדיקה", identity_match_status: "ok" })
      .select("id")
      .single();
    if (yErr) throw new Error(`youth ${idNum}: ${yErr.message}`);
    createdYouthIds.push(y.id);

    const { error: aErr } = await intakeSb.from("youth_affiliations").insert({
      youth_id: y.id, department: "בת מלך", branch_raw: branch, branch_key: branch, is_active: true,
    });
    if (aErr) throw new Error(`aff ${idNum}: ${aErr.message}`);

    const contentHash = crypto.createHash("sha256").update(`${runTag}|${idNum}|${branch}`).digest("hex");
    const { data: rpc, error: rErr } = await intakeSb.rpc("medical_insert_parent_report", {
      p_youth_id: y.id,
      p_batch_id: batch.id,
      p_parent_filled_at: "2026-01-10T00:00:00Z",
      p_filler_name: "הורה בדיקה",
      p_filler_phone: "0500000001",
      p_consent_raw: "כן",
      p_consent_share_status: "granted",
      p_raw_answers: { test: runTag, branch },
      p_normalized: {},
      p_source_label: "synthetic_e2e",
      p_content_hash: contentHash,
      p_identity_time_content_conflict: false,
    });
    if (rErr) throw new Error(`rpc ${idNum}: ${rErr.message}`);

    await intakeSb.from("medical_case_state").upsert({
      youth_id: y.id, treatment_status: "new", freshness_status: "not_verified", share_status: "granted",
    });
    return { youthId: y.id, contentHash, rpc };
  };

  const yA = await insertYouthWithReport("399991001", "חניךא", "סניף בדיקה א");
  const yB = await insertYouthWithReport("399991002", "חניךב", "סניף בדיקה ב");
  pass("Direct DB intake write with real JWT", `youthA=${yA.youthId}, youthB=${yB.youthId}`);

  // 3. Direct DB RLS checks with real JWTs
  const { data: noGrantReports } = await clients.noGrant.from("medical_parent_reports").select("id").in("youth_id", [yA.youthId, yB.youthId]);
  if ((noGrantReports || []).length === 0) pass("RLS direct DB: noGrant sees 0 reports");
  else fail("RLS direct DB: noGrant saw reports", String(noGrantReports.length));

  const { data: cardReports } = await clients.cardOnly.from("medical_parent_reports").select("id").in("youth_id", [yA.youthId, yB.youthId]);
  if ((cardReports || []).length === 0) pass("RLS direct DB: cardOnly sees 0 parent reports");
  else fail("RLS direct DB: cardOnly saw parent reports", String(cardReports.length));

  const { data: branchAReports } = await clients.branchA.from("medical_parent_reports").select("youth_id").in("youth_id", [yA.youthId, yB.youthId]);
  const branchASeenIds = (branchAReports || []).map((r) => r.youth_id);
  if (branchASeenIds.includes(yA.youthId) && !branchASeenIds.includes(yB.youthId)) {
    pass("RLS direct DB: branchA sees only Branch A (not Branch B)");
  } else {
    fail("RLS direct DB: branchA scope mismatch", JSON.stringify(branchASeenIds));
  }

  // 4. App API checks (against running Next.js dev server on localhost:3000)
  const accessIntake = await apiFetch("/api/medical/access", sessions.intake);
  if (accessIntake.status === 200 && accessIntake.json?.ok === true && accessIntake.json?.persistence === "database" && accessIntake.json?.demoMode === false) {
    pass("API /api/medical/access (intake)", "persistence=database, demoMode=false");
  } else {
    fail("API /api/medical/access (intake)", `status=${accessIntake.status} body=${JSON.stringify(accessIntake.json)}`);
  }

  const casesNoGrant = await apiFetch("/api/medical/cases", sessions.noGrant);
  if (casesNoGrant.status === 403) pass("API /api/medical/cases (noGrant) -> 403");
  else fail("API /api/medical/cases (noGrant)", `expected 403, got ${casesNoGrant.status}`);

  const casesBranchA = await apiFetch("/api/medical/cases", sessions.branchA);
  const branchACaseIds = (casesBranchA.json?.cases || []).map((c) => c.youth_id);
  if (casesBranchA.status === 200 && casesBranchA.json?.demo === false && branchACaseIds.includes(yA.youthId) && !branchACaseIds.includes(yB.youthId)) {
    pass("API /api/medical/cases (branchA) -> only Branch A, demo=false");
  } else {
    fail("API /api/medical/cases (branchA)", `status=${casesBranchA.status} ids=${JSON.stringify(branchACaseIds)}`);
  }

  const youthCard = await apiFetch(`/api/medical/youth/${yA.youthId}`, sessions.cardOnly);
  if (youthCard.status === 200 && youthCard.json?.view === "staff_card" && !youthCard.json?.file) {
    pass("API /api/medical/youth/[id] (cardOnly) -> staff_card only (no full file/reports)");
  } else if (youthCard.status === 404 || youthCard.status === 403) {
    // Also acceptable if RLS blocks youth_participants select for cardOnly
    pass("API /api/medical/youth/[id] (cardOnly) -> blocked from full youth row", `status=${youthCard.status}`);
  } else {
    fail("API /api/medical/youth/[id] (cardOnly)", `status=${youthCard.status} body=${JSON.stringify(youthCard.json)}`);
  }

  // 5. App Import Commit + Re-import duplicate check (must return duplicate cleanly, NOT 500/23505)
  const commitHash = crypto.createHash("sha256").update(`${runTag}|reimport-test`).digest("hex");
  const commitBody = {
    confirm: true,
    department: "בת מלך",
    period_label: "תשפ\"ו",
    file_name: `synthetic-reimport-${runTag}.xlsx`,
    preview_counts: { total: 1, duplicate: 0 },
    items: [
      {
        status: "ok",
        dedupe: { action: "insert_new" },
        identity_match: { status: "new" },
        file: {
          youth_id: "tmp-1",
          first_name: "ייבוא",
          last_name: "בדיקה",
          identity_number: "399991003",
          gender: null,
          affiliations: [{ id: "a1", department: "בת מלך", branch_raw: "סניף בדיקה א", branch_key: "סניף בדיקה א", grade: "ו", period_label: "תשפ\"ו", is_active: true }],
          reports: [{ id: "r1", parent_filled_at: "2026-01-15T00:00:00Z", filler_name: "הורה", filler_phone: "0500000002", consent_raw: "כן", raw_answers: { q: runTag }, source_label: "synthetic_reimport", identity_time_content_conflict: false }],
          conditions: [],
          contacts: [],
          flags: [],
          treatment_status: "new",
          freshness_status: "not_verified",
          share_status: "granted",
          open_tasks: 0,
          has_approved_summary: false,
          tasks: [],
          call_notes: [],
          documents: [],
        },
        caseItem: {
          youth_id: "tmp-1", first_name: "ייבוא", last_name: "בדיקה", identity_number: "399991003",
          department: "בת מלך", branch_raw: "סניף בדיקה א", grade: "ו", conditions_summary: "",
          last_report_at: "2026-01-15T00:00:00Z", treatment_status: "new", freshness_status: "not_verified",
          assignee_label: null, open_tasks: 0, flags: [],
        },
        report: {
          id: "r1", youth_id: "tmp-1", parent_filled_at: "2026-01-15T00:00:00Z",
          source_label: "synthetic_reimport", content_hash: commitHash, identity_number: "399991003",
        },
      },
    ],
  };

  const firstCommit = await apiFetch("/api/medical/import/commit", sessions.intake, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(commitBody),
  });
  if (firstCommit.json?.batch?.id) createdBatchIds.push(firstCommit.json.batch.id);
  for (const l of firstCommit.json?.links || []) createdYouthIds.push(l.youth_id);

  if (firstCommit.status === 200 && firstCommit.json?.persistence === "database" && firstCommit.json?.stats?.reports_ingested === 1) {
    pass("API import commit #1", "reports_ingested=1, persistence=database");
  } else {
    fail("API import commit #1", `status=${firstCommit.status} body=${JSON.stringify(firstCommit.json)}`);
  }

  const secondCommit = await apiFetch("/api/medical/import/commit", sessions.intake, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(commitBody),
  });
  if (secondCommit.json?.batch?.id) createdBatchIds.push(secondCommit.json.batch.id);

  if (
    secondCommit.status === 200 &&
    secondCommit.json?.stats?.reports_ingested === 0 &&
    secondCommit.json?.stats?.duplicates_skipped >= 1 &&
    String(secondCommit.json?.summary_he || "").includes("כפילויות")
  ) {
    pass("API import commit #2 (re-import)", `duplicates_skipped=${secondCommit.json.stats.duplicates_skipped}, no 500/23505`);
  } else {
    fail("API import commit #2 (re-import)", `status=${secondCommit.status} body=${JSON.stringify(secondCommit.json)}`);
  }

  // 6. Trips route health (/dashboard with authenticated synthetic user)
  const dashRes = await apiFetch("/dashboard", sessions.noGrant);
  if (dashRes.status === 200) pass("Trips route /dashboard -> 200 OK");
  else fail("Trips route /dashboard", `status=${dashRes.status} location=${dashRes.location}`);

  const medNoGrant = await apiFetch("/medical", sessions.noGrant);
  if (medNoGrant.status === 307 && String(medNoGrant.location || "").includes("/dashboard")) {
    pass("Proxy /medical (noGrant) -> 307 redirect to /dashboard");
  } else {
    fail("Proxy /medical (noGrant)", `status=${medNoGrant.status} location=${medNoGrant.location}`);
  }
} finally {
  // Cleanup ONLY synthetic youth, batches, and synthetic Auth users
  const uniqueYouth = Array.from(new Set(createdYouthIds));
  if (uniqueYouth.length > 0) {
    await admin.from("youth_participants").delete().in("id", uniqueYouth);
  }
  const uniqueBatches = Array.from(new Set(createdBatchIds));
  if (uniqueBatches.length > 0) {
    await admin.from("medical_import_batches").delete().in("id", uniqueBatches);
  }
  for (const uid of createdUserIds) {
    await admin.auth.admin.deleteUser(uid);
  }
  console.log(`Cleanup done: ${uniqueYouth.length} synthetic youth, ${uniqueBatches.length} synthetic batches, ${createdUserIds.length} synthetic users.`);
}

const failed = results.filter((r) => !r.ok);
if (failed.length > 0) {
  process.exit(1);
}
