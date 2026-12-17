import { formatMedicalDateShort } from "@/lib/medical/labels";
import type { MedicalParentReport } from "@/lib/medical/types";

export const VERIFICATION_SOURCE_KINDS = [
  "parent_questionnaire",
  "phone_call",
  "written_message",
  "document",
  "other",
] as const;

export type VerificationSourceKind = (typeof VERIFICATION_SOURCE_KINDS)[number];
export type VerificationPurpose = "share" | "freshness" | "contact";

export const VERIFICATION_SOURCE_KIND_LABELS: Record<VerificationSourceKind, string> = {
  parent_questionnaire: "שאלון הורה",
  phone_call: "שיחת טלפון",
  written_message: "הודעה כתובה",
  document: "מסמך",
  other: "אחר",
};

export const VERIFICATION_FORM_TITLES: Record<VerificationPurpose, string> = {
  share: "איך התקבל אישור השיתוף?",
  freshness: "איך אומתה עדכניות המידע?",
  contact: "איך אומתו פרטי איש הקשר?",
};

const RECORD_MARKER = "vrec1:";

export type VerificationRecord = {
  sourceKind: VerificationSourceKind;
  /** Calendar date of the source event (questionnaire / call / message), YYYY-MM-DD. */
  sourceOccurredAt: string;
  checkedWith: string;
  whatVerified: string;
  reportId?: string | null;
  reviewerConfirmedSufficient?: boolean;
};

export function emptyVerificationRecord(): VerificationRecord {
  return {
    sourceKind: "phone_call",
    sourceOccurredAt: "",
    checkedWith: "",
    whatVerified: "",
    reportId: null,
    reviewerConfirmedSufficient: false,
  };
}

export function isVerificationSourceKind(value: string): value is VerificationSourceKind {
  return (VERIFICATION_SOURCE_KINDS as readonly string[]).includes(value);
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/** Accept ISO YYYY-MM-DD or common display forms (DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY). */
export function asDateOnly(value: string | null | undefined): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    return isValidYmd(year, month, day) ? `${iso[1]}-${iso[2]}-${iso[3]}` : "";
  }
  const dmy = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (!isValidYmd(year, month, day)) return "";
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return "";
}

export function normalizeVerificationRecord(record: VerificationRecord): VerificationRecord {
  return {
    ...record,
    sourceOccurredAt: asDateOnly(record.sourceOccurredAt),
    checkedWith: record.checkedWith.trim(),
    whatVerified: record.whatVerified.trim(),
  };
}

export function formatVerificationSummary(record: VerificationRecord): string {
  const parts = [
    VERIFICATION_SOURCE_KIND_LABELS[record.sourceKind] || record.sourceKind,
    record.sourceOccurredAt
      ? `מועד מקור: ${formatMedicalDateShort(record.sourceOccurredAt)}`
      : null,
    record.checkedWith.trim() ? `מול: ${record.checkedWith.trim()}` : null,
    record.whatVerified.trim() || null,
  ].filter(Boolean);
  return parts.join(" · ");
}

export function serializeVerificationRecord(record: VerificationRecord): string {
  const payload = {
    v: 1,
    sourceKind: record.sourceKind,
    sourceOccurredAt: asDateOnly(record.sourceOccurredAt),
    checkedWith: record.checkedWith.trim(),
    whatVerified: record.whatVerified.trim(),
    reportId: record.reportId || null,
    reviewerConfirmedSufficient: Boolean(record.reviewerConfirmedSufficient),
  };
  return `${formatVerificationSummary(record)}\n${RECORD_MARKER}${JSON.stringify(payload)}`;
}

export function parseVerificationRecord(raw: string | null | undefined): VerificationRecord {
  const text = String(raw || "").trim();
  if (!text) return emptyVerificationRecord();
  const idx = text.indexOf(RECORD_MARKER);
  if (idx >= 0) {
    try {
      const parsed = JSON.parse(text.slice(idx + RECORD_MARKER.length)) as Record<string, unknown>;
      const sourceKind = String(parsed.sourceKind || "");
      return {
        sourceKind: isVerificationSourceKind(sourceKind) ? sourceKind : "other",
        sourceOccurredAt: asDateOnly(String(parsed.sourceOccurredAt || "")),
        checkedWith: String(parsed.checkedWith || "").trim(),
        whatVerified: String(parsed.whatVerified || "").trim(),
        reportId: parsed.reportId ? String(parsed.reportId) : null,
        reviewerConfirmedSufficient: Boolean(parsed.reviewerConfirmedSufficient),
      };
    } catch {
      /* fall through to legacy */
    }
  }
  return {
    ...emptyVerificationRecord(),
    sourceKind: "other",
    whatVerified: text,
  };
}

export function verificationRecordFromBody(body: Record<string, unknown> | null): VerificationRecord {
  const nested = body?.verification;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const rec = nested as Record<string, unknown>;
    const sourceKind = String(rec.sourceKind || rec.source_kind || "");
    return normalizeVerificationRecord({
      sourceKind: isVerificationSourceKind(sourceKind) ? sourceKind : "other",
      sourceOccurredAt: String(rec.sourceOccurredAt || rec.source_occurred_at || ""),
      checkedWith: String(rec.checkedWith || rec.checked_with || ""),
      whatVerified: String(rec.whatVerified || rec.what_verified || ""),
      reportId: rec.reportId || rec.report_id ? String(rec.reportId || rec.report_id) : null,
      reviewerConfirmedSufficient: Boolean(
        rec.reviewerConfirmedSufficient ?? rec.reviewer_confirmed_sufficient,
      ),
    });
  }
  return normalizeVerificationRecord(
    parseVerificationRecord(String(body?.basis || body?.verification_basis || body?.note || "")),
  );
}

function rawAnswerText(report: MedicalParentReport, needles: string[]): string {
  const raw = report.raw_answers || {};
  for (const [key, value] of Object.entries(raw)) {
    if (value == null || String(value).trim() === "") continue;
    const hay = key.toLowerCase();
    if (needles.some((n) => hay.includes(n.toLowerCase()) || key.includes(n))) {
      return String(value).trim();
    }
  }
  return "";
}

export type QuestionnaireSnippet = {
  question: string;
  answer: string;
  empty: boolean;
};

export function questionnaireSnippet(
  report: MedicalParentReport | null | undefined,
  purpose: VerificationPurpose,
): QuestionnaireSnippet {
  if (!report) {
    return { question: "דיווח הורה", answer: "", empty: true };
  }
  if (purpose === "share") {
    const answer =
      String(report.consent_raw || "").trim() ||
      rawAnswerText(report, ["consent", "שיתוף", "מאשר"]);
    return {
      question: "תשובת השיתוף בשאלון",
      answer,
      empty: !answer,
    };
  }
  if (purpose === "contact") {
    const answer = rawAnswerText(report, [
      "emergency_phones",
      "emergency",
      "טלפון לחירום",
      "איש קשר",
      "חירום",
    ]);
    return {
      question: "פרטי חירום בשאלון",
      answer,
      empty: !answer,
    };
  }
  // freshness
  const declaration = rawAnswerText(report, ["freshness_declaration", "עדכני"]);
  const when = report.parent_filled_at
    ? formatMedicalDateShort(report.parent_filled_at)
    : "";
  const who = report.filler_name?.trim() || "";
  const meta = [who && `מולא על ידי ${who}`, when && `בתאריך ${when}`].filter(Boolean).join(" · ");
  const answer = declaration
    ? `הצהרת עדכניות: ${declaration}${meta ? ` · ${meta}` : ""}`
    : meta;
  return {
    question: declaration ? "הצהרת עדכניות בשאלון" : "מועד מילוי השאלון",
    answer,
    empty: !answer,
  };
}

export function applySelectedReport(
  current: VerificationRecord,
  report: MedicalParentReport,
  purpose?: VerificationPurpose,
): VerificationRecord {
  const snippet = purpose ? questionnaireSnippet(report, purpose) : null;
  return {
    ...current,
    sourceKind: "parent_questionnaire",
    reportId: report.id,
    sourceOccurredAt: asDateOnly(report.parent_filled_at) || current.sourceOccurredAt,
    checkedWith: report.filler_name?.trim() || current.checkedWith,
    // Prefill from questionnaire text for staff review — never auto-confirm.
    whatVerified: snippet && !snippet.empty ? snippet.answer : current.whatVerified,
    reviewerConfirmedSufficient: false,
  };
}

export function validateVerificationRecordForSave(
  record: VerificationRecord,
  purpose: VerificationPurpose,
  reports: Array<Pick<MedicalParentReport, "id">> = [],
): string | null {
  const normalized = normalizeVerificationRecord(record);
  if (!isVerificationSourceKind(normalized.sourceKind)) {
    return "יש לבחור את מקור האישור או האימות";
  }
  if (!String(record.sourceOccurredAt || "").trim()) {
    return "יש לציין את מועד המקור (תאריך השיחה, ההודעה או מילוי השאלון)";
  }
  if (!normalized.sourceOccurredAt) {
    return "מועד המקור אינו תקין — בחרו תאריך מהיומן או הזינו יום/חודש/שנה (לדוגמה 15/12/2026)";
  }
  if (!normalized.checkedWith) {
    return "יש לציין מול מי נבדק";
  }
  if (!normalized.whatVerified) {
    return "יש לתאר בקצרה מה אושר או אומת";
  }
  if (normalized.sourceKind === "parent_questionnaire") {
    if (!normalized.reportId) {
      return "יש לבחור דיווח הורה קיים";
    }
    if (reports.length > 0 && !reports.some((r) => r.id === normalized.reportId)) {
      return "הדיווח שנבחר אינו שייך לתיק זה";
    }
    if (!normalized.reviewerConfirmedSufficient) {
      return "יש לאשר במפורש שהתשובה בשאלון מספיקה — האישור אינו מסומן אוטומטית";
    }
  }
  void purpose;
  return null;
}
