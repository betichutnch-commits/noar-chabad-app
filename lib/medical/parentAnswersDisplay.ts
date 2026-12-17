import { decodeRawAnswerKey, displayQuestionFromRawKey } from "@/lib/medical/import/columnKeys";
import { normalizeHeaderKey } from "@/lib/medical/import/fields";
import type { MedicalParentReport } from "@/lib/medical/types";

export type ParentAnswerGroupId =
  | "details_consent"
  | "allergy"
  | "other_condition"
  | "equipment"
  | "contacts_notes";

export const PARENT_ANSWER_GROUP_LABELS: Record<ParentAnswerGroupId, string> = {
  details_consent: "פרטים והסכמה",
  allergy: "אלרגיה",
  other_condition: "מצב רפואי נוסף",
  equipment: "ציוד",
  contacts_notes: "אנשי קשר והערות",
};

export const PARENT_ANSWER_GROUP_ORDER: ParentAnswerGroupId[] = [
  "details_consent",
  "allergy",
  "other_condition",
  "equipment",
  "contacts_notes",
];

export type ParentAnswerEntry = {
  question: string;
  answer: string;
  /** True when the source cell was empty / null. */
  wasEmpty: boolean;
};

export type ParentAnswerGroup = {
  id: ParentAnswerGroupId;
  label: string;
  entries: ParentAnswerEntry[];
};

function displayAnswer(value: unknown): { text: string; wasEmpty: boolean } {
  if (value == null) return { text: "לא נמסר", wasEmpty: true };
  const text = String(value);
  if (text.trim() === "") return { text: "לא נמסר", wasEmpty: true };
  return { text, wasEmpty: false };
}

function includesAny(norm: string, needles: string[]): boolean {
  return needles.some((n) => norm.includes(normalizeHeaderKey(n)));
}

/**
 * Classifies a raw questionnaire header into a display group.
 * Matching is keyword-based so both original and shortened demo headers work.
 * Unknown headers fall into contacts_notes (notes / unidentified columns).
 */
export function classifyParentAnswerQuestion(question: string): ParentAnswerGroupId {
  // Support both legacy keys and stable `cN::header` keys.
  const decoded = decodeRawAnswerKey(question);
  const headerForClass = decoded.header || question;
  const norm = normalizeHeaderKey(headerForClass);

  // Equipment first — allergy/other equipment columns.
  if (
    includesAny(norm, [
      "ציוד",
      "מזרק",
      "אפיפן",
      "מכשיר עזר",
      "מביאה בעצמה את הציוד",
      "מביאה ציוד",
      "מביא ציוד",
    ])
  ) {
    return "equipment";
  }

  if (
    includesAny(norm, [
      "שם פרטי",
      "שם משפחה",
      "ת.ז",
      "תז",
      "תעודת זהות",
      "סניף",
      "כיתה",
      "שם ממלא",
      "שם ההורה הממלא",
      "טלפון ממלא",
      "מספר טלפון נייד",
      "חותמת זמן",
      "תאריך מילוי",
      "הסכמה",
      "חיסיון רפואי",
      "מאשרים לנו ליידע",
      "אישור שיתוף",
      "לבתכם יש",
      "לבנכם יש",
    ])
  ) {
    return "details_consent";
  }

  // Other medical condition path (before generic allergy when both words appear).
  if (
    includesAny(norm, [
      "רגישות בריאותית",
      "רגישות רפואית נוספת",
      "רגישות רפואית",
      "מצב רפואי נוסף",
      "רגישות נוספת",
      "ממה יש צורך להיזהר",
      "ממה צריך להיזהר",
      "מצוקה בריאותית",
      "תגובות היו לרגישות",
    ]) ||
    (includesAny(norm, ["רגישות"]) &&
      !includesAny(norm, ["אלרגיה"]) &&
      !includesAny(norm, ["רגישות/אלרגיה", "רגישות או אלרגיה"]))
  ) {
    return "other_condition";
  }

  if (
    includesAny(norm, [
      "אלרגיה",
      "רגישות/אלרגיה",
      "מוצרים/חומרים",
      "מוצרים או חומרים",
      "באיזה אופן",
      "תגובות היו לאלרגיה",
      "סייעת צמודה",
      "מותר להביא לסניף",
      "תסמינים של אלרגיה",
    ])
  ) {
    return "allergy";
  }

  if (
    includesAny(norm, [
      "איש קשר",
      "קרבה",
      "טלפון",
      "חרום",
      "חירום",
      "לשוחח",
      "הערה",
      "הערות",
      "הוספות",
    ])
  ) {
    return "contacts_notes";
  }

  return "contacts_notes";
}

export function countRawAnswers(raw: Record<string, unknown> | null | undefined): number {
  return Object.keys(raw || {}).length;
}

export function groupParentRawAnswers(
  raw: Record<string, unknown> | null | undefined,
  options?: { consentRaw?: string | null },
): ParentAnswerGroup[] {
  const buckets: Record<ParentAnswerGroupId, ParentAnswerEntry[]> = {
    details_consent: [],
    allergy: [],
    other_condition: [],
    equipment: [],
    contacts_notes: [],
  };

  for (const [key, value] of Object.entries(raw || {})) {
    const { text, wasEmpty } = displayAnswer(value);
    buckets[classifyParentAnswerQuestion(key)].push({
      question: displayQuestionFromRawKey(key),
      answer: text,
      wasEmpty,
    });
  }

  // Surface top-level consent_raw when it is not already present as a raw_answers key.
  const consentRaw = options?.consentRaw;
  if (consentRaw != null && String(consentRaw).trim() !== "") {
    const hasConsentQuestion = Object.keys(raw || {}).some((q) => {
      const header = decodeRawAnswerKey(q).header;
      return includesAny(normalizeHeaderKey(header), [
        "הסכמה",
        "אישור שיתוף",
        "אישור ליידע",
        "חיסיון רפואי",
      ]);
    });
    const hasSameConsentValue = Object.values(raw || {}).some(
      (v) => String(v ?? "").trim() === String(consentRaw).trim(),
    );
    if (!hasConsentQuestion && !hasSameConsentValue) {
      buckets.details_consent.unshift({
        question: "הסכמה לשיתוף (כפי שנשמרה בדיווח)",
        answer: String(consentRaw),
        wasEmpty: false,
      });
    }
  }

  return PARENT_ANSWER_GROUP_ORDER.map((id) => ({
    id,
    label: PARENT_ANSWER_GROUP_LABELS[id],
    entries: buckets[id],
  })).filter((g) => g.entries.length > 0);
}

export type ReportAnswerDiffRow = {
  question: string;
  groupId: ParentAnswerGroupId;
  groupLabel: string;
  /** Parallel to the reports array passed in — same index order. */
  answersByReport: string[];
  /** True when at least two non-identical display values exist across reports. */
  differs: boolean;
};

/**
 * Builds a question-aligned comparison across reports.
 * Does not merge values or hide conflicts — every report keeps its own cell.
 */
export function buildParentReportsDiff(reports: MedicalParentReport[]): ReportAnswerDiffRow[] {
  const questionSet = new Set<string>();
  for (const report of reports) {
    for (const q of Object.keys(report.raw_answers || {})) {
      questionSet.add(q);
    }
    if (report.consent_raw && String(report.consent_raw).trim() !== "") {
      const hasConsentKey = Object.keys(report.raw_answers || {}).some((q) => {
        const header = decodeRawAnswerKey(q).header;
        return includesAny(normalizeHeaderKey(header), [
          "הסכמה",
          "אישור שיתוף",
          "אישור ליידע",
          "חיסיון רפואי",
        ]);
      });
      if (!hasConsentKey) questionSet.add("__consent_raw__");
    }
  }

  const rows: ReportAnswerDiffRow[] = [];
  for (const key of questionSet) {
    const answersByReport = reports.map((report) => {
      if (key === "__consent_raw__") {
        return displayAnswer(report.consent_raw).text;
      }
      return displayAnswer(report.raw_answers?.[key]).text;
    });
    const unique = new Set(answersByReport);
    const groupId =
      key === "__consent_raw__" ? "details_consent" : classifyParentAnswerQuestion(key);
    const question =
      key === "__consent_raw__"
        ? "הסכמה לשיתוף (כפי שנשמרה בדיווח)"
        : displayQuestionFromRawKey(key);
    rows.push({
      question,
      groupId,
      groupLabel: PARENT_ANSWER_GROUP_LABELS[groupId],
      answersByReport,
      differs: unique.size > 1,
    });
  }

  rows.sort((a, b) => {
    const gi =
      PARENT_ANSWER_GROUP_ORDER.indexOf(a.groupId) - PARENT_ANSWER_GROUP_ORDER.indexOf(b.groupId);
    if (gi !== 0) return gi;
    return a.question.localeCompare(b.question, "he");
  });

  return rows;
}

/** Latest first by parent_filled_at; missing dates sink to the end. */
export function sortReportsLatestFirst(reports: MedicalParentReport[]): MedicalParentReport[] {
  return [...reports].sort((a, b) => {
    const ta = a.parent_filled_at ? Date.parse(a.parent_filled_at) : NaN;
    const tb = b.parent_filled_at ? Date.parse(b.parent_filled_at) : NaN;
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return tb - ta;
    if (!Number.isNaN(ta) && Number.isNaN(tb)) return -1;
    if (Number.isNaN(ta) && !Number.isNaN(tb)) return 1;
    return String(b.id).localeCompare(String(a.id));
  });
}
