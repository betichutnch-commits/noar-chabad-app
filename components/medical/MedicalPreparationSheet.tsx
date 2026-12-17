"use client";

import React, { useRef, useState } from "react";
import Image from "next/image";
import { AlertTriangle, CheckCircle2, FileText, Phone, Printer, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  ANSWER_VALUE_LABELS,
  CONDITION_KIND_LABELS,
  formatMedicalDate,
  formatMedicalDateShort,
  labelOrFallback,
} from "@/lib/medical/labels";
import { buildConditionDisplayTitle } from "@/lib/medical/conditionDisplay";
import type { StaffCardSnapshot } from "@/lib/medical/staffCard";

export type RiskLevel = "life_threatening" | "non_life_threatening" | "unclarified";

export type SourceRef = {
  question: string;
  answer: string;
  sourceLabel: string;
  filledAt: string;
};

export type SheetSensitivitySection = {
  id: string;
  title: string;
  /** Explicit risk level from source only — NEVER inferred from symptom descriptions. */
  riskLevel: RiskLevel;
  /** Required when riskLevel is life_threatening (e.g. "דיווח הורה" or "מסמך רפואי"). */
  riskDeterminationSource?: string | null;
  severityLabel: string;
  severitySource?: SourceRef;
  exposureModes: string | null;
  exposureMissingQuestion?: string;
  exposureSource?: SourceRef;
  pastEventsBackground: string | null;
  backgroundMissingQuestion?: string;
  backgroundSource?: SourceRef;
  preventionAndEquipment: string | null;
  preventionMissingQuestion?: string;
  preventionSource?: SourceRef;
  symptomInstructions: string | null;
  symptomInstructionsOrigin: string | null;
  symptomMissingQuestion?: string;
  symptomSource?: SourceRef;
};

export type SheetContact = {
  id: string;
  name: string;
  relation: string;
  phone: string;
  verified: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  verificationBasis?: string;
};

export type MedicalPreparationSheetData = {
  mode: "draft" | "approved";
  isSynthetic?: boolean;
  studentName: string;
  department: string;
  branch: string;
  grade: string;
  sensitivities: SheetSensitivitySection[];
  contacts: SheetContact[];
  updatedAt: string;
  /** ISO YYYY-MM-DD date used for PDF filename (no ID/diagnosis/phone). */
  approvedDateIso?: string;
  /** Formatted approval date & time shown next to approver in approved documents. */
  approvedAtDisplay?: string;
  /** Numeric or short human version tag (e.g. "1", "2") — never a raw UUID. */
  versionTag?: string;
  reviewerName: string;
  approverName: string | null;
  versionNumber: string;
};

/**
 * Builds a safe PDF filename from student name + approved date + version.
 * Never includes ID number, diagnosis, or phone number.
 */
export function buildMedicalSheetPdfTitle(data: MedicalPreparationSheetData): string {
  const cleanName = data.studentName
    .replace(/\(.*?\)/g, "")
    .trim()
    .replace(/[^\u0590-\u05FFa-zA-Z0-9\s-]/g, "")
    .replace(/\s+/g, "_");
  const datePart =
    data.approvedDateIso && /^\d{4}-\d{2}-\d{2}$/.test(data.approvedDateIso)
      ? data.approvedDateIso
      : new Date().toISOString().slice(0, 10);
  const verPart = data.versionTag ? `v${data.versionTag}` : "v1";
  return `דף_היערכות_רפואית_${cleanName || "חניכה"}_${datePart}_${verPart}`;
}

function escapeCssStringContent(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ")
    .trim();
}

/** Short version label for the running print footer (e.g. "גרסה 1"). */
export function buildMedicalSheetFooterVersionLabel(data: MedicalPreparationSheetData): string {
  if (data.mode === "draft") {
    const tag = String(data.versionTag || "").trim();
    if (tag) return tag.startsWith("טיוטה") ? tag : `טיוטה ${tag}`;
    return "טיוטה";
  }
  const tag = String(data.versionTag || "").trim();
  if (tag && /^\d+$/.test(tag)) return `גרסה ${tag}`;
  const fromNumber = String(data.versionNumber || "").match(/גרסה\s*(\d+)/);
  if (fromNumber) return `גרסה ${fromNumber[1]}`;
  return tag ? `גרסה ${tag}` : "גרסה 1";
}

/**
 * Running print footer for every page (via @page margin box):
 * שם | מידע רפואי סודי — לצוות מורשה בלבד | גרסה N | עמוד X מתוך Y
 */
export function buildMedicalSheetPrintFooterCss(data: MedicalPreparationSheetData): string {
  const name = escapeCssStringContent(data.studentName);
  const version = escapeCssStringContent(buildMedicalSheetFooterVersionLabel(data));
  const confidential = "מידע רפואי סודי — לצוות מורשה בלבד";
  return `
@page medical-sheet {
  size: A4;
  margin: 14mm 14mm 18mm 14mm;
  @top-left { content: none; }
  @top-center { content: none; }
  @top-right { content: none; }
  @bottom-left { content: none; }
  @bottom-right { content: none; }
  @bottom-center {
    content: "${name} | ${confidential} | ${version} | עמוד " counter(page) " מתוך " counter(pages);
    font-family: Arial, "Noto Sans Hebrew", "Segoe UI", sans-serif;
    font-size: 7.5pt;
    line-height: 1.3;
    color: #4b5563;
    padding-top: 2.5mm;
    text-align: center;
    white-space: pre-wrap;
  }
}
`.trim();
}

/**
 * Renders action instructions with each action on its own line,
 * preserving the EXACT approved order and wording.
 * Supports newline, semicolon (`;`), bullet (`•`), and inline numbered steps (`1. ... 2. ...`).
 */
function renderInstructionSteps(text: string): React.ReactNode {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  let rawSteps = normalized
    .split(/\n|;|•/)
    .map((s) => s.trim())
    .filter(Boolean);

  // If still a single line containing inline numbered steps like "1. ... 2. ... 3. ..."
  if (rawSteps.length <= 1 && /(?:^|\s)\d+\.\s/.test(normalized)) {
    const inlineSplit = normalized
      .split(/(?=(?:^|\s)\d+\.\s)/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (inlineSplit.length > 1) {
      rawSteps = inlineSplit;
    }
  }

  if (rawSteps.length <= 1) {
    return <p className="font-normal text-gray-900">{normalized}</p>;
  }

  // Strip leading "1. " / "2. " so <ol> doesn't double-number ("1. 1. ...")
  const cleanedSteps = rawSteps.map((s) => s.replace(/^\d+\.\s*/, "").trim()).filter(Boolean);

  return (
    <ol className="list-decimal space-y-1 pr-5 font-normal text-gray-900">
      {cleanedSteps.map((step, idx) => (
        <li key={idx}>{step}</li>
      ))}
    </ol>
  );
}

/**
 * Maps an approved `StaffCardSnapshot` into the shared printable `MedicalPreparationSheetData`.
 * Never infers life-threatening risk from symptom descriptions.
 */
export function staffCardSnapshotToSheetData(params: {
  snapshot: StaffCardSnapshot;
  approvedAt: string;
  versionId: string;
  mode?: "draft" | "approved";
  reviewerName?: string;
  approverName?: string | null;
}): MedicalPreparationSheetData {
  const { snapshot, approvedAt, versionId, mode = "approved" } = params;
  const fullName = `${snapshot.first_name} ${snapshot.last_name}`.trim();
  const isSynthetic = fullName.includes("סינתטי");

  const sensitivities: SheetSensitivitySection[] = snapshot.conditions.map((c, idx) => {
    const riskLevel: RiskLevel =
      c.life_threatening === "yes"
        ? "life_threatening"
        : c.life_threatening === "no"
          ? "non_life_threatening"
          : "unclarified";

    const bringsOwn = labelOrFallback(
      ANSWER_VALUE_LABELS,
      c.brings_own_equipment,
      c.brings_own_equipment,
    );

    const preventionBase = c.prevention_and_equipment || "";
    const hasParentEquipmentWording = /ציוד \(נוסח הורה\)/.test(preventionBase);
    const equipmentStatusParts: string[] = [];
    // Prefer original parent equipment wording already in prevention; never replace it with a generic label.
    if (!hasParentEquipmentWording) {
      if (c.equipment_needed === "yes") {
        equipmentStatusParts.push("נדרש ציוד (דיווח הורה: כן — ללא פירוט נוסף במקור).");
      } else if (c.equipment_needed === "no") {
        equipmentStatusParts.push("לא נדרש ציוד (דיווח הורה).");
      } else if (c.equipment_needed === "not_provided") {
        equipmentStatusParts.push("לא נמסר מידע על ציוד.");
      }
    }
    if (c.brings_own_equipment === "yes" || c.brings_own_equipment === "no") {
      equipmentStatusParts.push(`מביאה ציוד אישי (דיווח הורה): ${bringsOwn}.`);
    } else if (c.brings_own_equipment === "not_provided") {
      equipmentStatusParts.push("לא נמסר אם מביאה ציוד אישי.");
    }

    const kindLabel = labelOrFallback(CONDITION_KIND_LABELS, c.condition_kind, c.condition_kind);

    return {
      id: c.id || `cond-${idx}`,
      // Prefer triggers_raw for allergy so step-3 reflects the editable allergen field.
      title: buildConditionDisplayTitle({
        condition_kind: c.condition_kind,
        description_raw: c.description_raw,
        triggers_raw: c.triggers_raw,
        kindLabel,
      }),
      riskLevel,
      riskDeterminationSource:
        c.risk_determination_source || (riskLevel === "life_threatening" ? "דיווח הורה" : null),
      severityLabel:
        riskLevel === "life_threatening"
          ? "מסכן חיים"
          : riskLevel === "non_life_threatening"
            ? "לא דווח כמסכן חיים"
            : "חומרת הסיכון לא הובהרה — נדרש בירור",
      // Never fall back to triggers_raw here — that is the allergen/substance, not exposure mode.
      exposureModes: c.exposure_modes || null,
      pastEventsBackground: c.past_events_background || null,
      preventionAndEquipment: [preventionBase || null, equipmentStatusParts.join(" ") || null]
        .filter(Boolean)
        .join(" ") || null,
      symptomInstructions: c.symptom_instructions || null,
      symptomInstructionsOrigin: c.symptom_instructions_origin || null,
    };
  });

  const approvedDateIso =
    approvedAt && /^\d{4}-\d{2}-\d{2}/.test(approvedAt)
      ? approvedAt.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const numericVer = /^\d+$/.test(versionId) ? versionId : "1";

  return {
    mode,
    isSynthetic,
    studentName: fullName,
    department: snapshot.department || "לא צוין",
    branch: snapshot.branch_raw || "לא צוין",
    grade: snapshot.grade || "לא צוין",
    sensitivities,
    contacts: snapshot.emergency_contacts.map((ct, idx) => ({
      id: `ct-${idx}`,
      name: ct.name || "איש קשר",
      relation: ct.relation || "",
      phone: ct.phone,
      verified: true,
    })),
    updatedAt: formatMedicalDateShort(approvedAt),
    approvedDateIso,
    approvedAtDisplay: mode === "approved" && approvedAt ? formatMedicalDate(approvedAt) : undefined,
    versionTag: numericVer,
    reviewerName: params.reviewerName || "צוות תיק רפואי",
    approverName:
      params.approverName !== undefined
        ? params.approverName
        : mode === "approved"
          ? "מאשר/ת מורשה/ית"
          : null,
    versionNumber: mode === "approved" ? `גרסה ${numericVer} (מאושרת)` : "טיוטה",
  };
}

function SourceBadge({ source }: { source?: SourceRef }) {
  const [open, setOpen] = useState(false);
  if (!source) return null;
  return (
    <span className="inline-block align-middle print:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mr-2 inline-flex items-center gap-1 rounded border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-900 hover:bg-cyan-100"
      >
        <FileText size={10} />
        {open ? "הסתר מקור" : "הצג מקור"}
      </button>
      {open && (
        <span className="mt-1.5 block rounded-lg border border-cyan-100 bg-cyan-50/50 p-2 text-xs font-normal text-gray-700">
          <span className="block text-[11px] font-semibold text-cyan-900">
            מקור ({source.sourceLabel} · {source.filledAt}) — תשובת הורה לקריאה בלבד:
          </span>
          <span className="mt-0.5 block font-semibold text-gray-800">שאלה: {source.question}</span>
          <span className="block text-gray-700">תשובה מקורית: &ldquo;{source.answer}&rdquo;</span>
        </span>
      )}
    </span>
  );
}

function MissingQuestionBox({ question }: { question: string }) {
  return (
    <div className="rounded border border-dashed border-amber-500 bg-amber-50/60 px-3 py-1.5 text-sm font-normal text-amber-950 print:border-black print:bg-white print:text-black">
      <span className="font-semibold">חסר להשלמה מול ההורה: </span>
      <span>{question}</span>
    </div>
  );
}

export function MedicalPreparationSheet({
  data,
  onPrint,
}: {
  data: MedicalPreparationSheetData;
  onPrint?: () => void;
}) {
  const isDraft = data.mode === "draft";
  const verifiedContacts = data.contacts.filter((c) => c.verified);

  // Always order life-threatening conditions FIRST
  const orderedSensitivities = [...data.sensitivities].sort((a, b) => {
    const rank = (r: RiskLevel) =>
      r === "life_threatening" ? 0 : r === "unclarified" ? 1 : 2;
    return rank(a.riskLevel) - rank(b.riskLevel);
  });

  const lifeThreateningItems = orderedSensitivities.filter(
    (s) => s.riskLevel === "life_threatening",
  );

  const sheetRef = useRef<HTMLElement | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");

  const handlePrintWithFilename = async () => {
    if (onPrint) {
      onPrint();
      return;
    }
    if (isDraft) return;
    if (!sheetRef.current) {
      setPdfError("לא נמצא מסמך להפקה");
      return;
    }
    setPdfBusy(true);
    setPdfError("");
    try {
      const { exportMedicalSheetPdf, downloadBlob } = await import("@/lib/medical/exportSheetPdf");
      const { blob, fileName } = await exportMedicalSheetPdf({
        data,
        element: sheetRef.current,
      });
      downloadBlob(blob, fileName);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "הפקת PDF נכשלה");
    } finally {
      setPdfBusy(false);
    }
  };

  const footerVersionLabel = buildMedicalSheetFooterVersionLabel(data);

  return (
    <div dir="rtl" className="space-y-3 font-sans">
      {/* Screen-only action bar */}
      <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-col gap-1 text-xs font-semibold">
          {isDraft ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-3 py-1 text-rose-900">
              <AlertTriangle size={13} />
              טיוטה — לא להפצה (הפקת PDF נפתחת רק לאחר אישור)
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-emerald-900">
                <CheckCircle2 size={13} />
                גרסה מאושרת להפצה לצוות מורשה
              </span>
              <span className="text-[11px] font-normal text-gray-600">
                PDF מופק עם כותרת תחתונה בכל עמוד (שם, סודיות, גרסה, מספור). שם קובץ מוצע:{" "}
                <span className="font-mono text-[10px]" dir="ltr">
                  {buildMedicalSheetPdfTitle(data)}.pdf
                </span>
              </span>
              {pdfError ? <span className="text-rose-700">{pdfError}</span> : null}
            </>
          )}
        </div>
        <Button
          type="button"
          variant={isDraft ? "outline" : "primary"}
          disabled={isDraft || pdfBusy}
          className="!px-3.5 !py-2 text-xs"
          icon={<Printer size={14} />}
          onClick={() => void handlePrintWithFilename()}
        >
          {isDraft ? "הפקת PDF זמינה לאחר אישור" : pdfBusy ? "מפיק PDF..." : "הפקת PDF"}
        </Button>
      </div>

      {/* Printable A4 Sheet */}
      <article
        ref={sheetRef}
        className="medical-sheet-page relative mx-auto w-[210mm] max-w-full rounded-xl border border-gray-200 bg-white px-7 py-6 text-[15px] font-normal leading-[1.48] text-gray-900 shadow-sm md:px-[16mm] md:py-[14mm]"
      >
        {isDraft && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 hidden items-center justify-center print:flex"
          >
            <span className="-rotate-24 select-none border-4 border-rose-300/50 px-6 py-2 text-4xl font-bold tracking-wider text-rose-400/25">
              טיוטה — לא להפצה
            </span>
          </div>
        )}

        <table className="medical-sheet-table w-full">
          <tbody>
            {/* Page 1 only: ב״ה + logo + main title (no repeating print header). */}
            <tr>
              <td className="pb-3 align-top">
                <header className="break-inside-avoid border-b-2 border-cyan-800 bg-white pb-3.5 print:border-black">
                  <div className="mb-1 text-right text-[11px] font-semibold leading-none text-gray-700 print:text-[9.5pt]">
                    ב״ה
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="relative h-14 w-14 shrink-0 rounded-lg border border-gray-200 bg-white p-1 print:h-12 print:w-12">
                        <Image
                          src="/icon-192.png"
                          alt="לוגו ארגון נוער חב״ד"
                          fill
                          className="object-contain p-0.5"
                          unoptimized
                        />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-cyan-800 print:text-gray-800">
                          ארגון נוער חב״ד · מחלקת רפואה ובטיחות
                        </p>
                        <h1 className="text-xl font-bold text-gray-900 md:text-2xl print:text-[17pt]">
                          דף מידע והיערכות רפואית לחניכה
                        </h1>
                      </div>
                    </div>
                    {data.isSynthetic && (
                      <div className="shrink-0 text-left text-xs text-gray-700">
                        <div className="rounded border border-gray-400 px-1.5 py-0.5 text-[10px] font-semibold text-gray-800">
                          דוגמה — נתונים סינתטיים
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-2 text-xs font-semibold text-gray-800">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldAlert size={13} className="text-cyan-800 print:text-black" />
                      מידע רפואי אישי וסודי — לעיון צוות מורשה בלבד
                    </span>
                    {isDraft && (
                      <span className="rounded border border-rose-700 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-900 print:border-black print:bg-white print:text-black">
                        טיוטה — לא להפצה
                      </span>
                    )}
                  </div>
                </header>
              </td>
            </tr>

            {/* Row 2: Student Details & Compact Emergency Contacts */}
            <tr>
              <td className="pb-3 align-top">
                <section className="break-inside-avoid grid gap-4 border-b border-gray-200 pb-3 sm:grid-cols-2">
                  <div>
                    <h2 className="mb-1.5 text-xs font-semibold text-cyan-800 print:text-black">
                      פרטי החניכה
                    </h2>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                      <div>
                        <dt className="inline text-xs text-gray-600">שם: </dt>
                        <dd className="inline font-semibold text-gray-900">{data.studentName}</dd>
                      </div>
                      <div>
                        <dt className="inline text-xs text-gray-600">מחלקה: </dt>
                        <dd className="inline font-normal text-gray-900">{data.department}</dd>
                      </div>
                      <div>
                        <dt className="inline text-xs text-gray-600">סניף: </dt>
                        <dd className="inline font-normal text-gray-900">{data.branch}</dd>
                      </div>
                      <div>
                        <dt className="inline text-xs text-gray-600">כיתה: </dt>
                        <dd className="inline font-normal text-gray-900">{data.grade}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="sm:border-r sm:border-gray-200 sm:pr-4">
                    <h2 className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-cyan-800 print:text-black">
                      <Phone size={12} />
                      אנשי קשר לחירום (מאומתים)
                    </h2>
                    {verifiedContacts.length === 0 ? (
                      <MissingQuestionBox question="נדרש איש קשר מאומת מול ההורה." />
                    ) : (
                      <ul className="space-y-1 text-sm">
                        {verifiedContacts.map((c) => (
                          <li key={c.id} className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-semibold text-gray-900">{c.name}</span>
                            {c.relation && (
                              <span className="text-xs text-gray-600">({c.relation})</span>
                            )}
                            <span
                              dir="ltr"
                              className="font-mono text-sm font-semibold text-gray-900"
                            >
                              {c.phone}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              </td>
            </tr>

            {/* Row 3: Life-Threatening Top Warning Strip */}
            {lifeThreateningItems.length > 0 && (
              <tr>
                <td className="pb-3 align-top">
                  <section
                    role="alert"
                    aria-label="אזהרת מצב מסכן חיים"
                    className="break-inside-avoid rounded-lg border-2 border-rose-700 bg-rose-50/80 px-4 py-2.5 text-rose-950 print:border-[2.5px] print:border-black print:bg-white print:text-black"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-rose-700 bg-white text-rose-700 print:border-black print:bg-white print:text-black">
                        <AlertTriangle size={16} strokeWidth={2.5} className="overflow-visible" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {lifeThreateningItems.map((item) => (
                          <div key={item.id}>
                            <p className="text-sm font-bold md:text-base">
                              דווח על מצב מסכן חיים — {item.title}
                            </p>
                            <p className="text-xs font-normal text-rose-900 print:text-black">
                              מקור הקביעה: {item.riskDeterminationSource || "דיווח הורה"}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                </td>
              </tr>
            )}

            {/* Rows 4+: One row per medical condition (short conditions stay intact; long ones can split between sections) */}
            {orderedSensitivities.map((item) => {
              const isLifeThreatening = item.riskLevel === "life_threatening";
              const isUnclarified = item.riskLevel === "unclarified";
              const totalTextLen =
                (item.exposureModes?.length || 0) +
                (item.pastEventsBackground?.length || 0) +
                (item.preventionAndEquipment?.length || 0) +
                (item.symptomInstructions?.length || 0);
              const keepWholeTogether = totalTextLen < 550;

              const wrapperClass = isLifeThreatening
                ? "rounded-lg border-2 border-rose-700 bg-white p-4 print:border-[2px] print:border-black"
                : "border-t border-gray-300 pt-4";

              return (
                <tr key={item.id}>
                  <td className="pb-3.5 align-top">
                    <section
                      className={`space-y-3 ${wrapperClass} ${
                        keepWholeTogether ? "break-inside-avoid" : ""
                      }`}
                    >
                      <div className="break-inside-avoid space-y-3">
                        <div className="break-after-avoid flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-200 pb-2">
                          <div className="flex items-center gap-2">
                            {isLifeThreatening && (
                              <AlertTriangle
                                size={16}
                                strokeWidth={2.5}
                                className="shrink-0 overflow-visible text-rose-700 print:text-black"
                              />
                            )}
                            <h2
                              className={`text-base font-bold ${
                                isLifeThreatening
                                  ? "text-rose-900 print:text-black"
                                  : "text-cyan-800 print:text-black"
                              }`}
                            >
                              {item.title}
                            </h2>
                          </div>

                          {isLifeThreatening ? (
                            <span className="inline-flex items-center gap-1 rounded border border-rose-700 bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-900 print:border-black print:bg-white print:text-black">
                              מסכן חיים · {item.riskDeterminationSource || "דיווח הורה"}
                            </span>
                          ) : isUnclarified ? (
                            <span className="rounded border border-dashed border-amber-600 px-2 py-0.5 text-xs font-semibold text-amber-950 print:border-black print:text-black">
                              חומרת הסיכון לא הובהרה — נדרש בירור
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-gray-700">
                              {item.severityLabel}
                            </span>
                          )}
                        </div>
                        {item.severitySource && <SourceBadge source={item.severitySource} />}

                        {/* Exposure */}
                        <div className="space-y-0.5">
                          <h3 className="break-after-avoid text-sm font-semibold text-cyan-800 print:text-black">
                            אופן החשיפה
                            <SourceBadge source={item.exposureSource} />
                          </h3>
                          {item.exposureModes ? (
                            <p className="font-normal text-gray-900">{item.exposureModes}</p>
                          ) : (
                            <MissingQuestionBox
                              question={
                                item.exposureMissingQuestion ||
                                "מהו אופן החשיפה המדויק (אכילה / מגע / שאיפה / מאמץ)?"
                              }
                            />
                          )}
                        </div>
                      </div>

                      {/* Past Events */}
                      <div className="space-y-0.5">
                        <h3 className="break-after-avoid text-sm font-semibold text-cyan-800 print:text-black">
                          אירועים בעבר
                          <SourceBadge source={item.backgroundSource} />
                        </h3>
                        {item.pastEventsBackground ? (
                          <p className="font-normal text-gray-900">{item.pastEventsBackground}</p>
                        ) : (
                          <MissingQuestionBox
                            question={
                              item.backgroundMissingQuestion ||
                              "האם היו אירועים או תסמינים בעבר, ומתי היה האירוע האחרון?"
                            }
                          />
                        )}
                      </div>

                      {/* Prevention & Equipment */}
                      <div className="space-y-0.5">
                        <h3 className="break-after-avoid text-sm font-semibold text-cyan-800 print:text-black">
                          מניעה והיערכות
                          <SourceBadge source={item.preventionSource} />
                        </h3>
                        {item.preventionAndEquipment ? (
                          <p className="font-normal text-gray-900">{item.preventionAndEquipment}</p>
                        ) : (
                          <MissingQuestionBox
                            question={
                              item.preventionMissingQuestion ||
                              "איזה ציוד נדרש, האם החניכה מביאה אותו, ומה על הצוות להכין?"
                            }
                          />
                        )}
                      </div>

                      {/* In Case of Symptoms — NO outer break-inside-avoid so long conditions don't leave huge gaps; includes condition name in heading */}
                      <div className="border-r-4 border-amber-600 bg-amber-50/40 py-2 pr-3.5 pl-2 print:border-r-4 print:border-black print:bg-gray-50">
                        <h3 className="break-after-avoid text-sm font-semibold text-gray-900">
                          במקרה של תסמינים — {item.title}
                          <SourceBadge source={item.symptomSource} />
                        </h3>
                        <div className="mt-1">
                          {item.symptomInstructions ? (
                            <>
                              {renderInstructionSteps(item.symptomInstructions)}
                              {item.symptomInstructionsOrigin && (
                                <p className="mt-1.5 text-xs font-normal text-gray-700 print:text-[10pt] print:text-gray-800">
                                  מקור ההנחיה: {item.symptomInstructionsOrigin}
                                </p>
                              )}
                            </>
                          ) : (
                            <MissingQuestionBox
                              question={
                                item.symptomMissingQuestion ||
                                "מהן ההנחיות שנמסרו מההורה או מהרופא המטפל במקרה של תסמינים?"
                              }
                            />
                          )}
                        </div>
                      </div>
                    </section>
                  </td>
                </tr>
              );
            })}

            {/* Final Row: Reviewer, Approver & Approval Timestamp (document body — not a running print chrome) */}
            <tr>
              <td className="pt-2 align-top">
                <footer className="break-inside-avoid border-t border-gray-300 pt-2.5 text-xs text-gray-700 print:text-[10pt]">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <div>
                      <span className="text-gray-600">בודק/ת: </span>
                      <span className="font-semibold text-gray-900">{data.reviewerName}</span>
                    </div>
                    <div>
                      <span className="text-gray-600">מאשר/ת: </span>
                      <span className="font-semibold text-gray-900">
                        {data.approverName || "טרם אושר (טיוטה)"}
                      </span>
                    </div>
                    {!isDraft && data.approvedAtDisplay && (
                      <div>
                        <span className="text-gray-600">מועד אישור: </span>
                        <span className="font-semibold text-gray-900" dir="ltr">
                          {data.approvedAtDisplay}
                        </span>
                      </div>
                    )}
                  </div>
                </footer>
              </td>
            </tr>
          </tbody>
        </table>
      </article>

      {/* Screen preview of the running print footer (actual page numbers appear only in print/PDF). */}
      <p className="mx-auto max-w-[210mm] px-1 text-center text-[11px] leading-snug text-gray-500 print:hidden">
        כותרת תחתונה בהדפסה: {data.studentName} | מידע רפואי סודי — לצוות מורשה בלבד |{" "}
        {footerVersionLabel} | עמוד … מתוך …
      </p>
    </div>
  );
}
