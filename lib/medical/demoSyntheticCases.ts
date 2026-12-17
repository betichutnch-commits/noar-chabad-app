import {
  buildConditionsFromMapped,
  buildContactsFromMapped,
  interpretConsentShareStatus,
  isCallRequested,
  missingInfoFlags,
} from "@/lib/medical/import/normalizeAnswers";
import type { MedicalImportFieldKey } from "@/lib/medical/import/fields";
import { normalizeBranchKey } from "@/lib/medical/normalize";
import type { MedicalCaseListItem, MedicalFlag, MedicalYouthFile } from "@/lib/medical/types";

function mapped(
  entries: Partial<Record<MedicalImportFieldKey, string>>,
): Partial<Record<MedicalImportFieldKey, string>> {
  return entries;
}

function flagsFromMapped(
  m: Partial<Record<MedicalImportFieldKey, string>>,
  extras: MedicalFlag[] = [],
): MedicalFlag[] {
  const flags: MedicalFlag[] = [...extras];
  for (const explanation of missingInfoFlags(m)) {
    flags.push({
      id: `flag-miss-${flags.length + 1}`,
      code: "missing_info",
      explanation,
      status: "open",
    });
  }
  if (isCallRequested(m)) {
    flags.push({
      id: "flag-call",
      code: "call_requested",
      explanation: "ההורה ביקש שיחה עם מדריכה/מרכזת",
      status: "open",
    });
  }
  return flags;
}

function caseItem(
  file: MedicalYouthFile,
  summary: string,
  openTasks: number,
): MedicalCaseListItem {
  const active = file.affiliations.find((a) => a.is_active) || file.affiliations[0];
  return {
    youth_id: file.youth_id,
    first_name: file.first_name,
    last_name: file.last_name,
    identity_number: file.identity_number,
    department: active?.department || "",
    branch_raw: active?.branch_raw || "",
    grade: active?.grade || null,
    conditions_summary: summary,
    last_report_at: file.reports[0]?.parent_filled_at || null,
    treatment_status: file.treatment_status,
    freshness_status: file.freshness_status,
    assignee_label: "צוות דמה",
    open_tasks: openTasks,
    flags: file.flags.filter((f) => f.status === "open").map((f) => f.explanation),
  };
}

/** 1) Full questionnaire — sections filled from parent answers; still needs publish completions. */
function buildFullCase(): MedicalYouthFile {
  const m = mapped({
    identity_number: "900000001",
    first_name: "שירה",
    last_name: "אלון (סינתטי־מלא)",
    branch_raw: "כפר חב״ד",
    grade: "ז׳",
    consent_raw: "מאשר/ת ליידע את המרכזת והמדריכה",
    has_allergy_yes_no: "כן",
    allergy_details_prompt: "כן",
    allergy_triggers: "בוטנים",
    allergy_life_threatening: "כן",
    allergy_exposure_mode: "אכילה ומגע",
    allergy_past_reactions: "פריחה והתנפחות",
    allergy_school_aide: "לא",
    allergy_allowed_bring_to_branch: "לא",
    allergy_equipment_needed: "כן — אפיפן 0.3",
    allergy_brings_equipment: "",
    allergy_recognizes_symptoms: "כן",
    other_sensitivity_prompt: "לא",
    emergency_phones_raw: "050-1112233, 052-4445566",
    call_requested: "כן",
    notes_raw: "חשוב לוודא שהאפיפן בתיק לפני יציאה",
    filler_name: "הורה לדוגמה מלא",
    filler_phone: "0500000001",
  });
  const conditions = buildConditionsFromMapped(m);
  const contacts = buildContactsFromMapped(m);
  return {
    youth_id: "demo-youth-1",
    first_name: "שירה",
    last_name: "אלון (סינתטי־מלא)",
    identity_number: "900000001",
    gender: "female",
    draft_revision: 1,
    affiliations: [
      {
        id: "aff-full",
        department: "בת מלך",
        branch_raw: "כפר חב״ד",
        branch_key: normalizeBranchKey("כפר חב״ד"),
        grade: "ז׳",
        period_label: "תשפ״ו",
        is_active: true,
      },
    ],
    reports: [
      {
        id: "rep-full",
        parent_filled_at: "2024-09-12T10:00:00.000Z",
        filler_name: "הורה לדוגמה מלא",
        filler_phone: "0500000001",
        consent_raw: m.consent_raw || null,
        raw_answers: { ...m },
        source_label: "demo-import",
      },
    ],
    conditions,
    contacts,
    flags: flagsFromMapped(m, [
      {
        id: "flag-equip-bring",
        code: "equipment_unclear",
        explanation: "נדרש ציוד, אך לא נמסר אם החניכה מביאה אותו",
        status: "open",
      },
    ]),
    treatment_status: "in_review",
    freshness_status: "not_verified",
    share_status: interpretConsentShareStatus(m.consent_raw),
    open_tasks: 2,
    has_approved_summary: false,
    approved_summary_note: null,
    tasks: [
      {
        id: "task-full-1",
        title: "לברר מי מביא את האפיפן",
        status: "open",
        created_at: "2024-09-13T09:00:00.000Z",
      },
    ],
    call_notes: [],
    documents: [],
  };
}

/** 2) Gaps — missing exposure, generic equipment yes, incomplete contact, missing identity. */
function buildGapsCase(): MedicalYouthFile {
  const m = mapped({
    first_name: "רות",
    last_name: "חסרים (סינתטי־חוסרים)",
    branch_raw: "רחובות",
    grade: "ה׳",
    has_allergy_yes_no: "כן",
    allergy_details_prompt: "כן",
    allergy_triggers: "חלב",
    allergy_life_threatening: "לא",
    allergy_equipment_needed: "כן",
    allergy_brings_equipment: "לא",
    other_sensitivity_prompt: "לא",
    emergency_phones_raw: "0509998877",
    call_requested: "לא",
    notes_raw: "חסרים פרטים בשאלון",
  });
  const conditions = buildConditionsFromMapped(m);
  const contacts = buildContactsFromMapped(m);
  return {
    youth_id: "demo-youth-2",
    first_name: "רות",
    last_name: "חסרים (סינתטי־חוסרים)",
    identity_number: null,
    gender: "female",
    draft_revision: 1,
    affiliations: [
      {
        id: "aff-gaps",
        department: "בת מלך",
        branch_raw: "רחובות",
        branch_key: normalizeBranchKey("רחובות"),
        grade: "ה׳",
        period_label: "תשפ״ו",
        is_active: true,
      },
    ],
    reports: [
      {
        id: "rep-gaps",
        parent_filled_at: "2025-02-01T08:00:00.000Z",
        filler_name: null,
        filler_phone: null,
        consent_raw: null,
        raw_answers: { ...m },
        source_label: "demo-import",
      },
    ],
    conditions,
    contacts,
    flags: flagsFromMapped(m),
    treatment_status: "waiting_completion",
    freshness_status: "needs_update",
    share_status: "unclear",
    open_tasks: 1,
    has_approved_summary: false,
    approved_summary_note: null,
    tasks: [
      {
        id: "task-gaps-1",
        title: "להשלים אופן חשיפה וסוג ציוד מול ההורה",
        status: "open",
        created_at: "2025-02-02T10:00:00.000Z",
      },
    ],
    call_notes: [],
    documents: [],
  };
}

/** 3) Two medical conditions — allergy + other sensitivity, both mapped. */
function buildTwoConditionsCase(): MedicalYouthFile {
  const m = mapped({
    identity_number: "900000003",
    first_name: "עדי",
    last_name: "שמש (סינתטי־שני־מצבים)",
    branch_raw: "לוד",
    grade: "ו׳",
    consent_raw: "מאשרת שיתוף עם הצוות",
    has_allergy_yes_no: "כן",
    allergy_details_prompt: "כן",
    allergy_triggers: "שומשום",
    allergy_life_threatening: "לא",
    allergy_exposure_mode: "אכילה",
    allergy_past_reactions: "פריחה",
    allergy_school_aide: "לא",
    allergy_allowed_bring_to_branch: "לא",
    allergy_equipment_needed: "כן",
    allergy_brings_equipment: "כן",
    allergy_recognizes_symptoms: "כן",
    other_sensitivity_prompt: "כן",
    other_sensitivity_description: "רגישות לחלב",
    other_life_threatening: "לא",
    other_avoid: "מוצרי חלב",
    other_past_reactions: "כאבי בטן",
    other_school_aide: "לא",
    other_equipment_needed: "לא",
    other_brings_equipment: "לא",
    other_recognizes_symptoms: "כן",
    emergency_phones_raw: "050-2223344 · 052-5556677",
    call_requested: "לא",
    notes_raw: "שני מסלולים מדווחים",
    filler_name: "הורה ג",
    filler_phone: "0500000020",
  });
  const conditions = buildConditionsFromMapped(m);
  const contacts = buildContactsFromMapped(m);
  return {
    youth_id: "demo-youth-3",
    first_name: "עדי",
    last_name: "שמש (סינתטי־שני־מצבים)",
    identity_number: "900000003",
    gender: "female",
    draft_revision: 1,
    affiliations: [
      {
        id: "aff-two",
        department: "בת מלך",
        branch_raw: "לוד",
        branch_key: normalizeBranchKey("לוד"),
        grade: "ו׳",
        period_label: "תשפ״ו",
        is_active: true,
      },
    ],
    reports: [
      {
        id: "rep-two",
        parent_filled_at: "2025-01-20T12:00:00.000Z",
        filler_name: "הורה ג",
        filler_phone: "0500000020",
        consent_raw: m.consent_raw || null,
        raw_answers: { ...m },
        source_label: "demo-import",
      },
    ],
    conditions,
    contacts,
    flags: flagsFromMapped(m),
    treatment_status: "in_review",
    freshness_status: "not_verified",
    share_status: interpretConsentShareStatus(m.consent_raw),
    open_tasks: 0,
    has_approved_summary: false,
    approved_summary_note: null,
    tasks: [],
    call_notes: [],
    documents: [],
  };
}

export const SYNTHETIC_WORKFLOW_FILES: Record<string, MedicalYouthFile> = {
  "demo-youth-1": buildFullCase(),
  "demo-youth-2": buildGapsCase(),
  "demo-youth-3": buildTwoConditionsCase(),
};

export const SYNTHETIC_WORKFLOW_CASES: MedicalCaseListItem[] = [
  caseItem(SYNTHETIC_WORKFLOW_FILES["demo-youth-1"], "אלרגיה לבוטנים — שאלון מלא", 2),
  caseItem(SYNTHETIC_WORKFLOW_FILES["demo-youth-2"], "אלרגיה לחלב — חוסרים בשאלון", 1),
  caseItem(
    SYNTHETIC_WORKFLOW_FILES["demo-youth-3"],
    "אלרגיה לשומשום + רגישות לחלב",
    0,
  ),
];
