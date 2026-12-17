import type {
  MedicalAnswerValue,
  MedicalFreshnessStatus,
  MedicalShareStatus,
  MedicalTreatmentStatus,
} from "@/lib/medical/types";

export const TREATMENT_STATUS_LABELS: Record<MedicalTreatmentStatus, string> = {
  new: "חדש",
  in_review: "בבדיקה",
  waiting_completion: "ממתין להשלמה",
  ready_to_approve: "מוכן לאישור",
  approved: "מאושר",
};

export const FRESHNESS_STATUS_LABELS: Record<MedicalFreshnessStatus, string> = {
  not_verified: "עדכניות לא אומתה",
  verified_with_parent: "אושרה מול הורה",
  needs_update: "נדרש עדכון",
};

export const SHARE_STATUS_LABELS: Record<MedicalShareStatus, string> = {
  granted: "התקבל אישור שיתוף",
  not_granted: "לא ניתן אישור שיתוף",
  needs_review: "שיתוף דורש בדיקה",
  unclear: "סטטוס שיתוף לא ברור",
};

export const ANSWER_VALUE_LABELS: Record<MedicalAnswerValue, string> = {
  yes: "כן",
  no: "לא",
  not_provided: "לא נמסר",
  not_applicable: "לא רלוונטי",
  unclear: "לא ברור",
};

export const PROVENANCE_LABELS: Record<string, string> = {
  parent_said: "לפי דיווח ההורה",
  from_document: "לפי מסמך",
  internal_note: "הערה פנימית של הצוות",
};

export const FLAG_CODE_LABELS: Record<string, string> = {
  equipment_unclear: "חוסר בהירות לגבי ציוד",
  call_requested: "בקשת שיחה מההורה",
  stale_report: "דיווח ישן",
  identity_conflict: "סתירת זהות",
  missing_info: "מידע חסר",
};

export const SOURCE_LABELS: Record<string, string> = {
  "demo-import": "ייבוא לדוגמה",
  "demo-import-historical": "ייבוא לדוגמה (היסטורי)",
  parent_form: "שאלון הורה מקוון",
};

export const CONDITION_KIND_LABELS: Record<string, string> = {
  allergy: "אלרגיה",
  other_sensitivity: "רגישות נוספת",
};

export function labelOrFallback(map: Record<string, string>, key: string | null | undefined, fallback = "לא נמסר"): string {
  if (!key) return fallback;
  return map[key] || key;
}

/** Readable Hebrew date/time — never raw ISO for display. */
export function formatMedicalDate(value: string | null | undefined): string {
  if (!value) return "לא נמסר";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "לא נמסר";
  try {
    return new Intl.DateTimeFormat("he-IL", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return "לא נמסר";
  }
}

export function formatMedicalDateShort(value: string | null | undefined): string {
  if (!value) return "לא נמסר";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "לא נמסר";
  try {
    return new Intl.DateTimeFormat("he-IL", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return "לא נמסר";
  }
}
