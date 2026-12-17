import { createHash } from "node:crypto";
import { MEDICAL_IMPORT_FIELDS } from "@/lib/medical/import/fields";
import type { MedicalCondition } from "@/lib/medical/types";
import { answerTextForField } from "@/lib/medical/ai/redact";
import type { AiTargetField, SourceAnswerRef } from "@/lib/medical/ai/types";

const YES_NO = new Set(["כן", "לא", "yes", "no", "true", "false"]);

/** Stable column ids allowed as evidence for a target field. `other_avoid` is never exposure. */
export function sourceKeyAllowed(
  conditionKind: MedicalCondition["condition_kind"],
  targetField: AiTargetField,
  fieldKey: string,
): boolean {
  if (fieldKey === "other_avoid") return false;
  const allergy = conditionKind === "allergy";
  const other = conditionKind === "other_sensitivity";
  if (targetField === "exposure_modes") {
    return allergy && fieldKey === "allergy_exposure_mode";
  }
  if (targetField === "past_events_background") {
    return (
      (allergy && fieldKey === "allergy_past_reactions") ||
      (other && fieldKey === "other_past_reactions")
    );
  }
  if (targetField === "prevention_and_equipment" || targetField === "symptom_instructions") {
    return false;
  }
  return false;
}

export function questionLabel(fieldKey: string): string {
  return MEDICAL_IMPORT_FIELDS.find((f) => f.key === fieldKey)?.label || fieldKey;
}

export function isUsableClinicalExcerpt(value: string): boolean {
  const v = value.trim();
  if (v.length < 2) return false;
  if (YES_NO.has(v.toLowerCase())) return false;
  return true;
}

export function quoteMatchesAnswer(answer: string | null, excerpt: string): boolean {
  const q = excerpt.trim();
  if (!q || !answer) return false;
  return answer.includes(q);
}

export function hashSourceAnswers(
  raw: Record<string, unknown>,
  refs: SourceAnswerRef[],
): string {
  const parts = [...refs]
    .map((ref) => `${ref.field_key}\n${answerTextForField(raw, ref.field_key) ?? ""}\n`)
    .sort();
  return createHash("sha256").update(parts.join("")).digest("hex");
}

export function validateSourceRefs(params: {
  condition: MedicalCondition;
  targetField: AiTargetField;
  report: { id: string; raw_answers: Record<string, unknown> } | null;
  reportBelongsToYouth: boolean;
  refs: SourceAnswerRef[];
  expectedHash: string;
}): { ok: true } | { ok: false; code: "invalid_source" | "stale_source" } {
  if (!params.report || !params.reportBelongsToYouth) {
    return { ok: false, code: "invalid_source" };
  }
  if (!params.refs.length) return { ok: false, code: "invalid_source" };
  if (params.report.id !== params.refs[0]?.parent_report_id) {
    return { ok: false, code: "invalid_source" };
  }
  const hash = hashSourceAnswers(params.report.raw_answers, params.refs);
  if (hash !== params.expectedHash) return { ok: false, code: "stale_source" };
  for (const ref of params.refs) {
    if (ref.parent_report_id !== params.report.id) return { ok: false, code: "invalid_source" };
    if (!sourceKeyAllowed(params.condition.condition_kind, params.targetField, ref.field_key)) {
      return { ok: false, code: "invalid_source" };
    }
    if (!MEDICAL_IMPORT_FIELDS.some((f) => f.key === ref.field_key)) {
      return { ok: false, code: "invalid_source" };
    }
    const answer = answerTextForField(params.report.raw_answers, ref.field_key);
    if (!quoteMatchesAnswer(answer, ref.excerpt)) return { ok: false, code: "invalid_source" };
  }
  return { ok: true };
}
