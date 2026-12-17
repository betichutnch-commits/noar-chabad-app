import type { MedicalImportFieldKey } from "@/lib/medical/import/fields";
import {
  asConditionBlock,
  blockHasContent,
  newConditionBlock,
  type ParentFormConditionBlock,
} from "@/lib/medical/parentForm/conditionBlock";
import {
  asEquipmentDetail,
  emptyEquipmentDetail,
  type ParentFormEquipmentDetail,
} from "@/lib/medical/parentForm/equipment";

export type { ParentFormEquipmentDetail, ParentFormEquipmentItem } from "@/lib/medical/parentForm/equipment";
export type { ParentFormConditionBlock } from "@/lib/medical/parentForm/conditionBlock";

export const PARENT_INVITE_STATUSES = [
  "created",
  "opened",
  "draft",
  "submitted",
  "needs_completion",
  "cancelled",
  "expired",
] as const;

export type ParentInviteStatus = (typeof PARENT_INVITE_STATUSES)[number];

export const PARENT_INVITE_STATUS_LABELS: Record<ParentInviteStatus, string> = {
  created: "נוצרה",
  opened: "נפתחה",
  draft: "טיוטה",
  submitted: "נשלחה",
  needs_completion: "נדרשת השלמה",
  cancelled: "בוטלה",
  expired: "פגה",
};

/** @deprecated Prefer ParentFormConditionBlock in other_conditions / allergies. */
export type ParentFormOtherCondition = ParentFormConditionBlock & {
  description?: string;
  equipment_needed?: string;
  brings_equipment?: string;
};

export type ParentFormAttachmentMeta = {
  id: string;
  file_name: string;
  storage_path: string;
  size: number;
  content_type: string;
};

export type ParentFormAnswers = {
  fields: Partial<Record<MedicalImportFieldKey, string>>;
  /** Fields the parent marked as unknown / needs clarification (top-level gates). */
  unknown_fields: string[];
  /** Explicit multi-allergy blocks — each with isolated equipment & instructions. */
  allergies: ParentFormConditionBlock[];
  other_conditions: ParentFormConditionBlock[];
  attachments: ParentFormAttachmentMeta[];
  /** כן / לא / לא ידוע — מקור לבדיקת צוות, לא אימות אוטומטי. */
  freshness_declaration: string;
  /**
   * @deprecated Legacy single-path equipment; migrated into allergies[0]/other_conditions[0].
   */
  equipment?: {
    allergy?: ParentFormEquipmentDetail;
    other?: ParentFormEquipmentDetail;
  };
};

export function emptyParentFormAnswers(
  prefill?: Partial<Record<MedicalImportFieldKey, string>>,
): ParentFormAnswers {
  return {
    fields: {
      has_allergy_yes_no: "",
      other_sensitivity_prompt: "",
      ...prefill,
    },
    unknown_fields: [],
    allergies: [],
    other_conditions: [],
    attachments: [],
    freshness_declaration: "",
    equipment: {},
  };
}

function legacyAllergyFromFields(
  fields: ParentFormAnswers["fields"],
  equipment?: ParentFormEquipmentDetail,
): ParentFormConditionBlock | null {
  const has =
    fields.has_allergy_yes_no === "כן" ||
    Boolean(fields.allergy_triggers) ||
    Boolean(equipment?.needed);
  if (!has && !fields.allergy_triggers) return null;
  return newConditionBlock({
    title: String(fields.allergy_triggers || ""),
    life_threatening: String(fields.allergy_life_threatening || ""),
    exposure_modes: String(fields.allergy_exposure_mode || ""),
    past_reactions: String(fields.allergy_past_reactions || ""),
    recognizes_symptoms: String(fields.allergy_recognizes_symptoms || ""),
    equipment:
      equipment ||
      (fields.allergy_equipment_needed
        ? emptyEquipmentDetail({
            needed: fields.allergy_equipment_needed,
            brought_by: fields.allergy_brings_equipment || "",
          })
        : emptyEquipmentDetail()),
  });
}

function legacyOtherFromFields(
  fields: ParentFormAnswers["fields"],
  equipment?: ParentFormEquipmentDetail,
): ParentFormConditionBlock | null {
  if (fields.other_sensitivity_prompt !== "כן" && !fields.other_sensitivity_description) {
    return null;
  }
  return newConditionBlock({
    title: String(fields.other_sensitivity_description || ""),
    life_threatening: String(fields.other_life_threatening || ""),
    avoid: String(fields.other_avoid || ""),
    past_reactions: String(fields.other_past_reactions || ""),
    recognizes_symptoms: String(fields.other_recognizes_symptoms || ""),
    equipment:
      equipment ||
      (fields.other_equipment_needed
        ? emptyEquipmentDetail({
            needed: fields.other_equipment_needed,
            brought_by: fields.other_brings_equipment || "",
          })
        : emptyEquipmentDetail()),
  });
}

/** Normalize draft/API payloads; upgrade legacy flat allergy/other into blocks. */
export function normalizeParentFormAnswers(
  raw: unknown,
  prefillFirstName?: string,
): ParentFormAnswers {
  const base = emptyParentFormAnswers(
    prefillFirstName ? { first_name: prefillFirstName } : undefined,
  );
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !("fields" in (raw as object))) {
    return base;
  }
  const a = raw as Partial<ParentFormAnswers> & {
    fields?: ParentFormAnswers["fields"];
    allergies?: unknown[];
    other_conditions?: unknown[];
  };
  const fields = { ...base.fields, ...(a.fields || {}) };
  const legacyEqAllergy = asEquipmentDetail(
    a.equipment && typeof a.equipment === "object" ? a.equipment.allergy : null,
  );
  const legacyEqOther = asEquipmentDetail(
    a.equipment && typeof a.equipment === "object" ? a.equipment.other : null,
  );

  let allergies = (Array.isArray(a.allergies) ? a.allergies : []).map(asConditionBlock);
  if (!allergies.length) {
    const legacy = legacyAllergyFromFields(fields, legacyEqAllergy || undefined);
    if (legacy && (fields.has_allergy_yes_no === "כן" || blockHasContent(legacy))) {
      allergies = [legacy];
    }
  }

  let other_conditions = (Array.isArray(a.other_conditions) ? a.other_conditions : []).map(
    asConditionBlock,
  );
  // Older drafts stored primary other in fields + extras in other_conditions.
  if (
    fields.other_sensitivity_prompt === "כן" &&
    fields.other_sensitivity_description &&
    !other_conditions.some((o) => o.title === fields.other_sensitivity_description)
  ) {
    const primary = legacyOtherFromFields(fields, legacyEqOther || undefined);
    if (primary) other_conditions = [primary, ...other_conditions];
  } else if (!other_conditions.length) {
    const primary = legacyOtherFromFields(fields, legacyEqOther || undefined);
    if (primary && blockHasContent(primary)) other_conditions = [primary];
  }

  // Normalize legacy "description" key on other_conditions
  other_conditions = other_conditions.map((o) => {
    const anyO = o as ParentFormConditionBlock & { description?: string };
    if (!o.title && anyO.description) return { ...o, title: String(anyO.description) };
    return o;
  });

  return {
    fields,
    unknown_fields: Array.isArray(a.unknown_fields) ? a.unknown_fields.map(String) : [],
    allergies,
    other_conditions,
    attachments: Array.isArray(a.attachments) ? a.attachments : [],
    freshness_declaration: String(
      (a as { freshness_declaration?: string }).freshness_declaration || "",
    ),
    equipment: {},
  };
}

export const UNKNOWN_ANSWER = "לא ידוע / נדרש בירור";

export const OTHER_MEDICAL_PROMPT_QUESTION =
  "האם יש מצב רפואי נוסף שחשוב לצוות לדעת עליו, מעבר לאלרגיות שפורטו?";

export function otherConditionTitle(description: string, indexZeroBased = 0): string {
  const name = String(description || "").trim();
  if (name) return `פרטי המצב הרפואי: ${name}`;
  if (indexZeroBased === 0) return "פרטי המצב הרפואי";
  return "פרטי מצב רפואי נוסף";
}

export function hasOtherMedicalDraftContent(answers: ParentFormAnswers): boolean {
  return answers.other_conditions.some(blockHasContent);
}

export function clearOtherMedicalAnswers(answers: ParentFormAnswers): ParentFormAnswers {
  const fields = { ...answers.fields };
  delete fields.other_sensitivity_description;
  delete fields.other_life_threatening;
  delete fields.other_avoid;
  delete fields.other_past_reactions;
  delete fields.other_school_aide;
  delete fields.other_equipment_needed;
  delete fields.other_brings_equipment;
  delete fields.other_recognizes_symptoms;
  const unknown_fields = answers.unknown_fields.filter((k) => !k.startsWith("other_"));
  return {
    ...answers,
    fields,
    unknown_fields,
    equipment: {},
    other_conditions: [],
  };
}

export function hasAllergyDraftContent(answers: ParentFormAnswers): boolean {
  return answers.allergies.some(blockHasContent);
}

export function clearAllergyAnswers(answers: ParentFormAnswers): ParentFormAnswers {
  const fields = { ...answers.fields };
  delete fields.allergy_triggers;
  delete fields.allergy_life_threatening;
  delete fields.allergy_exposure_mode;
  delete fields.allergy_past_reactions;
  delete fields.allergy_equipment_needed;
  delete fields.allergy_brings_equipment;
  delete fields.allergy_recognizes_symptoms;
  const unknown_fields = answers.unknown_fields.filter((k) => !k.startsWith("allergy_"));
  return {
    ...answers,
    fields,
    unknown_fields,
    allergies: [],
  };
}

/**
 * When prompts are not yes: drop leftover blocks so validation/submit
 * do not invent empty medical conditions.
 */
export function sanitizeOtherMedicalForPrompt(answers: ParentFormAnswers): ParentFormAnswers {
  const prompt = String(answers.fields.other_sensitivity_prompt || "").trim();
  const isYes = prompt === "כן" || /^כן(?:$|[\s—\-–:·,|])/i.test(prompt);
  if (isYes) {
    return {
      ...answers,
      other_conditions: answers.other_conditions.filter(blockHasContent),
    };
  }
  // Drop empty stubs and leftover content when prompt is not yes.
  if (answers.other_conditions.length === 0 && !hasOtherMedicalDraftContent(answers)) {
    return answers;
  }
  return clearOtherMedicalAnswers(answers);
}

export function sanitizeAllergiesForPrompt(answers: ParentFormAnswers): ParentFormAnswers {
  const prompt = String(answers.fields.has_allergy_yes_no || "").trim();
  const isYes = prompt === "כן" || /^כן(?:$|[\s—\-–:·,|])/i.test(prompt);
  if (isYes) {
    return {
      ...answers,
      allergies: answers.allergies.filter(blockHasContent),
    };
  }
  if (answers.allergies.length === 0 && !hasAllergyDraftContent(answers)) return answers;
  return clearAllergyAnswers(answers);
}

export function sanitizeParentFormAnswers(answers: ParentFormAnswers): ParentFormAnswers {
  return sanitizeAllergiesForPrompt(sanitizeOtherMedicalForPrompt(answers));
}
