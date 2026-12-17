import type { MedicalImportFieldKey } from "@/lib/medical/import/fields";
import type {
  MedicalAnswerValue,
  MedicalCondition,
  MedicalContact,
  MedicalFreshnessStatus,
  MedicalShareStatus,
} from "@/lib/medical/types";

/** Empty cell is not_provided — never "no". */
export function parseYesNoNotProvided(raw?: string | null): MedicalAnswerValue {
  const v = String(raw ?? "").trim().toLowerCase();
  if (!v) return "not_provided";
  if (["לא רלוונטי", "לא ישים", "n/a", "na"].includes(v)) return "not_applicable";
  // Do not use \b — Hebrew letters are not JS "word chars", so \b breaks "כן"/"לא".
  // Prefix match keeps "כן — אפיפן" as yes (original wording preserved elsewhere).
  if (v === "1" || v === "v" || /^(כן|yes|true|✓)(?:$|[\s—\-–:·,|])/.test(v)) return "yes";
  if (v === "0" || /^(לא|no|false)(?:$|[\s—\-–:·,|])/.test(v)) return "no";
  return "unclear";
}

/** Marker for auto-mapped wording that staff should still review before publish. */
export const DERIVED_DRAFT_MARKER = "טיוטה לבדיקה (ממקור הורה — לא מאושר)";

/** Fixed template: keep parent meaning + explicit source question. */
export function formatSourceMappedLine(sourceQuestion: string, text: string): string {
  return `מקור הורה («${sourceQuestion}»): ${text}`;
}

export function formatDerivedDraftLine(sourceQuestion: string, proposal: string): string {
  return `${DERIVED_DRAFT_MARKER} | ${formatSourceMappedLine(sourceQuestion, proposal)}`;
}

export function answerValueHebrew(v: MedicalAnswerValue): string {
  if (v === "yes") return "כן";
  if (v === "no") return "לא";
  if (v === "not_provided") return "לא נמסר";
  if (v === "not_applicable") return "לא רלוונטי";
  return "לא ברור";
}

/** Keep identity / phone as plain text (no number coercion). */
export function asPlainText(raw?: string | null): string {
  return String(raw ?? "").trim();
}

/**
 * Structured share interpretation from original consent wording.
 * Never auto-marks as granted — staff must verify. Original text stays in consent_raw.
 */
export function interpretConsentShareStatus(consentRaw?: string | null): MedicalShareStatus {
  const t = asPlainText(consentRaw).toLowerCase();
  if (!t) return "unclear";
  if (
    t.includes("לא מאשר") ||
    t.includes("אינני מאשר") ||
    t.includes("לא מסכים") ||
    t === "לא"
  ) {
    return "not_granted";
  }
  // Affirmative wording still requires staff review of the exact source text.
  if (t.includes("מאשר") || t.includes("מסכים") || t.includes("כן")) {
    return "needs_review";
  }
  return "needs_review";
}

export function parseParentFilledAt(raw?: string | null): {
  iso: string | null;
  displayNote: string;
  isHistorical: boolean;
} {
  const text = asPlainText(raw);
  if (!text) {
    return { iso: null, displayNote: "לא נמסר תאריך מילוי", isHistorical: false };
  }

  if (/^\d+(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 20000 && serial < 80000) {
      const excelEpoch = Date.UTC(1899, 11, 30);
      const ms = excelEpoch + Math.round(serial) * 86400000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        const iso = d.toISOString();
        const isHistorical = d.getUTCFullYear() <= new Date().getUTCFullYear() - 2;
        return {
          iso,
          displayNote: `פורש מתאריך אקסל מספרי → ${iso.slice(0, 10)}`,
          isHistorical,
        };
      }
    }
  }

  const d = new Date(text);
  if (!Number.isNaN(d.getTime())) {
    const isHistorical = d.getUTCFullYear() <= new Date().getUTCFullYear() - 2;
    return {
      iso: d.toISOString(),
      displayNote: `פורש כ־${d.toISOString().slice(0, 10)}`,
      isHistorical,
    };
  }

  const m = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    const d2 = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isNaN(d2.getTime())) {
      const isHistorical = year <= new Date().getUTCFullYear() - 2;
      return {
        iso: d2.toISOString(),
        displayNote: `פורש מתאריך ${day}/${month}/${year}`,
        isHistorical,
      };
    }
  }

  return {
    iso: null,
    displayNote: `לא ניתן לפרש את התאריך «${text}» — יישמר כטקסט במקור בלבד`,
    isHistorical: false,
  };
}

export function freshnessFromImport(isHistorical: boolean): MedicalFreshnessStatus {
  if (isHistorical) return "needs_update";
  return "not_verified";
}

/**
 * Build structured conditions from mapped questionnaire fields.
 * Allergy path and other-sensitivity path stay fully separate — never copy
 * allergen into exposure_modes, or dump yes/no fields into prevention text.
 *
 * Derived avoidance wording is marked as draft-for-review and linked to the
 * source question — never treated as approved prevention guidance.
 */
export function buildConditionsFromMapped(
  mapped: Partial<Record<MedicalImportFieldKey, string>>,
): MedicalCondition[] {
  const conditions: MedicalCondition[] = [];

  const allergyTriggers = asPlainText(mapped.allergy_triggers);
  const allergyPrompt = parseYesNoNotProvided(mapped.allergy_details_prompt);
  const allergyPromptAlt = parseYesNoNotProvided(mapped.allergy_details_prompt_alt);
  const hasAllergyFlag = parseYesNoNotProvided(mapped.has_allergy_yes_no);
  const allergyEquipmentRaw = asPlainText(mapped.allergy_equipment_needed);
  const allergyRecognizes = parseYesNoNotProvided(mapped.allergy_recognizes_symptoms);
  const notesRaw = asPlainText(mapped.notes_raw) || null;

  if (
    allergyTriggers ||
    allergyPrompt === "yes" ||
    allergyPromptAlt === "yes" ||
    hasAllergyFlag === "yes"
  ) {
    const exposure = asPlainText(mapped.allergy_exposure_mode);
    const past = asPlainText(mapped.allergy_past_reactions);
    const allowBring = asPlainText(mapped.allergy_allowed_bring_to_branch);
    const preventionParts: string[] = [];

    // Substance stays in triggers_raw. Avoidance line is mapped with source — not a diagnosis.
    if (allergyTriggers) {
      preventionParts.push(
        formatDerivedDraftLine(
          "לאיזה מוצרים/חומרים יש לבתכם אלרגיה?",
          `הימנעות מ«${allergyTriggers}» (לפי דיווח על החומר — לא אבחנה)`,
        ),
      );
    }
    if (allowBring) {
      preventionParts.push(`מותר להביא לסניף (נוסח הורה): ${allowBring}`);
    }
    if (allergyEquipmentRaw) {
      preventionParts.push(
        `ציוד (נוסח הורה): ${allergyEquipmentRaw}`,
      );
    }
    if (allergyRecognizes !== "not_provided") {
      preventionParts.push(
        formatSourceMappedLine(
          "האם בתכם יודעת לזהות שמתחילות לה תסמינים של אלרגיה?",
          `זיהוי תסמינים: ${answerValueHebrew(allergyRecognizes)}`,
        ),
      );
    }

    const hasDraft = preventionParts.some((p) => p.includes(DERIVED_DRAFT_MARKER));

    conditions.push({
      id: `cond-allergy-${Math.random().toString(36).slice(2, 8)}`,
      condition_kind: "allergy",
      description_raw: allergyTriggers ? `אלרגיה ל${allergyTriggers}` : "אלרגיה (לפי דיווח הורה)",
      triggers_raw: allergyTriggers || null,
      life_threatening: parseYesNoNotProvided(mapped.allergy_life_threatening),
      equipment_needed: parseYesNoNotProvided(mapped.allergy_equipment_needed),
      brings_own_equipment: parseYesNoNotProvided(mapped.allergy_brings_equipment),
      school_aide: parseYesNoNotProvided(mapped.allergy_school_aide),
      recognizes_symptoms: allergyRecognizes,
      notes_raw: notesRaw,
      provenance: "parent_said",
      exposure_modes: exposure || null,
      past_events_background: past || null,
      prevention_and_equipment: preventionParts.length ? preventionParts.join(" · ") : null,
      symptom_instructions: null,
      symptom_instructions_origin: null,
      risk_determination_source: "דיווח הורה",
      completion_basis: hasDraft
        ? "טיוטה אוטומטית ממקור הורה — ממתין לבדיקה לפני אישור מסמך"
        : null,
      section_field_origins: {
        exposure_modes: exposure ? "import_draft" : "empty",
        past_events_background: past ? "import_draft" : "empty",
        prevention_and_equipment: preventionParts.length ? "import_draft" : "empty",
        symptom_instructions: "empty",
      },
    });
  }

  const otherDesc = asPlainText(mapped.other_sensitivity_description);
  const otherPrompt = parseYesNoNotProvided(mapped.other_sensitivity_prompt);
  const otherEquipmentRaw = asPlainText(mapped.other_equipment_needed);
  const otherRecognizes = parseYesNoNotProvided(mapped.other_recognizes_symptoms);

  if (otherDesc || otherPrompt === "yes") {
    const avoid = asPlainText(mapped.other_avoid);
    const past = asPlainText(mapped.other_past_reactions);
    const preventionParts: string[] = [];

    // "ממה להיזהר" stays in triggers_raw — never copied into exposure_modes.
    if (avoid) {
      preventionParts.push(
        formatDerivedDraftLine(
          "ממה יש צורך להיזהר?",
          `להיזהר מ«${avoid}» (לפי דיווח הורה — לא אבחנה)`,
        ),
      );
    }
    if (otherEquipmentRaw) {
      preventionParts.push(`ציוד (נוסח הורה): ${otherEquipmentRaw}`);
    }
    if (otherRecognizes !== "not_provided") {
      preventionParts.push(
        formatSourceMappedLine(
          "האם בתכם יודעת לזהות שמתחילה לה מצוקה בריאותית חלילה?",
          `זיהוי מצוקה בריאותית: ${answerValueHebrew(otherRecognizes)}`,
        ),
      );
    }

    const hasDraft = preventionParts.some((p) => p.includes(DERIVED_DRAFT_MARKER));

    conditions.push({
      id: `cond-other-${Math.random().toString(36).slice(2, 8)}`,
      condition_kind: "other_sensitivity",
      description_raw: otherDesc || "רגישות/מצב נוסף (לפי דיווח הורה)",
      triggers_raw: avoid || null,
      life_threatening: parseYesNoNotProvided(mapped.other_life_threatening),
      equipment_needed: parseYesNoNotProvided(mapped.other_equipment_needed),
      brings_own_equipment: parseYesNoNotProvided(mapped.other_brings_equipment),
      school_aide: parseYesNoNotProvided(mapped.other_school_aide),
      recognizes_symptoms: otherRecognizes,
      notes_raw: conditions.length === 0 ? notesRaw : null,
      provenance: "parent_said",
      exposure_modes: null,
      past_events_background: past || null,
      prevention_and_equipment: preventionParts.length ? preventionParts.join(" · ") : null,
      symptom_instructions: null,
      symptom_instructions_origin: null,
      risk_determination_source: "דיווח הורה",
      completion_basis: hasDraft
        ? "טיוטה אוטומטית ממקור הורה — ממתין לבדיקה לפני אישור מסמך"
        : null,
      section_field_origins: {
        exposure_modes: "empty",
        past_events_background: past ? "import_draft" : "empty",
        prevention_and_equipment: preventionParts.length ? "import_draft" : "empty",
        symptom_instructions: "empty",
      },
    });
  }

  return conditions;
}

/**
 * Extract phone-like tokens from free-text emergency field.
 * Draft contacts only — never invent name or relation.
 */
export function extractEmergencyPhoneDrafts(raw?: string | null): MedicalContact[] {
  const text = String(raw ?? "");
  if (!text.trim()) return [];

  const contacts: MedicalContact[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lineSource = lines.length ? lines : [text];

  for (const line of lineSource) {
    const phoneMatch = line.match(/(?:\+?\d[\d\-()\s]{6,}\d)/);
    if (!phoneMatch) continue;
    const phone = phoneMatch[0].replace(/\s+/g, " ").trim();
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    const before = line.slice(0, phoneMatch.index ?? 0).replace(/[-–—:,|]+$/g, "").trim();
    let name: string | null = null;
    let relation: string | null = null;
    if (before) {
      // e.g. "אמא — 050…" or "דני (אבא) 050…"
      const rel = before.match(/\(([^)]+)\)/);
      if (rel) {
        relation = rel[1].trim() || null;
        name = before.replace(rel[0], "").trim() || null;
      } else if (/^(אמא|אבא|הורה|סבתא|סבא|דוד|דודה|אח|אחות)/.test(before)) {
        relation = before;
      } else {
        name = before;
      }
    }
    contacts.push({
      id: `contact-emerg-${Math.random().toString(36).slice(2, 8)}`,
      name,
      relation,
      phone,
      needs_review: true,
    });
  }

  // If free text exists but no token matched — keep one review stub with full text as phone note.
  if (contacts.length === 0 && text.trim()) {
    contacts.push({
      id: `contact-emerg-${Math.random().toString(36).slice(2, 8)}`,
      name: null,
      relation: null,
      phone: text.trim().slice(0, 120),
      needs_review: true,
    });
  }

  return contacts;
}

export function buildContactsFromMapped(
  mapped: Partial<Record<MedicalImportFieldKey, string>>,
): MedicalContact[] {
  const contacts: MedicalContact[] = [];

  // Legacy single contact columns from older demo files.
  const legacyPhone = asPlainText(mapped.contact_phone);
  const legacyName = asPlainText(mapped.contact_name) || null;
  const legacyRelation = asPlainText(mapped.contact_relation) || null;
  if (legacyPhone || legacyName) {
    const freeTextPhone = Boolean(legacyPhone && /[^\d+\-()\s]/.test(legacyPhone));
    contacts.push({
      id: `contact-${Math.random().toString(36).slice(2, 8)}`,
      name: legacyName,
      relation: legacyRelation,
      phone: legacyPhone || "לא נמסר",
      needs_review: !legacyName || !legacyPhone || freeTextPhone,
    });
  }

  contacts.push(...extractEmergencyPhoneDrafts(mapped.emergency_phones_raw));
  return contacts;
}

/** @deprecated use buildContactsFromMapped */
export function buildContactFromMapped(
  mapped: Partial<Record<MedicalImportFieldKey, string>>,
): MedicalContact | null {
  return buildContactsFromMapped(mapped)[0] || null;
}

export function missingInfoFlags(mapped: Partial<Record<MedicalImportFieldKey, string>>): string[] {
  const missing: string[] = [];
  if (!asPlainText(mapped.first_name)) missing.push("חסר שם פרטי");
  if (!asPlainText(mapped.last_name)) missing.push("חסר שם משפחה");
  if (!asPlainText(mapped.identity_number)) missing.push("חסרה תעודת זהות");
  const allergyTriggers = asPlainText(mapped.allergy_triggers);
  if (allergyTriggers && parseYesNoNotProvided(mapped.allergy_brings_equipment) === "not_provided") {
    missing.push("חסר מידע אם מביאים ציוד לאלרגיה");
  }
  const otherDesc = asPlainText(mapped.other_sensitivity_description);
  if (otherDesc && parseYesNoNotProvided(mapped.other_brings_equipment) === "not_provided") {
    const otherEquip = parseYesNoNotProvided(mapped.other_equipment_needed);
    if (otherEquip === "yes") {
      missing.push("חסר מידע אם מביאים ציוד לרגישות נוספת");
    }
  }
  return missing;
}

export function isCallRequested(mapped: Partial<Record<MedicalImportFieldKey, string>>): boolean {
  return parseYesNoNotProvided(mapped.call_requested) === "yes";
}
