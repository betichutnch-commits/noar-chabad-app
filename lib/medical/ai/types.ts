import type { MedicalAnswerValue, MedicalCondition } from "@/lib/medical/types";

export const AI_TARGET_FIELDS = [
  "exposure_modes",
  "past_events_background",
  "prevention_and_equipment",
  "symptom_instructions",
] as const;

export type AiTargetField = (typeof AI_TARGET_FIELDS)[number];

export type SectionFieldOrigin = "empty" | "import_draft" | "human" | "ai_accepted";

export type AiSuggestionStatus = "pending" | "accepted" | "edited" | "rejected" | "blocked";

export type AiFollowupKind = "gap" | "missing";

export type SourceAnswerRef = {
  parent_report_id: string;
  /** Stable questionnaire column id from MEDICAL_IMPORT_FIELDS. */
  field_key: string;
  question_label: string;
  excerpt: string;
};

export type RedactedAnswer = {
  field_key: string;
  question_label: string;
  value: string;
};

export type RedactedConditionInput = {
  /** Anonymous token. Not a youth name or national id. */
  conditionToken: string;
  conditionKind: MedicalCondition["condition_kind"];
  lifeThreatening: MedicalAnswerValue;
  equipmentNeeded: MedicalAnswerValue;
  answers: RedactedAnswer[];
};

export type ProviderSuggestion = {
  targetField: AiTargetField;
  proposedText: string;
  sourceAnswerRefs: SourceAnswerRef[];
};

export type ProviderFollowup = {
  kind: AiFollowupKind;
  questionText: string;
  relatedFieldKeys: string[];
};

export type AiProviderResult = {
  providerId: "mock";
  /** Shown in the UI. This build never calls an external model. */
  demoBanner: string;
  suggestions: ProviderSuggestion[];
  followups: ProviderFollowup[];
};

export interface AiAssistProvider {
  readonly id: "mock";
  propose(input: RedactedConditionInput): AiProviderResult;
}

export const AI_DEMO_BANNER = "הצעות הדגמה — ללא מודל AI פעיל";

export type StoredFollowup = {
  id: string;
  runId: string;
  conditionId: string;
  kind: AiFollowupKind;
  questionText: string;
  relatedFieldKeys: string[];
  status: "open" | "dismissed";
};

export type StoredSuggestion = {
  id: string;
  runId: string;
  youthId: string;
  conditionId: string;
  parentReportId: string;
  targetField: AiTargetField;
  proposedText: string;
  finalText: string | null;
  sourceAnswerRefs: SourceAnswerRef[];
  sourceAnswerHash: string;
  baselineFieldValue: string;
  baselineFieldOrigin: SectionFieldOrigin;
  status: AiSuggestionStatus;
  sourceValid: boolean;
  appliedAt: string | null;
  demoBanner: string;
};

export type AiCaseState = {
  youthId: string;
  draftRevision: number;
  conditions: MedicalCondition[];
  reports: Array<{
    id: string;
    raw_answers: Record<string, unknown>;
  }>;
  suggestions: StoredSuggestion[];
  followups: StoredFollowup[];
};

export type AcceptCode =
  | "applied"
  | "already_applied"
  | "stale_field"
  | "stale_source"
  | "invalid_source"
  | "human_field"
  | "not_pending"
  | "not_found"
  | "forbidden"
  | "rolled_back";
