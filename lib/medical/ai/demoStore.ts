import type { MedicalCondition, MedicalYouthFile } from "@/lib/medical/types";
import { commitSuggestionAccept, type AcceptOutcome } from "@/lib/medical/ai/accept";
import { buildSuggestionsForCondition, latestReport } from "@/lib/medical/ai/generate";
import type { AiCaseState, StoredFollowup, StoredSuggestion } from "@/lib/medical/ai/types";

type DemoAiMemory = {
  states: Map<string, AiCaseState>;
  locks: Map<string, Promise<unknown>>;
};

const g = globalThis as unknown as { __medicalAiDemo?: DemoAiMemory };

function memory(): DemoAiMemory {
  if (!g.__medicalAiDemo) {
    g.__medicalAiDemo = { states: new Map(), locks: new Map() };
  }
  return g.__medicalAiDemo;
}

function stateFromFile(file: MedicalYouthFile): AiCaseState {
  return {
    youthId: file.youth_id,
    draftRevision: file.draft_revision ?? 1,
    conditions: structuredClone(file.conditions),
    reports: file.reports.map((r) => ({ id: r.id, raw_answers: structuredClone(r.raw_answers) })),
    suggestions: [],
    followups: [],
  };
}

export function demoAiStateFor(file: MedicalYouthFile): AiCaseState {
  const existing = memory().states.get(file.youth_id);
  if (existing) return existing;
  const created = stateFromFile(file);
  memory().states.set(file.youth_id, created);
  return created;
}

export function applyDemoAiOverlay(file: MedicalYouthFile | null): MedicalYouthFile | null {
  if (!file) return null;
  const state = memory().states.get(file.youth_id);
  if (!state) return file;
  return {
    ...file,
    draft_revision: state.draftRevision,
    conditions: file.conditions.map((condition) => {
      const overlay = state.conditions.find((c) => c.id === condition.id);
      return overlay ? structuredClone(overlay) : condition;
    }),
  };
}

export function listDemoAi(file: MedicalYouthFile, conditionId?: string): {
  suggestions: StoredSuggestion[];
  followups: StoredFollowup[];
} {
  const state = demoAiStateFor(file);
  const suggestions = conditionId
    ? state.suggestions.filter((s) => s.conditionId === conditionId)
    : state.suggestions;
  const followups = conditionId
    ? state.followups.filter((f) => f.conditionId === conditionId)
    : state.followups;
  return { suggestions, followups };
}

export function generateDemoAi(file: MedicalYouthFile, conditionId: string):
  | { ok: true; suggestions: StoredSuggestion[]; followups: StoredFollowup[]; banner: string }
  | { ok: false; error: string } {
  const state = demoAiStateFor(file);
  const condition = state.conditions.find((c) => c.id === conditionId);
  const report = latestReport(file);
  if (!condition || !report) return { ok: false, error: "מצב או דיווח מקור לא נמצאו" };
  const built = buildSuggestionsForCondition({
    youthId: file.youth_id,
    condition,
    report,
    draftRevision: state.draftRevision,
  });
  state.suggestions = [
    ...state.suggestions.filter((s) => s.conditionId !== conditionId || s.appliedAt),
    ...built.suggestions,
  ];
  state.followups = [
    ...state.followups.filter((f) => f.conditionId !== conditionId),
    ...built.followups,
  ];
  return { ok: true, ...built };
}

function withLock<T>(key: string, fn: () => T): Promise<T> {
  const locks = memory().locks;
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(() => fn());
  locks.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

export function acceptDemoAi(
  file: MedicalYouthFile,
  suggestionId: string,
  finalText: string | null,
  hooks?: { afterConditionWrite?: () => void },
): Promise<{ outcome: AcceptOutcome; condition: MedicalCondition | null }> {
  return withLock(suggestionId, () => {
    const state = demoAiStateFor(file);
    const committed = commitSuggestionAccept(state, { suggestionId, finalText }, hooks);
    memory().states.set(file.youth_id, committed.state);
    const condition = committed.outcome.ok ? committed.outcome.condition : null;
    return { outcome: committed.outcome, condition };
  });
}

export function rejectDemoAi(
  file: MedicalYouthFile,
  suggestionId: string,
): { ok: true } | { ok: false; error: string } {
  const state = demoAiStateFor(file);
  const suggestion = state.suggestions.find((s) => s.id === suggestionId);
  if (!suggestion) return { ok: false, error: "הצעה לא נמצאה" };
  if (suggestion.appliedAt) return { ok: false, error: "ההצעה כבר יושמה" };
  if (suggestion.status !== "pending" && suggestion.status !== "blocked") {
    return { ok: false, error: "ההצעה כבר נסגרה" };
  }
  suggestion.status = "rejected";
  return { ok: true };
}

/** Test helper. */
export function resetDemoAiMemory(): void {
  g.__medicalAiDemo = { states: new Map(), locks: new Map() };
}
