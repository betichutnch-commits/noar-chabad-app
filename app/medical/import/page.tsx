"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { DEPARTMENTS_CONFIG } from "@/lib/constants";
import { MEDICAL_IMPORT_FIELDS, type MedicalImportFieldKey } from "@/lib/medical/import/fields";
import type { ColumnMapping } from "@/lib/medical/import/mapping";
import { FRESHNESS_STATUS_LABELS } from "@/lib/medical/labels";
import { useMedicalAccess } from "@/hooks/useMedicalAccess";

type Step = "upload" | "meta" | "mapping" | "preview" | "results";

type SheetColumn = {
  index: number;
  column_id: string;
  header_raw: string;
  header_display: string;
};

type SheetPayload = {
  name: string;
  columns?: SheetColumn[];
  headers: string[];
  rowCount: number;
  rows: Array<Record<string, string>>;
  suggestedMapping: ColumnMapping;
};

type PreviewRow = {
  rowIndex: number;
  status: string;
  issues: string[];
  first_name: string;
  last_name: string;
  identity_number: string;
  date_parse_note: string;
  is_historical: boolean;
  freshness_status: string;
  mapped_summary: string;
  dedupe_action: string;
  identity_status: string;
};

const STATUS_HE: Record<string, string> = {
  ok: "תקין",
  missing_info: "מידע חסר",
  identity_review: "בעיית זיהוי",
  duplicate: "כפילות",
  invalid: "לא תקין",
};

export default function MedicalImportPage() {
  const access = useMedicalAccess();
  const [step, setStep] = useState<Step>("upload");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<SheetPayload[]>([]);
  const [sheetName, setSheetName] = useState("");
  const [department, setDepartment] = useState("בת מלך");
  const [periodLabel, setPeriodLabel] = useState("תשפ״ה");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [previewCounts, setPreviewCounts] = useState<Record<string, number> | null>(null);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [commitPayload, setCommitPayload] = useState<unknown[]>([]);
  const [result, setResult] = useState<{
    warning?: string;
    summary_he?: string;
    stats?: {
      rows_checked: number;
      reports_ingested: number;
      new_youth: number;
      reports_added_to_existing: number;
      duplicates_skipped: number;
      pending_review: number;
      unique_youth_files: number;
    };
    links?: Array<{
      youth_id: string;
      href: string;
      display_name: string;
      kind: "new" | "existing";
      reports_in_batch: number;
    }>;
  } | null>(null);

  const activeSheet = useMemo(
    () => sheets.find((s) => s.name === sheetName) || sheets[0] || null,
    [sheets, sheetName],
  );

  const canImport = access.capabilities.intake;

  const parseFile = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/medical/import/parse", {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || res.statusText);
      setFileName(json.fileName || file.name);
      setSheets(json.sheets || []);
      const first = json.sheets?.[0];
      setSheetName(first?.name || "");
      setMapping(first?.suggestedMapping || {});
      setStep("meta");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה בפענוח");
    } finally {
      setBusy(false);
    }
  };

  const loadDemoFile = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/medical/import/demo-file", { credentials: "include" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || res.statusText);
      }
      const blob = await res.blob();
      const file = new File([blob], "medical-import-demo.xlsx", {
        type: blob.type,
      });
      await parseFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה");
      setBusy(false);
    }
  };

  const runPreview = async () => {
    if (!activeSheet) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/medical/import/preview", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: activeSheet.rows,
          mapping,
          department,
          period_label: periodLabel,
          source_label: "import",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || res.statusText);
      setPreviewCounts(json.counts || null);
      setPreviewRows(json.rows || []);
      setCommitPayload(json.commitPayload || []);
      setStep("preview");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה בתצוגה מקדימה");
    } finally {
      setBusy(false);
    }
  };

  const commitImport = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/medical/import/commit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: true,
          department,
          period_label: periodLabel,
          file_name: fileName,
          items: commitPayload,
          preview_counts: previewCounts,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || res.statusText);
      setResult(json);
      setStep("results");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה בקליטה");
    } finally {
      setBusy(false);
    }
  };

  if (!access.loading && !canImport) {
    return (
      <div className="p-6">
        <p className="text-sm text-gray-600">ייבוא דורש הרשאת intake.</p>
        <Link href="/medical" className="mt-3 inline-block text-sm font-bold text-brand-cyan">
          חזרה לתיקים
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4 pb-24 md:p-8">
      <div>
        <h1 className="text-2xl font-black text-gray-800">ייבוא שאלונים</h1>
        <p className="mt-1 text-sm text-gray-500">
          Excel / CSV · מיפוי עמודות · תצוגה מקדימה · אישור קליטה. במצב דמה הנתונים זמניים בזיכרון השרת בלבד.
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
      )}

      {step === "upload" && (
        <section className="rounded-3xl border border-border-subtle bg-white p-5 space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-300 bg-gray-50 px-4 py-10 text-sm text-gray-600 hover:border-cyan-300">
            <Upload size={22} />
            <span className="font-bold">העלאת קובץ Excel או CSV</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void parseFile(f);
              }}
            />
          </label>
          <Button type="button" variant="secondary" onClick={() => void loadDemoFile()} disabled={busy}>
            טען קובץ דמה סינתטי
          </Button>
          {busy && <Loader2 className="animate-spin text-brand-cyan" />}
        </section>
      )}

      {step === "meta" && activeSheet && (
        <section className="rounded-3xl border border-border-subtle bg-white p-5 space-y-4">
          <p className="text-sm text-gray-600">
            קובץ: <span className="font-bold">{fileName}</span>
          </p>
          <div>
            <label className="mb-1 block text-xs font-bold text-gray-500">גיליון</label>
            <select
              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
              value={sheetName}
              onChange={(e) => {
                const name = e.target.value;
                setSheetName(name);
                const sheet = sheets.find((s) => s.name === name);
                if (sheet) setMapping(sheet.suggestedMapping);
              }}
            >
              {sheets.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.rowCount} שורות)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-gray-500">מחלקה</label>
            <select
              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              {Object.keys(DEPARTMENTS_CONFIG).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-gray-500">תקופת פעילות</label>
            <Input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} />
          </div>
          <Button type="button" onClick={() => setStep("mapping")}>
            המשך למיפוי עמודות
          </Button>
        </section>
      )}

      {step === "mapping" && activeSheet && (
        <section className="rounded-3xl border border-border-subtle bg-white p-5 space-y-4">
          <p className="text-xs text-gray-500">
            זוהו עמודות השאלון לפי מיקום (מזהה יציב). כותרות כפולות או ריקות מוצגות עם מספר עמודה — לא
            נדרסות. עמודות לא ממופות נשמרות במקור כתשובות גולמיות.
          </p>
          <div className="space-y-2">
            {(activeSheet.columns && activeSheet.columns.length > 0
              ? activeSheet.columns
              : activeSheet.headers.map((header_raw, index) => ({
                  index,
                  column_id: `c${index}`,
                  header_raw,
                  header_display: header_raw || `עמודה ${index + 1}`,
                }))
            ).map((col) => (
              <div
                key={col.column_id}
                className="grid gap-2 rounded-xl bg-gray-50 px-3 py-2 text-sm md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
              >
                <div>
                  <div className="font-bold text-gray-800">{col.header_display}</div>
                  <div className="mt-0.5 text-[11px] text-gray-500">
                    עמודה {col.index + 1} · מזהה {col.column_id}
                    {col.header_raw !== col.header_display ? (
                      <>
                        {" · "}
                        מקור:{" "}
                        <span className="font-mono text-[10px]">
                          {col.header_raw || "(ריק)"}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
                <select
                  className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs"
                  value={mapping[col.column_id] || ""}
                  onChange={(e) => {
                    const value = e.target.value as MedicalImportFieldKey | "";
                    setMapping((prev) => ({ ...prev, [col.column_id]: value || null }));
                  }}
                >
                  <option value="">לא ממופה (נשמר במקור בלבד)</option>
                  {MEDICAL_IMPORT_FIELDS.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setStep("meta")}>
              חזרה
            </Button>
            <Button type="button" onClick={() => void runPreview()} disabled={busy}>
              תצוגה מקדימה
            </Button>
          </div>
        </section>
      )}

      {step === "preview" && (
        <section className="space-y-4">
          {previewCounts && (
            <div className="flex flex-wrap gap-2 text-xs font-bold">
              <span className="rounded-lg bg-gray-100 px-2 py-1">סה״כ {previewCounts.total}</span>
              <span className="rounded-lg bg-green-50 px-2 py-1 text-green-800">תקינים {previewCounts.ok}</span>
              <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-900">
                חסרים {previewCounts.missing_info}
              </span>
              <span className="rounded-lg bg-pink-50 px-2 py-1 text-pink-900">
                זיהוי {previewCounts.identity_review}
              </span>
              <span className="rounded-lg bg-gray-200 px-2 py-1">כפילויות {previewCounts.duplicate}</span>
            </div>
          )}
          <div className="space-y-2">
            {previewRows.map((row) => (
              <div key={row.rowIndex} className="rounded-2xl border border-border-subtle bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold">
                    שורה {row.rowIndex}
                  </span>
                  <span className="font-bold">
                    {row.first_name} {row.last_name}
                  </span>
                  <span className="text-xs text-gray-500">ת.ז. {row.identity_number || "לא נמסר"}</span>
                  <span className="rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800">
                    {STATUS_HE[row.status] || row.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-600">{row.mapped_summary}</p>
                <p className="mt-1 text-[11px] text-gray-400">
                  {row.date_parse_note} · עדכניות:{" "}
                  {FRESHNESS_STATUS_LABELS[row.freshness_status as keyof typeof FRESHNESS_STATUS_LABELS] ||
                    row.freshness_status}
                  {row.is_historical ? " · היסטורי" : ""}
                </p>
                {row.issues.length > 0 && (
                  <ul className="mt-1 list-disc pr-4 text-[11px] text-amber-900">
                    {row.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            אישור הקליטה יכניס את הרשומות לזיכרון הדמה בלבד. לא יישמר במסד מרוחק ולא ב־localStorage.
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setStep("mapping")}>
              חזרה למיפוי
            </Button>
            <Button
              type="button"
              onClick={() => void commitImport()}
              disabled={busy || (!commitPayload.length && !(previewCounts && previewCounts.duplicate > 0))}
            >
              {commitPayload.length
                ? `אישור קליטה (${commitPayload.length})`
                : "אין חדש לקליטה — הצג דוח כפילויות"}
            </Button>
          </div>
        </section>
      )}

      {step === "results" && result && (
        <section className="rounded-3xl border border-border-subtle bg-white p-5 space-y-4">
          <h2 className="font-black text-gray-800">דוח תוצאות</h2>
          {result.warning && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">{result.warning}</p>
          )}
          {result.stats && (
            <dl className="grid gap-2 sm:grid-cols-2 text-sm">
              <div className="rounded-xl bg-gray-50 px-3 py-2">
                <dt className="text-[11px] font-bold text-gray-400">שורות שנבדקו</dt>
                <dd className="font-black text-gray-800">{result.stats.rows_checked}</dd>
              </div>
              <div className="rounded-xl bg-green-50 px-3 py-2">
                <dt className="text-[11px] font-bold text-green-700">דיווחים שנקלטו</dt>
                <dd className="font-black text-green-900">{result.stats.reports_ingested}</dd>
              </div>
              <div className="rounded-xl bg-cyan-50 px-3 py-2">
                <dt className="text-[11px] font-bold text-cyan-800">חניכים חדשים</dt>
                <dd className="font-black text-cyan-950">{result.stats.new_youth}</dd>
              </div>
              <div className="rounded-xl bg-blue-50 px-3 py-2">
                <dt className="text-[11px] font-bold text-blue-800">דיווחים שנוספו לחניכים קיימים</dt>
                <dd className="font-black text-blue-950">{result.stats.reports_added_to_existing}</dd>
              </div>
              <div className="rounded-xl bg-gray-100 px-3 py-2">
                <dt className="text-[11px] font-bold text-gray-500">כפילויות (לא נקלטו)</dt>
                <dd className="font-black text-gray-800">{result.stats.duplicates_skipped}</dd>
              </div>
              <div className="rounded-xl bg-amber-50 px-3 py-2">
                <dt className="text-[11px] font-bold text-amber-800">ממתינים לבדיקה</dt>
                <dd className="font-black text-amber-950">{result.stats.pending_review}</dd>
              </div>
              <div className="rounded-xl border border-border-subtle bg-white px-3 py-2 sm:col-span-2">
                <dt className="text-[11px] font-bold text-gray-500">תיקים ייחודיים אחרי הקליטה</dt>
                <dd className="font-black text-gray-800">{result.stats.unique_youth_files}</dd>
              </div>
            </dl>
          )}
          {result.summary_he && (
            <p className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-xs leading-relaxed text-gray-700">
              {result.summary_he}
            </p>
          )}
          <div>
            <h3 className="mb-2 text-sm font-black text-gray-800">תיקים שנפתחו / עודכנו</h3>
            <ul className="space-y-2 text-sm">
              {(result.links || []).map((link) => (
                <li key={link.youth_id} className="flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 px-3 py-2">
                  <Link href={link.href} className="font-bold text-brand-cyan underline">
                    {link.display_name}
                  </Link>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-gray-500">
                    {link.kind === "new" ? "חניך חדש" : "חניך קיים"}
                  </span>
                  <span className="text-[11px] text-gray-500">
                    {link.reports_in_batch} דיווחים בקליטה זו
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link href="/medical" className="text-sm font-bold text-brand-cyan">
              לרשימת התיקים
            </Link>
            <Button
              type="button"
              variant="outline"
              className="!px-3 !py-1.5 text-xs"
              onClick={() => {
                setStep("upload");
                setResult(null);
                setPreviewRows([]);
                setCommitPayload([]);
                setSheets([]);
              }}
            >
              ייבוא נוסף
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
