export const MEDICAL_CAPABILITIES = [
  "manage_grants",
  "intake",
  "approve",
  "view_full_case",
  "view_staff_card",
] as const;

export type MedicalCapability = (typeof MEDICAL_CAPABILITIES)[number];

export type MedicalScopeType = "all" | "department" | "branch";

export type MedicalAnswerValue =
  | "yes"
  | "no"
  | "not_provided"
  | "not_applicable"
  | "unclear";

export type MedicalTreatmentStatus =
  | "new"
  | "in_review"
  | "waiting_completion"
  | "ready_to_approve"
  | "approved";

export type MedicalFreshnessStatus = "not_verified" | "verified_with_parent" | "needs_update";

export type MedicalShareStatus = "granted" | "not_granted" | "needs_review" | "unclear";

export type MedicalUserGrant = {
  id: string;
  user_id: string;
  capability: MedicalCapability;
  scope_type: MedicalScopeType;
  department: string | null;
  branch_raw: string | null;
  branch_key: string | null;
};

export type YouthAffiliation = {
  id: string;
  department: string;
  branch_raw: string;
  branch_key: string | null;
  grade: string | null;
  period_label: string | null;
  is_active: boolean;
};

export type MedicalCondition = {
  id: string;
  condition_kind: "allergy" | "other_sensitivity";
  description_raw: string;
  /** Allergen / substance / what to avoid — NOT exposure mode. */
  triggers_raw?: string | null;
  life_threatening: MedicalAnswerValue;
  equipment_needed: MedicalAnswerValue;
  brings_own_equipment: MedicalAnswerValue;
  /** Parent-reported: can the youth recognize symptom onset. */
  recognizes_symptoms?: MedicalAnswerValue;
  /** Parent-reported: school aide due to this condition. */
  school_aide?: MedicalAnswerValue;
  notes_raw?: string | null;
  provenance: "parent_said" | "from_document" | "internal_note";
  /** Soft-inactive: excluded from new draft snapshots / publish gates; history retained. */
  is_active?: boolean;
  inactive_at?: string | null;
  inactive_by?: string | null;
  inactive_reason?: string | null;
  inactive_source_kind?:
    | "staff_documented"
    | "parent_clarification"
    | "medical_document"
    | "other"
    | null;
  inactive_source_note?: string | null;
  reactivated_at?: string | null;
  reactivated_by?: string | null;
  risk_determination_source?: string | null;
  /** Linked source kind for risk severity (organizational documentation). */
  risk_source_kind?: "parent_report" | "medical_document" | "documented_completion" | null;
  risk_source_at?: string | null;
  /** How exposure happens (ingestion / contact / effort…) — never the allergen name alone. */
  exposure_modes?: string | null;
  past_events_background?: string | null;
  prevention_and_equipment?: string | null;
  /** Explicit prevention status when "no special adaptation" is documented. */
  prevention_status?: "required" | "not_needed" | "not_applicable" | null;
  symptom_instructions?: string | null;
  symptom_instructions_origin?: string | null;
  action_instructions_source_kind?: "parent_said" | "from_document" | "other" | null;
  action_instructions_source_at?: string | null;
  action_instructions_status?: "required" | "not_applicable" | null;
  /** Signs staff should recognize — not youth self-recognition. */
  event_recognition_signs?: string | null;
  event_recognition_status?: "required" | "not_applicable" | null;
  equipment_description?: string | null;
  /**
   * Optional planned storage note for the permanent file.
   * Event-day location / arrival checks belong to activity readiness and do not block publish.
   */
  equipment_location?: string | null;
  /** Organizational responsibility for ensuring availability (not on-site event assignee). */
  equipment_availability_checker?: string | null;
  equipment_training_required?: MedicalAnswerValue | null;
  equipment_training_plan?: string | null;
  activity_support_needed?: MedicalAnswerValue | null;
  activity_support_notes?: string | null;
  /** Per-requirement N/A reasons (key → reason text). */
  na_reasons?: Record<string, string> | null;
  /** Optional persisted per-requirement statuses. */
  requirement_statuses?: Record<string, string> | null;
  completion_basis?: string | null;
  /**
   * Documented writer of each section field.
   * Missing key + non-empty text is treated as human (not inferred from draft-marker wording).
   */
  section_field_origins?: Partial<
    Record<
      | "exposure_modes"
      | "past_events_background"
      | "prevention_and_equipment"
      | "symptom_instructions"
      | "event_recognition_signs",
      "empty" | "import_draft" | "human" | "ai_accepted"
    >
  > | null;
};

export type MedicalContact = {
  id: string;
  name: string | null;
  relation: string | null;
  phone: string;
  needs_review: boolean;
  verified_with_parent?: boolean;
  verified_at?: string | null;
  verified_by?: string | null;
  verification_basis?: string | null;
};

export type PublishBlocker = {
  code:
    | "share_status_not_granted"
    | "freshness_not_verified"
    | "no_verified_contact"
    | "blocking_open_flags"
    | string;
  message: string;
  flags?: Array<{ id: string; code: string; explanation: string }>;
  condition_id?: string;
};

export type MedicalFlag = {
  id: string;
  code: string;
  explanation: string;
  status: "open" | "resolved" | "dismissed";
  resolution_note?: string | null;
};

export type MedicalParentReport = {
  id: string;
  parent_filled_at: string | null;
  filler_name: string | null;
  filler_phone: string | null;
  consent_raw: string | null;
  raw_answers: Record<string, unknown>;
  source_label: string;
  identity_time_content_conflict?: boolean;
};

export type MedicalCaseListItem = {
  youth_id: string;
  first_name: string;
  last_name: string;
  identity_number: string | null;
  department: string | null;
  branch_raw: string | null;
  grade: string | null;
  conditions_summary: string;
  last_report_at: string | null;
  treatment_status: MedicalTreatmentStatus;
  freshness_status: MedicalFreshnessStatus;
  assignee_label: string | null;
  open_tasks: number;
  flags: string[];
};

export type MedicalDemoTask = {
  id: string;
  title: string;
  status: "open" | "done";
  created_at: string;
};

export type MedicalDemoCallNote = {
  id: string;
  summary: string;
  created_at: string;
};

export type MedicalDemoDocument = {
  id: string;
  title: string;
  note: string;
};

export type MedicalYouthFile = {
  youth_id: string;
  first_name: string;
  last_name: string;
  identity_number: string | null;
  /** From youth_participants — conflict blocks publish. */
  identity_match_status?: "ok" | "needs_review" | "conflict" | string | null;
  gender: "female" | "male" | "unknown" | null;
  affiliations: YouthAffiliation[];
  reports: MedicalParentReport[];
  conditions: MedicalCondition[];
  contacts: MedicalContact[];
  flags: MedicalFlag[];
  treatment_status: MedicalTreatmentStatus;
  freshness_status: MedicalFreshnessStatus;
  freshness_verified_at?: string | null;
  freshness_verified_by?: string | null;
  freshness_verification_basis?: string | null;
  share_status: MedicalShareStatus;
  share_verified_at?: string | null;
  share_verified_by?: string | null;
  share_verification_basis?: string | null;
  open_tasks: number;
  /** Demo-only work items — not persisted. */
  tasks?: MedicalDemoTask[];
  call_notes?: MedicalDemoCallNote[];
  documents?: MedicalDemoDocument[];
  /** When empty: UI must state there is no approved summary yet. */
  has_approved_summary?: boolean;
  approved_summary_note?: string | null;
  /** Monotonic DB draft revision (incremented by triggers on any card/precondition change). */
  draft_revision?: number;
  /** Published/latest approved version metadata (DB mode). */
  approved_card?: {
    version_id: string;
    approved_at: string;
    based_on_draft_hash: string;
    based_on_draft_revision?: number | null;
    published: boolean;
    unpublish_reason: string | null;
    /** Immutable approved snapshot — used for staff PDF after publish. */
    snapshot?: {
      first_name: string;
      last_name: string;
      department: string | null;
      branch_raw: string | null;
      grade: string | null;
      freshness_status: MedicalFreshnessStatus;
      share_status: MedicalShareStatus;
      conditions: Array<Record<string, unknown>>;
      emergency_contacts: Array<{
        name: string | null;
        relation: string | null;
        phone: string;
      }>;
    } | null;
  } | null;
  /** True when a published card exists but newer draft/report info has not been re-approved yet. */
  has_pending_update?: boolean;
};
