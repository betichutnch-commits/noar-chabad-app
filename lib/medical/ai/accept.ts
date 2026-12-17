import type { MedicalCondition } from "@/lib/medical/types";
import { documentedFieldOrigin, fieldIsReplaceable, fieldText } from "@/lib/medical/ai/origins";
import { validateSourceRefs } from "@/lib/medical/ai/sources";
import type { AcceptCode, AiCaseState, StoredSuggestion } from "@/lib/medical/ai/types";

export type AcceptOutcome =
  | { ok: true; code: "applied"; suggestion: StoredSuggestion; condition: MedicalCondition; draftRevision: number }
  | { ok: false; code: Exclude<AcceptCode, "applied"> };

function normalize(value: string | null | undefined): string {
  return String(value ?? "").trim();
}

/**
 * Single-transaction accept. On any failure, including a hook thrown after the field write,
 * the caller must keep the previous state (this function mutates only a clone).
 */
export function commitSuggestionAccept(
  state: AiCaseState,
  input: { suggestionId: string; finalText: string | null },
  hooks?: { afterConditionWrite?: () => void },
): { state: AiCaseState; outcome: AcceptOutcome } {
  const next: AiCaseState = structuredClone(state);
  try {
    const suggestion = next.suggestions.find((s) => s.id === input.suggestionId);
    if (!suggestion) return { state, outcome: { ok: false, code: "not_found" } };
    if (suggestion.appliedAt || suggestion.status === "accepted" || suggestion.status === "edited") {
      return { state, outcome: { ok: false, code: "already_applied" } };
    }
    if (suggestion.status !== "pending" || !suggestion.sourceValid) {
      return { state, outcome: { ok: false, code: suggestion.sourceValid ? "not_pending" : "invalid_source" } };
    }

    const condition = next.conditions.find((c) => c.id === suggestion.conditionId);
    if (!condition) return { state, outcome: { ok: false, code: "not_found" } };

    const origin = documentedFieldOrigin(condition, suggestion.targetField);
    if (!fieldIsReplaceable(origin)) {
      return { state, outcome: { ok: false, code: "human_field" } };
    }
    if (fieldText(condition, suggestion.targetField) !== normalize(suggestion.baselineFieldValue)) {
      return { state, outcome: { ok: false, code: "stale_field" } };
    }
    if (origin !== suggestion.baselineFieldOrigin) {
      return { state, outcome: { ok: false, code: "stale_field" } };
    }

    const report = next.reports.find((r) => r.id === suggestion.parentReportId) || null;
    const source = validateSourceRefs({
      condition,
      targetField: suggestion.targetField,
      report,
      reportBelongsToYouth: Boolean(report),
      refs: suggestion.sourceAnswerRefs,
      expectedHash: suggestion.sourceAnswerHash,
    });
    if (!source.ok) return { state, outcome: { ok: false, code: source.code } };

    const written = normalize(input.finalText ?? suggestion.proposedText);
    if (!written) return { state, outcome: { ok: false, code: "invalid_source" } };

    condition[suggestion.targetField] = written;
    condition.section_field_origins = {
      ...(condition.section_field_origins || {}),
      [suggestion.targetField]: "ai_accepted",
    };
    hooks?.afterConditionWrite?.();

    const edited = written !== normalize(suggestion.proposedText);
    suggestion.finalText = written;
    suggestion.status = edited ? "edited" : "accepted";
    suggestion.appliedAt = new Date().toISOString();
    next.draftRevision += 1;

    return {
      state: next,
      outcome: {
        ok: true,
        code: "applied",
        suggestion,
        condition,
        draftRevision: next.draftRevision,
      },
    };
  } catch {
    return { state, outcome: { ok: false, code: "rolled_back" } };
  }
}
