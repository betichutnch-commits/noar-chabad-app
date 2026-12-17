import {
  asPlainText,
  DERIVED_DRAFT_MARKER,
  formatDerivedDraftLine,
  parseYesNoNotProvided,
} from "@/lib/medical/import/normalizeAnswers";
import type { MedicalAnswerValue, MedicalCondition } from "@/lib/medical/types";

/** Mirrored here to avoid circular import with types.ts */
const UNKNOWN_ANSWER = "לא ידוע / נדרש בירור";

export type ParentFormEquipmentItem = {
  id: string;
  /** Name/type only — never dosage or usage inferred from the name. */
  description: string;
};

export type ParentFormEquipmentDetail = {
  needed: string;
  items: ParentFormEquipmentItem[];
  /** Parent's known arrangement for who brings the items. */
  brought_by: string;
  /** Parent's known arrangement for availability responsibility (staff re-checks). */
  availability_responsibility: string;
  /** Instructions that were given — not inferred from medication names. */
  instructions_given: string;
  /** Attachment ids from ParentFormAnswers.attachments scoped to this condition. */
  attachment_ids: string[];
  unknown_fields: string[];
};

export const EQUIPMENT_NEEDED_QUESTION =
  "האם נדרשים תרופה או ציוד רפואי במסגרת הפעילות?";

export const EQUIPMENT_ITEMS_LABEL = "איזו תרופה או איזה ציוד נדרשים?";

export const EQUIPMENT_ITEMS_HINT =
  "לדוגמה: מזרק, משאף, כדור או מכשיר. אפשר לפרט כמה פריטים. אין לרשום מינון או הוראות שימוש אם לא נמסרו במפורש — ואין להסיק אותם משם התרופה.";

export const EQUIPMENT_BROUGHT_BY_LABEL = "מי מביא את התרופה/הציוד?";

export const EQUIPMENT_BROUGHT_BY_HINT =
  "כתבו את ההסדר הידוע לכם (למשל ההורה / החניכה / אחר). אחריות הצוות תיבדק אצלנו.";

export const EQUIPMENT_AVAILABILITY_LABEL = "מי אחראי לוודא שהם זמינים?";

export const EQUIPMENT_AVAILABILITY_HINT =
  "כתבו את ההסדר הידוע לכם. אחריות הצוות תיבדק אצלנו — אין לקבוע כאן אחריות צוות.";

/** Equipment-item usage only — never the staff action plan (that is action_instructions). */
export const EQUIPMENT_INSTRUCTIONS_LABEL = "הוראות שימוש בפריט הציוד (אם נמסרו)";

export const EQUIPMENT_INSTRUCTIONS_HINT =
  "רק הוראות שימוש בפריט שנמסרו במפורש. אין להסיק מינון משם התרופה. הנחיות לצוות במקרה תסמינים נשאלות בנפרד לכל מצב רפואי.";

export function newEquipmentItem(description = ""): ParentFormEquipmentItem {
  return {
    id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    description,
  };
}

export function emptyEquipmentDetail(
  partial?: Partial<ParentFormEquipmentDetail>,
): ParentFormEquipmentDetail {
  return {
    needed: "",
    items: [],
    brought_by: "",
    availability_responsibility: "",
    instructions_given: "",
    attachment_ids: [],
    unknown_fields: [],
    ...partial,
  };
}

function isUnknownValue(value: string, unknownFields: string[], key: string): boolean {
  if (unknownFields.includes(key)) return true;
  const v = value.trim();
  return v === UNKNOWN_ANSWER || v === "לא ידוע" || v === "נדרש בירור";
}

export function asEquipmentDetail(raw: unknown): ParentFormEquipmentDetail | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const itemsRaw = Array.isArray(o.items) ? o.items : [];
  const items: ParentFormEquipmentItem[] = itemsRaw
    .map((it) => {
      if (!it || typeof it !== "object") return null;
      const row = it as Record<string, unknown>;
      return {
        id: String(row.id || newEquipmentItem().id),
        description: String(row.description || ""),
      };
    })
    .filter((x): x is ParentFormEquipmentItem => Boolean(x));

  return emptyEquipmentDetail({
    needed: String(o.needed || ""),
    items,
    brought_by: String(o.brought_by || ""),
    availability_responsibility: String(o.availability_responsibility || ""),
    instructions_given: String(o.instructions_given || ""),
    attachment_ids: Array.isArray(o.attachment_ids)
      ? o.attachment_ids.map((x) => String(x))
      : [],
    unknown_fields: Array.isArray(o.unknown_fields)
      ? o.unknown_fields.map((x) => String(x))
      : [],
  });
}

/** Infer brings_own from free-text arrangement — never invent staff duty. */
export function inferBringsOwnFromArrangement(broughtBy: string): MedicalAnswerValue {
  const t = asPlainText(broughtBy).toLowerCase();
  if (!t) return "not_provided";
  if (t === UNKNOWN_ANSWER.toLowerCase() || t.includes("לא ידוע") || t.includes("נדרש בירור")) {
    return "unclear";
  }
  if (
    t.includes("הורה") ||
    t.includes("אמא") ||
    t.includes("אבא") ||
    t.includes("משפחה") ||
    t.includes("בית") ||
    t.includes("בעצמ") ||
    t.includes("החניכ") ||
    t.includes("הילדה") ||
    t.includes("הבת")
  ) {
    return "yes";
  }
  if (t.includes("צוות") || t.includes("סניף") || t.includes("מדריך") || t.includes("מרכזת")) {
    return "no";
  }
  return "not_provided";
}

export function formatEquipmentItemsDescription(detail: ParentFormEquipmentDetail): string | null {
  if (isUnknownValue("", detail.unknown_fields, "items")) return UNKNOWN_ANSWER;
  const parts = detail.items.map((i) => asPlainText(i.description)).filter(Boolean);
  if (!parts.length) return null;
  return parts.map((d, i) => `${i + 1}. ${d}`).join(" · ");
}

/**
 * Apply parent equipment block onto a derived condition for the case file.
 * Keeps parent wording as draft-for-review; does not invent dosage/usage.
 */
export function applyEquipmentDetailToCondition(
  condition: MedicalCondition,
  detail: ParentFormEquipmentDetail | null | undefined,
): MedicalCondition {
  if (!detail || !asPlainText(detail.needed)) return condition;

  const needed = parseYesNoNotProvided(detail.needed);
  const next: MedicalCondition = {
    ...condition,
    equipment_needed: needed,
  };

  if (needed !== "yes") {
    if (needed === "unclear") {
      next.brings_own_equipment = "unclear";
    }
    return next;
  }

  const itemsDesc = formatEquipmentItemsDescription(detail);
  next.equipment_description = itemsDesc;

  if (isUnknownValue(detail.brought_by, detail.unknown_fields, "brought_by")) {
    next.brings_own_equipment = "unclear";
  } else {
    next.brings_own_equipment = inferBringsOwnFromArrangement(detail.brought_by);
  }

  if (
    isUnknownValue(
      detail.availability_responsibility,
      detail.unknown_fields,
      "availability_responsibility",
    )
  ) {
    next.equipment_availability_checker = UNKNOWN_ANSWER;
  } else {
    const avail = asPlainText(detail.availability_responsibility);
    next.equipment_availability_checker = avail
      ? `${avail} (הסדר ידוע להורה — אחריות צוות תיבדק אצלנו)`
      : null;
  }

  const preventionParts: string[] = [];
  if (condition.prevention_and_equipment) {
    preventionParts.push(condition.prevention_and_equipment);
  }
  if (itemsDesc && itemsDesc !== UNKNOWN_ANSWER) {
    preventionParts.push(
      formatDerivedDraftLine(
        EQUIPMENT_ITEMS_LABEL,
        `תרופה/ציוד: ${itemsDesc} (ללא הסקת מינון או הוראות שימוש משם הפריט)`,
      ),
    );
  }
  if (asPlainText(detail.brought_by) && !isUnknownValue(detail.brought_by, detail.unknown_fields, "brought_by")) {
    preventionParts.push(
      formatDerivedDraftLine(EQUIPMENT_BROUGHT_BY_LABEL, `מי מביא: ${asPlainText(detail.brought_by)}`),
    );
  }
  if (
    asPlainText(detail.availability_responsibility) &&
    !isUnknownValue(
      detail.availability_responsibility,
      detail.unknown_fields,
      "availability_responsibility",
    )
  ) {
    preventionParts.push(
      formatDerivedDraftLine(
        EQUIPMENT_AVAILABILITY_LABEL,
        `זמינות: ${asPlainText(detail.availability_responsibility)}`,
      ),
    );
  }
  // Equipment usage instructions stay in prevention draft for staff review —
  // never written into symptom_instructions / action_instructions.
  if (
    asPlainText(detail.instructions_given) &&
    !isUnknownValue(detail.instructions_given, detail.unknown_fields, "instructions_given")
  ) {
    preventionParts.push(
      formatDerivedDraftLine(
        EQUIPMENT_INSTRUCTIONS_LABEL,
        `${asPlainText(detail.instructions_given)} — הוראות שימוש בציוד בלבד (לבדיקת צוות); אין להסיק מינון משם הפריט`,
      ),
    );
  } else if (isUnknownValue(detail.instructions_given, detail.unknown_fields, "instructions_given")) {
    preventionParts.push(
      formatDerivedDraftLine(EQUIPMENT_INSTRUCTIONS_LABEL, UNKNOWN_ANSWER),
    );
  }
  if (detail.attachment_ids.length) {
    preventionParts.push(
      `${DERIVED_DRAFT_MARKER} | צורפו ${detail.attachment_ids.length} מסמכי ציוד/הנחיות (לבדיקת צוות)`,
    );
  }

  if (preventionParts.length) {
    next.prevention_and_equipment = preventionParts.join(" · ");
    next.completion_basis =
      next.completion_basis ||
      "טיוטה אוטומטית ממקור הורה — ממתין לבדיקה לפני אישור מסמך";
    next.section_field_origins = {
      ...(next.section_field_origins || {}),
      prevention_and_equipment: "import_draft",
    };
  }

  return next;
}

export type EquipmentValidationResult = {
  errors: string[];
  completionHints: string[];
};

/** Server+client enforcement for one condition's equipment block. */
export function validateEquipmentDetail(
  detail: ParentFormEquipmentDetail | null | undefined,
  scopeLabel: string,
  opts?: { requiredWhenConditionPresent?: boolean },
): EquipmentValidationResult {
  const errors: string[] = [];
  const completionHints: string[] = [];
  const required = opts?.requiredWhenConditionPresent !== false;

  if (!detail || !asPlainText(detail.needed)) {
    if (required) errors.push(`חסר: ${EQUIPMENT_NEEDED_QUESTION} (${scopeLabel})`);
    return { errors, completionHints };
  }

  if (isUnknownValue(detail.needed, detail.unknown_fields, "needed") || detail.needed === UNKNOWN_ANSWER) {
    completionHints.push(`${EQUIPMENT_NEEDED_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
    return { errors, completionHints };
  }

  const needed = parseYesNoNotProvided(detail.needed);
  if (needed === "unclear") {
    completionHints.push(`${EQUIPMENT_NEEDED_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
    return { errors, completionHints };
  }
  if (needed !== "yes") return { errors, completionHints };

  const itemTexts = detail.items.map((i) => asPlainText(i.description)).filter(Boolean);
  if (isUnknownValue("", detail.unknown_fields, "items")) {
    completionHints.push(`${EQUIPMENT_ITEMS_LABEL} (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (!itemTexts.length) {
    errors.push(`חסר: ${EQUIPMENT_ITEMS_LABEL} (${scopeLabel})`);
  }

  if (isUnknownValue(detail.brought_by, detail.unknown_fields, "brought_by")) {
    completionHints.push(`${EQUIPMENT_BROUGHT_BY_LABEL} (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (!asPlainText(detail.brought_by)) {
    errors.push(`חסר: ${EQUIPMENT_BROUGHT_BY_LABEL} (${scopeLabel})`);
  }

  if (
    isUnknownValue(
      detail.availability_responsibility,
      detail.unknown_fields,
      "availability_responsibility",
    )
  ) {
    completionHints.push(`${EQUIPMENT_AVAILABILITY_LABEL} (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (!asPlainText(detail.availability_responsibility)) {
    errors.push(`חסר: ${EQUIPMENT_AVAILABILITY_LABEL} (${scopeLabel})`);
  }

  if (isUnknownValue(detail.instructions_given, detail.unknown_fields, "instructions_given")) {
    completionHints.push(`${EQUIPMENT_INSTRUCTIONS_LABEL} (${scopeLabel}) — סומן לנדרש בירור`);
  }

  return { errors, completionHints };
}

/** Sync yes/no into flat import keys for draft compatibility. */
export function syncFlatEquipmentFields(
  needed: string,
  broughtBy: string,
): { equipment_needed: string; brings_equipment: string } {
  const neededYn = parseYesNoNotProvided(needed);
  const equipment_needed =
    neededYn === "yes" ? "כן" : neededYn === "no" ? "לא" : needed === UNKNOWN_ANSWER ? UNKNOWN_ANSWER : needed;
  const brings = inferBringsOwnFromArrangement(broughtBy);
  const brings_equipment =
    brings === "yes" ? "כן" : brings === "no" ? "לא" : brings === "unclear" ? UNKNOWN_ANSWER : "";
  return { equipment_needed, brings_equipment };
}
