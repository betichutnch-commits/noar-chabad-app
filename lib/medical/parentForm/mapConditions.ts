import {
  asPlainText,
  DERIVED_DRAFT_MARKER,
  formatDerivedDraftLine,
  parseYesNoNotProvided,
} from "@/lib/medical/import/normalizeAnswers";
import {
  ACTION_INSTRUCTIONS_QUESTION,
  EVENT_SIGNS_QUESTION,
  PREVENTION_QUESTION,
  type ParentFormConditionBlock,
} from "@/lib/medical/parentForm/conditionBlock";
import { applyEquipmentDetailToCondition } from "@/lib/medical/parentForm/equipment";
import type { MedicalCondition } from "@/lib/medical/types";

export function parentSourceLabel(params: {
  fillerName?: string | null;
  filledAtIso: string;
  inviteId?: string;
}): string {
  const when = params.filledAtIso.slice(0, 10);
  const who = asPlainText(params.fillerName) || "הורה";
  const invite = params.inviteId ? ` · הזמנה ${params.inviteId.slice(0, 8)}` : "";
  return `שאלון הורה מקוון · ${who} · ${when}${invite}`;
}

/**
 * Map one parent condition block to a case MedicalCondition.
 * Equipment usage instructions stay in prevention draft — never copied into action_instructions.
 */
export function mapConditionBlockToMedical(params: {
  block: ParentFormConditionBlock;
  kind: "allergy" | "other_sensitivity";
  id: string;
  sourceLabel: string;
  filledAtIso: string;
  notesRaw?: string | null;
}): MedicalCondition {
  const { block, kind, id, sourceLabel, filledAtIso } = params;
  const title = asPlainText(block.title);
  const description_raw =
    kind === "allergy"
      ? title
        ? `אלרגיה ל${title}`
        : "אלרגיה (לפי דיווח הורה)"
      : title || "רגישות/מצב נוסף (לפי דיווח הורה)";

  const preventionParts: string[] = [];
  if (kind === "allergy" && title) {
    preventionParts.push(
      formatDerivedDraftLine(
        "לאילו מוצרים/חומרים?",
        `הימנעות מ«${title}» (לפי דיווח על החומר — לא אבחנה)`,
      ),
    );
  }
  if (kind === "other_sensitivity" && asPlainText(block.avoid)) {
    preventionParts.push(
      formatDerivedDraftLine(
        "ממה להיזהר?",
        `להיזהר מ«${asPlainText(block.avoid)}» (לפי דיווח הורה — לא אבחנה)`,
      ),
    );
  }
  if (asPlainText(block.prevention_notes)) {
    const unknown =
      block.unknown_fields.includes("prevention_notes") ||
      block.prevention_notes.trim() === "לא ידוע / נדרש בירור";
    preventionParts.push(
      formatDerivedDraftLine(
        PREVENTION_QUESTION,
        unknown ? "לא ידוע / נדרש בירור" : asPlainText(block.prevention_notes),
      ),
    );
  }

  const signsUnknown =
    block.unknown_fields.includes("event_recognition_signs") ||
    block.event_recognition_signs.trim() === "לא ידוע / נדרש בירור";
  const actionUnknown =
    block.unknown_fields.includes("action_instructions") ||
    block.action_instructions.trim() === "לא ידוע / נדרש בירור";

  const event_recognition_signs = signsUnknown
    ? null
    : asPlainText(block.event_recognition_signs) || null;

  const actionText = actionUnknown ? null : asPlainText(block.action_instructions) || null;

  let base: MedicalCondition = {
    id,
    condition_kind: kind,
    description_raw,
    triggers_raw:
      kind === "allergy" ? title || null : asPlainText(block.avoid) || null,
    life_threatening: parseYesNoNotProvided(block.life_threatening),
    equipment_needed: "not_provided",
    brings_own_equipment: "not_provided",
    recognizes_symptoms: parseYesNoNotProvided(block.recognizes_symptoms),
    school_aide: "not_provided",
    notes_raw: params.notesRaw ?? null,
    provenance: "parent_said",
    risk_determination_source: sourceLabel,
    risk_source_kind: "parent_report",
    risk_source_at: filledAtIso.slice(0, 10),
    exposure_modes:
      kind === "allergy" ? asPlainText(block.exposure_modes) || null : null,
    past_events_background: asPlainText(block.past_reactions) || null,
    prevention_and_equipment: preventionParts.length ? preventionParts.join(" · ") : null,
    symptom_instructions: actionText,
    symptom_instructions_origin: actionText ? sourceLabel : null,
    action_instructions_source_kind: actionText ? "parent_said" : null,
    action_instructions_source_at: actionText ? filledAtIso.slice(0, 10) : null,
    action_instructions_status: actionText ? "required" : null,
    event_recognition_signs,
    event_recognition_status: event_recognition_signs ? "required" : null,
    completion_basis: preventionParts.some((p) => p.includes(DERIVED_DRAFT_MARKER))
      ? "טיוטה אוטומטית ממקור הורה — ממתין לבדיקה לפני אישור מסמך"
      : null,
    section_field_origins: {
      exposure_modes:
        kind === "allergy" && asPlainText(block.exposure_modes) ? "import_draft" : "empty",
      past_events_background: asPlainText(block.past_reactions) ? "import_draft" : "empty",
      prevention_and_equipment: preventionParts.length ? "import_draft" : "empty",
      symptom_instructions: actionText ? "import_draft" : "empty",
      event_recognition_signs: event_recognition_signs ? "import_draft" : "empty",
    },
  };

  // Annotate event signs source in prevention only when known — do not invent.
  if (event_recognition_signs) {
    base.prevention_and_equipment = [
      base.prevention_and_equipment,
      formatDerivedDraftLine(EVENT_SIGNS_QUESTION, event_recognition_signs),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (actionText) {
    base.prevention_and_equipment = [
      base.prevention_and_equipment,
      formatDerivedDraftLine(ACTION_INSTRUCTIONS_QUESTION, `(ממופה להנחיות פעולה) ${actionText}`),
    ]
      .filter(Boolean)
      .join(" · ");
  }

  base = applyEquipmentDetailToCondition(base, block.equipment);
  return base;
}
