/**
 * Organizational publish-gate policy (not an approved clinical standard).
 * Shared by TS mirror and documented for RPC parity.
 *
 * Exceptional waive paths (requirement_waivers) are deferred — not active.
 * Do not bypass required fields via approve capability alone.
 */

export type ConditionKind = "allergy" | "other_sensitivity";

export type NaRequirementKey =
  | "risk_severity"
  | "prevention"
  | "event_recognition"
  | "action_instructions"
  | "equipment"
  | "exposure_modes"
  | "description"
  | "allergy_triggers"
  | "activity_support";

export type NaExemptionMode =
  /** Never exempt — must be completed. Exceptional path deferred. */
  | "never"
  /** Free-text N/A reason is enough (organizational documentation). */
  | "reason"
  /** Requirement does not apply to this condition kind. */
  | "not_in_scope";

/**
 * Allowed «לא רלוונטי» paths by condition kind.
 * Allergy: no N/A for risk / recognition / action (must complete).
 * Equipment N/A/reason never overrides equipment_needed=yes (see publishRequirements).
 */
export const NA_EXEMPTION_POLICY: Record<
  ConditionKind,
  Record<NaRequirementKey, NaExemptionMode>
> = {
  allergy: {
    description: "never",
    allergy_triggers: "never",
    exposure_modes: "never",
    risk_severity: "never",
    event_recognition: "never",
    action_instructions: "never",
    prevention: "reason",
    equipment: "reason",
    activity_support: "reason",
  },
  other_sensitivity: {
    description: "never",
    allergy_triggers: "not_in_scope",
    exposure_modes: "not_in_scope",
    risk_severity: "reason",
    event_recognition: "reason",
    action_instructions: "reason",
    prevention: "reason",
    equipment: "reason",
    activity_support: "reason",
  },
};

/** Labels that alone are insufficient as a documented source. */
const INSUFFICIENT_SOURCE_LABELS = new Set(
  [
    "מסמך",
    "מסמך רפואי",
    "דיווח",
    "הורה",
    "דיווח הורה",
    "שיחה",
    "אחר",
    "document",
    "parent",
    "other",
    "from_document",
    "parent_said",
  ].map((s) => s.trim().toLowerCase()),
);

export function normalizeSourceCompare(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function isInsufficientSourceLabel(value: string | null | undefined): boolean {
  const t = normalizeSourceCompare(String(value || ""));
  if (!t) return true;
  if (INSUFFICIENT_SOURCE_LABELS.has(t)) return true;
  if (/^(מסמך|דיווח|הורה|שיחה)(\s+רפואי)?$/.test(t)) return true;
  return false;
}

/**
 * Document-layer equipment: what is required + responsibility arrangement.
 * Event-day arrival / on-site location / on-site assignee belong to activity readiness
 * and must not block permanent document publish by themselves.
 */
export type DocumentEquipmentRequirements = {
  descriptionOk: boolean;
  whoBringsOk: boolean;
  responsibilityOk: boolean;
};

export function evaluateDocumentEquipmentCompleteness(input: {
  description: string;
  bringsOwn: string | null | undefined;
  responsibility: string | null | undefined;
}): DocumentEquipmentRequirements {
  return {
    descriptionOk: Boolean(String(input.description || "").trim()),
    whoBringsOk:
      input.bringsOwn !== "not_provided" &&
      input.bringsOwn !== "unclear" &&
      Boolean(input.bringsOwn),
    responsibilityOk: Boolean(String(input.responsibility || "").trim()),
  };
}

export function naModeFor(
  conditionKind: ConditionKind,
  key: NaRequirementKey,
): NaExemptionMode {
  return NA_EXEMPTION_POLICY[conditionKind][key];
}
