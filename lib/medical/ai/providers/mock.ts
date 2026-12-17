import type { AiAssistProvider, AiProviderResult, RedactedConditionInput } from "@/lib/medical/ai/types";
import { AI_DEMO_BANNER } from "@/lib/medical/ai/types";
import { isUsableClinicalExcerpt, sourceKeyAllowed } from "@/lib/medical/ai/sources";

const GAP_EQUIPMENT =
  "האם נקבעו הנחיות וציוד למצב זה? אם כן, נא למסור את מה שנקבע במקור — בלי להשלים תרופה או ציוד שלא נכתבו.";

const GAP_EXPOSURE_NOT_AVOID =
  "לא נמסר אופן חשיפה. «ממה להיזהר» אינו תחליף לאופן החשיפה. אם יש אופן חשיפה (אכילה, מגע, שאיפה או מאמץ), נא למסור אותו.";

const GAP_SYMPTOMS =
  "האם נמסרו הנחיות לצוות למקרה של תסמינים? אם כן, נא לצטט את מה שנמסר. אין להשלים הנחיה שלא נכתבה במקור.";

function answer(input: RedactedConditionInput, fieldKey: string): string | null {
  const row = input.answers.find((a) => a.field_key === fieldKey);
  const value = row?.value?.trim() || "";
  return value || null;
}

/**
 * Demo provider. Proposals are exact excerpts from the redacted answers of THIS condition.
 * A fixture for one case is never returned for another.
 * No network calls.
 */
export const mockAiAssistProvider: AiAssistProvider = {
  id: "mock",
  propose(input: RedactedConditionInput): AiProviderResult {
    const suggestions: AiProviderResult["suggestions"] = [];
    const followups: AiProviderResult["followups"] = [];
    const reportId = "pending-report";

    const exposure = answer(input, "allergy_exposure_mode");
    if (
      exposure &&
      isUsableClinicalExcerpt(exposure) &&
      sourceKeyAllowed(input.conditionKind, "exposure_modes", "allergy_exposure_mode")
    ) {
      const row = input.answers.find((a) => a.field_key === "allergy_exposure_mode")!;
      suggestions.push({
        targetField: "exposure_modes",
        proposedText: exposure,
        sourceAnswerRefs: [
          {
            parent_report_id: reportId,
            field_key: "allergy_exposure_mode",
            question_label: row.question_label,
            excerpt: exposure,
          },
        ],
      });
    } else if (answer(input, "other_avoid")) {
      followups.push({
        kind: "gap",
        questionText: GAP_EXPOSURE_NOT_AVOID,
        relatedFieldKeys: ["other_avoid", "allergy_exposure_mode"],
      });
    } else if (!exposure) {
      followups.push({
        kind: "missing",
        questionText: "אופן החשיפה לא נמסר במקור. נא לברר אותו מול ההורה, בלי להסיק אותו מתיאור החומר.",
        relatedFieldKeys: ["allergy_exposure_mode"],
      });
    }

    const pastKey =
      input.conditionKind === "allergy" ? "allergy_past_reactions" : "other_past_reactions";
    const past = answer(input, pastKey);
    if (past && isUsableClinicalExcerpt(past) && sourceKeyAllowed(input.conditionKind, "past_events_background", pastKey)) {
      const row = input.answers.find((a) => a.field_key === pastKey)!;
      suggestions.push({
        targetField: "past_events_background",
        proposedText: past,
        sourceAnswerRefs: [
          {
            parent_report_id: reportId,
            field_key: pastKey,
            question_label: row.question_label,
            excerpt: past,
          },
        ],
      });
    }

    const equipmentMissing =
      input.lifeThreatening === "yes" &&
      (input.equipmentNeeded === "no" || input.equipmentNeeded === "not_provided");
    if (equipmentMissing) {
      followups.push({
        kind: "gap",
        questionText: GAP_EQUIPMENT,
        relatedFieldKeys: ["allergy_life_threatening", "allergy_equipment_needed"],
      });
    }

    followups.push({
      kind: "missing",
      questionText: GAP_SYMPTOMS,
      relatedFieldKeys: ["symptom_instructions"],
    });

    return {
      providerId: "mock",
      demoBanner: AI_DEMO_BANNER,
      suggestions,
      followups,
    };
  },
};

export function getAiAssistProvider(): AiAssistProvider {
  return mockAiAssistProvider;
}
