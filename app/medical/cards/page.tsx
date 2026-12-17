"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, FileText, Loader2, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  MedicalPreparationSheet,
  staffCardSnapshotToSheetData,
} from "@/components/medical/MedicalPreparationSheet";
import {
  ANSWER_VALUE_LABELS,
  CONDITION_KIND_LABELS,
  FRESHNESS_STATUS_LABELS,
  SHARE_STATUS_LABELS,
  formatMedicalDate,
  labelOrFallback,
} from "@/lib/medical/labels";
import type { StaffCardSnapshot } from "@/lib/medical/staffCard";

type PublishedCardItem = {
  youth_id: string;
  approved_version_id: string;
  approved_at: string;
  version_number?: string;
  approver_name?: string | null;
  reviewer_name?: string | null;
  snapshot: StaffCardSnapshot;
};

export default function MedicalCardsPage() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cards, setCards] = useState<PublishedCardItem[]>([]);
  const [selectedCard, setSelectedCard] = useState<PublishedCardItem | null>(null);

  const loadCards = useCallback(async (q: string) => {
    setLoading(true);
    setError("");
    try {
      const url = q.trim()
        ? `/api/medical/cards?q=${encodeURIComponent(q.trim())}`
        : "/api/medical/cards";
      const res = await fetch(url, { credentials: "include", cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || res.statusText);
      setCards(Array.isArray(json.cards) ? json.cards : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "טעינת הכרטיסים נכשלה");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCards(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query, loadCards]);

  if (selectedCard) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8 print:max-w-none print:p-0">
        <div className="flex items-center justify-between gap-2 print:hidden">
          <Button
            type="button"
            variant="outline"
            className="!px-3 !py-1.5 text-xs"
            icon={<ArrowRight size={14} />}
            onClick={() => setSelectedCard(null)}
          >
            חזרה לרשימת הכרטיסים
          </Button>
        </div>
        <MedicalPreparationSheet
          data={staffCardSnapshotToSheetData({
            snapshot: selectedCard.snapshot,
            approvedAt: selectedCard.approved_at,
            versionId: selectedCard.version_number || selectedCard.approved_version_id,
            mode: "approved",
            reviewerName: selectedCard.reviewer_name || undefined,
            approverName: selectedCard.approver_name ?? undefined,
          })}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-800">כרטיסים מאושרים לצוות</h1>
          <p className="mt-1 text-xs text-gray-500">
            מציג שדות שאושרו לפרסום בלבד לפי הרשאת מחלקה/סניף — ללא תשובות מקור, הערות פנימיות או מסמכים פנימיים.
          </p>
        </div>
      </header>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="חיפוש לפי שם, מחלקה או סניף..."
          className="pr-9"
        />
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="animate-spin text-brand-cyan" size={28} />
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-2xl border border-border-subtle bg-white p-6 text-center text-sm text-gray-500">
          אין כרטיסים מאושרים להצגה בהיקף ההרשאה שלך.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {cards.map((card) => {
            const s = card.snapshot;
            return (
              <article
                key={card.youth_id}
                className="rounded-2xl border border-border-subtle bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-black text-gray-900">
                      {s.first_name} {s.last_name}
                    </h2>
                    <p className="text-xs text-gray-500">
                      {[s.department, s.branch_raw, s.grade ? `כיתה ${s.grade}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                    <ShieldCheck size={12} /> מאושר
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-gray-600">
                  <span className="rounded bg-gray-100 px-2 py-0.5 font-semibold">
                    {FRESHNESS_STATUS_LABELS[s.freshness_status]}
                  </span>
                  <span className="rounded bg-gray-100 px-2 py-0.5 font-semibold">
                    {SHARE_STATUS_LABELS[s.share_status]}
                  </span>
                  <span className="rounded bg-gray-100 px-2 py-0.5">
                    אושר: {formatMedicalDate(card.approved_at)}
                  </span>
                </div>

                <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
                  {s.conditions.some((c) => c.life_threatening === "yes") && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-xl border-2 border-rose-700 bg-rose-50 px-3 py-2 text-xs font-black text-rose-950"
                    >
                      <AlertTriangle size={14} className="shrink-0 text-rose-700" />
                      <span>
                        דווח על מצב מסכן חיים —{" "}
                        {s.conditions
                          .filter((c) => c.life_threatening === "yes")
                          .map((c) => c.description_raw)
                          .join(" · ")}{" "}
                        (מקור הקביעה: דיווח הורה)
                      </span>
                    </div>
                  )}
                  <h3 className="text-xs font-black text-gray-700">מצבים רפואיים מאושרים</h3>
                  {s.conditions.length === 0 ? (
                    <p className="text-xs text-gray-500">אין מצבים מדווחים בכרטיס.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {s.conditions.map((c, idx) => (
                        <li key={idx} className="rounded-xl bg-gray-50 px-3 py-2 text-xs">
                          <div className="font-bold text-gray-800">
                            {labelOrFallback(CONDITION_KIND_LABELS, c.condition_kind, c.condition_kind)}:{" "}
                            {c.description_raw}
                          </div>
                          {c.triggers_raw && (
                            <p className="mt-0.5 text-gray-600">טריגרים: {c.triggers_raw}</p>
                          )}
                          <p className="mt-0.5 text-[11px] text-gray-500">
                            סכנת חיים: {labelOrFallback(ANSWER_VALUE_LABELS, c.life_threatening, c.life_threatening)}
                            {" · "}
                            ציוד נדרש: {labelOrFallback(ANSWER_VALUE_LABELS, c.equipment_needed, c.equipment_needed)}
                            {" · "}
                            מביא/ה ציוד: {labelOrFallback(ANSWER_VALUE_LABELS, c.brings_own_equipment, c.brings_own_equipment)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-3 border-t border-gray-100 pt-3">
                  <h3 className="text-xs font-black text-gray-700">אנשי קשר לחירום</h3>
                  {s.emergency_contacts.length === 0 ? (
                    <p className="mt-1 text-xs text-gray-500">אין אנשי קשר מאומתים.</p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-xs text-gray-700">
                      {s.emergency_contacts.map((c, idx) => (
                        <li key={idx}>
                          {c.name || "איש קשר"} {c.relation ? `(${c.relation})` : ""} —{" "}
                          <span dir="ltr" className="font-mono font-bold">
                            {c.phone}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="mt-3 flex justify-end border-t border-gray-100 pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="!px-3 !py-1.5 text-xs"
                    icon={<FileText size={13} />}
                    onClick={() => setSelectedCard(card)}
                  >
                    פתיחת דף היערכות / הפקת PDF
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
