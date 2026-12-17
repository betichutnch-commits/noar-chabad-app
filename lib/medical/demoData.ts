import type { MedicalCaseListItem, MedicalUserGrant, MedicalYouthFile } from "@/lib/medical/types";
import { normalizeBranchKey } from "@/lib/medical/normalize";
import {
  SYNTHETIC_WORKFLOW_CASES,
  SYNTHETIC_WORKFLOW_FILES,
} from "@/lib/medical/demoSyntheticCases";

/** Synthetic grants for local/demo UI only — never seeded into production automatically. */
export const MEDICAL_DEMO_GRANTS: MedicalUserGrant[] = [
  {
    id: "demo-grant-intake-all",
    user_id: "demo-medical-intake",
    capability: "intake",
    scope_type: "all",
    department: null,
    branch_raw: null,
    branch_key: null,
  },
  {
    id: "demo-grant-approve-all",
    user_id: "demo-medical-intake",
    capability: "approve",
    scope_type: "all",
    department: null,
    branch_raw: null,
    branch_key: null,
  },
  {
    id: "demo-grant-view-full",
    user_id: "demo-medical-intake",
    capability: "view_full_case",
    scope_type: "all",
    department: null,
    branch_raw: null,
    branch_key: null,
  },
  {
    id: "demo-grant-manage",
    user_id: "demo-medical-admin",
    capability: "manage_grants",
    scope_type: "all",
    department: null,
    branch_raw: null,
    branch_key: null,
  },
  {
    id: "demo-grant-card-branch",
    user_id: "demo-medical-card-viewer",
    capability: "view_staff_card",
    scope_type: "branch",
    department: "בת מלך",
    branch_raw: "כפר חב״ד",
    branch_key: normalizeBranchKey("כפר חב״ד"),
  },
];

/** Regular UI case list — AI demo case intentionally omitted. */
export const MEDICAL_DEMO_CASES: MedicalCaseListItem[] = [...SYNTHETIC_WORKFLOW_CASES];

/** Kept for suspended AI unit tests; not listed in MEDICAL_DEMO_CASES. */
const AI_DEMO_FILE: MedicalYouthFile = {
  youth_id: "demo-youth-ai",
  first_name: "דנה",
  last_name: "סינתטי",
  identity_number: "200000099",
  gender: "female",
  draft_revision: 1,
  affiliations: [
    {
      id: "aff-ai",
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
      id: "rep-ai",
      parent_filled_at: "2026-12-01T10:00:00.000Z",
      filler_name: "הורה סינתטי",
      filler_phone: "0500000099",
      consent_raw: "מאשר/ת ליידע את המרכזת והמדריכה",
      raw_answers: {
        identity_number: "200000099",
        first_name: "דנה",
        last_name: "סינתטי",
        filler_name: "הורה סינתטי",
        filler_phone: "0500000099",
        allergy_triggers: "שומשום",
        allergy_life_threatening: "כן",
        allergy_exposure_mode: "אכילה ומגע ישיר",
        allergy_past_reactions: "נפיחות אחרי אכילה",
        allergy_equipment_needed: "לא",
        other_avoid: "שומשום על השולחן",
      },
      source_label: "demo-import",
    },
  ],
  conditions: [
    {
      id: "cond-ai-1",
      condition_kind: "allergy",
      description_raw: "אלרגיה לשומשום",
      triggers_raw: "שומשום",
      life_threatening: "yes",
      equipment_needed: "no",
      brings_own_equipment: "not_provided",
      provenance: "parent_said",
      exposure_modes: null,
      past_events_background: null,
      prevention_and_equipment: "נוסח צוות שנשמר",
      symptom_instructions: null,
      section_field_origins: {
        exposure_modes: "empty",
        past_events_background: "empty",
        prevention_and_equipment: "human",
        symptom_instructions: "empty",
      },
    },
  ],
  contacts: [],
  flags: [
    {
      id: "f-ai",
      code: "equipment_unclear",
      explanation: "דווח מסכן חיים וגם שאין ציוד — פער לבירור, לא קביעה רפואית",
      status: "open",
    },
  ],
  treatment_status: "in_review",
  freshness_status: "not_verified",
  share_status: "needs_review",
  open_tasks: 0,
  has_approved_summary: false,
  approved_summary_note: null,
  tasks: [],
  call_notes: [],
  documents: [],
};

export const MEDICAL_DEMO_FILES: Record<string, MedicalYouthFile> = {
  ...SYNTHETIC_WORKFLOW_FILES,
  "demo-youth-ai": AI_DEMO_FILE,
};

export {
  TREATMENT_STATUS_LABELS,
  FRESHNESS_STATUS_LABELS,
} from "@/lib/medical/labels";
