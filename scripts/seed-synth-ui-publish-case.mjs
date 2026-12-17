/**
 * Seeds one synthetic UI test case (allergy + required-field gaps).
 * Leaves the row in DB for manual UI testing. No real PHI. No AI.
 *
 * Usage (from repo root, with .env.local loaded by the caller):
 *   node scripts/seed-synth-ui-publish-case.mjs
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.MEDICAL_TEST_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.MEDICAL_TEST_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
if (url.includes("ehndiifaaobawrnlcqld") && process.env.MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC !== "1") {
  console.error("Set MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 for existing project");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const MARK = "SYNTH-UI-GATES";
const identity = `${MARK}-${Date.now()}`;

const { data: youth, error: yErr } = await supabase
  .from("youth_participants")
  .insert({
    identity_number: identity,
    first_name: "סינתטי",
    last_name: "בדיקתUI",
    identity_match_status: "ok",
  })
  .select("id")
  .single();
if (yErr) {
  console.error(yErr.message);
  process.exit(1);
}

await supabase.from("youth_affiliations").insert({
  youth_id: youth.id,
  department: "בת מלך",
  branch_raw: "לוד",
  branch_key: "לוד",
  grade: "ו׳",
  is_active: true,
});

await supabase.from("medical_case_state").upsert({
  youth_id: youth.id,
  treatment_status: "waiting_completion",
  share_status: "unclear",
  freshness_status: "not_verified",
});

await supabase.from("medical_parent_reports").insert({
  youth_id: youth.id,
  source_label: "synth-ui-publish-gates",
  parent_filled_at: new Date().toISOString(),
  filler_name: "הורה סינתטי",
  consent_raw: "לבדיקה בלבד",
  raw_answers: { synth: true, mark: MARK, purpose: "ui-publish-gates" },
});

const { data: cond, error: cErr } = await supabase
  .from("medical_conditions")
  .insert({
    youth_id: youth.id,
    condition_kind: "allergy",
    description_raw: "אלרגיה לשומשום (סינתטי לבדיקת UI)",
    triggers_raw: "שומשום",
    life_threatening: "not_provided",
    risk_determination_source: null,
    risk_source_kind: null,
    risk_source_at: null,
    exposure_modes: null,
    past_events_background: "לא היו אירועים בעבר",
    prevention_and_equipment: null,
    prevention_status: "required",
    event_recognition_signs: null,
    event_recognition_status: "required",
    symptom_instructions: null,
    symptom_instructions_origin: null,
    action_instructions_source_kind: null,
    action_instructions_source_at: null,
    action_instructions_status: "required",
    equipment_needed: "not_provided",
    brings_own_equipment: "not_provided",
    school_aide: "yes",
    recognizes_symptoms: "not_provided",
    activity_support_needed: "not_provided",
    activity_support_notes: null,
    notes_raw: "הערה סינתטית לבדיקה — לשייך או להשאיר צהוב",
    provenance: "parent_said",
  })
  .select("id")
  .single();
if (cErr) {
  console.error(cErr.message);
  process.exit(1);
}

const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const path = `/medical/youth/${youth.id}`;
console.log(
  JSON.stringify(
    {
      ok: true,
      youth_id: youth.id,
      condition_id: cond.id,
      identity_number: identity,
      mark: MARK,
      path,
      url: `${appUrl}${path}`,
      gaps: [
        "share_status_not_granted",
        "freshness_not_verified",
        "no_verified_contact",
        "risk_severity_unclear",
        "missing_exposure_modes",
        "prevention_missing",
        "event_recognition_missing",
        "action_instructions_missing",
        "equipment_needed_unclear",
        "activity_support_decision_required",
        "unassigned_notes (צהוב)",
      ],
    },
    null,
    2,
  ),
);
