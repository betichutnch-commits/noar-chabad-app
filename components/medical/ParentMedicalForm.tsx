"use client";

import React, { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ParentFormConditionBlockFields } from "@/components/medical/ParentFormConditionBlockFields";
import { parseYesNoNotProvided } from "@/lib/medical/import/normalizeAnswers";
import {
  FRESHNESS_DECLARATION_QUESTION,
  newConditionBlock,
} from "@/lib/medical/parentForm/conditionBlock";
import {
  OTHER_MEDICAL_PROMPT_QUESTION,
  UNKNOWN_ANSWER,
  clearAllergyAnswers,
  clearOtherMedicalAnswers,
  emptyParentFormAnswers,
  hasAllergyDraftContent,
  hasOtherMedicalDraftContent,
  normalizeParentFormAnswers,
  type ParentFormAnswers,
} from "@/lib/medical/parentForm/types";
import { validateParentFormAnswers } from "@/lib/medical/parentForm/validate";

type Step = "form" | "summary" | "done";

const YES_NO_UNKNOWN = [
  { value: "כן", label: "כן" },
  { value: "לא", label: "לא" },
  { value: UNKNOWN_ANSWER, label: "לא ידוע / נדרש בירור" },
];

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="mb-1 block text-sm font-bold text-gray-800">{children}</label>;
}

function YesNoUnknown({
  value,
  onChange,
  name,
}: {
  value: string;
  onChange: (v: string) => void;
  name: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {YES_NO_UNKNOWN.map((opt) => (
        <button
          key={opt.value}
          type="button"
          name={name}
          onClick={() => onChange(opt.value)}
          className={`rounded-xl border px-3 py-2 text-xs font-bold ${
            value === opt.value
              ? "border-brand-dark bg-brand-dark text-white"
              : "border-gray-200 bg-white text-gray-700"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function ParentMedicalForm({
  token,
  initialAnswers,
  youthLabel,
  expiresAt,
  continuationLimit,
}: {
  token: string;
  initialAnswers: ParentFormAnswers;
  youthLabel: string;
  expiresAt: string;
  continuationLimit: string;
}) {
  const [answers, setAnswers] = useState<ParentFormAnswers>(() =>
    normalizeParentFormAnswers(initialAnswers.fields ? initialAnswers : emptyParentFormAnswers()),
  );
  const [step, setStep] = useState<Step>("form");
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [donePayload, setDonePayload] = useState<{
    message: string;
    needs_completion?: boolean;
    completion_hints?: string[];
  } | null>(null);

  const patchField = (key: string, value: string) => {
    setAnswers((prev) => {
      const unknown = prev.unknown_fields.filter((k) => k !== key);
      if (value === UNKNOWN_ANSWER) unknown.push(key);
      return {
        ...prev,
        fields: { ...prev.fields, [key]: value },
        unknown_fields: unknown,
      };
    });
  };

  const uploadFile = async (file: File): Promise<{ id: string } | null> => {
    setSaving(true);
    setError("");
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch(`/api/parent-medical/${encodeURIComponent(token)}/upload`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "העלאה נכשלה");
      setAnswers((prev) => ({
        ...prev,
        attachments: [...prev.attachments, json.attachment],
      }));
      setOkMsg(`צורף: ${json.attachment.file_name} (פרטי — בלי קישור הורדה ציבורי)`);
      return { id: json.attachment.id as string };
    } catch (err) {
      setError(err instanceof Error ? err.message : "העלאה נכשלה");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const hasAllergy = parseYesNoNotProvided(answers.fields.has_allergy_yes_no);
  const otherPrompt = parseYesNoNotProvided(answers.fields.other_sensitivity_prompt);

  const validation = useMemo(() => validateParentFormAnswers(answers), [answers]);

  const saveDraft = async () => {
    setSaving(true);
    setError("");
    setOkMsg("");
    try {
      const res = await fetch(`/api/parent-medical/${encodeURIComponent(token)}/draft`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "שמירת טיוטה נכשלה");
      setOkMsg("הטיוטה נשמרה בסשן זה — המשך ממכשיר אחר חסום עד אימות הורה");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שמירת טיוטה נכשלה");
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/parent-medical/${encodeURIComponent(token)}/submit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = Array.isArray(json?.errors) ? json.errors.join(" · ") : json?.error;
        throw new Error(detail || "שליחה נכשלה");
      }
      setDonePayload({
        message: json.message,
        needs_completion: json.needs_completion,
        completion_hints: json.completion_hints,
      });
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שליחה נכשלה");
      setStep("form");
    } finally {
      setSaving(false);
    }
  };

  if (step === "done" && donePayload) {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-4">
        <h1 className="text-xl font-black text-brand-dark">תודה</h1>
        <p className="text-sm font-bold text-gray-800">{donePayload.message}</p>
        {donePayload.needs_completion && donePayload.completion_hints?.length ? (
          <ul className="list-disc pr-5 text-sm text-amber-900">
            {donePayload.completion_hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  if (step === "summary") {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-4 pb-24">
        <h1 className="text-xl font-black text-brand-dark">סיכום לפני שליחה</h1>
        <p className="text-sm text-gray-600">בדקו את הפרטים. אחרי שליחה לא ניתן לערוך בקישור זה.</p>
        <div className="space-y-2 rounded-2xl border border-gray-200 bg-white p-3 text-sm">
          <p>
            <span className="font-bold">ממלא/ת:</span> {answers.fields.filler_name} ·{" "}
            {answers.fields.filler_phone}
          </p>
          <p>
            <span className="font-bold">חניכה:</span> {answers.fields.first_name}{" "}
            {answers.fields.last_name}
          </p>
          <p>
            <span className="font-bold">אלרגיה:</span> {answers.fields.has_allergy_yes_no || "—"}
          </p>
          {hasAllergy === "yes" ? (
            <p>
              <span className="font-bold">חומרים:</span> {answers.fields.allergy_triggers || "—"}
            </p>
          ) : null}
          <p>
            <span className="font-bold">רגישות נוספת:</span>{" "}
            {answers.fields.other_sensitivity_prompt || "—"}
          </p>
          <p>
            <span className="font-bold">טלפוני חירום:</span>{" "}
            {answers.fields.emergency_phones_raw || "—"}
          </p>
          <p>
            <span className="font-bold">קבצים:</span> {answers.attachments.length}
          </p>
          {validation.needsCompletion ? (
            <p className="font-bold text-amber-800">
              יש שדות לבירור — ייפתחו כמשימות השלמה לצוות (בלי תחושת שלמות מלאכותית).
            </p>
          ) : null}
        </div>
        {error ? <p className="text-sm font-bold text-rose-700">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setStep("form")}>
            חזרה לעריכה
          </Button>
          <Button type="button" isLoading={saving} onClick={() => void submit()}>
            שליחה סופית
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-5 p-4 pb-28">
      <header className="space-y-1">
        <p className="text-xs font-bold text-gray-500">שאלון רפואי מקוון</p>
        <h1 className="text-2xl font-black text-brand-dark">{youthLabel}</h1>
        <p className="text-xs text-gray-500">
          בתוקף עד{" "}
          {(() => {
            try {
              return new Intl.DateTimeFormat("he-IL", {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              }).format(new Date(expiresAt));
            } catch {
              return expiresAt;
            }
          })()}
        </p>
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
          {continuationLimit}
        </p>
      </header>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3">
        <h2 className="text-sm font-black">פרטי ממלא/ת</h2>
        <div>
          <FieldLabel>שם ההורה הממלא</FieldLabel>
          <Input
            value={answers.fields.filler_name || ""}
            onChange={(e) => patchField("filler_name", e.target.value)}
          />
        </div>
        <div>
          <FieldLabel>טלפון נייד</FieldLabel>
          <Input
            dir="ltr"
            inputMode="tel"
            value={answers.fields.filler_phone || ""}
            onChange={(e) => patchField("filler_phone", e.target.value)}
          />
        </div>
        <div>
          <FieldLabel>אישור שיתוף עם צוות הסניף</FieldLabel>
          <textarea
            className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
            rows={3}
            placeholder='לדוגמה: "מאשר/ת ליידע את המרכזת והמדריכה"'
            value={answers.fields.consent_raw || ""}
            onChange={(e) => patchField("consent_raw", e.target.value)}
          />
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3">
        <h2 className="text-sm font-black">פרטי החניכה</h2>
        <div>
          <FieldLabel>שם פרטי</FieldLabel>
          <Input
            value={answers.fields.first_name || ""}
            onChange={(e) => patchField("first_name", e.target.value)}
          />
        </div>
        <div>
          <FieldLabel>שם משפחה</FieldLabel>
          <Input
            value={answers.fields.last_name || ""}
            onChange={(e) => patchField("last_name", e.target.value)}
          />
        </div>
        <div>
          <FieldLabel>סניף (אם ידוע)</FieldLabel>
          <Input
            value={answers.fields.branch_raw || ""}
            onChange={(e) => patchField("branch_raw", e.target.value)}
          />
        </div>
        <div>
          <FieldLabel>כיתה (אם ידוע)</FieldLabel>
          <Input
            value={answers.fields.grade || ""}
            onChange={(e) => patchField("grade", e.target.value)}
          />
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3">
        <h2 className="text-sm font-black">אלרגיה</h2>
        <FieldLabel>האם יש אלרגיה?</FieldLabel>
        <YesNoUnknown
          name="has_allergy"
          value={answers.fields.has_allergy_yes_no || ""}
          onChange={(v) => {
            const leavingYes = answers.fields.has_allergy_yes_no === "כן" && v !== "כן";
            if (leavingYes && hasAllergyDraftContent(answers)) {
              const ok = window.confirm("כבר הוזנו פרטי אלרגיה. להסיר אותם מהטיוטה?");
              if (!ok) return;
              setAnswers((prev) =>
                clearAllergyAnswers({
                  ...prev,
                  fields: { ...prev.fields, has_allergy_yes_no: v },
                }),
              );
              return;
            }
            if (v === "כן" && answers.allergies.length === 0) {
              setAnswers((prev) => ({
                ...prev,
                fields: { ...prev.fields, has_allergy_yes_no: v },
                unknown_fields: prev.unknown_fields.filter((k) => k !== "has_allergy_yes_no"),
                allergies: [newConditionBlock()],
              }));
              return;
            }
            patchField("has_allergy_yes_no", v);
          }}
        />
        {hasAllergy === "yes" ? (
          <div className="space-y-3 border-t border-gray-100 pt-3">
            {answers.allergies.map((block, idx) => (
              <ParentFormConditionBlockFields
                key={block.id}
                kind="allergy"
                index={idx}
                block={block}
                canRemove={answers.allergies.length > 1}
                onRemove={() =>
                  setAnswers((prev) => ({
                    ...prev,
                    allergies: prev.allergies.filter((a) => a.id !== block.id),
                  }))
                }
                onChange={(next) =>
                  setAnswers((prev) => ({
                    ...prev,
                    allergies: prev.allergies.map((a) => (a.id === block.id ? next : a)),
                  }))
                }
                attachments={answers.attachments}
                onUpload={uploadFile}
              />
            ))}
            <Button
              type="button"
              variant="outline"
              className="!px-3 !py-2 text-xs"
              onClick={() =>
                setAnswers((prev) => ({
                  ...prev,
                  allergies: [...prev.allergies, newConditionBlock()],
                }))
              }
            >
              הוספת אלרגיה נפרדת
            </Button>
            <p className="text-[11px] text-gray-600">
              לכל אלרגיה ציוד והנחיות משלה — אין לערבב בין אלרגיות.
            </p>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3">
        <h2 className="text-sm font-black">מצב רפואי נוסף</h2>
        <FieldLabel>{OTHER_MEDICAL_PROMPT_QUESTION}</FieldLabel>
        <YesNoUnknown
          name="other_prompt"
          value={answers.fields.other_sensitivity_prompt || ""}
          onChange={(v) => {
            const leavingYes =
              answers.fields.other_sensitivity_prompt === "כן" && v !== "כן";
            if (leavingYes && hasOtherMedicalDraftContent(answers)) {
              const ok = window.confirm(
                "כבר הוזנו פרטי מצב רפואי נוסף. להסיר אותם מהטיוטה?",
              );
              if (!ok) return;
              setAnswers((prev) =>
                clearOtherMedicalAnswers({
                  ...prev,
                  fields: { ...prev.fields, other_sensitivity_prompt: v },
                }),
              );
              return;
            }
            if (v === "כן" && answers.other_conditions.length === 0) {
              setAnswers((prev) => ({
                ...prev,
                fields: { ...prev.fields, other_sensitivity_prompt: v },
                unknown_fields: prev.unknown_fields.filter((k) => k !== "other_sensitivity_prompt"),
                other_conditions: [newConditionBlock()],
              }));
              return;
            }
            patchField("other_sensitivity_prompt", v);
          }}
        />
        {otherPrompt === "yes" ? (
          <div className="space-y-3 border-t border-gray-100 pt-3">
            {answers.other_conditions.map((block, idx) => (
              <ParentFormConditionBlockFields
                key={block.id}
                kind="other"
                index={idx}
                block={block}
                canRemove={answers.other_conditions.length > 1}
                onRemove={() =>
                  setAnswers((prev) => ({
                    ...prev,
                    other_conditions: prev.other_conditions.filter((o) => o.id !== block.id),
                  }))
                }
                onChange={(next) =>
                  setAnswers((prev) => ({
                    ...prev,
                    other_conditions: prev.other_conditions.map((o) =>
                      o.id === block.id ? next : o,
                    ),
                  }))
                }
                attachments={answers.attachments}
                onUpload={uploadFile}
              />
            ))}
            <Button
              type="button"
              variant="outline"
              className="!px-3 !py-2 text-xs"
              onClick={() =>
                setAnswers((prev) => ({
                  ...prev,
                  other_conditions: [...prev.other_conditions, newConditionBlock()],
                }))
              }
            >
              הוספת מצב רפואי נוסף
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3">
        <h2 className="text-sm font-black">עדכניות, חירום והערות</h2>
        <div>
          <FieldLabel>{FRESHNESS_DECLARATION_QUESTION}</FieldLabel>
          <YesNoUnknown
            name="freshness"
            value={answers.freshness_declaration || ""}
            onChange={(v) => {
              setAnswers((prev) => {
                const unknown = prev.unknown_fields.filter((k) => k !== "freshness_declaration");
                if (v === UNKNOWN_ANSWER) unknown.push("freshness_declaration");
                return { ...prev, freshness_declaration: v, unknown_fields: unknown };
              });
            }}
          />
          <p className="mt-1 text-[11px] text-gray-600">
            ההצהרה נשמרת כמקור לבדיקת צוות — אין אימות או פרסום אוטומטי.
          </p>
        </div>
        <div>
          <FieldLabel>טלפונים לחירום</FieldLabel>
          <textarea
            className="w-full rounded-xl border border-border-subtle px-3 py-2 text-sm"
            rows={2}
            placeholder="שם + מספר, אפשר כמה שורות"
            value={answers.fields.emergency_phones_raw || ""}
            onChange={(e) => patchField("emergency_phones_raw", e.target.value)}
          />
          <button
            type="button"
            className="mt-1 text-[11px] font-bold text-amber-800 underline"
            onClick={() => patchField("emergency_phones_raw", UNKNOWN_ANSWER)}
          >
            לא ידוע / נדרש בירור
          </button>
        </div>
        <div>
          <FieldLabel>בקשה לשיחה עם מדריכה/מרכזת?</FieldLabel>
          <YesNoUnknown
            name="call"
            value={answers.fields.call_requested || ""}
            onChange={(v) => patchField("call_requested", v)}
          />
        </div>
        <div>
          <FieldLabel>הערות</FieldLabel>
          <textarea
            className="w-full rounded-xl border border-border-subtle px-3 py-2 text-sm"
            rows={2}
            value={answers.fields.notes_raw || ""}
            onChange={(e) => patchField("notes_raw", e.target.value)}
          />
        </div>
        <div>
          <FieldLabel>צירוף מסמך (PDF/תמונה)</FieldLabel>
          <input
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadFile(f).then(() => undefined);
            }}
          />
          {answers.attachments.length ? (
            <ul className="mt-2 space-y-1 text-xs text-gray-700">
              {answers.attachments.map((a) => (
                <li key={a.id}>📎 {a.file_name}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>

      {error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-800">
          {error}
        </p>
      ) : null}
      {okMsg ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">
          {okMsg}
        </p>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 border-t border-gray-200 bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-lg flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="!px-3 !py-2 text-xs"
            isLoading={saving}
            onClick={() => void saveDraft()}
          >
            שמירה והמשך מאוחר יותר
          </Button>
          <Button
            type="button"
            className="!px-3 !py-2 text-xs"
            onClick={() => {
              const v = validateParentFormAnswers(answers);
              if (!v.ok) {
                setError(v.errors.join(" · "));
                return;
              }
              setError("");
              setStep("summary");
            }}
          >
            לסיכום ושליחה
          </Button>
        </div>
      </div>
    </div>
  );
}
