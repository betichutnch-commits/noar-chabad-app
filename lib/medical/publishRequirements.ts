import { isContactVerifiedForPublish } from "@/lib/medical/contactChecks";
import {
  evaluateDocumentEquipmentCompleteness,
  isInsufficientSourceLabel,
  naModeFor,
  normalizeSourceCompare,
} from "@/lib/medical/publishGatePolicy";
import type {
  MedicalCondition,
  MedicalContact,
  MedicalFlag,
  MedicalYouthFile,
  PublishBlocker,
  YouthAffiliation,
} from "@/lib/medical/types";

export type RequirementStatusKind =
  | "completed"
  | "missing"
  | "needs_clarification"
  | "not_applicable";

export const REQUIREMENT_STATUS_LABELS: Record<RequirementStatusKind, string> = {
  completed: "הושלם",
  missing: "חסר",
  needs_clarification: "דורש בירור",
  not_applicable: "לא רלוונטי",
};

/** Red = blocking gap; yellow = advisory clarification. */
export function toneForRequirementStatus(
  status: RequirementStatusKind,
  severity: "blocking" | "advisory",
): "blocking" | "advisory" | null {
  if (status === "completed" || status === "not_applicable") return null;
  return severity === "blocking" ? "blocking" : "advisory";
}

export type RequirementKey =
  | "identity_affiliation"
  | "share"
  | "freshness"
  | "contact"
  | "open_flags"
  | "description"
  | "allergy_triggers"
  | "risk_severity"
  | "exposure_modes"
  | "prevention"
  | "event_recognition"
  | "action_instructions"
  | "equipment"
  | "activity_support"
  | "alternate_contact"
  | "school_aide_followup"
  | "unassigned_notes"
  | "past_events";

export type RequirementEvaluation = {
  key: RequirementKey;
  status: RequirementStatusKind;
  severity: "blocking" | "advisory";
  title: string;
  hint: string;
  conditionId?: string;
  code: string;
  naReasonRequired?: boolean;
};

function trim(value: string | null | undefined): string {
  return String(value || "").trim();
}

function naReason(condition: MedicalCondition, key: string): string {
  const fromMap = condition.na_reasons?.[key];
  if (trim(fromMap)) return trim(fromMap);
  return "";
}

function equipmentDescription(condition: MedicalCondition): string {
  if (trim(condition.equipment_description)) return trim(condition.equipment_description);
  const m = String(condition.prevention_and_equipment || "").match(/ציוד \(נוסח הורה\):\s*([^·]+)/);
  if (m?.[1]?.trim()) return m[1].trim();
  return trim(condition.prevention_and_equipment);
}

function equipmentLooksGeneric(text: string): boolean {
  if (!text) return true;
  if (/^(כן|לא|yes|no)$/i.test(text)) return true;
  const afterYesNo = text.replace(/^(כן|לא|yes|no)\s*[—\-–:]\s*/i, "");
  if (afterYesNo === text) return false;
  return afterYesNo.trim().length < 2;
}

export function hasDocumentedShare(file: Pick<
  MedicalYouthFile,
  "share_status" | "share_verification_basis" | "share_verified_at" | "share_verified_by"
>): boolean {
  return (
    file.share_status === "granted" &&
    Boolean(trim(file.share_verification_basis)) &&
    Boolean(file.share_verified_at) &&
    Boolean(trim(file.share_verified_by))
  );
}

export function hasDocumentedFreshness(file: Pick<
  MedicalYouthFile,
  | "freshness_status"
  | "freshness_verified_at"
  | "freshness_verification_basis"
  | "freshness_verified_by"
>): boolean {
  return (
    file.freshness_status === "verified_with_parent" &&
    Boolean(file.freshness_verified_at) &&
    Boolean(trim(file.freshness_verification_basis)) &&
    Boolean(trim(file.freshness_verified_by))
  );
}

export function isContactFullyDocumented(contact: MedicalContact): boolean {
  return (
    isContactVerifiedForPublish(contact) &&
    Boolean(contact.verified_at) &&
    Boolean(trim(contact.verification_basis)) &&
    Boolean(trim(contact.verified_by))
  );
}

function evaluateIdentity(
  file: Pick<
    MedicalYouthFile,
    | "first_name"
    | "last_name"
    | "identity_number"
    | "affiliations"
    | "identity_match_status"
    | "flags"
  >,
): RequirementEvaluation {
  const hasName = Boolean(trim(file.first_name) || trim(file.last_name));
  const hasActiveAff = (file.affiliations || []).some((a: YouthAffiliation) => a.is_active);
  const identityConflictFlag = (file.flags || []).some(
    (f) => f.status === "open" && f.code === "identity_conflict",
  );
  const statusConflict = file.identity_match_status === "conflict";

  if (identityConflictFlag || statusConflict) {
    return {
      key: "identity_affiliation",
      status: "needs_clarification",
      severity: "blocking",
      title: "סתירת זהות פתוחה",
      hint: "יש לפתור את סתירת הזהות לפני פרסום.",
      code: "identity_conflict_open",
    };
  }
  if (!hasName || !hasActiveAff) {
    return {
      key: "identity_affiliation",
      status: "missing",
      severity: "blocking",
      title: "זהות או שיוך ארגוני חסרים",
      hint: "נדרשים שם ברור ושיוך ארגוני פעיל.",
      code: "identity_or_affiliation_missing",
    };
  }
  return {
    key: "identity_affiliation",
    status: "completed",
    severity: "blocking",
    title: "זהות ושיוך",
    hint: "",
    code: "identity_affiliation_ok",
  };
}

function pushNaOutcome(
  out: RequirementEvaluation[],
  params: {
    condition: MedicalCondition;
    key: RequirementKey;
    naKey: Parameters<typeof naModeFor>[1];
    label: string;
    id: string;
    titleMissingReason: string;
    codeWithoutReason: string;
    codeNotAllowed: string;
    codeOk: string;
  },
): boolean {
  const mode = naModeFor(params.condition.condition_kind, params.naKey);
  if (mode === "never" || mode === "not_in_scope") {
    out.push({
      key: params.key,
      status: "missing",
      severity: "blocking",
      title: `לא ניתן לפטור «${params.label}» במצב זה`,
      hint: "יש להשלים את הדרישה. מסלול חריגים אינו פעיל כרגע.",
      conditionId: params.id,
      code: params.codeNotAllowed,
    });
    return true;
  }
  // reason mode
  const reason = naReason(params.condition, params.naKey);
  if (!reason) {
    out.push({
      key: params.key,
      status: "missing",
      severity: "blocking",
      title: params.titleMissingReason,
      hint: "נדרש נימוק מתועד ל«לא רלוונטי».",
      conditionId: params.id,
      code: params.codeWithoutReason,
      naReasonRequired: true,
    });
    return true;
  }
  out.push({
    key: params.key,
    status: "not_applicable",
    severity: "blocking",
    title: "לא רלוונטי מתועד",
    hint: reason,
    conditionId: params.id,
    code: params.codeOk,
  });
  return true;
}

function evaluateConditionRequirements(condition: MedicalCondition): RequirementEvaluation[] {
  if (condition.provenance === "internal_note") return [];
  const label = trim(condition.description_raw) || condition.condition_kind;
  const out: RequirementEvaluation[] = [];
  const id = condition.id;
  const kind = condition.condition_kind;

  // Description
  if (!trim(condition.description_raw)) {
    out.push({
      key: "description",
      status: "missing",
      severity: "blocking",
      title: `חסר תיאור ברור למצב «${label || kind}»`,
      hint: "מלאו תיאור מצב כפי שנמסר מהמקור.",
      conditionId: id,
      code: "condition_description_missing",
    });
  } else {
    out.push({
      key: "description",
      status: "completed",
      severity: "blocking",
      title: "תיאור מצב",
      hint: "",
      conditionId: id,
      code: "condition_description_ok",
    });
  }

  // Allergy triggers
  if (kind === "allergy") {
    if (!trim(condition.triggers_raw)) {
      out.push({
        key: "allergy_triggers",
        status: "missing",
        severity: "blocking",
        title: `חסרה רשימת חומרים אלרגניים עבור «${label}»`,
        hint: "ציינו את החומרים כפי שנמסרו. אין להסיק.",
        conditionId: id,
        code: "allergy_triggers_missing",
      });
    } else {
      out.push({
        key: "allergy_triggers",
        status: "completed",
        severity: "blocking",
        title: "חומרים אלרגניים",
        hint: "",
        conditionId: id,
        code: "allergy_triggers_ok",
      });
    }
  }

  // Risk severity
  const lt = condition.life_threatening;
  if (lt === "not_provided" || lt === "unclear") {
    out.push({
      key: "risk_severity",
      status: lt === "unclear" ? "needs_clarification" : "missing",
      severity: "blocking",
      title: `חומרת הסיכון ל«${label}» אינה מפורשת`,
      hint: "בחרו כן/לא לפי המקור. אין להסיק מתסמינים או מציוד.",
      conditionId: id,
      code: "risk_severity_unclear",
    });
  } else if (lt === "not_applicable") {
    pushNaOutcome(out, {
      condition,
      key: "risk_severity",
      naKey: "risk_severity",
      label,
      id,
      titleMissingReason: `סומן «לא רלוונטי» לחומרה בלי נימוק («${label}»)`,
      codeWithoutReason: "risk_severity_na_without_reason",
      codeNotAllowed: "risk_severity_na_not_allowed",
      codeOk: "risk_severity_na",
    });
  } else if (lt === "yes" || lt === "no") {
    const sourceText = trim(condition.risk_determination_source);
    const sourceKind = trim(condition.risk_source_kind);
    const sourceAt = trim(condition.risk_source_at);
    const linked =
      Boolean(sourceKind) &&
      ["parent_report", "medical_document", "documented_completion"].includes(sourceKind) &&
      !isInsufficientSourceLabel(sourceText) &&
      Boolean(sourceAt || trim(condition.completion_basis));
    if (!linked) {
      out.push({
        key: "risk_severity",
        status: "missing",
        severity: "blocking",
        title: `חסר קישור מקור מתועד לחומרת הסיכון («${label}»)`,
        hint: "קשרו לדיווח הורה / מסמך רפואי / השלמה מתועדת: סוג מקור, תיאור מזהה (לא רק «מסמך»), ומועד או בסיס השלמה.",
        conditionId: id,
        code: "risk_source_missing",
      });
    } else {
      out.push({
        key: "risk_severity",
        status: "completed",
        severity: "blocking",
        title: "חומרת סיכון",
        hint: "",
        conditionId: id,
        code: "risk_severity_ok",
      });
    }
  }

  // Exposure (allergy only) — no N/A path
  if (kind === "allergy") {
    const exposure = trim(condition.exposure_modes);
    const triggers = trim(condition.triggers_raw);
    if (!exposure) {
      out.push({
        key: "exposure_modes",
        status: "missing",
        severity: "blocking",
        title: `חסרות דרכי חשיפה עבור «${label}»`,
        hint: "ציינו אכילה / מגע / שאיפה וכו׳ לפי המקור. שם החומר אינו דרך חשיפה.",
        conditionId: id,
        code: "missing_exposure_modes",
      });
    } else if (triggers && normalizeSourceCompare(exposure) === normalizeSourceCompare(triggers)) {
      out.push({
        key: "exposure_modes",
        status: "needs_clarification",
        severity: "blocking",
        title: `דרך החשיפה זהה לשם החומר («${label}»)`,
        hint: "שם חומר אינו תשובה לדרך חשיפה. מלאו אופן חשיפה ממקור.",
        conditionId: id,
        code: "exposure_equals_trigger",
      });
    } else {
      out.push({
        key: "exposure_modes",
        status: "completed",
        severity: "blocking",
        title: "דרכי חשיפה",
        hint: "",
        conditionId: id,
        code: "exposure_modes_ok",
      });
    }
  }

  // Prevention
  const preventionNa = naReason(condition, "prevention");
  if (condition.prevention_status === "not_needed" || condition.prevention_status === "not_applicable") {
    if (!preventionNa && !trim(condition.prevention_and_equipment)) {
      out.push({
        key: "prevention",
        status: "missing",
        severity: "blocking",
        title: `סומן שאין צורך במניעה בלי תיעוד («${label}»)`,
        hint: "תעדו במפורש שאין צורך בהתאמה מיוחדת, עם מקור.",
        conditionId: id,
        code: "prevention_not_needed_undocumented",
        naReasonRequired: true,
      });
    } else {
      out.push({
        key: "prevention",
        status: "not_applicable",
        severity: "blocking",
        title: "מניעה לא נדרשת",
        hint: preventionNa || trim(condition.prevention_and_equipment),
        conditionId: id,
        code: "prevention_na",
      });
    }
  } else if (!trim(condition.prevention_and_equipment)) {
    out.push({
      key: "prevention",
      status: "missing",
      severity: "blocking",
      title: `חסר פירוט מניעה והיערכות («${label}»)`,
      hint: "מלאו מה הצוות צריך למנוע, להכין או להתאים — או תעדו שאין צורך עם מקור.",
      conditionId: id,
      code: "prevention_missing",
    });
  } else {
    out.push({
      key: "prevention",
      status: "completed",
      severity: "blocking",
      title: "מניעה והיערכות",
      hint: "",
      conditionId: id,
      code: "prevention_ok",
    });
  }

  // Event recognition
  if (condition.event_recognition_status === "not_applicable") {
    pushNaOutcome(out, {
      condition,
      key: "event_recognition",
      naKey: "event_recognition",
      label,
      id,
      titleMissingReason: `סימני זיהוי סומנו לא רלוונטיים בלי נימוק («${label}»)`,
      codeWithoutReason: "event_recognition_na_without_reason",
      codeNotAllowed: "event_recognition_na_not_allowed",
      codeOk: "event_recognition_na",
    });
  } else if (!trim(condition.event_recognition_signs)) {
    out.push({
      key: "event_recognition",
      status: "missing",
      severity: "blocking",
      title: `חסרים סימנים לזיהוי אירוע לצוות («${label}»)`,
      hint: "ציינו סימנים שהצוות צריך לזהות לפי המידע שנמסר.",
      conditionId: id,
      code: "event_recognition_missing",
    });
  } else {
    out.push({
      key: "event_recognition",
      status: "completed",
      severity: "blocking",
      title: "זיהוי אירוע",
      hint: "",
      conditionId: id,
      code: "event_recognition_ok",
    });
  }

  // Action instructions — source kind + date + identifying origin text
  if (condition.action_instructions_status === "not_applicable") {
    pushNaOutcome(out, {
      condition,
      key: "action_instructions",
      naKey: "action_instructions",
      label,
      id,
      titleMissingReason: `הנחיות פעולה סומנו לא רלוונטיות בלי נימוק («${label}»)`,
      codeWithoutReason: "action_instructions_na_without_reason",
      codeNotAllowed: "action_instructions_na_not_allowed",
      codeOk: "action_instructions_na",
    });
  } else if (!trim(condition.symptom_instructions)) {
    out.push({
      key: "action_instructions",
      status: "missing",
      severity: "blocking",
      title: `חסרות הנחיות פעולה במקרה אירוע («${label}»)`,
      hint: "מלאו הנחיות לפי המקור בלבד. אין לייצר טיפול, תרופות או מינונים.",
      conditionId: id,
      code: "action_instructions_missing",
    });
  } else {
    const kindOk = ["parent_said", "from_document", "other"].includes(
      String(condition.action_instructions_source_kind || ""),
    );
    const atOk = Boolean(trim(condition.action_instructions_source_at));
    const originOk = !isInsufficientSourceLabel(condition.symptom_instructions_origin);
    if (!kindOk || !atOk || !originOk) {
      out.push({
        key: "action_instructions",
        status: "missing",
        severity: "blocking",
        title: `חסר מקור מזוהה ומועד להנחיות הפעולה («${label}»)`,
        hint: "נדרשים סוג מקור, מועד מקור, ותיאור מזהה (לא רק «מסמך» / «דיווח הורה»).",
        conditionId: id,
        code: "action_instructions_source_incomplete",
      });
    } else {
      out.push({
        key: "action_instructions",
        status: "completed",
        severity: "blocking",
        title: "הנחיות פעולה",
        hint: "",
        conditionId: id,
        code: "action_instructions_ok",
      });
    }
  }

  // Equipment — document layer only. Exemption only when explicitly not required (`no` / documented N/A).
  // `equipment_needed=yes` always requires details; na_reasons never overrides a "yes".
  const eq = condition.equipment_needed;
  if (eq === "not_provided" || eq === "unclear") {
    out.push({
      key: "equipment",
      status: eq === "unclear" ? "needs_clarification" : "missing",
      severity: "blocking",
      title: `לא ברור אם נדרש ציוד/טיפול («${label}»)`,
      hint: "סמנו נדרש או לא נדרש במפורש. «לא נמסר» חוסם פרסום.",
      conditionId: id,
      code: "equipment_needed_unclear",
    });
  } else if (eq === "yes") {
    const desc = equipmentDescription(condition);
    const parts = evaluateDocumentEquipmentCompleteness({
      description: desc,
      bringsOwn: condition.brings_own_equipment,
      responsibility: condition.equipment_availability_checker,
    });
    const missingParts: string[] = [];
    if (!parts.descriptionOk) missingParts.push("מהו הציוד/הטיפול שנדרש");
    if (!parts.whoBringsOk) missingParts.push("מי מביא (סידור אחריות)");
    if (!parts.responsibilityOk) missingParts.push("מי אחראי לוודא זמינות (סידור ארגוני)");
    if (condition.equipment_training_required === "yes" && !trim(condition.equipment_training_plan)) {
      missingParts.push("היערכות להכשרה/הוראות שימוש");
    }
    if (missingParts.length) {
      out.push({
        key: "equipment",
        status: "missing",
        severity: "blocking",
        title: `חסר פירוט דרישות ציוד/סידור אחריות («${label}»)`,
        hint: `סומן שנדרש ציוד — יש להשלים: ${missingParts.join(" · ")}. פטור/נימוק N/A אינו עוקף תשובת «נדרש».`,
        conditionId: id,
        code: "equipment_details_missing",
      });
    } else {
      out.push({
        key: "equipment",
        status: "completed",
        severity: "blocking",
        title: "ציוד וטיפול (מסמך)",
        hint: "",
        conditionId: id,
        code: "equipment_ok",
      });
      if (equipmentLooksGeneric(desc)) {
        out.push({
          key: "equipment",
          status: "needs_clarification",
          severity: "advisory",
          title: `תיאור ציוד נראה כללי («${label}»)`,
          hint: "מומלץ לפרט לפי המקור. אזהרה בלבד — לא חוסם פרסום.",
          conditionId: id,
          code: "equipment_description_generic",
        });
      }
    }
  } else if (eq === "no") {
    out.push({
      key: "equipment",
      status: "completed",
      severity: "blocking",
      title: "ציוד לא נדרש (מתועד)",
      hint: "",
      conditionId: id,
      code: "equipment_not_needed",
    });
  } else if (eq === "not_applicable") {
    const reason = naReason(condition, "equipment");
    if (!reason) {
      out.push({
        key: "equipment",
        status: "missing",
        severity: "blocking",
        title: `ציוד סומן לא רלוונטי בלי נימוק («${label}»)`,
        hint: "פטור מותר רק עם תיעוד מפורש שאינו נדרש. אם נדרש — סמנו «כן» והשלימו פרטים.",
        conditionId: id,
        code: "equipment_na_without_reason",
        naReasonRequired: true,
      });
    } else {
      out.push({
        key: "equipment",
        status: "not_applicable",
        severity: "blocking",
        title: "ציוד לא רלוונטי (מתועד שאינו נדרש)",
        hint: reason,
        conditionId: id,
        code: "equipment_na",
      });
    }
  }

  // Activity support — distinguish not needed vs not checked
  const support = condition.activity_support_needed || "not_provided";
  if (condition.school_aide === "yes" && (support === "not_provided" || support === "unclear")) {
    out.push({
      key: "activity_support",
      status: "missing",
      severity: "blocking",
      title: `דווחה סייעת בביה״ס — חסרה הכרעה מתועדת על צורכי פעילות («${label}»)`,
      hint: "סמנו במפורש «נדרשת» או «לא נדרשת» השגחה בפעילות. אין להסיק אוטומטית שנדרשת סייעת בסניף.",
      conditionId: id,
      code: "activity_support_decision_required",
    });
  } else if (support === "yes") {
    if (!trim(condition.activity_support_notes)) {
      out.push({
        key: "activity_support",
        status: "missing",
        severity: "blocking",
        title: `נדרשת השגחה/סיוע בפעילות אך חסר פירוט («${label}»)`,
        hint: "ציינו מהי העזרה הנדרשת ומי אחראי לספק אותה.",
        conditionId: id,
        code: "activity_support_missing",
      });
    } else {
      out.push({
        key: "activity_support",
        status: "completed",
        severity: "blocking",
        title: "השגחה בפעילות",
        hint: "",
        conditionId: id,
        code: "activity_support_ok",
      });
    }
  } else if (support === "no" || support === "not_applicable") {
    out.push({
      key: "activity_support",
      status: support === "not_applicable" ? "not_applicable" : "completed",
      severity: "blocking",
      title: "השגחה בפעילות — לא נדרשת (מתועד)",
      hint: "",
      conditionId: id,
      code: "activity_support_not_needed",
    });
  }
  // support === not_provided without school_aide=yes → not checked, not blocking

  // Unassigned notes — advisory
  if (trim(condition.notes_raw)) {
    const notes = trim(condition.notes_raw);
    const alreadyInDoc =
      (condition.prevention_and_equipment || "").includes(notes) ||
      (condition.exposure_modes || "").includes(notes) ||
      (condition.past_events_background || "").includes(notes) ||
      (condition.symptom_instructions || "").includes(notes) ||
      (condition.event_recognition_signs || "").includes(notes);
    if (!alreadyInDoc) {
      out.push({
        key: "unassigned_notes",
        status: "needs_clarification",
        severity: "advisory",
        title: `הערות הורה ממתינות לבדיקה («${label}»)`,
        hint: "השאירו נגישות לבדיקה או שייכו לסעיף מתאים. לא חוסם פרסום.",
        conditionId: id,
        code: "unassigned_notes",
      });
    }
  }

  const past = trim(condition.past_events_background);
  if (past && past.length < 8 && !/לא היו|אין אירוע|לא קרה/i.test(past)) {
    out.push({
      key: "past_events",
      status: "needs_clarification",
      severity: "advisory",
      title: `רקע אירועים חלקי («${label}»)`,
      hint: "אם חסרים פרטים מהותיים — השלימו מול המקור. «לא היו אירועים בעבר» היא תשובה תקינה.",
      conditionId: id,
      code: "past_events_sparse",
    });
  }

  return out;
}

export function evaluatePublishRequirements(
  file: Pick<
    MedicalYouthFile,
    | "first_name"
    | "last_name"
    | "identity_number"
    | "identity_match_status"
    | "affiliations"
    | "share_status"
    | "share_verified_at"
    | "share_verified_by"
    | "share_verification_basis"
    | "freshness_status"
    | "freshness_verified_at"
    | "freshness_verified_by"
    | "freshness_verification_basis"
    | "contacts"
    | "flags"
    | "conditions"
  >,
): RequirementEvaluation[] {
  const out: RequirementEvaluation[] = [];

  out.push(evaluateIdentity(file));

  if (!hasDocumentedShare(file)) {
    out.push({
      key: "share",
      status: "missing",
      severity: "blocking",
      title: "תיעוד אישור שיתוף מההורה",
      hint: "נדרש אישור שיתוף מתועד: מקור, מועד, מול מי ומה אושר.",
      code: "share_status_not_granted",
    });
  } else {
    out.push({
      key: "share",
      status: "completed",
      severity: "blocking",
      title: "אישור שיתוף",
      hint: "",
      code: "share_ok",
    });
  }

  if (!hasDocumentedFreshness(file)) {
    out.push({
      key: "freshness",
      status: "missing",
      severity: "blocking",
      title: "אימות שהמידע עדכני",
      hint: "נדרש אימות עדכניות מתועד מול ההורה: מקור, מועד, מול מי ומה אומת.",
      code: "freshness_not_verified",
    });
  } else {
    out.push({
      key: "freshness",
      status: "completed",
      severity: "blocking",
      title: "עדכניות",
      hint: "",
      code: "freshness_ok",
    });
  }

  const verified = file.contacts.filter(isContactFullyDocumented);
  if (verified.length < 1) {
    out.push({
      key: "contact",
      status: "missing",
      severity: "blocking",
      title: "השלמה ואימות של איש קשר לחירום",
      hint: "נדרש לפחות איש קשר אחד עם שם, קרבה, טלפון תקין ותיעוד אימות.",
      code: "no_verified_contact",
    });
  } else {
    out.push({
      key: "contact",
      status: "completed",
      severity: "blocking",
      title: "איש קשר לחירום",
      hint: "",
      code: "contact_ok",
    });
    if (verified.length === 1) {
      out.push({
        key: "alternate_contact",
        status: "needs_clarification",
        severity: "advisory",
        title: "מומלץ איש קשר חלופי",
        hint: "שני אנשי קשר אינם חובה ארגונית כרגע — אך כדאי להשלים חלופי.",
        code: "alternate_contact_suggested",
      });
    }
  }

  const blockingFlags = (file.flags || []).filter(
    (f: MedicalFlag) => f.status === "open" && f.code !== "call_requested",
  );
  const undocumentedResolved = (file.flags || []).filter(
    (f) =>
      f.status === "resolved" &&
      f.code !== "call_requested" &&
      (!f.resolution_note || !String(f.resolution_note).trim()),
  );
  if (blockingFlags.length > 0 || undocumentedResolved.length > 0) {
    out.push({
      key: "open_flags",
      status: "needs_clarification",
      severity: "blocking",
      title: "קיימים חוסרים חוסמים או סגירה ללא תיעוד",
      hint: "סגרו דגלים חוסמים עם תיעוד פתרון.",
      code: "blocking_open_flags",
    });
  }

  for (const condition of file.conditions || []) {
    if (condition.is_active === false) continue;
    out.push(...evaluateConditionRequirements(condition));
  }

  return out;
}

export function computeDocumentPublishBlockers(
  file: Parameters<typeof evaluatePublishRequirements>[0],
): PublishBlocker[] {
  const evals = evaluatePublishRequirements(file);
  const blockers: PublishBlocker[] = [];
  const byCode = new Map<string, RequirementEvaluation[]>();

  for (const e of evals) {
    if (e.severity !== "blocking") continue;
    if (e.status === "completed" || e.status === "not_applicable") continue;
    const list = byCode.get(e.code) || [];
    list.push(e);
    byCode.set(e.code, list);
  }

  const flagEvals = byCode.get("blocking_open_flags");
  if (flagEvals) {
    const flags = (file.flags || [])
      .filter((f) => f.status === "open" && f.code !== "call_requested")
      .map((f) => ({ id: f.id, code: f.code, explanation: f.explanation }));
    blockers.push({
      code: "blocking_open_flags",
      message: flagEvals[0].hint || flagEvals[0].title,
      flags,
    });
    byCode.delete("blocking_open_flags");
  }

  for (const code of [
    "share_status_not_granted",
    "freshness_not_verified",
    "no_verified_contact",
    "identity_conflict_open",
    "identity_or_affiliation_missing",
  ]) {
    const list = byCode.get(code);
    if (!list?.length) continue;
    blockers.push({ code, message: list[0].title });
    byCode.delete(code);
  }

  for (const [, list] of byCode) {
    for (const e of list) {
      blockers.push({
        code: e.code,
        message: e.title,
        condition_id: e.conditionId,
      });
    }
  }

  return blockers;
}

export function requirementFocusId(e: RequirementEvaluation): string {
  const cid = e.conditionId;
  switch (e.key) {
    case "share":
      return "medical-complete-share";
    case "freshness":
      return "medical-complete-freshness";
    case "contact":
    case "alternate_contact":
      return "medical-complete-contacts";
    case "open_flags":
    case "identity_affiliation":
      return "medical-complete-flags";
    case "exposure_modes":
      return cid ? `medical-complete-exposure-${cid}` : "medical-complete-flags";
    case "equipment":
      return cid ? `medical-complete-equipment-${cid}` : "medical-complete-flags";
    case "event_recognition":
      return cid ? `medical-complete-recognition-${cid}` : "medical-complete-flags";
    case "action_instructions":
      return cid ? `medical-complete-action-${cid}` : "medical-complete-flags";
    case "prevention":
      return cid ? `medical-complete-prevention-${cid}` : "medical-complete-flags";
    case "risk_severity":
      return cid ? `medical-complete-risk-${cid}` : "medical-complete-flags";
    case "description":
    case "allergy_triggers":
      return cid ? `medical-complete-description-${cid}` : "medical-complete-flags";
    case "activity_support":
    case "school_aide_followup":
      return cid ? `medical-complete-support-${cid}` : "medical-complete-flags";
    case "unassigned_notes":
      return cid ? `medical-complete-notes-${cid}` : "medical-complete-flags";
    case "past_events":
      return cid ? `medical-complete-past-${cid}` : "medical-complete-flags";
    default:
      return "medical-complete-flags";
  }
}
