"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FRESHNESS_STATUS_LABELS, TREATMENT_STATUS_LABELS } from "@/lib/medical/labels";
import type { MedicalCaseListItem } from "@/lib/medical/types";

type CounterKey =
  | "new_reports"
  | "in_review"
  | "waiting_completion"
  | "call_pending"
  | "ready_to_approve"
  | "needs_freshness";

export default function MedicalCasesPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cases, setCases] = useState<MedicalCaseListItem[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CounterKey | "all">("all");
  const [newFirst, setNewFirst] = useState("");
  const [newLast, setNewLast] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [creatingYouth, setCreatingYouth] = useState(false);
  const [createMsg, setCreateMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch("/api/medical/cases", { credentials: "include", cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || res.statusText);
        }
        if (!cancelled) setCases(Array.isArray(json.cases) ? json.cases : []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "שגיאה בטעינה");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const counters = useMemo(() => {
    return {
      new_reports: cases.filter((c) => c.treatment_status === "new").length,
      in_review: cases.filter((c) => c.treatment_status === "in_review").length,
      waiting_completion: cases.filter((c) => c.treatment_status === "waiting_completion").length,
      call_pending: cases.filter((c) => c.flags.includes("בקשת שיחה")).length,
      ready_to_approve: cases.filter((c) => c.treatment_status === "ready_to_approve").length,
      needs_freshness: cases.filter((c) => c.freshness_status === "needs_update" || c.freshness_status === "not_verified").length,
    };
  }, [cases]);

  const visible = useMemo(() => {
    return cases.filter((item) => {
      const q = query.trim();
      if (q) {
        const hay = `${item.first_name} ${item.last_name} ${item.identity_number || ""}`;
        if (!hay.includes(q)) return false;
      }
      if (filter === "all") return true;
      if (filter === "new_reports") return item.treatment_status === "new";
      if (filter === "in_review") return item.treatment_status === "in_review";
      if (filter === "waiting_completion") return item.treatment_status === "waiting_completion";
      if (filter === "call_pending") return item.flags.includes("בקשת שיחה");
      if (filter === "ready_to_approve") return item.treatment_status === "ready_to_approve";
      if (filter === "needs_freshness") {
        return item.freshness_status === "needs_update" || item.freshness_status === "not_verified";
      }
      return true;
    });
  }, [cases, query, filter]);

  const counterButtons: Array<{ key: CounterKey | "all"; label: string; count: number }> = [
    { key: "all", label: "הכל", count: cases.length },
    { key: "new_reports", label: "דיווחים חדשים", count: counters.new_reports },
    { key: "in_review", label: "בבדיקה", count: counters.in_review },
    { key: "waiting_completion", label: "ממתינים להשלמה", count: counters.waiting_completion },
    { key: "call_pending", label: "בקשות שיחה", count: counters.call_pending },
    { key: "ready_to_approve", label: "מוכנים לאישור", count: counters.ready_to_approve },
    { key: "needs_freshness", label: "דורשים אימות עדכניות", count: counters.needs_freshness },
  ];

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-brand-cyan" size={36} />
      </div>
    );
  }

  return (
    <div className="p-4 pb-24 md:p-8">
      <h1 className="text-2xl font-black text-gray-800 md:text-3xl">מידע רפואי — תיקים לטיפול</h1>
      <p className="mt-1 text-sm text-gray-500">אין שליחת הודעות ואין AI בשלב זה.</p>

      {error && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      )}

      <div className="mt-4 space-y-2 rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4">
        <p className="text-sm font-black text-gray-900">פתיחת חניך חדש (מינימום) להזמנת שאלון</p>
        <p className="text-[11px] text-gray-600">לא נדרש ייבוא רפואי קודם. אחרי יצירה אפשר לפתוח הזמנה בתיק.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input label="שם פרטי" value={newFirst} onChange={(e) => setNewFirst(e.target.value)} />
          <Input label="שם משפחה" value={newLast} onChange={(e) => setNewLast(e.target.value)} />
          <Input label="סניף (אופציונלי)" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} />
        </div>
        <Button
          type="button"
          className="!px-3 !py-1.5 text-xs"
          isLoading={creatingYouth}
          onClick={() => {
            void (async () => {
              setCreatingYouth(true);
              setCreateMsg("");
              try {
                const res = await fetch("/api/medical/youth", {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    first_name: newFirst,
                    last_name: newLast,
                    branch_raw: newBranch,
                  }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json?.error || "יצירה נכשלה");
                setCreateMsg("נוצר — מעבירים לתיק…");
                router.push(json.href);
              } catch (err) {
                setCreateMsg(err instanceof Error ? err.message : "יצירה נכשלה");
              } finally {
                setCreatingYouth(false);
              }
            })();
          }}
        >
          יצירת תיק + מעבר
        </Button>
        {createMsg ? <p className="text-xs font-bold text-gray-800">{createMsg}</p> : null}
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        {counterButtons.map((btn) => (
          <button
            key={btn.key}
            onClick={() => setFilter(btn.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
              filter === btn.key ? "bg-gray-900 text-white" : "border border-gray-200 bg-white text-gray-600"
            }`}
          >
            {btn.label}
            <span className="mr-1.5 rounded-full bg-white/20 px-1.5">{btn.count}</span>
          </button>
        ))}
      </div>

      <div className="relative mt-4 max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="חיפוש לפי שם או ת.ז."
          className="pr-10"
        />
      </div>

      <div className="mt-6 space-y-3">
        {visible.map((item) => (
          <Link
            key={item.youth_id}
            href={`/medical/youth/${item.youth_id}`}
            className="block rounded-3xl border border-border-subtle bg-white p-4 shadow-sm transition hover:border-cyan-200"
          >
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="text-lg font-black text-gray-800">
                  {item.first_name} {item.last_name}
                </div>
                <div className="text-xs text-gray-500">
                  {item.department || "—"} · {item.branch_raw || "—"} · כיתה {item.grade || "—"}
                </div>
                <div className="mt-1 text-sm font-medium text-gray-700">{item.conditions_summary}</div>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                <span className="rounded-lg bg-cyan-50 px-2 py-1 text-cyan-800">
                  {TREATMENT_STATUS_LABELS[item.treatment_status] || item.treatment_status}
                </span>
                <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">
                  {FRESHNESS_STATUS_LABELS[item.freshness_status] || item.freshness_status}
                </span>
                <span className="rounded-lg bg-gray-100 px-2 py-1 text-gray-600">
                  משימות פתוחות: {item.open_tasks}
                </span>
              </div>
            </div>
            {item.flags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {item.flags.map((flag) => (
                  <span key={flag} className="rounded-md bg-pink-50 px-2 py-0.5 text-[10px] font-bold text-brand-pink">
                    {flag}
                  </span>
                ))}
              </div>
            )}
          </Link>
        ))}
        {visible.length === 0 && (
          <div className="rounded-3xl border border-dashed border-gray-200 p-10 text-center text-gray-400">
            אין תיקים להצגה בהרשאות הנוכחיות / בסינון שנבחר
          </div>
        )}
      </div>
    </div>
  );
}
