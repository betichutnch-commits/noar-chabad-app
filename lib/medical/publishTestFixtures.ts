import type { MedicalCondition, MedicalYouthFile } from "@/lib/medical/types";

const SYNTH_VERIFIER = "00000000-0000-4000-8000-000000000099";

/** Fully completed allergy condition that satisfies organizational publish gates. */
export function completeAllergyCondition(
  overrides: Partial<MedicalCondition> = {},
): MedicalCondition {
  return {
    id: "cond-allergy-full",
    condition_kind: "allergy",
    description_raw: "אלרגיה לשומשום",
    triggers_raw: "שומשום",
    life_threatening: "yes",
    risk_determination_source: "שיחת אם · שאלון הורה 2026-01-10",
    risk_source_kind: "parent_report",
    risk_source_at: "2026-01-10",
    exposure_modes: "אכילה ומגע",
    past_events_background: "לא היו אירועים בעבר",
    prevention_and_equipment: "להימנע מחשיפה לשומשום בפעילות",
    event_recognition_signs: "פריחה או קושי בנשימה לפי דיווח הורה",
    symptom_instructions: "להודיע להורים ולהזעיק עזרה לפי ההנחיה שנמסרה",
    symptom_instructions_origin: "שיחת אם · מכתב אלרגולוג מ־2025-11",
    action_instructions_source_kind: "parent_said",
    action_instructions_source_at: "2026-01-10",
    equipment_needed: "no",
    brings_own_equipment: "not_applicable",
    school_aide: "no",
    recognizes_symptoms: "yes",
    provenance: "parent_said",
    activity_support_needed: "no",
    ...overrides,
  };
}

export function completeOtherCondition(
  overrides: Partial<MedicalCondition> = {},
): MedicalCondition {
  return {
    id: "cond-other-full",
    condition_kind: "other_sensitivity",
    description_raw: "רגישות לחלב",
    triggers_raw: "מוצרי חלב",
    life_threatening: "no",
    risk_determination_source: "דיווח הורה בשיחה 2026-01-08",
    risk_source_kind: "parent_report",
    risk_source_at: "2026-01-08",
    past_events_background: "כאבי בטן אחרי מוצרי חלב",
    prevention_and_equipment: "להימנע מהגשת מוצרי חלב בפעילות",
    event_recognition_signs: "כאבי בטן לפי דיווח הורה",
    symptom_instructions: "להפסיק חשיפה וליצור קשר עם ההורים",
    symptom_instructions_origin: "שיחת הורה מ־2026-01-08",
    action_instructions_source_kind: "parent_said",
    action_instructions_source_at: "2026-01-08",
    equipment_needed: "no",
    brings_own_equipment: "not_applicable",
    school_aide: "no",
    recognizes_symptoms: "yes",
    provenance: "parent_said",
    activity_support_needed: "no",
    ...overrides,
  };
}

export function publishReadyFile(
  overrides: Partial<MedicalYouthFile> = {},
): MedicalYouthFile {
  return {
    youth_id: "y-publish-ready",
    first_name: "תמר",
    last_name: "בדיקה",
    identity_number: "900000099",
    identity_match_status: "ok",
    gender: "female",
    affiliations: [
      {
        id: "aff-1",
        department: "בת מלך",
        branch_raw: "לוד",
        branch_key: "לוד",
        grade: "ו׳",
        period_label: "תשפ״ו",
        is_active: true,
      },
    ],
    reports: [
      {
        id: "rep-1",
        parent_filled_at: "2026-01-10T00:00:00.000Z",
        filler_name: "הורה",
        filler_phone: "0501112233",
        consent_raw: "מאשרת שיתוף",
        raw_answers: {},
        source_label: "demo-import",
      },
    ],
    conditions: [completeAllergyCondition()],
    contacts: [
      {
        id: "ct-1",
        name: "הורה בדיקה",
        relation: "אם",
        phone: "0501112233",
        needs_review: false,
        verified_with_parent: true,
        verified_at: "2026-01-11T00:00:00.000Z",
        verified_by: SYNTH_VERIFIER,
        verification_basis: "שיחה מתועדת",
      },
    ],
    flags: [],
    treatment_status: "ready_to_approve",
    freshness_status: "verified_with_parent",
    freshness_verified_at: "2026-01-11",
    freshness_verified_by: SYNTH_VERIFIER,
    freshness_verification_basis: "שיחה מתועדת",
    share_status: "granted",
    share_verified_at: "2026-01-11T00:00:00.000Z",
    share_verified_by: SYNTH_VERIFIER,
    share_verification_basis: "שאלון הורה לאחר בדיקה",
    open_tasks: 0,
    ...overrides,
  };
}
