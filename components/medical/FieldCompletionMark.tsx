"use client";

import React from "react";
import {
  REQUIREMENT_STATUS_LABELS,
  type RequirementStatusKind,
} from "@/lib/medical/publishRequirements";

export type FieldCompletionTone = "blocking" | "advisory";

/**
 * Keep a stable DOM wrapper so clearing a gap (tone → null) does not remount
 * inputs mid-typing and steal focus / jump to the next field.
 */
export function FieldCompletionMark({
  tone,
  hint,
  status,
  children,
}: {
  tone: FieldCompletionTone | null;
  hint: string;
  /** Explicit requirement status when known (חסר / דורש בירור / …). */
  status?: RequirementStatusKind | null;
  children: React.ReactNode;
}) {
  const blocking = tone === "blocking";
  const statusLabel =
    status && (status === "missing" || status === "needs_clarification" || status === "not_applicable")
      ? REQUIREMENT_STATUS_LABELS[status]
      : blocking
        ? "חסר"
        : "דורש בירור";

  return (
    <div>
      <div
        className={
          tone
            ? `rounded-xl border-2 p-0.5 ${blocking ? "border-rose-500" : "border-amber-400"}`
            : "rounded-xl border-2 border-transparent p-0.5"
        }
      >
        {children}
      </div>
      {tone ? (
        <p className={`mt-1 text-[11px] font-bold ${blocking ? "text-rose-800" : "text-amber-900"}`}>
          <span>
            {blocking ? "נדרש להשלמה" : "לבירור"} ({statusLabel}).
          </span>{" "}
          {hint}
        </p>
      ) : null}
    </div>
  );
}
