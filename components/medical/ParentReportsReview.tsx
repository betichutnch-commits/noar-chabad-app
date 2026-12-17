"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, GitCompareArrows, Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  buildParentReportsDiff,
  countRawAnswers,
  groupParentRawAnswers,
  sortReportsLatestFirst,
} from "@/lib/medical/parentAnswersDisplay";
import { SOURCE_LABELS, formatMedicalDate, labelOrFallback } from "@/lib/medical/labels";
import type { MedicalParentReport } from "@/lib/medical/types";

export function ParentReportsReview({
  reports,
  onContinue,
}: {
  reports: MedicalParentReport[];
  onContinue?: () => void;
}) {
  const sorted = useMemo(() => sortReportsLatestFirst(reports), [reports]);
  const latestId = sorted[0]?.id ?? null;

  const [openIds, setOpenIds] = useState<Set<string>>(() =>
    latestId ? new Set([latestId]) : new Set(),
  );
  const [showDiff, setShowDiff] = useState(false);

  const diffRows = useMemo(
    () => (showDiff && sorted.length >= 2 ? buildParentReportsDiff(sorted) : []),
    [showDiff, sorted],
  );
  const differingOnly = useMemo(() => diffRows.filter((r) => r.differs), [diffRows]);

  const toggleOpen = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-black text-brand-dark">
            צעד 1: בדיקת תשובות ההורה (לקריאה בלבד)
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-gray-500">
            כל דיווח מקור נשמר במלואו. הדיווח האחרון מוצג ראשון לנוחות בדיקה בלבד — הוא{" "}
            <span className="font-bold text-gray-700">אינו מחליף</span> דיווחים קודמים ואינו
            מסומן אוטומטית כמאומת או עדכני.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-600">
          <Lock size={12} /> מקור נעול לעריכה
        </span>
      </div>

      {sorted.length === 0 ? (
        <p className="text-sm text-gray-500">אין דיווחי הורה</p>
      ) : (
        <>
          {sorted.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5">
              <Button
                type="button"
                variant={showDiff ? "primary" : "outline"}
                className="!px-3 !py-1.5 text-xs"
                icon={<GitCompareArrows size={14} />}
                onClick={() => setShowDiff((v) => !v)}
              >
                {showDiff ? "הסתר הבדלים בין דיווחים" : "הצג הבדלים בין דיווחים"}
              </Button>
              <p className="text-[11px] text-amber-950">
                ההשוואה מציגה תשובות זו לצד זו. תשובות סותרות אינן ממוזגות ואינן מוסתרות.
              </p>
            </div>
          )}

          {showDiff && sorted.length >= 2 && (
            <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-white">
              <div className="border-b border-gray-100 px-4 py-3">
                <h3 className="text-sm font-black text-brand-dark">הבדלים בין דיווחים</h3>
                <p className="text-xs text-gray-500">
                  מוצגות {differingOnly.length} שאלות עם ערכים שונים מתוך {diffRows.length}. כל עמודה
                  היא דיווח מקור נפרד.
                </p>
              </div>
              {differingOnly.length === 0 ? (
                <p className="px-4 py-6 text-sm text-gray-500">
                  לא נמצאו הבדלים בערכי התשובות בין הדיווחים (לפי נוסח התצוגה).
                </p>
              ) : (
                <table className="min-w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-right text-xs text-gray-600">
                      <th className="sticky right-0 bg-gray-50 px-3 py-2 font-bold">שאלה</th>
                      {sorted.map((r, idx) => (
                        <th key={r.id} className="min-w-[10rem] px-3 py-2 font-bold">
                          <div>
                            {idx === 0 ? "אחרון · " : ""}
                            {formatMedicalDate(r.parent_filled_at)}
                          </div>
                          <div className="font-normal text-gray-500">
                            {r.filler_name || "ממלא/ת"}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {differingOnly.map((row) => (
                      <tr key={row.question} className="border-t border-gray-100 align-top">
                        <td className="sticky right-0 bg-white px-3 py-2.5">
                          <div className="text-[11px] font-bold text-gray-500">{row.groupLabel}</div>
                          <div className="font-bold text-gray-900">{row.question}</div>
                        </td>
                        {row.answersByReport.map((answer, i) => (
                          <td
                            key={`${row.question}-${sorted[i]?.id || i}`}
                            className="px-3 py-2.5 font-semibold text-gray-800"
                          >
                            <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-950">
                              {answer}
                            </span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          <div className="space-y-3">
            {sorted.map((report, idx) => {
              const isOpen = openIds.has(report.id);
              const answerCount = countRawAnswers(report.raw_answers);
              const groups = groupParentRawAnswers(report.raw_answers, {
                consentRaw: report.consent_raw,
              });
              const isLatest = idx === 0;

              return (
                <div
                  key={report.id}
                  className={`rounded-2xl border bg-white shadow-sm ${
                    isOpen ? "border-brand-cyan/30 ring-1 ring-brand-cyan/15" : "border-border-subtle"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleOpen(report.id)}
                    className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-right"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-black text-brand-dark">
                          {formatMedicalDate(report.parent_filled_at)}
                        </span>
                        {isLatest && (
                          <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-900">
                            דיווח אחרון (לפי תאריך מילוי)
                          </span>
                        )}
                        {!isLatest && (
                          <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-bold text-gray-600">
                            דיווח קודם — נשמר במלואו
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-600">
                        ממלא/ת:{" "}
                        <span className="font-bold text-gray-800">
                          {report.filler_name || "לא נמסר"}
                        </span>
                        {" · "}
                        {answerCount} תשובות
                        {" · "}
                        {labelOrFallback(SOURCE_LABELS, report.source_label, report.source_label)}
                      </div>
                    </div>
                    <ChevronDown
                      size={18}
                      className={`mt-0.5 shrink-0 text-gray-500 transition ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="space-y-4 border-t border-gray-100 px-4 py-4">
                      {groups.length === 0 ? (
                        <p className="text-sm text-gray-500">אין תשובות גולמיות בדיווח זה.</p>
                      ) : (
                        groups.map((group) => (
                          <section key={group.id} className="space-y-2">
                            <h3 className="text-xs font-black tracking-wide text-cyan-800">
                              {group.label}
                            </h3>
                            <ul className="space-y-2">
                              {group.entries.map((entry) => (
                                <li
                                  key={`${report.id}-${entry.question}`}
                                  className="rounded-xl border border-gray-100 bg-gray-50/80 px-3.5 py-2.5"
                                >
                                  <div className="text-[13px] font-bold leading-snug text-gray-600">
                                    {entry.question}
                                  </div>
                                  <div
                                    className={`mt-1 text-[15px] font-bold leading-relaxed ${
                                      entry.wasEmpty ? "text-gray-400" : "text-gray-900"
                                    }`}
                                  >
                                    {entry.answer}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </section>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {onContinue && (
        <div className="flex justify-end pt-1">
          <Button type="button" onClick={onContinue}>
            המשך לצעד 2: השלמות ועריכת המסמך
          </Button>
        </div>
      )}
    </div>
  );
}
