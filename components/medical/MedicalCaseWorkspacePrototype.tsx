"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  FileText,
  Lock,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  MedicalPreparationSheet,
  type MedicalPreparationSheetData,
  type SheetSensitivitySection,
} from "@/components/medical/MedicalPreparationSheet";

type StepId = 1 | 2 | 3;

const SYNTHETIC_PARENT_ANSWERS = [
  {
    q: "האם יש אלרגיות או רגישויות?",
    a: "כן — אלרגיה קשה לבוטנים, וגם אסתמה קלה במאמץ.",
  },
  {
    q: "מהו אופן החשיפה לבוטנים?",
    a: "אכילה ומגע ישיר. אין בעיה משאיפה מרחוק.",
  },
  {
    q: "אירועים ותסמינים בעבר",
    a: "לפני שנתיים התנפחות שפתיים ופריחה אחרי טעימת עוגייה עם בוטנים.",
  },
  {
    q: "ציוד והיערכות",
    a: "מביאה אפיפן 0.3 מ״ג ומשאף ונטולין בתיק.",
  },
  {
    q: "הנחיות במקרה של הופעת תסמינים",
    a: "בבוטנים — לפי מכתב רופא אלרגולוג לתת אפיפן ולהזמין אמבולנס. באסתמה — לא נמסר פירוט.",
  },
  {
    q: "אישור שיתוף מידע עם צוות הסניף והטיול",
    a: "מאשרת לשתף את המידע הרלוונטי עם המדריכה ורכזת הסניף.",
  },
];

const INITIAL_SENSITIVITIES: SheetSensitivitySection[] = [
  {
    id: "sens-peanuts",
    title: "אלרגיה לבוטנים",
    riskLevel: "life_threatening",
    riskDeterminationSource: "מסמך רפואי (מכתב אלרגולוג) ודיווח הורה",
    severityLabel: "מסכן חיים",
    severitySource: {
      question: "האם יש אלרגיות או רגישויות?",
      answer: "כן — אלרגיה קשה לבוטנים",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    exposureModes: "אכילה ומגע ישיר. לפי ההורה אין תגובה משאיפה מרחוק.",
    exposureSource: {
      question: "מהו אופן החשיפה לבוטנים?",
      answer: "אכילה ומגע ישיר. אין בעיה משאיפה מרחוק.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    pastEventsBackground:
      "לפני שנתיים הופיעו התנפחות שפתיים ופריחה לאחר טעימת עוגייה שהכילה בוטנים.",
    backgroundSource: {
      question: "אירועים ותסמינים בעבר",
      answer: "לפני שנתיים התנפחות שפתיים ופריחה אחרי טעימת עוגייה עם בוטנים.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    preventionAndEquipment:
      "הימנעות מוחלטת מבוטנים ומוצרים המכילים בוטנים. החניכה מביאה מזרק אפיפן 0.3 מ״ג בתיק האישי — יש לוודא זמינות ותוקף לפני היציאה.",
    preventionSource: {
      question: "ציוד והיערכות",
      answer: "מביאה אפיפן 0.3 מ״ג ומשאף ונטולין בתיק.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    symptomInstructions:
      "בהופעת תסמיני תגובה אלרגית: להזריק אפיפן 0.3 מ״ג, להזעיק מיד מד״א (101) ולעדכן את ההורה.",
    symptomInstructionsOrigin: "מכתב אלרגולוג שנמסר ע״י ההורה (15/10/2026)",
    symptomSource: {
      question: "הנחיות במקרה של הופעת תסמינים",
      answer: "בבוטנים — לפי מכתב רופא אלרגולוג לתת אפיפן ולהזמין אמבולנס.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
  },
  {
    id: "sens-asthma",
    title: "אסתמה מאמצית",
    riskLevel: "unclarified",
    riskDeterminationSource: null,
    severityLabel: "חומרת הסיכון לא הובהרה — נדרש בירור",
    severitySource: {
      question: "האם יש אלרגיות או רגישויות?",
      answer: "וגם אסתמה קלה במאמץ.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    exposureModes: "מאמץ גופני ממושך (לפי דיווח ההורה).",
    exposureSource: {
      question: "האם יש אלרגיות או רגישויות?",
      answer: "וגם אסתמה קלה במאמץ.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    pastEventsBackground: null,
    backgroundMissingQuestion:
      "מתי היה אירוע קוצר הנשימה האחרון, ובאילו פעילויות הוא הופיע?",
    preventionAndEquipment: "החניכה מביאה משאף ונטולין אישי בתיק.",
    preventionSource: {
      question: "ציוד והיערכות",
      answer: "מביאה אפיפן 0.3 מ״ג ומשאף ונטולין בתיק.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
    symptomInstructions: null,
    symptomInstructionsOrigin: null,
    symptomMissingQuestion:
      "מהן ההנחיות המדויקות מההורה/רופא בעת קוצר נשימה במאמץ (מנוחה, שימוש במשאף, מתי להתקשר)?",
    symptomSource: {
      question: "הנחיות במקרה של הופעת תסמינים",
      answer: "באסתמה — לא נמסר פירוט.",
      sourceLabel: "טופס הורה",
      filledAt: "15/10/2026",
    },
  },
];

export function MedicalCaseWorkspacePrototype() {
  const [step, setStep] = useState<StepId>(2);
  const [sensitivities, setSensitivities] =
    useState<SheetSensitivitySection[]>(INITIAL_SENSITIVITIES);

  // Documented verifications (who + when + basis)
  const [shareGranted, setShareGranted] = useState(true);
  const [shareBasis, setShareBasis] = useState("אושר בטופס ההורה מ־15/10/2026 ואומת טלפונית");
  const [freshnessVerified, setFreshnessVerified] = useState(false);
  const [freshnessBasis, setFreshnessBasis] = useState("");
  const [contactVerified, setContactVerified] = useState(true);
  const [contactBasis, setContactBasis] = useState("שיחת אימות עם האם רחל כהן");
  const [flagResolved, setFlagResolved] = useState(false);
  const [flagResolutionNote, setFlagResolutionNote] = useState("");
  const [approved, setApproved] = useState(false);

  const blockers = useMemo(() => {
    const list: string[] = [];
    if (!shareGranted || !shareBasis.trim()) {
      list.push("נדרש אישור שיתוף מפורש לצוות + תיעוד אסמכתה/שיחה.");
    }
    if (!freshnessVerified || !freshnessBasis.trim()) {
      list.push("נדרש אימות עדכניות מתועד מול ההורה (כולל מי אימת, מתי ועל סמך מה).");
    }
    if (!contactVerified || !contactBasis.trim()) {
      list.push("נדרש לפחות איש קשר אחד מאומת מול ההורה עם שם, קרבה, טלפון תקין ואסמכתה.");
    }
    if (!flagResolved || !flagResolutionNote.trim()) {
      list.push("קיים חוסר חוסם פתוח (הנחיות לאסתמה מאמצית) — יש לתעד את הפתרון לפני סגירה.");
    }
    return list;
  }, [
    shareGranted,
    shareBasis,
    freshnessVerified,
    freshnessBasis,
    contactVerified,
    contactBasis,
    flagResolved,
    flagResolutionNote,
  ]);

  const nextActionText = useMemo(() => {
    if (approved) {
      return "המסמך מאושר — ניתן לצפות ב״דף מידע והיערכות רפואית לחניכה״ ולהפיק PDF לצוות המורשה.";
    }
    if (blockers.length > 0) {
      return `הפעולה הבאה הנדרשת: להשלים ${blockers.length} תנאים חסרים בשלב 2 (אימות עדכניות מתועד וסגירת חוסר הנחיות האסתמה) לפני אישור ופרסום.`;
    }
    return "כל תנאי הפרסום מולאו — עבור לצעד 3 לתצוגה מקדימה סופית ואישור המסמך להפקת PDF.";
  }, [approved, blockers.length]);

  const sheetData: MedicalPreparationSheetData = useMemo(
    () => ({
      mode: approved ? "approved" : "draft",
      isSynthetic: true,
      studentName: "תמר כהן",
      department: "בת מלך",
      branch: "רחובות",
      grade: "ז׳",
      sensitivities,
      contacts: [
        {
          id: "ct-1",
          name: "רחל כהן",
          relation: "אם",
          phone: "050-1112233",
          verified: contactVerified && Boolean(contactBasis.trim()),
          verifiedBy: "רכזת רפואה",
          verifiedAt: "02/12/2026",
          verificationBasis: contactBasis,
        },
        {
          id: "ct-2",
          name: "דוד כהן",
          relation: "אב",
          phone: "052-4445566",
          verified: contactVerified && Boolean(contactBasis.trim()),
          verifiedBy: "רכזת רפואה",
          verifiedAt: "02/12/2026",
          verificationBasis: contactBasis,
        },
      ],
      updatedAt: "02/12/2026",
      reviewerName: "חני לוי (רכזת תיק)",
      approverName: approved ? "מנהלת תחום רפואה (מאשרת)" : null,
      versionNumber: approved ? "גרסה 1 (מאושרת)" : "טיוטה #2",
    }),
    [approved, sensitivities, contactVerified, contactBasis],
  );

  const updateSensitivityField = (
    id: string,
    field: "pastEventsBackground" | "symptomInstructions" | "symptomInstructionsOrigin",
    value: string,
  ) => {
    setApproved(false);
    setSensitivities((prev) =>
      prev.map((s) => (s.id === id ? { ...s, [field]: value || null } : s)),
    );
  };

  return (
    <div dir="rtl" className="mx-auto max-w-6xl space-y-4 p-4 pb-20 md:p-6">
      {/* Top navigation & synthetic notice */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/medical" className="inline-flex items-center gap-1 text-sm font-bold text-brand-cyan">
          <ArrowRight size={14} /> חזרה למודול רפואה
        </Link>
        <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-900">
          דוגמה חזותית — נתונים סינתטיים בלבד (ללא שינוי במסד)
        </span>
      </div>

      {/* Clear Next Action Banner */}
      <header className="rounded-2xl border border-border-subtle bg-white p-4 shadow-sm print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-gray-500">
              תיק רפואי · תמר כהן (בת מלך · רחובות · כיתה ז׳)
            </p>
            <h1 className="mt-0.5 text-lg font-black text-brand-dark md:text-xl">
              {nextActionText}
            </h1>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-black ${
              approved
                ? "bg-emerald-100 text-emerald-900"
                : "bg-amber-100 text-amber-950"
            }`}
          >
            {approved ? "מאושר להפקת PDF" : "טיוטה — לא להפצה"}
          </span>
        </div>

        {/* 3-Step Guided Stepper */}
        <nav aria-label="שלבי העבודה" className="mt-4 grid gap-2 sm:grid-cols-3">
          {[
            { id: 1 as StepId, label: "1. בדיקת תשובות ההורה", icon: FileText },
            { id: 2 as StepId, label: "2. השלמות ועריכת המסמך", icon: Edit3 },
            { id: 3 as StepId, label: "3. תצוגה מקדימה ואישור", icon: Eye },
          ].map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-black transition ${
                  active
                    ? "border-brand-dark bg-brand-dark text-white"
                    : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100"
                }`}
              >
                <Icon size={14} />
                {s.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* STEP 1: Read-only parent answers */}
      {step === 1 && (
        <section className="rounded-2xl border border-border-subtle bg-white p-5 space-y-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-black text-brand-dark">
                צעד 1: תשובות ההורה המקוריות (לקריאה בלבד)
              </h2>
              <p className="text-xs text-gray-500">
                טופס הורה · מולא ע״י רחל כהן בתאריך 15/10/2026 — תשובות המקור אינן משתנות לעולם.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-600">
              <Lock size={12} /> מקור נעול לעריכה
            </span>
          </div>

          <ul className="grid gap-2.5 md:grid-cols-2">
            {SYNTHETIC_PARENT_ANSWERS.map((row) => (
              <li key={row.q} className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-sm">
                <div className="text-[11px] font-bold text-gray-500">{row.q}</div>
                <div className="mt-1 font-bold text-gray-800">{row.a}</div>
              </li>
            ))}
          </ul>

          <div className="flex justify-end">
            <Button type="button" onClick={() => setStep(2)}>
              המשך לצעד 2: השלמות ועריכת המסמך
            </Button>
          </div>
        </section>
      )}

      {/* STEP 2: Completions & Document Editing */}
      {step === 2 && (
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.9fr)] lg:items-start print:hidden">
          {/* Document sections editor */}
          <div className="space-y-4 rounded-2xl border border-border-subtle bg-white p-5">
            <div>
              <h2 className="text-base font-black text-brand-dark">
                צעד 2: עריכת סעיפי המסמך (חלק נפרד לכל רגישות)
              </h2>
              <p className="text-xs text-gray-500">
                כל שינוי כאן נשמר בטיוטת המסמך בלבד ואינו משנה את תשובות ההורה המקוריות.
              </p>
            </div>

            {sensitivities.map((s, idx) => (
              <div
                key={s.id}
                className="rounded-xl border border-gray-200 bg-gray-50/50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-brand-dark">
                    רגישות #{idx + 1}: {s.title}
                  </h3>
                  <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-gray-600 border border-gray-200">
                    {s.severityLabel}
                  </span>
                </div>

                {idx === 1 && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        5. רקע — אירועים ותסמינים בעבר (השלמה מול ההורה)
                      </label>
                      <Input
                        value={s.pastEventsBackground || ""}
                        onChange={(e) =>
                          updateSensitivityField(s.id, "pastEventsBackground", e.target.value)
                        }
                        placeholder="שאלה להשלמה: מתי היה אירוע קוצר הנשימה האחרון?"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        7. הנחיות במקרה של הופעת תסמינים (רק לפי מקור מוסמך)
                      </label>
                      <Input
                        value={s.symptomInstructions || ""}
                        onChange={(e) =>
                          updateSensitivityField(s.id, "symptomInstructions", e.target.value)
                        }
                        placeholder="למשל: להפסיק מאמץ, לשבת במנוחה, שימוש במשאף ונטולין וליידע הורה"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        מקור ההנחיה (חובה לציין מקור)
                      </label>
                      <Input
                        value={s.symptomInstructionsOrigin || ""}
                        onChange={(e) =>
                          updateSensitivityField(s.id, "symptomInstructionsOrigin", e.target.value)
                        }
                        placeholder="למשל: שיחת בירור עם האם רחל כהן (02/12/2026)"
                      />
                    </div>
                  </div>
                )}

                {idx === 0 && (
                  <p className="text-xs text-emerald-800 font-bold">
                    ✓ כל סעיפי אלרגיית הבוטנים מלאים ומגובים במכתב אלרגולוג ובדיווח המקור.
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Publish preconditions & documented verifications */}
          <aside className="space-y-3 rounded-2xl border border-border-subtle bg-white p-4">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-brand-dark">
              <ClipboardCheck size={15} />
              תנאי פרסום ותיעוד אימותים
            </h2>

            {/* 1. Share consent */}
            <div className="rounded-xl border border-gray-200 p-3 space-y-1.5 text-xs">
              <label className="flex items-center gap-2 font-bold text-gray-800">
                <input
                  type="checkbox"
                  checked={shareGranted}
                  onChange={(e) => {
                    setShareGranted(e.target.checked);
                    setApproved(false);
                  }}
                />
                1. אישור שיתוף מפורש לצוות
              </label>
              <Input
                value={shareBasis}
                onChange={(e) => {
                  setShareBasis(e.target.value);
                  setApproved(false);
                }}
                placeholder="אסמכתה / שיחה לאישור השיתוף (חובה)"
              />
            </div>

            {/* 2. Freshness */}
            <div className="rounded-xl border border-gray-200 p-3 space-y-1.5 text-xs">
              <label className="flex items-center gap-2 font-bold text-gray-800">
                <input
                  type="checkbox"
                  checked={freshnessVerified}
                  onChange={(e) => {
                    setFreshnessVerified(e.target.checked);
                    setApproved(false);
                  }}
                />
                2. אימות עדכניות מול ההורה
              </label>
              <Input
                value={freshnessBasis}
                onChange={(e) => {
                  setFreshnessBasis(e.target.value);
                  setApproved(false);
                }}
                placeholder="על סמך איזו שיחה/אסמכתה אומתה העדכניות? (חובה)"
              />
            </div>

            {/* 3. Contact verification */}
            <div className="rounded-xl border border-gray-200 p-3 space-y-1.5 text-xs">
              <label className="flex items-center gap-2 font-bold text-gray-800">
                <input
                  type="checkbox"
                  checked={contactVerified}
                  onChange={(e) => {
                    setContactVerified(e.target.checked);
                    setApproved(false);
                  }}
                />
                3. איש קשר מאומת (רחל כהן · אם · 050-1112233)
              </label>
              <Input
                value={contactBasis}
                onChange={(e) => {
                  setContactBasis(e.target.value);
                  setApproved(false);
                }}
                placeholder="אסמכתת אימות איש הקשר (חובה)"
              />
            </div>

            {/* 4. Blocking flag resolution */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-1.5 text-xs">
              <label className="flex items-center gap-2 font-bold text-amber-950">
                <input
                  type="checkbox"
                  checked={flagResolved}
                  onChange={(e) => {
                    setFlagResolved(e.target.checked);
                    setApproved(false);
                  }}
                />
                4. סגירת חוסר חוסם: הנחיות אסתמה מאמצית
              </label>
              <Input
                value={flagResolutionNote}
                onChange={(e) => {
                  setFlagResolutionNote(e.target.value);
                  setApproved(false);
                }}
                placeholder="תיעוד הפתרון לסגירת החוסר (חובה)"
              />
            </div>

            <Button
              type="button"
              className="w-full"
              onClick={() => setStep(3)}
            >
              עבור לצעד 3: תצוגה מקדימה של המסמך
            </Button>
          </aside>
        </section>
      )}

      {/* STEP 3: Preview & Approve */}
      {step === 3 && (
        <section className="space-y-4">
          {/* Approval gate panel (hidden on print) */}
          <div className="mx-auto max-w-[210mm] rounded-2xl border border-border-subtle bg-white p-4 space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black text-brand-dark">
                צעד 3: בדיקה סופית ואישור המסמך
              </h2>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="!px-3 !py-1.5 text-xs"
                  onClick={() => setStep(2)}
                >
                  חזרה לעריכה והשלמות
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  className="!px-3.5 !py-1.5 text-xs"
                  disabled={blockers.length > 0 || approved}
                  onClick={() => setApproved(true)}
                  icon={<CheckCircle2 size={14} />}
                >
                  {approved ? "המסמך אושר" : "אשר ופרסם (פתח הפקת PDF)"}
                </Button>
              </div>
            </div>

            {blockers.length > 0 && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-950 space-y-1">
                <p className="flex items-center gap-1.5 font-black">
                  <AlertCircle size={14} />
                  לא ניתן לאשר ולהפיק PDF — חסרים {blockers.length} תנאי פרסום:
                </p>
                <ul className="list-disc pr-5 space-y-0.5">
                  {blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* The actual formatted A4 document */}
          <MedicalPreparationSheet data={sheetData} />
        </section>
      )}
    </div>
  );
}
