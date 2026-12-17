"use client";

import React from "react";
import { Input } from "@/components/ui/Input";
import { ParentFormEquipmentFields } from "@/components/medical/ParentFormEquipmentFields";
import {
  ACTION_INSTRUCTIONS_QUESTION,
  EVENT_SIGNS_QUESTION,
  PREVENTION_QUESTION,
  SELF_RECOGNIZE_QUESTION,
  conditionBlockTitleLabel,
  type ParentFormConditionBlock,
} from "@/lib/medical/parentForm/conditionBlock";
import { UNKNOWN_ANSWER } from "@/lib/medical/parentForm/types";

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

function markUnknown(block: ParentFormConditionBlock, key: string): ParentFormConditionBlock {
  const unknown_fields = Array.from(new Set([...block.unknown_fields, key]));
  return { ...block, [key]: UNKNOWN_ANSWER, unknown_fields } as ParentFormConditionBlock;
}

function clearUnknown(
  block: ParentFormConditionBlock,
  key: string,
  value: string,
): ParentFormConditionBlock {
  return {
    ...block,
    [key]: value,
    unknown_fields: block.unknown_fields.filter((k) => k !== key),
  } as ParentFormConditionBlock;
}

export function ParentFormConditionBlockFields({
  kind,
  index,
  block,
  onChange,
  onRemove,
  canRemove,
  attachments,
  onUpload,
}: {
  kind: "allergy" | "other";
  index: number;
  block: ParentFormConditionBlock;
  onChange: (next: ParentFormConditionBlock) => void;
  onRemove?: () => void;
  canRemove?: boolean;
  attachments: { id: string; file_name: string }[];
  onUpload: (file: File) => Promise<{ id: string } | null>;
}) {
  const title = conditionBlockTitleLabel(kind, block, index);
  const patch = (key: keyof ParentFormConditionBlock, value: string) => {
    onChange(clearUnknown(block, key as string, value));
  };

  return (
    <div className="space-y-3 rounded-xl border border-cyan-100 bg-cyan-50/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-black">{title}</p>
        {canRemove && onRemove ? (
          <button type="button" className="text-[11px] font-bold text-rose-700 underline" onClick={onRemove}>
            הסרה
          </button>
        ) : null}
      </div>

      <div>
        <FieldLabel>{kind === "allergy" ? "לאילו מוצרים/חומרים?" : "מהו המצב הרפואי?"}</FieldLabel>
        <Input
          value={block.unknown_fields.includes("title") ? "" : block.title}
          onChange={(e) => patch("title", e.target.value)}
          placeholder={kind === "allergy" ? "לדוגמה: בוטנים" : "לדוגמה: אסטמה"}
        />
        <button
          type="button"
          className="mt-1 text-[11px] font-bold text-amber-800 underline"
          onClick={() => onChange(markUnknown(block, "title"))}
        >
          לא ידוע / נדרש בירור
        </button>
      </div>

      <div>
        <FieldLabel>{kind === "allergy" ? "מסכנת חיים?" : "מסכן חיים?"}</FieldLabel>
        <YesNoUnknown
          name={`${block.id}_lt`}
          value={block.life_threatening}
          onChange={(v) =>
            onChange(
              v === UNKNOWN_ANSWER
                ? markUnknown(block, "life_threatening")
                : clearUnknown(block, "life_threatening", v),
            )
          }
        />
      </div>

      {kind === "allergy" ? (
        <div>
          <FieldLabel>אופן החשיפה</FieldLabel>
          <Input
            value={block.unknown_fields.includes("exposure_modes") ? "" : block.exposure_modes}
            onChange={(e) => patch("exposure_modes", e.target.value)}
            placeholder="לדוגמה: בליעה / מגע"
          />
          <button
            type="button"
            className="mt-1 text-[11px] font-bold text-amber-800 underline"
            onClick={() => onChange(markUnknown(block, "exposure_modes"))}
          >
            לא ידוע / נדרש בירור
          </button>
        </div>
      ) : (
        <div>
          <FieldLabel>ממה להיזהר?</FieldLabel>
          <Input
            value={block.unknown_fields.includes("avoid") ? "" : block.avoid}
            onChange={(e) => patch("avoid", e.target.value)}
          />
          <button
            type="button"
            className="mt-1 text-[11px] font-bold text-amber-800 underline"
            onClick={() => onChange(markUnknown(block, "avoid"))}
          >
            לא ידוע / נדרש בירור
          </button>
        </div>
      )}

      <div>
        <FieldLabel>תגובות בעבר</FieldLabel>
        <textarea
          className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
          rows={2}
          value={block.unknown_fields.includes("past_reactions") ? "" : block.past_reactions}
          onChange={(e) => patch("past_reactions", e.target.value)}
        />
        <button
          type="button"
          className="mt-1 text-[11px] font-bold text-amber-800 underline"
          onClick={() => onChange(markUnknown(block, "past_reactions"))}
        >
          לא ידוע / נדרש בירור
        </button>
      </div>

      <div>
        <FieldLabel>{PREVENTION_QUESTION}</FieldLabel>
        <textarea
          className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
          rows={2}
          value={block.unknown_fields.includes("prevention_notes") ? "" : block.prevention_notes}
          onChange={(e) => patch("prevention_notes", e.target.value)}
        />
        <button
          type="button"
          className="mt-1 text-[11px] font-bold text-amber-800 underline"
          onClick={() => onChange(markUnknown(block, "prevention_notes"))}
        >
          לא ידוע / נדרש בירור
        </button>
      </div>

      <div className="space-y-3 rounded-xl border border-violet-100 bg-white/80 p-3">
        <p className="text-[11px] font-black text-gray-800">תסמינים והנחיות לצוות</p>
        <div>
          <FieldLabel>{EVENT_SIGNS_QUESTION}</FieldLabel>
          <textarea
            className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
            rows={2}
            value={
              block.unknown_fields.includes("event_recognition_signs")
                ? ""
                : block.event_recognition_signs
            }
            onChange={(e) => patch("event_recognition_signs", e.target.value)}
            placeholder="סימנים שנמסרו — בלי להמציא"
          />
          <button
            type="button"
            className="mt-1 text-[11px] font-bold text-amber-800 underline"
            onClick={() => onChange(markUnknown(block, "event_recognition_signs"))}
          >
            לא ידוע / נדרש בירור
          </button>
        </div>
        <div>
          <FieldLabel>{SELF_RECOGNIZE_QUESTION}</FieldLabel>
          <YesNoUnknown
            name={`${block.id}_rec`}
            value={block.recognizes_symptoms}
            onChange={(v) =>
              onChange(
                v === UNKNOWN_ANSWER
                  ? markUnknown(block, "recognizes_symptoms")
                  : clearUnknown(block, "recognizes_symptoms", v),
              )
            }
          />
        </div>
        <div>
          <FieldLabel>{ACTION_INSTRUCTIONS_QUESTION}</FieldLabel>
          <p className="mb-1 text-[11px] text-gray-600">
            הנחיות לצוות במקרה תסמינים — נפרדות מהוראות שימוש בציוד. אין להמציא הנחיות.
          </p>
          <textarea
            className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
            rows={2}
            value={
              block.unknown_fields.includes("action_instructions") ? "" : block.action_instructions
            }
            onChange={(e) => patch("action_instructions", e.target.value)}
          />
          <button
            type="button"
            className="mt-1 text-[11px] font-bold text-amber-800 underline"
            onClick={() => onChange(markUnknown(block, "action_instructions"))}
          >
            לא ידוע / נדרש בירור
          </button>
        </div>
      </div>

      <ParentFormEquipmentFields
        namePrefix={`${kind}_${block.id}`}
        value={block.equipment}
        onChange={(equipment) => onChange({ ...block, equipment })}
        attachments={attachments}
        onUpload={onUpload}
      />
    </div>
  );
}
