"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import {
  CANONICAL_BLOCKING_TASKS,
  EXISTING_PUBLISH_RULES,
  type CompletionQuestion,
} from "@/lib/medical/completionQuestions";

export function CompletionsChecklist({
  questions,
  onComplete,
}: {
  questions: CompletionQuestion[];
  onComplete: (targetId: string) => void;
}) {
  const blocking = questions.filter((q) => q.severity === "blocking");
  const advisory = questions.filter((q) => q.severity === "advisory");
  const completed = CANONICAL_BLOCKING_TASKS.filter(
    (task) => !blocking.some((q) => q.code === task.code),
  );

  return (
    <div className="space-y-3 rounded-2xl border border-border-subtle bg-white p-4 print:hidden">
      <div>
        <h2 className="text-sm font-black text-brand-dark">רשימת השלמות</h2>
        <p className="text-[11px] text-gray-500">תשובות המקור לא נדרסות.</p>
      </div>

      <details className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-[11px] text-gray-700">
        <summary className="cursor-pointer font-bold text-gray-800">למה נדרשות ההשלמות?</summary>
        <ul className="mt-2 list-disc space-y-0.5 pr-4">
          {EXISTING_PUBLISH_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </details>

      <section className="space-y-2">
        <h3 className="text-xs font-black text-rose-900">
          משימות שחוסמות פרסום ({blocking.length})
        </h3>
        {blocking.length === 0 ? (
          <p className="text-[11px] font-bold text-emerald-800">אין משימות שחוסמות פרסום.</p>
        ) : (
          blocking.map((q) => (
            <TaskRow key={q.id} question={q} tone="blocking" onComplete={onComplete} />
          ))
        )}
      </section>

      {completed.length > 0 && (
        <details className="rounded-xl border border-emerald-100 bg-emerald-50/40 px-3 py-2 text-[11px] text-emerald-900">
          <summary className="cursor-pointer font-bold">משימות שהושלמו ({completed.length})</summary>
          <ul className="mt-2 space-y-1">
            {completed.map((task) => (
              <li key={task.code}>{task.title}</li>
            ))}
          </ul>
        </details>
      )}

      <section className="space-y-2">
        <h3 className="text-xs font-black text-amber-950">
          מידע נוסף שכדאי לברר ({advisory.length})
        </h3>
        {advisory.length === 0 ? (
          <p className="text-[11px] text-gray-500">אין השלמות מייעצות כרגע.</p>
        ) : (
          advisory.map((q) => (
            <TaskRow key={q.id} question={q} tone="advisory" onComplete={onComplete} />
          ))
        )}
      </section>
    </div>
  );
}

function TaskRow({
  question,
  tone,
  onComplete,
}: {
  question: CompletionQuestion;
  tone: "blocking" | "advisory";
  onComplete: (targetId: string) => void;
}) {
  const border =
    tone === "blocking" ? "border-rose-200 bg-rose-50/50" : "border-amber-200 bg-amber-50/40";
  return (
    <article className={`flex items-start justify-between gap-3 rounded-xl border px-3 py-2 text-[11px] ${border}`}>
      <div className="min-w-0">
        <p className="font-black text-gray-900">{question.title}</p>
        {tone === "advisory" && question.triggerAnswer ? (
          <p className="mt-1 text-gray-600">{question.triggerAnswer}</p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        className="!px-3 !py-1.5 shrink-0 text-[11px]"
        onClick={() => onComplete(question.targetId)}
      >
        השלמה
      </Button>
    </article>
  );
}
