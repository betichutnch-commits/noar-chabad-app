import { asPlainText, parseYesNoNotProvided } from "@/lib/medical/import/normalizeAnswers";
import {
  emptyEquipmentDetail,
  asEquipmentDetail,
  validateEquipmentDetail,
  type ParentFormEquipmentDetail,
} from "@/lib/medical/parentForm/equipment";

const UNKNOWN_ANSWER = "לא ידוע / נדרש בירור";

export const EVENT_SIGNS_QUESTION = "אילו סימנים או תסמינים עלולים להופיע אצל ילדכם?";
export const SELF_RECOGNIZE_QUESTION = "האם ילדכם יודע לזהות שמתחילים תסמינים?";
export const ACTION_INSTRUCTIONS_QUESTION =
  "מהן ההנחיות שנמסרו לצוות במקרה של הופעת תסמינים?";
export const PREVENTION_QUESTION = "מהן הנחיות המניעה שנמסרו (אם יש)?";
export const FRESHNESS_DECLARATION_QUESTION =
  "האם המידע בשאלון זה עדכני למיטב ידיעתכם נכון להיום?";

/** One allergy or other-medical block — equipment/instructions never shared across blocks. */
export type ParentFormConditionBlock = {
  id: string;
  /** Allergy allergen/triggers, or other condition name/description. */
  title: string;
  life_threatening: string;
  exposure_modes: string;
  avoid: string;
  past_reactions: string;
  prevention_notes: string;
  /** → event_recognition_signs */
  event_recognition_signs: string;
  /** → recognizes_symptoms (yes/no/unknown) */
  recognizes_symptoms: string;
  /** → symptom_instructions + source metadata */
  action_instructions: string;
  equipment: ParentFormEquipmentDetail;
  unknown_fields: string[];
};

export function newConditionBlock(
  partial?: Partial<ParentFormConditionBlock>,
): ParentFormConditionBlock {
  return {
    id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: "",
    life_threatening: "",
    exposure_modes: "",
    avoid: "",
    past_reactions: "",
    prevention_notes: "",
    event_recognition_signs: "",
    recognizes_symptoms: "",
    action_instructions: "",
    equipment: emptyEquipmentDetail(),
    unknown_fields: [],
    ...partial,
  };
}

export function asConditionBlock(raw: unknown): ParentFormConditionBlock {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return newConditionBlock();
  }
  const o = raw as Record<string, unknown>;
  const equipment =
    asEquipmentDetail(o.equipment) ||
    emptyEquipmentDetail({
      needed: String(o.equipment_needed || ""),
      brought_by: String(o.brings_equipment || ""),
    });
  return newConditionBlock({
    id: String(o.id || newConditionBlock().id),
    title: String(o.title || o.description || o.triggers || ""),
    life_threatening: String(o.life_threatening || ""),
    exposure_modes: String(o.exposure_modes || ""),
    avoid: String(o.avoid || ""),
    past_reactions: String(o.past_reactions || ""),
    prevention_notes: String(o.prevention_notes || ""),
    event_recognition_signs: String(o.event_recognition_signs || ""),
    recognizes_symptoms: String(o.recognizes_symptoms || ""),
    action_instructions: String(o.action_instructions || ""),
    equipment,
    unknown_fields: Array.isArray(o.unknown_fields) ? o.unknown_fields.map(String) : [],
  });
}

function isUnknown(block: ParentFormConditionBlock, key: string, value: string): boolean {
  if (block.unknown_fields.includes(key)) return true;
  const v = value.trim();
  return v === UNKNOWN_ANSWER || v === "לא ידוע" || v === "נדרש בירור";
}

export function conditionBlockTitleLabel(
  kind: "allergy" | "other",
  block: ParentFormConditionBlock,
  index: number,
): string {
  const name = asPlainText(block.title);
  if (kind === "allergy") {
    if (name) return `אלרגיה: ${name}`;
    return index === 0 ? "פרטי האלרגיה" : "אלרגיה נוספת";
  }
  if (name) return `פרטי המצב הרפואי: ${name}`;
  return index === 0 ? "פרטי המצב הרפואי" : "פרטי מצב רפואי נוסף";
}

export type ConditionBlockValidation = {
  errors: string[];
  completionHints: string[];
};

export function validateConditionBlock(
  block: ParentFormConditionBlock,
  scopeLabel: string,
  opts: { kind: "allergy" | "other"; requireExposure?: boolean },
): ConditionBlockValidation {
  const errors: string[] = [];
  const completionHints: string[] = [];

  if (isUnknown(block, "title", block.title)) {
    completionHints.push(
      `${opts.kind === "allergy" ? "חומרים לאלרגיה" : "מהו המצב הרפואי"} (${scopeLabel}) — סומן לנדרש בירור`,
    );
  } else if (!asPlainText(block.title)) {
    errors.push(
      `חסר: ${opts.kind === "allergy" ? "לאילו מוצרים/חומרים" : "מהו המצב הרפואי"} (${scopeLabel})`,
    );
  }

  if (isUnknown(block, "life_threatening", block.life_threatening)) {
    completionHints.push(`מסכן חיים (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (opts.kind === "allergy" && !asPlainText(block.life_threatening)) {
    errors.push(`חסר: מסכנת חיים? (${scopeLabel})`);
  }

  if (opts.requireExposure) {
    if (isUnknown(block, "exposure_modes", block.exposure_modes)) {
      completionHints.push(`אופן החשיפה (${scopeLabel}) — סומן לנדרש בירור`);
    }
  }

  if (isUnknown(block, "event_recognition_signs", block.event_recognition_signs)) {
    completionHints.push(`${EVENT_SIGNS_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (!asPlainText(block.event_recognition_signs)) {
    errors.push(`חסר: ${EVENT_SIGNS_QUESTION} (${scopeLabel})`);
  }

  if (isUnknown(block, "recognizes_symptoms", block.recognizes_symptoms)) {
    completionHints.push(`${SELF_RECOGNIZE_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (!asPlainText(block.recognizes_symptoms)) {
    errors.push(`חסר: ${SELF_RECOGNIZE_QUESTION} (${scopeLabel})`);
  } else if (parseYesNoNotProvided(block.recognizes_symptoms) === "unclear") {
    completionHints.push(`${SELF_RECOGNIZE_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
  }

  if (isUnknown(block, "action_instructions", block.action_instructions)) {
    completionHints.push(`${ACTION_INSTRUCTIONS_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
  } else if (!asPlainText(block.action_instructions)) {
    errors.push(`חסר: ${ACTION_INSTRUCTIONS_QUESTION} (${scopeLabel})`);
  }

  if (isUnknown(block, "prevention_notes", block.prevention_notes)) {
    completionHints.push(`${PREVENTION_QUESTION} (${scopeLabel}) — סומן לנדרש בירור`);
  }

  if (isUnknown(block, "past_reactions", block.past_reactions)) {
    completionHints.push(`תגובות בעבר (${scopeLabel}) — סומן לנדרש בירור`);
  }

  const eq = validateEquipmentDetail(block.equipment, scopeLabel);
  errors.push(...eq.errors);
  completionHints.push(...eq.completionHints);

  return { errors, completionHints };
}

export function blockHasContent(block: ParentFormConditionBlock): boolean {
  return Boolean(
    asPlainText(block.title) ||
      asPlainText(block.life_threatening) ||
      asPlainText(block.exposure_modes) ||
      asPlainText(block.avoid) ||
      asPlainText(block.past_reactions) ||
      asPlainText(block.prevention_notes) ||
      asPlainText(block.event_recognition_signs) ||
      asPlainText(block.recognizes_symptoms) ||
      asPlainText(block.action_instructions) ||
      asPlainText(block.equipment.needed) ||
      block.equipment.items.some((i) => asPlainText(i.description)),
  );
}
