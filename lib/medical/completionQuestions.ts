import { FLAG_CODE_LABELS } from "@/lib/medical/labels";
import {
  evaluatePublishRequirements,
  requirementFocusId,
  type RequirementEvaluation,
} from "@/lib/medical/publishRequirements";
import { computePublishBlockers } from "@/lib/medical/staffCard";
import type { MedicalYouthFile, PublishBlocker } from "@/lib/medical/types";

export type CompletionSeverity = "blocking" | "advisory";

export const COMPLETION_FOCUS = {
  share: "medical-complete-share",
  freshness: "medical-complete-freshness",
  contacts: "medical-complete-contacts",
  flags: "medical-complete-flags",
  callNotes: "medical-complete-call-notes",
  exposure: (conditionId: string) => `medical-complete-exposure-${conditionId}`,
  equipment: (conditionId: string) => `medical-complete-equipment-${conditionId}`,
  notes: (conditionId: string) => `medical-complete-notes-${conditionId}`,
  recognition: (conditionId: string) => `medical-complete-recognition-${conditionId}`,
  action: (conditionId: string) => `medical-complete-action-${conditionId}`,
  prevention: (conditionId: string) => `medical-complete-prevention-${conditionId}`,
  risk: (conditionId: string) => `medical-complete-risk-${conditionId}`,
  description: (conditionId: string) => `medical-complete-description-${conditionId}`,
  support: (conditionId: string) => `medical-complete-support-${conditionId}`,
  past: (conditionId: string) => `medical-complete-past-${conditionId}`,
  flag: (flagId: string) => `medical-complete-flag-${flagId}`,
} as const;

export const CANONICAL_BLOCKING_TASKS = [
  {
    code: "share_status_not_granted",
    title: "תיעוד אישור שיתוף מההורה",
    targetId: COMPLETION_FOCUS.share,
  },
  {
    code: "freshness_not_verified",
    title: "אימות שהמידע עדכני",
    targetId: COMPLETION_FOCUS.freshness,
  },
  {
    code: "no_verified_contact",
    title: "השלמה ואימות של איש קשר לחירום",
    targetId: COMPLETION_FOCUS.contacts,
  },
] as const;

export type CompletionQuestion = {
  id: string;
  severity: CompletionSeverity;
  title: string;
  triggerAnswer: string;
  howToComplete: string;
  stepHint: "1" | "2" | "3";
  code: string;
  targetId: string;
  status?: "missing" | "needs_clarification" | "not_applicable" | "completed";
  conditionId?: string;
};

export type CaseWorkStatusKind = "needs_completions" | "ready_for_review" | "published";

export type CaseWorkStatus = {
  kind: CaseWorkStatusKind;
  label: string;
  nextAction: string;
  blockingCount: number;
  advisoryCount: number;
};

/** Display rules for staff — organizational completeness. */
export const EXISTING_PUBLISH_RULES = [
  "זהות ברורה ושיוך ארגוני פעיל; סתירת זהות פתוחה חוסמת",
  "תיאור מצב ברור; באלרגיה — חומרים ודרכי חשיפה ממקור",
  "חומרת סיכון מפורשת עם מקור; מניעה והנחיות פעולה מתועדות",
  "ציוד כשנדרש: מה, מי מביא, היכן זמין, מי בודק",
  "אישור שיתוף ועדכניות מתועדים; לפחות איש קשר אחד מאומת",
  "אין חוסרים חוסמים פתוחים (בקשת שיחה אינה חוסמת פרסום)",
] as const;

function evaluationToQuestion(e: RequirementEvaluation): CompletionQuestion | null {
  if (e.status === "completed" || e.status === "not_applicable") return null;
  if (e.code === "blocking_open_flags") return null;
  return {
    id: `req-${e.code}-${e.conditionId || "case"}`,
    severity: e.severity,
    title: e.title,
    triggerAnswer: e.status === "needs_clarification" ? "דורש בירור" : "חסר",
    howToComplete: e.hint,
    stepHint: e.key === "alternate_contact" ? "2" : "2",
    code: e.code,
    targetId: requirementFocusId(e),
    status: e.status,
    conditionId: e.conditionId,
  };
}

function blockersToFlagQuestions(blockers: PublishBlocker[]): CompletionQuestion[] {
  const out: CompletionQuestion[] = [];
  for (const b of blockers) {
    if (b.code !== "blocking_open_flags" || !b.flags?.length) continue;
    for (const f of b.flags) {
      out.push({
        id: `block-flag-${f.id}`,
        severity: "blocking",
        title: f.explanation || FLAG_CODE_LABELS[f.code] || "חוסר שחוסם פרסום",
        triggerAnswer: FLAG_CODE_LABELS[f.code] || "חוסר פתוח בתיק",
        howToComplete: "לסגור את החוסר עם תיעוד פתרון (מי, מתי ומה נעשה).",
        stepHint: "2",
        code: f.code,
        targetId: COMPLETION_FOCUS.flag(f.id),
        status: "needs_clarification",
      });
    }
  }
  return out;
}

/**
 * Single completion list — blocking mirrors publish requirement evaluation.
 */
export function buildCompletionQuestions(
  file: Pick<
    MedicalYouthFile,
    | "first_name"
    | "last_name"
    | "identity_number"
    | "identity_match_status"
    | "affiliations"
    | "share_status"
    | "share_verified_at"
    | "share_verified_by"
    | "share_verification_basis"
    | "freshness_status"
    | "freshness_verified_at"
    | "freshness_verified_by"
    | "freshness_verification_basis"
    | "contacts"
    | "flags"
    | "conditions"
  >,
): CompletionQuestion[] {
  const evals = evaluatePublishRequirements({
    first_name: file.first_name || "",
    last_name: file.last_name || "",
    identity_number: file.identity_number,
    identity_match_status: file.identity_match_status,
    affiliations: file.affiliations || [],
    share_status: file.share_status,
    share_verified_at: file.share_verified_at,
    share_verified_by: file.share_verified_by,
    share_verification_basis: file.share_verification_basis,
    freshness_status: file.freshness_status,
    freshness_verified_at: file.freshness_verified_at,
    freshness_verified_by: file.freshness_verified_by,
    freshness_verification_basis: file.freshness_verification_basis,
    contacts: file.contacts,
    flags: file.flags,
    conditions: file.conditions,
  });

  const fromEvals = evals
    .map(evaluationToQuestion)
    .filter((q): q is CompletionQuestion => Boolean(q));

  const callFlags = (file.flags || [])
    .filter((f) => f.status === "open" && f.code === "call_requested")
    .map((f) => ({
      id: `adv-call-${f.id}`,
      severity: "advisory" as const,
      title: "ההורה ביקש שיחה",
      triggerAnswer: f.explanation,
      howToComplete: "לתעד שיחה ביומן השיחות. בקשת שיחה אינה חוסמת פרסום.",
      stepHint: "1" as const,
      code: "call_requested",
      targetId: COMPLETION_FOCUS.callNotes,
      status: "needs_clarification" as const,
    }));

  const flagQuestions = blockersToFlagQuestions(computePublishBlockers(file));

  // Dedupe by id
  const seen = new Set<string>();
  const merged = [...fromEvals, ...flagQuestions, ...callFlags].filter((q) => {
    if (seen.has(q.id)) return false;
    seen.add(q.id);
    return true;
  });

  return merged;
}

/** Look up the first open completion for field marking (tone + status). */
export function completionMarkFor(
  questions: CompletionQuestion[],
  codes: string[],
  targetId?: string,
): { tone: "blocking" | "advisory" | null; status: CompletionQuestion["status"] | null; hint: string } {
  const match = questions.find(
    (q) => codes.includes(q.code) && (!targetId || q.targetId === targetId),
  );
  if (!match) return { tone: null, status: null, hint: "" };
  return {
    tone: match.severity,
    status: match.status || null,
    hint: match.howToComplete,
  };
}

export function buildCaseWorkStatus(params: {
  isPublished: boolean;
  hasPendingUpdate: boolean;
  questions: CompletionQuestion[];
}): CaseWorkStatus {
  const blockingCount = params.questions.filter((q) => q.severity === "blocking").length;
  const advisoryCount = params.questions.filter((q) => q.severity === "advisory").length;

  if (params.isPublished && !params.hasPendingUpdate) {
    return {
      kind: "published",
      label: "פורסם לצוות",
      nextAction: "ניתן לצפות בגרסה המאושרת ולהפיק PDF לצוות המורשה.",
      blockingCount: 0,
      advisoryCount,
    };
  }

  if (blockingCount > 0 || (params.isPublished && params.hasPendingUpdate)) {
    return {
      kind: "needs_completions",
      label: "נדרשות השלמות",
      nextAction: params.isPublished
        ? "יש עדכון בטיוטה — להשלים תנאים ולחזור לצעד 3 לאישור מחדש."
        : `להשלים ${blockingCount} משימות שחוסמות פרסום (תשובות המקור לא יידרסו).`,
      blockingCount: params.isPublished ? Math.max(blockingCount, 1) : blockingCount,
      advisoryCount,
    };
  }

  return {
    kind: "ready_for_review",
    label: "מוכן לבדיקה ואישור",
    nextAction: "עבור לצעד 3 לתצוגה מקדימה סופית ואישור המסמך.",
    blockingCount: 0,
    advisoryCount,
  };
}

export function remainingRequiredLabel(count: number): string {
  if (count <= 0) return "אין השלמות נדרשות";
  if (count === 1) return "נותרה השלמה נדרשת אחת";
  return `נותרו ${count} השלמות נדרשות`;
}

/** Field-level mark helper for UI. */
export function fieldRequirementTone(
  questions: CompletionQuestion[],
  code: string,
  conditionId?: string,
): "blocking" | "advisory" | null {
  const q = questions.find(
    (item) =>
      item.code === code &&
      (!conditionId || item.conditionId === conditionId || item.targetId.includes(conditionId)),
  );
  if (!q) return null;
  return q.severity;
}
