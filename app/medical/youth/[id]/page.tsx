"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { YouthFileView } from "@/components/medical/YouthFileView";
import { ANSWER_VALUE_LABELS, labelOrFallback, CONDITION_KIND_LABELS } from "@/lib/medical/labels";
import type { MedicalYouthFile } from "@/lib/medical/types";

type StaffCardView = {
  view: "staff_card";
  youth_id: string;
  first_name: string;
  last_name: string;
  staff_card: {
    conditions_summary: Array<{
      kind: string;
      description: string;
      life_threatening: string;
      equipment_needed: string;
    }>;
    contacts_for_emergency: Array<{
      name: string | null;
      phone: string;
      relation: string | null;
    }>;
  };
};

export default function MedicalYouthFilePage() {
  const params = useParams();
  const youthId = String(params?.id || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [file, setFile] = useState<MedicalYouthFile | null>(null);
  const [cardOnly, setCardOnly] = useState<StaffCardView | null>(null);

  useEffect(() => {
    if (!youthId) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/medical/youth/${encodeURIComponent(youthId)}`, {
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || res.statusText);
        if (cancelled) return;
        if (json.view === "staff_card") {
          setCardOnly(json as StaffCardView);
          setFile(null);
        } else {
          setFile(json.file as MedicalYouthFile);
          setCardOnly(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "שגיאה");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [youthId]);

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-brand-cyan" size={36} />
      </div>
    );
  }

  if (error || (!file && !cardOnly)) {
    return (
      <div className="p-8">
        <Link href="/medical" className="mb-4 inline-flex items-center gap-1 text-sm font-bold text-brand-cyan">
          <ArrowRight size={14} /> חזרה לתיקים
        </Link>
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">{error || "לא נמצא"}</div>
      </div>
    );
  }

  if (cardOnly) {
    return (
      <div className="space-y-6 p-4 pb-28 md:p-8">
        <Link href="/medical" className="inline-flex items-center gap-1 text-sm font-bold text-brand-cyan">
          <ArrowRight size={14} /> חזרה לתיקים
        </Link>
        <div>
          <h1 className="text-2xl font-black text-gray-800 md:text-3xl">
            {cardOnly.first_name} {cardOnly.last_name}
          </h1>
          <p className="text-sm text-gray-500">כרטיס צוות בלבד — אין גישה לתיק המלא / דיווחי הורים</p>
        </div>
        <section className="rounded-3xl border border-border-subtle bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-black text-gray-800">סיכום מצבים</h2>
          {cardOnly.staff_card.conditions_summary.length === 0 && (
            <p className="text-sm text-gray-500">אין מצבים בכרטיס</p>
          )}
          <ul className="space-y-2 text-sm">
            {cardOnly.staff_card.conditions_summary.map((c, i) => (
              <li key={i} className="rounded-xl bg-gray-50 px-3 py-2">
                <span className="font-bold">
                  {labelOrFallback(CONDITION_KIND_LABELS, c.kind)}: {c.description}
                </span>
                <span className="mr-2 text-xs text-gray-500">
                  · מסכן חיים:{" "}
                  {ANSWER_VALUE_LABELS[c.life_threatening as keyof typeof ANSWER_VALUE_LABELS] ||
                    c.life_threatening}{" "}
                  · ציוד:{" "}
                  {ANSWER_VALUE_LABELS[c.equipment_needed as keyof typeof ANSWER_VALUE_LABELS] ||
                    c.equipment_needed}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-3xl border border-border-subtle bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-black text-gray-800">אנשי קשר לחירום</h2>
          <ul className="space-y-2 text-sm">
            {cardOnly.staff_card.contacts_for_emergency.map((c, i) => (
              <li key={i} className="flex justify-between rounded-xl bg-gray-50 px-3 py-2">
                <span className="font-bold">
                  {c.name || "שם לא נמסר"} {c.relation ? `(${c.relation})` : ""}
                </span>
                <span className="font-mono" dir="ltr">
                  {c.phone}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  return <YouthFileView initialFile={file!} />;
}
