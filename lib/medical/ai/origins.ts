import type { MedicalCondition } from "@/lib/medical/types";
import type { AiTargetField, SectionFieldOrigin } from "@/lib/medical/ai/types";

export function fieldText(condition: MedicalCondition, field: AiTargetField): string {
  const value = condition[field];
  return String(value ?? "").trim();
}

/**
 * Documented origin wins. A draft marker inside the text does not make a field replaceable.
 * Legacy rows with text and no origin are human.
 */
export function documentedFieldOrigin(
  condition: MedicalCondition,
  field: AiTargetField,
): SectionFieldOrigin {
  const recorded = condition.section_field_origins?.[field];
  if (recorded) return recorded;
  return fieldText(condition, field) ? "human" : "empty";
}

export function fieldIsReplaceable(origin: SectionFieldOrigin): boolean {
  return origin === "empty" || origin === "import_draft";
}

export function mergeHumanOrigins(
  condition: MedicalCondition,
  next: Pick<
    MedicalCondition,
    | "exposure_modes"
    | "past_events_background"
    | "prevention_and_equipment"
    | "symptom_instructions"
  >,
): MedicalCondition["section_field_origins"] {
  const fields: AiTargetField[] = [
    "exposure_modes",
    "past_events_background",
    "prevention_and_equipment",
    "symptom_instructions",
  ];
  const origins = { ...(condition.section_field_origins || {}) };
  for (const field of fields) {
    const before = fieldText(condition, field);
    const after = String(next[field] ?? "").trim();
    if (before !== after) origins[field] = after ? "human" : "empty";
  }
  return origins;
}
