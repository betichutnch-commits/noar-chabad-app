"use client";

import React from "react";
import { Input } from "@/components/ui/Input";
import { formatMedicalDate, formatMedicalDateShort } from "@/lib/medical/labels";
import type { MedicalParentReport } from "@/lib/medical/types";
import { FieldCompletionMark } from "@/components/medical/FieldCompletionMark";
import {
  VERIFICATION_FORM_TITLES,
  VERIFICATION_SOURCE_KIND_LABELS,
  VERIFICATION_SOURCE_KINDS,
  applySelectedReport,
  asDateOnly,
  questionnaireSnippet,
  type VerificationPurpose,
  type VerificationRecord,
} from "@/lib/medical/verificationRecord";

export function VerificationRecordForm({
  purpose,
  value,
  onChange,
  reports,
  documentedAt,
  highlightMissing = false,
}: {
  purpose: VerificationPurpose;
  value: VerificationRecord;
  onChange: (next: VerificationRecord) => void;
  reports: MedicalParentReport[];
  documentedAt?: string | null;
  highlightMissing?: boolean;
}) {
  const selectedReport = reports.find((r) => r.id === value.reportId) || null;
  const snippet =
    value.sourceKind === "parent_questionnaire"
      ? questionnaireSnippet(selectedReport, purpose)
      : null;
  const mark = (missing: boolean) => (highlightMissing && missing ? "blocking" : null);

  return (
    <div className="space-y-2">
      <p className="font-black text-gray-900">{VERIFICATION_FORM_TITLES[purpose]}</p>

      <label className="mb-1 block text-[11px] font-bold text-gray-700">
        מקור האישור או האימות
      </label>
      <select
        value={value.sourceKind}
        onChange={(e) => {
          const sourceKind = e.target.value as VerificationRecord["sourceKind"];
          onChange({
            ...value,
            sourceKind,
            reportId: sourceKind === "parent_questionnaire" ? value.reportId : null,
            reviewerConfirmedSufficient:
              sourceKind === "parent_questionnaire" ? value.reviewerConfirmedSufficient : false,
          });
        }}
        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
      >
        {VERIFICATION_SOURCE_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {VERIFICATION_SOURCE_KIND_LABELS[kind]}
          </option>
        ))}
      </select>

      {value.sourceKind === "parent_questionnaire" && (
        <div className="space-y-2 rounded-lg border border-cyan-100 bg-cyan-50/40 p-2.5">
          <label className="mb-1 block text-[11px] font-bold text-gray-700">דיווח קיים</label>
          {reports.length === 0 ? (
            <p className="text-[11px] text-amber-900">אין דיווח הורה בתיק זה. בחרו מקור אחר.</p>
          ) : (
            <FieldCompletionMark
              tone={mark(!value.reportId)}
              hint="בחרו את דיווח ההורה שממנו נלקח האישור."
            >
              <select
                value={value.reportId || ""}
                onChange={(e) => {
                  const report = reports.find((r) => r.id === e.target.value);
                  if (report) onChange(applySelectedReport(value, report, purpose));
                  else onChange({ ...value, reportId: null, reviewerConfirmedSufficient: false });
                }}
                className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
              >
                <option value="">בחירת דיווח…</option>
                {reports.map((report) => (
                  <option key={report.id} value={report.id}>
                    {(report.filler_name || "הורה").trim()}
                    {report.parent_filled_at
                      ? ` · ${formatMedicalDateShort(report.parent_filled_at)}`
                      : ""}
                  </option>
                ))}
              </select>
            </FieldCompletionMark>
          )}
          {snippet && (
            <div className="rounded-lg bg-white px-2.5 py-2 text-[11px] text-gray-700">
              <p className="font-bold text-gray-800">{snippet.question} (לקריאה בלבד)</p>
              <p className="mt-1 whitespace-pre-wrap">
                {snippet.empty ? "לא נמסרה תשובה רלוונטית בדיווח זה." : snippet.answer}
              </p>
            </div>
          )}
          <FieldCompletionMark
            tone={mark(!value.reviewerConfirmedSufficient)}
            hint="סמנו במפורש שהתשובה בשאלון מספיקה. אין אישור אוטומטי."
          >
            <label className="flex items-start gap-2 rounded-lg bg-white px-2 py-1.5 text-[11px] font-bold text-gray-800">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={Boolean(value.reviewerConfirmedSufficient)}
                onChange={(e) =>
                  onChange({ ...value, reviewerConfirmedSufficient: e.target.checked })
                }
              />
              <span>התשובה בשאלון מספיקה לתיעוד זה. אני מאשר/ת במפורש — אין סימון אוטומטי.</span>
            </label>
          </FieldCompletionMark>
        </div>
      )}

      <FieldCompletionMark
        tone={mark(!asDateOnly(value.sourceOccurredAt))}
        hint="ציינו מתי מולא השאלון, התקיימה השיחה או התקבלה ההודעה."
      >
        <Input
          type="date"
          label="מועד המקור"
          dir="ltr"
          className="!py-2 text-xs"
          value={asDateOnly(value.sourceOccurredAt)}
          onChange={(e) =>
            onChange({ ...value, sourceOccurredAt: asDateOnly(e.target.value) || e.target.value })
          }
        />
      </FieldCompletionMark>
      <FieldCompletionMark tone={mark(!value.checkedWith.trim())} hint="ציינו את שם ההורה או איש הקשר שמולו נבדק.">
        <Input
          label="מול מי נבדק"
          className="!py-2 text-xs"
          value={value.checkedWith}
          onChange={(e) => onChange({ ...value, checkedWith: e.target.value })}
          placeholder="שם ההורה או איש הקשר"
        />
      </FieldCompletionMark>
      <FieldCompletionMark tone={mark(!value.whatVerified.trim())} hint="תארו בקצרה מה אושר או אומת.">
        <div>
          <label className="mb-1 block text-[11px] font-bold text-gray-700">מה אושר או אומת</label>
          <textarea
            value={value.whatVerified}
            onChange={(e) => onChange({ ...value, whatVerified: e.target.value })}
            rows={2}
            placeholder="תיאור קצר וממוקד"
            className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
          />
        </div>
      </FieldCompletionMark>

      {documentedAt ? (
        <p className="text-[11px] text-gray-500">
          תועד במערכת: {formatMedicalDate(documentedAt)}
        </p>
      ) : (
        <p className="text-[11px] text-gray-500">
          זהות המתעד ומועד התיעוד במערכת ייקבעו בעת השמירה.
        </p>
      )}
    </div>
  );
}
