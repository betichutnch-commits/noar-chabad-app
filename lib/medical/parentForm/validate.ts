import { asPlainText, parseYesNoNotProvided } from "@/lib/medical/import/normalizeAnswers";
import {
  FRESHNESS_DECLARATION_QUESTION,
  conditionBlockTitleLabel,
  validateConditionBlock,
} from "@/lib/medical/parentForm/conditionBlock";
import {
  OTHER_MEDICAL_PROMPT_QUESTION,
  UNKNOWN_ANSWER,
  sanitizeParentFormAnswers,
  type ParentFormAnswers,
} from "@/lib/medical/parentForm/types";

export type ParentFormValidation = {
  ok: boolean;
  errors: string[];
  needsCompletion: boolean;
  completionHints: string[];
};

function isUnknown(answers: ParentFormAnswers, key: string, value: string): boolean {
  if (answers.unknown_fields.includes(key)) return true;
  const v = value.trim();
  return v === UNKNOWN_ANSWER || v === "לא ידוע" || v === "נדרש בירור";
}

function requireField(
  answers: ParentFormAnswers,
  key: string,
  label: string,
  value: string,
  errors: string[],
  completionHints: string[],
  opts?: { allowUnknown?: boolean },
) {
  const text = asPlainText(value);
  if (isUnknown(answers, key, text)) {
    if (opts?.allowUnknown === false) {
      errors.push(`${label}: לא ניתן לסמן „לא ידוע” בשדה זה`);
      return;
    }
    completionHints.push(`${label} — סומן לנדרש בירור`);
    return;
  }
  if (!text) {
    errors.push(`חסר: ${label}`);
  }
}

/**
 * Server + client shared validation.
 * Unknown is allowed on clinical fields → completion hints (blocks publish later).
 */
export function validateParentFormAnswers(answersIn: ParentFormAnswers): ParentFormValidation {
  const answers = sanitizeParentFormAnswers(answersIn);
  const errors: string[] = [];
  const completionHints: string[] = [];
  const f = answers.fields;

  requireField(answers, "filler_name", "שם ההורה הממלא", f.filler_name || "", errors, completionHints, {
    allowUnknown: false,
  });
  requireField(answers, "filler_phone", "טלפון נייד של ההורה", f.filler_phone || "", errors, completionHints, {
    allowUnknown: false,
  });
  requireField(answers, "first_name", "שם פרטי של החניכה", f.first_name || "", errors, completionHints, {
    allowUnknown: false,
  });
  requireField(answers, "last_name", "שם משפחה של החניכה", f.last_name || "", errors, completionHints, {
    allowUnknown: false,
  });
  requireField(answers, "consent_raw", "אישור שיתוף עם הצוות", f.consent_raw || "", errors, completionHints, {
    allowUnknown: false,
  });

  const phoneDigits = String(f.filler_phone || "").replace(/\D/g, "");
  if (phoneDigits && phoneDigits.length < 9) {
    errors.push("מספר הטלפון של ההורה אינו תקין (לפחות 9 ספרות)");
  }

  const consent = asPlainText(f.consent_raw).toLowerCase();
  if (consent && (consent.includes("לא מאשר") || consent === "לא")) {
    // Allowed — staff review.
  } else if (consent && !(consent.includes("מאשר") || consent.includes("מסכים") || consent === "כן")) {
    completionHints.push("נוסח אישור השיתוף דורש בדיקת צוות");
  }

  requireField(
    answers,
    "freshness_declaration",
    FRESHNESS_DECLARATION_QUESTION,
    answers.freshness_declaration || "",
    errors,
    completionHints,
    { allowUnknown: true },
  );

  const hasAllergy = parseYesNoNotProvided(f.has_allergy_yes_no);
  if (hasAllergy === "not_provided" && !isUnknown(answers, "has_allergy_yes_no", f.has_allergy_yes_no || "")) {
    errors.push("חסר: האם יש אלרגיה?");
  } else if (hasAllergy === "unclear" || isUnknown(answers, "has_allergy_yes_no", f.has_allergy_yes_no || "")) {
    completionHints.push("שאלת האלרגיה סומנה לנדרש בירור");
  } else if (hasAllergy === "yes") {
    if (!answers.allergies.length) {
      errors.push("חסר: יש להוסיף לפחות אלרגיה אחת עם פרטים");
    }
    for (const [idx, block] of answers.allergies.entries()) {
      const label = conditionBlockTitleLabel("allergy", block, idx);
      const v = validateConditionBlock(block, label, { kind: "allergy", requireExposure: true });
      errors.push(...v.errors);
      completionHints.push(...v.completionHints);
    }
  }

  const otherPrompt = parseYesNoNotProvided(f.other_sensitivity_prompt);
  if (
    otherPrompt === "not_provided" &&
    !isUnknown(answers, "other_sensitivity_prompt", f.other_sensitivity_prompt || "")
  ) {
    errors.push(`חסר: ${OTHER_MEDICAL_PROMPT_QUESTION}`);
  } else if (
    otherPrompt === "unclear" ||
    isUnknown(answers, "other_sensitivity_prompt", f.other_sensitivity_prompt || "")
  ) {
    completionHints.push(`${OTHER_MEDICAL_PROMPT_QUESTION} — סומן לנדרש בירור`);
  } else if (otherPrompt === "yes") {
    if (!answers.other_conditions.length) {
      errors.push("חסר: יש להוסיף לפחות מצב רפואי נוסף אחד עם פרטים");
    }
    for (const [idx, block] of answers.other_conditions.entries()) {
      const label = conditionBlockTitleLabel("other", block, idx);
      const v = validateConditionBlock(block, label, { kind: "other" });
      errors.push(...v.errors);
      completionHints.push(...v.completionHints);
    }
  }

  requireField(
    answers,
    "emergency_phones_raw",
    "טלפונים לחירום",
    f.emergency_phones_raw || "",
    errors,
    completionHints,
    { allowUnknown: true },
  );

  return {
    ok: errors.length === 0,
    errors,
    needsCompletion: completionHints.length > 0,
    completionHints,
  };
}
