"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ParentMedicalForm } from "@/components/medical/ParentMedicalForm";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";
import { emptyParentFormAnswers, type ParentFormAnswers } from "@/lib/medical/parentForm/types";

export function ParentMedicalFormClient({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [continuationBlocked, setContinuationBlocked] = useState(false);
  const [needsStart, setNeedsStart] = useState(false);
  const [continuationLimit, setContinuationLimit] = useState(CONTINUATION_LIMIT_HE);
  const [youthLabel, setYouthLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [answers, setAnswers] = useState<ParentFormAnswers>(emptyParentFormAnswers());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/parent-medical/${encodeURIComponent(token)}`, {
          cache: "no-store",
          credentials: "include",
        });
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (json?.continuation_blocked || res.status === 403) {
          setContinuationBlocked(true);
          setContinuationLimit(json?.continuation_limit || CONTINUATION_LIMIT_HE);
          const y = json.youth || {};
          setYouthLabel([y.first_name, y.last_name_initial].filter(Boolean).join(" "));
          setExpiresAt(json.expires_at || "");
          setError(json?.error || "המשך מילוי חסום בסשן זה");
          setLoading(false);
          return;
        }
        if (!res.ok) {
          setError(json?.error || "לא ניתן לפתוח את הקישור");
          setLoading(false);
          return;
        }
        const y = json.youth || {};
        setYouthLabel([y.first_name, y.last_name_initial].filter(Boolean).join(" "));
        setExpiresAt(json.expires_at || "");
        setContinuationLimit(json.continuation_limit || CONTINUATION_LIMIT_HE);
        if (json.session_ready && json.can_edit) {
          setAnswers(json.answers || emptyParentFormAnswers());
          setReady(true);
        } else {
          setNeedsStart(true);
        }
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError("שגיאת רשת בטעינת השאלון");
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const startFilling = async () => {
    setStarting(true);
    setError("");
    try {
      const res = await fetch(`/api/parent-medical/${encodeURIComponent(token)}/start`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.continuation_blocked) {
          setContinuationBlocked(true);
          setContinuationLimit(json.continuation_limit || CONTINUATION_LIMIT_HE);
        }
        throw new Error(json?.error || "לא ניתן להתחיל מילוי");
      }
      setAnswers(json.answers || emptyParentFormAnswers());
      setNeedsStart(false);
      setReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "לא ניתן להתחיל מילוי");
    } finally {
      setStarting(false);
    }
  };

  if (loading) {
    return <p className="p-6 text-center text-sm font-bold text-gray-600">טוען שאלון…</p>;
  }

  if (continuationBlocked) {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-6">
        <h1 className="text-xl font-black text-brand-dark">המשך מילוי חסום</h1>
        {youthLabel ? <p className="text-sm font-bold text-gray-800">{youthLabel}</p> : null}
        <p className="text-sm font-bold text-rose-800">{error}</p>
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {continuationLimit}
        </p>
      </div>
    );
  }

  if (error && !needsStart && !ready) {
    return (
      <div className="mx-auto max-w-lg space-y-2 p-6 text-center">
        <h1 className="text-xl font-black text-brand-dark">לא ניתן לפתוח</h1>
        <p className="text-sm font-bold text-rose-800">{error}</p>
      </div>
    );
  }

  if (needsStart && !ready) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-6">
        <p className="text-xs font-bold text-gray-500">שאלון רפואי מקוון</p>
        <h1 className="text-2xl font-black text-brand-dark">{youthLabel || "שאלון רפואי"}</h1>
        <p className="text-sm text-gray-700">
          תצוגה מקדימה של קישור (למשל WhatsApp) אינה מתחילה את המילוי ואינה חוסמת אתכם. לחצו במפורש כדי
          להתחיל באותו מכשיר ודפדפן.
        </p>
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
          {continuationLimit}
        </p>
        {error ? <p className="text-sm font-bold text-rose-800">{error}</p> : null}
        <Button type="button" isLoading={starting} onClick={() => void startFilling()}>
          התחלת מילוי השאלון
        </Button>
      </div>
    );
  }

  return (
    <ParentMedicalForm
      token={token}
      initialAnswers={answers}
      youthLabel={youthLabel || "שאלון רפואי"}
      expiresAt={expiresAt}
      continuationLimit={continuationLimit}
    />
  );
}
