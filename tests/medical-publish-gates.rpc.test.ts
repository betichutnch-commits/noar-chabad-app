/**
 * Direct RPC / JWT publish-gate checks against the configured Supabase project.
 *
 * Synthetic-only: identity SYNTH-MGATE-* / source_label=synth-publish-gates.
 * No DB reset. Cleanup deletes only created synthetic youth (+ optional synth approver).
 *
 * Enable:
 *   MEDICAL_RUN_PUBLISH_GATES_RPC=1
 *   MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1   (when using agreed existing project)
 *   NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY
 * Optional: MEDICAL_TEST_APPROVE_USER_JWT — otherwise a temporary approve user is minted.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computePublishBlockers } from "@/lib/medical/staffCard";
import {
  completeAllergyCondition,
  publishReadyFile,
} from "@/lib/medical/publishTestFixtures";

const MARK = "SYNTH-MGATE";
const SOURCE = "synth-publish-gates";
const SYNTH_APPROVER_EMAIL = `synth-mgate-approver-${Date.now()}@example.invalid`;

const url =
  process.env.MEDICAL_TEST_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const serviceKey =
  process.env.MEDICAL_TEST_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const anonKey =
  process.env.MEDICAL_TEST_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const enabled =
  process.env.MEDICAL_RUN_PUBLISH_GATES_RPC === "1" &&
  Boolean(url) &&
  Boolean(serviceKey) &&
  Boolean(anonKey);

function assertAllowedTarget() {
  if (url.includes("ehndiifaaobawrnlcqld") && process.env.MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC !== "1") {
    throw new Error(
      "קיים URL של פרויקט הארגון — הגדירו MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 לכתיבת סינתטי בלבד",
    );
  }
}

function admin(): SupabaseClient {
  assertAllowedTarget();
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function clientWithJwt(jwt: string): SupabaseClient {
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const createdYouthIds: string[] = [];
let approveJwt = process.env.MEDICAL_TEST_APPROVE_USER_JWT || "";
let mintedApproverUserId: string | null = null;
let mintedGrantId: string | null = null;
let verifierUserId: string | null = null;

async function insertSynthYouth(supabase: SupabaseClient, suffix: string) {
  const identity = `${MARK}-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { data: youth, error } = await supabase
    .from("youth_participants")
    .insert({
      identity_number: identity,
      first_name: "סינתטי",
      last_name: "שעריפרסום",
      identity_match_status: "ok",
    })
    .select("id")
    .single();
  if (error) throw new Error(`insert youth: ${error.message}`);
  createdYouthIds.push(youth.id);

  const { error: affErr } = await supabase.from("youth_affiliations").insert({
    youth_id: youth.id,
    department: "בת מלך",
    branch_raw: "לוד",
    branch_key: "לוד",
    grade: "ו׳",
    is_active: true,
  });
  if (affErr) throw new Error(`insert aff: ${affErr.message}`);
  return youth.id as string;
}

async function seedIncompleteAllergy(supabase: SupabaseClient, youthId: string) {
  await supabase.from("medical_case_state").upsert({
    youth_id: youthId,
    treatment_status: "in_review",
    share_status: "unclear",
    freshness_status: "not_verified",
  });
  await supabase.from("medical_conditions").insert({
    youth_id: youthId,
    condition_kind: "allergy",
    description_raw: "אלרגיה סינתטית חסרה",
    triggers_raw: "שומשום",
    life_threatening: "not_provided",
    equipment_needed: "not_provided",
    brings_own_equipment: "not_provided",
    provenance: "parent_said",
  });
  await supabase.from("medical_parent_reports").insert({
    youth_id: youthId,
    source_label: SOURCE,
    parent_filled_at: new Date().toISOString(),
    filler_name: "סינתטי",
    raw_answers: { synth: true, mark: MARK },
  });
}

async function seedCompletePublishable(supabase: SupabaseClient, youthId: string, verifier: string) {
  const now = new Date().toISOString();
  const day = now.slice(0, 10);

  await supabase.from("medical_case_state").upsert({
    youth_id: youthId,
    treatment_status: "ready_to_approve",
    share_status: "granted",
    share_verified_at: now,
    share_verified_by: verifier,
    share_verification_basis: "synth share verification",
    freshness_status: "verified_with_parent",
    freshness_verified_at: day,
    freshness_verified_by: verifier,
    freshness_verification_basis: "synth freshness verification",
  });

  await supabase.from("medical_contacts").insert({
    youth_id: youthId,
    name: "הורה סינתטי",
    relation: "אם",
    phone: "0501112233",
    needs_review: false,
    verified_with_parent: true,
    verified_at: now,
    verified_by: verifier,
    verification_basis: "synth contact verification",
  });

  await supabase.from("medical_conditions").insert({
    youth_id: youthId,
    condition_kind: "allergy",
    description_raw: "אלרגיה לשומשום (סינתטי)",
    triggers_raw: "שומשום",
    life_threatening: "yes",
    risk_determination_source: "שיחת אם · שאלון סינתטי 2026-01-10",
    risk_source_kind: "parent_report",
    risk_source_at: "2026-01-10",
    exposure_modes: "אכילה ומגע",
    past_events_background: "לא היו אירועים בעבר",
    prevention_and_equipment: "להימנע מחשיפה לשומשום בפעילות",
    prevention_status: "required",
    event_recognition_signs: "פריחה או קושי בנשימה לפי דיווח הורה",
    event_recognition_status: "required",
    symptom_instructions: "להודיע להורים ולהזעיק עזרה לפי ההנחיה שנמסרה",
    symptom_instructions_origin: "שיחת אם · מכתב אלרגולוג מ־2025-11",
    action_instructions_source_kind: "parent_said",
    action_instructions_source_at: "2026-01-10",
    action_instructions_status: "required",
    equipment_needed: "no",
    brings_own_equipment: "not_applicable",
    school_aide: "no",
    recognizes_symptoms: "yes",
    activity_support_needed: "no",
    provenance: "parent_said",
  });

  await supabase.from("medical_parent_reports").insert({
    youth_id: youthId,
    source_label: SOURCE,
    parent_filled_at: now,
    filler_name: "סינתטי",
    raw_answers: { synth: true, complete: true, mark: MARK },
  });
}

function blockerCodes(row: { publish_blockers?: Array<{ code: string }> | null } | null): string[] {
  return (row?.publish_blockers || []).map((b) => b.code);
}

async function previewAs(jwt: string, youthId: string) {
  const client = clientWithJwt(jwt);
  const { data, error } = await client.rpc("medical_get_approval_preview", {
    p_youth_id: youthId,
  });
  return { data, error, row: (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null };
}

async function resolveApproveJwt(supabase: SupabaseClient): Promise<string> {
  if (approveJwt) return approveJwt;

  // Prefer an existing approve grant user
  const { data: grantRows } = await supabase
    .from("medical_user_grants")
    .select("id, user_id")
    .eq("capability", "approve")
    .limit(5);

  let email: string | null = null;
  let userId: string | null = null;

  for (const g of grantRows || []) {
    const { data: u } = await supabase.auth.admin.getUserById(g.user_id);
    if (u.user?.email) {
      email = u.user.email;
      userId = g.user_id;
      break;
    }
  }

  if (!email) {
    const password = `SynthMg!${Math.random().toString(36).slice(2)}A1`;
    const { data: created, error: cErr } = await supabase.auth.admin.createUser({
      email: SYNTH_APPROVER_EMAIL,
      password,
      email_confirm: true,
    });
    if (cErr || !created.user) throw new Error(`create synth approver: ${cErr?.message}`);
    mintedApproverUserId = created.user.id;
    userId = created.user.id;
    email = SYNTH_APPROVER_EMAIL;

    const { data: grant, error: gErr } = await supabase
      .from("medical_user_grants")
      .insert({
        user_id: created.user.id,
        capability: "approve",
        scope_type: "all",
        department: null,
        branch_raw: null,
        branch_key: null,
      })
      .select("id")
      .single();
    if (gErr) throw new Error(`insert synth approve grant: ${gErr.message}`);
    mintedGrantId = grant.id;

    // Also intake so preview policies that require case access still pass where needed
    await supabase.from("medical_user_grants").insert({
      user_id: created.user.id,
      capability: "view_full_case",
      scope_type: "all",
    });
  }

  verifierUserId = userId;

  const { data: link, error: lErr } = await supabase.auth.admin.generateLink({
    type: "magiclink",
    email: email!,
  });
  if (lErr || !link?.properties?.hashed_token) {
    throw new Error(`generateLink: ${lErr?.message || "missing hashed_token"}`);
  }

  const anon = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: verified, error: vErr } = await anon.auth.verifyOtp({
    type: "email",
    token_hash: link.properties.hashed_token,
  });
  if (vErr || !verified.session?.access_token) {
    throw new Error(`verifyOtp JWT: ${vErr?.message || "no session"}`);
  }
  approveJwt = verified.session.access_token;
  return approveJwt;
}

beforeAll(async () => {
  if (!enabled) return;
  const supabase = admin();
  approveJwt = await resolveApproveJwt(supabase);
  if (!verifierUserId) {
    const { data } = await supabase.auth.getUser(approveJwt);
    verifierUserId = data.user?.id || null;
  }
  if (!verifierUserId) {
    // decode not available; list users fallback
    const { data: users } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1 });
    verifierUserId = users.users[0]?.id || mintedApproverUserId;
  }
  if (!verifierUserId) throw new Error("לא נמצא verifier user id");
}, 60_000);

afterAll(async () => {
  if (!enabled) return;
  const supabase = admin();
  for (const id of createdYouthIds) {
    await supabase.from("medical_staff_cards").delete().eq("youth_id", id);
    await supabase.from("medical_approved_versions").delete().eq("youth_id", id);
    await supabase.from("medical_conditions").delete().eq("youth_id", id);
    await supabase.from("medical_contacts").delete().eq("youth_id", id);
    await supabase.from("medical_flags").delete().eq("youth_id", id);
    await supabase.from("medical_call_notes").delete().eq("youth_id", id);
    await supabase.from("medical_tasks").delete().eq("youth_id", id);
    await supabase.from("medical_case_state").delete().eq("youth_id", id);
    await supabase.from("medical_parent_reports").delete().eq("youth_id", id);
    await supabase.from("youth_affiliations").delete().eq("youth_id", id);
    await supabase.from("youth_participants").delete().eq("id", id);
  }
  if (mintedApproverUserId) {
    await supabase.from("medical_user_grants").delete().eq("user_id", mintedApproverUserId);
    await supabase.auth.admin.deleteUser(mintedApproverUserId);
  } else if (mintedGrantId) {
    await supabase.from("medical_user_grants").delete().eq("id", mintedGrantId);
  }
}, 60_000);

describe.skipIf(!enabled)("medical publish gates RPC (JWT + synthetic)", () => {
  it("UI mirror: fixture blockers align with expected codes", () => {
    expect(computePublishBlockers(publishReadyFile())).toEqual([]);
    const codes = computePublishBlockers(
      publishReadyFile({
        conditions: [completeAllergyCondition({ exposure_modes: null })],
      }),
    ).map((b) => b.code);
    expect(codes).toContain("missing_exposure_modes");
  });

  it("JWT preview: new document gates block incomplete allergy with full UI↔RPC code parity", async () => {
    const supabase = admin();
    const youthId = await insertSynthYouth(supabase, "block");
    await seedIncompleteAllergy(supabase, youthId);

    const { error, row } = await previewAs(approveJwt, youthId);
    expect(error).toBeNull();
    const rpcCodes = blockerCodes(row as { publish_blockers?: Array<{ code: string }> }).sort();

    const expectedDocCodes = [
      "share_status_not_granted",
      "freshness_not_verified",
      "no_verified_contact",
      "risk_severity_unclear",
      "missing_exposure_modes",
      "prevention_missing",
      "event_recognition_missing",
      "action_instructions_missing",
      "equipment_needed_unclear",
    ];
    for (const code of expectedDocCodes) {
      expect(rpcCodes).toContain(code);
    }

    // Full parity vs TS mirror for the same logical gappy state
    const uiCodes = computePublishBlockers(
      publishReadyFile({
        share_status: "unclear",
        share_verified_by: null,
        share_verified_at: null,
        share_verification_basis: null,
        freshness_status: "not_verified",
        freshness_verified_by: null,
        freshness_verified_at: null,
        freshness_verification_basis: null,
        contacts: [],
        conditions: [
          completeAllergyCondition({
            description_raw: "אלרגיה סינתטית חסרה",
            triggers_raw: "שומשום",
            life_threatening: "not_provided",
            risk_determination_source: null,
            risk_source_kind: null,
            risk_source_at: null,
            exposure_modes: null,
            prevention_and_equipment: null,
            event_recognition_signs: null,
            symptom_instructions: null,
            symptom_instructions_origin: null,
            action_instructions_source_kind: null,
            action_instructions_source_at: null,
            equipment_needed: "not_provided",
            activity_support_needed: "not_provided",
            school_aide: "not_provided",
          }),
        ],
      }),
    )
      .map((b) => b.code)
      .sort();

    expect(rpcCodes).toEqual(uiCodes);
  });

  it("JWT: equipment yes missing details + activity decision codes match UI", async () => {
    const supabase = admin();
    const youthId = await insertSynthYouth(supabase, "equip");
    await seedCompletePublishable(supabase, youthId, verifierUserId!);
    await supabase
      .from("medical_conditions")
      .update({
        equipment_needed: "yes",
        brings_own_equipment: "not_provided",
        equipment_description: null,
        equipment_availability_checker: null,
        equipment_location: "מיקום אירוע לא אמור להספיק",
        school_aide: "yes",
        activity_support_needed: "not_provided",
      })
      .eq("youth_id", youthId);

    const { error, row } = await previewAs(approveJwt, youthId);
    expect(error).toBeNull();
    const rpcCodes = blockerCodes(row as { publish_blockers?: Array<{ code: string }> }).sort();
    expect(rpcCodes).toContain("equipment_details_missing");
    expect(rpcCodes).toContain("activity_support_decision_required");

    const uiCodes = computePublishBlockers(
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            equipment_needed: "yes",
            brings_own_equipment: "not_provided",
            equipment_description: null,
            equipment_availability_checker: null,
            equipment_location: "מיקום אירוע לא אמור להספיק",
            school_aide: "yes",
            activity_support_needed: "not_provided",
          }),
        ],
      }),
    )
      .map((b) => b.code)
      .sort();
    expect(rpcCodes).toEqual(uiCodes);
  });

  it("JWT: allergy N/A for risk is blocked (no waiver path)", async () => {
    const supabase = admin();
    const youthId = await insertSynthYouth(supabase, "na");
    await seedCompletePublishable(supabase, youthId, verifierUserId!);
    await supabase
      .from("medical_conditions")
      .update({
        life_threatening: "not_applicable",
        risk_determination_source: null,
        risk_source_kind: null,
        risk_source_at: null,
        na_reasons: { risk_severity: "ניסיון פטור" },
      })
      .eq("youth_id", youthId);

    const { error, row } = await previewAs(approveJwt, youthId);
    expect(error).toBeNull();
    expect(blockerCodes(row as { publish_blockers?: Array<{ code: string }> })).toContain(
      "risk_severity_na_not_allowed",
    );
  });

  it("JWT: publish succeeds after completion; equipment location does not block", async () => {
    const supabase = admin();
    const youthId = await insertSynthYouth(supabase, "ok");
    await seedCompletePublishable(supabase, youthId, verifierUserId!);
    // Optional location note must not block
    await supabase
      .from("medical_conditions")
      .update({ equipment_location: "הערה אופציונלית ליום פעילות" })
      .eq("youth_id", youthId);

    const preview = await previewAs(approveJwt, youthId);
    expect(preview.error).toBeNull();
    expect(blockerCodes(preview.row as { publish_blockers?: Array<{ code: string }> })).toEqual([]);

    const client = clientWithJwt(approveJwt);
    const { data, error } = await client.rpc("medical_approve_and_publish", {
      p_youth_id: youthId,
      p_expected_draft_revision: Number(preview.row?.draft_revision),
      p_expected_draft_hash: String(preview.row?.draft_hash),
    });
    expect(error).toBeNull();
    const row = Array.isArray(data) ? data[0] : data;
    expect(row?.version_id).toBeTruthy();

    const { data: card } = await supabase
      .from("medical_staff_cards")
      .select("approved_version_id, published")
      .eq("youth_id", youthId)
      .maybeSingle();
    expect(card?.published).toBe(true);
    expect(card?.approved_version_id).toBe(row.version_id);
  });

  it("draft change after preview → stale_draft; published snapshot unchanged", async () => {
    const supabase = admin();
    const youthId = await insertSynthYouth(supabase, "stale");
    await seedCompletePublishable(supabase, youthId, verifierUserId!);

    const preview1 = await previewAs(approveJwt, youthId);
    expect(preview1.error).toBeNull();
    expect(blockerCodes(preview1.row as { publish_blockers?: Array<{ code: string }> })).toEqual([]);

    const client = clientWithJwt(approveJwt);
    const pub = await client.rpc("medical_approve_and_publish", {
      p_youth_id: youthId,
      p_expected_draft_revision: Number(preview1.row?.draft_revision),
      p_expected_draft_hash: String(preview1.row?.draft_hash),
    });
    expect(pub.error).toBeNull();
    const published = Array.isArray(pub.data) ? pub.data[0] : pub.data;
    const versionId = published.version_id as string;

    const { data: verBefore } = await supabase
      .from("medical_approved_versions")
      .select("snapshot")
      .eq("id", versionId)
      .single();
    const snapBefore = JSON.stringify(verBefore?.snapshot);

    // Mutate draft after publish
    await supabase
      .from("medical_conditions")
      .update({ prevention_and_equipment: "עודכן אחרי פרסום — סינתטי" })
      .eq("youth_id", youthId);

    const preview2 = await previewAs(approveJwt, youthId);
    expect(Number(preview2.row?.draft_revision)).toBeGreaterThan(Number(preview1.row?.draft_revision));

    const stale = await client.rpc("medical_approve_and_publish", {
      p_youth_id: youthId,
      p_expected_draft_revision: Number(preview1.row?.draft_revision),
      p_expected_draft_hash: String(preview1.row?.draft_hash),
    });
    expect(stale.error).toBeTruthy();
    expect(String(stale.error?.message || "").toLowerCase()).toMatch(/stale/);

    const { data: verAfter } = await supabase
      .from("medical_approved_versions")
      .select("snapshot")
      .eq("id", versionId)
      .single();
    expect(JSON.stringify(verAfter?.snapshot)).toBe(snapBefore);
  });
});

describe("medical publish gates RPC gate (offline)", () => {
  it("skips live suite unless MEDICAL_RUN_PUBLISH_GATES_RPC=1", () => {
    expect(enabled || process.env.MEDICAL_RUN_PUBLISH_GATES_RPC !== "1").toBe(true);
  });
});
