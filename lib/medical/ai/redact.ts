import { createHash } from "node:crypto";
import { MEDICAL_IMPORT_FIELDS, type MedicalImportFieldKey } from "@/lib/medical/import/fields";
import type { MedicalCondition, MedicalParentReport } from "@/lib/medical/types";
import type { RedactedAnswer, RedactedConditionInput } from "@/lib/medical/ai/types";

const IDENTIFIER_KEYS = new Set<MedicalImportFieldKey>([
  "identity_number",
  "first_name",
  "last_name",
  "filler_name",
  "filler_phone",
  "branch_raw",
  "grade",
  "consent_raw",
  "parent_filled_at",
  "emergency_phones_raw",
  "contact_name",
  "contact_relation",
  "contact_phone",
]);

const PHONE_RE = /05\d[\d-]{6,10}/g;
const ID_RE = /\b\d{8,9}\b/g;

function scrub(value: string): string {
  return value.replace(PHONE_RE, "[טלפון]").replace(ID_RE, "[מזהה]");
}

export function conditionToken(conditionId: string): string {
  return createHash("sha256").update(conditionId).digest("hex").slice(0, 16);
}

export function answerTextForField(
  raw: Record<string, unknown>,
  fieldKey: string,
): string | null {
  const direct = raw[fieldKey];
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const field = MEDICAL_IMPORT_FIELDS.find((f) => f.key === fieldKey);
  if (!field) return null;
  const byLabel = raw[field.label];
  if (typeof byLabel === "string" && byLabel.trim()) return byLabel.trim();
  return null;
}

export function redactConditionForAi(params: {
  condition: MedicalCondition;
  report: MedicalParentReport;
}): RedactedConditionInput {
  const answers: RedactedAnswer[] = [];
  for (const field of MEDICAL_IMPORT_FIELDS) {
    if (IDENTIFIER_KEYS.has(field.key)) continue;
    const value = answerTextForField(params.report.raw_answers, field.key);
    if (!value) continue;
    answers.push({
      field_key: field.key,
      question_label: field.label,
      value: scrub(value),
    });
  }
  return {
    conditionToken: conditionToken(params.condition.id),
    conditionKind: params.condition.condition_kind,
    lifeThreatening: params.condition.life_threatening,
    equipmentNeeded: params.condition.equipment_needed,
    answers,
  };
}

export function payloadContainsIdentifiers(payload: RedactedConditionInput, banned: string[]): boolean {
  const blob = JSON.stringify(payload);
  return banned.some((token) => token && blob.includes(token));
}
