"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  EQUIPMENT_AVAILABILITY_HINT,
  EQUIPMENT_AVAILABILITY_LABEL,
  EQUIPMENT_BROUGHT_BY_HINT,
  EQUIPMENT_BROUGHT_BY_LABEL,
  EQUIPMENT_INSTRUCTIONS_HINT,
  EQUIPMENT_INSTRUCTIONS_LABEL,
  EQUIPMENT_ITEMS_HINT,
  EQUIPMENT_ITEMS_LABEL,
  EQUIPMENT_NEEDED_QUESTION,
  emptyEquipmentDetail,
  newEquipmentItem,
  type ParentFormEquipmentDetail,
} from "@/lib/medical/parentForm/equipment";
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

function markUnknown(detail: ParentFormEquipmentDetail, key: string): ParentFormEquipmentDetail {
  const unknown_fields = Array.from(new Set([...detail.unknown_fields, key]));
  if (key === "items") {
    return { ...detail, items: [], unknown_fields };
  }
  if (key === "brought_by") return { ...detail, brought_by: UNKNOWN_ANSWER, unknown_fields };
  if (key === "availability_responsibility") {
    return { ...detail, availability_responsibility: UNKNOWN_ANSWER, unknown_fields };
  }
  if (key === "instructions_given") {
    return { ...detail, instructions_given: UNKNOWN_ANSWER, unknown_fields };
  }
  if (key === "needed") return { ...detail, needed: UNKNOWN_ANSWER, unknown_fields };
  return { ...detail, unknown_fields };
}

function clearUnknown(detail: ParentFormEquipmentDetail, key: string): ParentFormEquipmentDetail {
  return {
    ...detail,
    unknown_fields: detail.unknown_fields.filter((k) => k !== key),
  };
}

export function ParentFormEquipmentFields({
  namePrefix,
  value,
  onChange,
  attachments,
  onUpload,
}: {
  namePrefix: string;
  value: ParentFormEquipmentDetail | undefined;
  onChange: (next: ParentFormEquipmentDetail) => void;
  attachments: { id: string; file_name: string }[];
  onUpload: (file: File) => Promise<{ id: string } | null>;
}) {
  const detail = value || emptyEquipmentDetail();
  const neededYes = detail.needed === "כן";

  const setDetail = (next: ParentFormEquipmentDetail) => onChange(next);

  return (
    <div className="space-y-3 rounded-xl border border-amber-100 bg-amber-50/40 p-3">
      <div>
        <FieldLabel>{EQUIPMENT_NEEDED_QUESTION}</FieldLabel>
        <YesNoUnknown
          name={`${namePrefix}_eq_needed`}
          value={detail.needed}
          onChange={(v) => {
            let next = clearUnknown({ ...detail, needed: v }, "needed");
            if (v === UNKNOWN_ANSWER) {
              next = markUnknown(next, "needed");
            } else if (v === "כן" && next.items.length === 0) {
              next = { ...next, items: [newEquipmentItem()] };
            } else if (v === "לא") {
              next = {
                ...next,
                items: [],
                brought_by: "",
                availability_responsibility: "",
                instructions_given: "",
                attachment_ids: [],
                unknown_fields: next.unknown_fields.filter((k) => k === "needed"),
              };
            }
            setDetail(next);
          }}
        />
      </div>

      {neededYes ? (
        <div className="space-y-3 border-t border-amber-100 pt-3">
          <div>
            <FieldLabel>{EQUIPMENT_ITEMS_LABEL}</FieldLabel>
            <p className="mb-2 text-[11px] text-gray-600">{EQUIPMENT_ITEMS_HINT}</p>
            <div className="space-y-2">
              {detail.items.map((item, idx) => (
                <div key={item.id} className="flex gap-2">
                  <Input
                    className="flex-1"
                    placeholder={idx === 0 ? "לדוגמה: מזרק / משאף / כדור / מכשיר" : "פריט נוסף"}
                    value={item.description}
                    onChange={(e) => {
                      const items = detail.items.map((it) =>
                        it.id === item.id ? { ...it, description: e.target.value } : it,
                      );
                      setDetail(clearUnknown({ ...detail, items }, "items"));
                    }}
                  />
                  {detail.items.length > 1 ? (
                    <button
                      type="button"
                      className="text-[11px] font-bold text-rose-700 underline"
                      onClick={() =>
                        setDetail({
                          ...detail,
                          items: detail.items.filter((it) => it.id !== item.id),
                        })
                      }
                    >
                      הסרה
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="!px-3 !py-1.5 text-xs"
                onClick={() =>
                  setDetail(clearUnknown({ ...detail, items: [...detail.items, newEquipmentItem()] }, "items"))
                }
              >
                הוספת פריט
              </Button>
              <button
                type="button"
                className="text-[11px] font-bold text-amber-800 underline"
                onClick={() => setDetail(markUnknown(detail, "items"))}
              >
                לא ידוע / נדרש בירור
              </button>
            </div>
            {detail.unknown_fields.includes("items") ? (
              <p className="mt-1 text-[11px] font-bold text-amber-900">סומן לבירור צוות — מה נדרש</p>
            ) : null}
          </div>

          <div>
            <FieldLabel>{EQUIPMENT_BROUGHT_BY_LABEL}</FieldLabel>
            <p className="mb-1 text-[11px] text-gray-600">{EQUIPMENT_BROUGHT_BY_HINT}</p>
            <Input
              value={detail.unknown_fields.includes("brought_by") ? "" : detail.brought_by}
              placeholder="לדוגמה: ההורה מביא / החניכה מביאה בתיק"
              onChange={(e) =>
                setDetail(clearUnknown({ ...detail, brought_by: e.target.value }, "brought_by"))
              }
            />
            <button
              type="button"
              className="mt-1 text-[11px] font-bold text-amber-800 underline"
              onClick={() => setDetail(markUnknown(detail, "brought_by"))}
            >
              לא ידוע / נדרש בירור
            </button>
          </div>

          <div>
            <FieldLabel>{EQUIPMENT_AVAILABILITY_LABEL}</FieldLabel>
            <p className="mb-1 text-[11px] text-gray-600">{EQUIPMENT_AVAILABILITY_HINT}</p>
            <Input
              value={
                detail.unknown_fields.includes("availability_responsibility")
                  ? ""
                  : detail.availability_responsibility
              }
              placeholder="ההסדר הידוע לכם"
              onChange={(e) =>
                setDetail(
                  clearUnknown(
                    { ...detail, availability_responsibility: e.target.value },
                    "availability_responsibility",
                  ),
                )
              }
            />
            <button
              type="button"
              className="mt-1 text-[11px] font-bold text-amber-800 underline"
              onClick={() => setDetail(markUnknown(detail, "availability_responsibility"))}
            >
              לא ידוע / נדרש בירור
            </button>
          </div>

          <div>
            <FieldLabel>{EQUIPMENT_INSTRUCTIONS_LABEL}</FieldLabel>
            <p className="mb-1 text-[11px] text-gray-600">{EQUIPMENT_INSTRUCTIONS_HINT}</p>
            <textarea
              className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
              rows={2}
              value={
                detail.unknown_fields.includes("instructions_given") ? "" : detail.instructions_given
              }
              onChange={(e) =>
                setDetail(
                  clearUnknown({ ...detail, instructions_given: e.target.value }, "instructions_given"),
                )
              }
            />
            <button
              type="button"
              className="mt-1 text-[11px] font-bold text-amber-800 underline"
              onClick={() => setDetail(markUnknown(detail, "instructions_given"))}
            >
              לא ידוע / נדרש בירור
            </button>
          </div>

          <div>
            <FieldLabel>צירוף מסמך להנחיות/ציוד (אופציונלי)</FieldLabel>
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                void (async () => {
                  const att = await onUpload(f);
                  if (!att) return;
                  setDetail({
                    ...detail,
                    attachment_ids: Array.from(new Set([...detail.attachment_ids, att.id])),
                  });
                })();
              }}
            />
            {detail.attachment_ids.length ? (
              <ul className="mt-2 space-y-1 text-xs text-gray-700">
                {detail.attachment_ids.map((id) => {
                  const meta = attachments.find((a) => a.id === id);
                  return <li key={id}>📎 {meta?.file_name || id}</li>;
                })}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
