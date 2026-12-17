"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { MedicalCondition } from "@/lib/medical/types";
import { AI_DEMO_BANNER, type StoredFollowup, type StoredSuggestion } from "@/lib/medical/ai/types";

const FIELD_LABELS: Record<string, string> = {
  exposure_modes: "אופן החשיפה",
  past_events_background: "אירועים בעבר",
  prevention_and_equipment: "מניעה וציוד",
  symptom_instructions: "הנחיות לתסמינים",
};

export function AiSectionAssistPanel({
  youthId,
  condition,
  canWrite,
  onConditionUpdated,
}: {
  youthId: string;
  condition: MedicalCondition;
  canWrite: boolean;
  onConditionUpdated: (condition: MedicalCondition) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState(AI_DEMO_BANNER);
  const [suggestions, setSuggestions] = useState<StoredSuggestion[]>([]);
  const [followups, setFollowups] = useState<StoredFollowup[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/medical/youth/${encodeURIComponent(youthId)}/ai-assist`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) {
      throw new Error(json?.error || json?.code || "הפעולה נכשלה");
    }
    return json;
  };

  const generate = async () => {
    setBusy(true);
    setError("");
    try {
      const json = await post({ action: "generate", condition_id: condition.id });
      setBanner(json.banner || json.demoBanner || AI_DEMO_BANNER);
      setSuggestions(json.suggestions || []);
      setFollowups(json.followups || []);
      const nextDrafts: Record<string, string> = {};
      for (const s of json.suggestions || []) nextDrafts[s.id] = s.proposedText;
      setDrafts(nextDrafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "יצירת ההצעות נכשלה");
    } finally {
      setBusy(false);
    }
  };

  const accept = async (suggestion: StoredSuggestion) => {
    setBusy(true);
    setError("");
    try {
      const json = await post({
        action: "accept",
        suggestion_id: suggestion.id,
        final_text: drafts[suggestion.id] ?? suggestion.proposedText,
      });
      if (json.condition) onConditionUpdated(json.condition as MedicalCondition);
      setSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "הקבלה נכשלה");
    } finally {
      setBusy(false);
    }
  };

  const reject = async (suggestion: StoredSuggestion) => {
    setBusy(true);
    setError("");
    try {
      await post({ action: "reject", suggestion_id: suggestion.id });
      setSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "הדחייה נכשלה");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-2">
      <p className="text-xs font-black text-sky-950">{banner}</p>
      <p className="text-[11px] text-sky-900">
        אין מודל פעיל ואין שליחה החוצה. קבלה כותבת לטיוטה בלבד, לא מפרסמת, ולא דורסת טקסט אנושי.
      </p>
      {!canWrite && (
        <p className="text-[11px] font-bold text-amber-900">צפייה בלבד — יצירה וקבלה דורשות הרשאת עריכת תיק.</p>
      )}
      <Button type="button" variant="outline" className="!px-2.5 !py-1 text-[11px]" disabled={!canWrite || busy} onClick={() => void generate()}>
        {busy ? "מעבד..." : "הצעות הדגמה למצב זה"}
      </Button>
      {error ? <p className="text-[11px] font-bold text-rose-800">{error}</p> : null}
      {suggestions.map((suggestion) => (
        <div key={suggestion.id} className="rounded-lg border border-sky-100 bg-white p-2 space-y-1.5">
          <p className="text-[11px] font-black text-gray-800">{FIELD_LABELS[suggestion.targetField] || suggestion.targetField}</p>
          <textarea
            className="w-full rounded-lg border border-gray-200 px-2 py-1 text-xs"
            rows={2}
            value={drafts[suggestion.id] ?? suggestion.proposedText}
            onChange={(e) => setDrafts((prev) => ({ ...prev, [suggestion.id]: e.target.value }))}
            disabled={!canWrite || !suggestion.sourceValid}
          />
          <ul className="space-y-1 text-[11px] text-gray-600">
            {suggestion.sourceAnswerRefs.map((ref) => (
              <li key={`${suggestion.id}-${ref.field_key}`}>
                מקור {ref.parent_report_id} · עמודה {ref.field_key}: «{ref.excerpt}»
              </li>
            ))}
          </ul>
          {!suggestion.sourceValid && (
            <p className="text-[11px] font-bold text-rose-800">אין מקור תקף — אי אפשר לקבל.</p>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              className="!px-2.5 !py-1 text-[11px]"
              disabled={!canWrite || busy || !suggestion.sourceValid || suggestion.status !== "pending"}
              onClick={() => void accept(suggestion)}
            >
              קבל לטיוטה
            </Button>
            <Button
              type="button"
              variant="outline"
              className="!px-2.5 !py-1 text-[11px]"
              disabled={!canWrite || busy}
              onClick={() => void reject(suggestion)}
            >
              דחה
            </Button>
          </div>
        </div>
      ))}
      {followups.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2">
          <p className="text-[11px] font-black text-amber-950">חוסרים לבירור (לא סתירה רפואית ולא המלצת טיפול)</p>
          <ul className="mt-1 list-disc space-y-1 pr-4 text-[11px] text-gray-800">
            {followups.map((item) => (
              <li key={item.id}>{item.questionText}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
