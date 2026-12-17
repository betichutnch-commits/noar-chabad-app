import { randomUUID } from "node:crypto";
import type { MedicalCondition, MedicalParentReport, MedicalYouthFile } from "@/lib/medical/types";
import { documentedFieldOrigin, fieldText } from "@/lib/medical/ai/origins";
import { getAiAssistProvider } from "@/lib/medical/ai/providers/mock";
import { redactConditionForAi } from "@/lib/medical/ai/redact";
import { hashSourceAnswers, sourceKeyAllowed, validateSourceRefs } from "@/lib/medical/ai/sources";
import type { SourceAnswerRef, StoredFollowup, StoredSuggestion } from "@/lib/medical/ai/types";
import { AI_DEMO_BANNER } from "@/lib/medical/ai/types";

function newId(): string {
  return randomUUID();
}

export function buildSuggestionsForCondition(params: {
  youthId: string;
  condition: MedicalCondition;
  report: MedicalParentReport;
  draftRevision: number;
}): { suggestions: StoredSuggestion[]; followups: StoredFollowup[]; banner: string } {
  const provider = getAiAssistProvider();
  const redacted = redactConditionForAi({ condition: params.condition, report: params.report });
  const proposed = provider.propose(redacted);
  const runId = newId();
  const suggestions: StoredSuggestion[] = proposed.suggestions.map((item) => {
    const refs: SourceAnswerRef[] = item.sourceAnswerRefs.map((ref) => ({
      ...ref,
      parent_report_id: params.report.id,
    }));
    const sourceAnswerHash = hashSourceAnswers(params.report.raw_answers, refs);
    const check = validateSourceRefs({
      condition: params.condition,
      targetField: item.targetField,
      report: { id: params.report.id, raw_answers: params.report.raw_answers },
      reportBelongsToYouth: true,
      refs,
      expectedHash: sourceAnswerHash,
    });
    const allowed = refs.every((ref) =>
      sourceKeyAllowed(params.condition.condition_kind, item.targetField, ref.field_key),
    );
    const sourceValid = check.ok && allowed;
    return {
      id: newId(),
      runId,
      youthId: params.youthId,
      conditionId: params.condition.id,
      parentReportId: params.report.id,
      targetField: item.targetField,
      proposedText: item.proposedText,
      finalText: null,
      sourceAnswerRefs: refs,
      sourceAnswerHash,
      baselineFieldValue: fieldText(params.condition, item.targetField),
      baselineFieldOrigin: documentedFieldOrigin(params.condition, item.targetField),
      status: sourceValid ? "pending" : "blocked",
      sourceValid,
      appliedAt: null,
      demoBanner: proposed.demoBanner || AI_DEMO_BANNER,
    };
  });
  const followups: StoredFollowup[] = proposed.followups.map((item) => ({
    id: newId(),
    runId,
    conditionId: params.condition.id,
    kind: item.kind,
    questionText: item.questionText,
    relatedFieldKeys: item.relatedFieldKeys,
    status: "open",
  }));
  return { suggestions, followups, banner: proposed.demoBanner || AI_DEMO_BANNER };
}

export function latestReport(file: MedicalYouthFile): MedicalParentReport | null {
  return file.reports[file.reports.length - 1] || null;
}
