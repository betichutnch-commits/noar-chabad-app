/**
 * Display helpers for medical conditions — keep sheet titles and save-sync aligned.
 */

/** Allergy heading prefers the editable allergen field over a stale description_raw. */
export function buildConditionDisplayTitle(params: {
  condition_kind: string;
  description_raw?: string | null;
  triggers_raw?: string | null;
  kindLabel?: string;
}): string {
  const kind = (params.kindLabel || "").trim();
  const triggers = String(params.triggers_raw ?? "").trim();
  const desc = String(params.description_raw ?? "").trim();

  if (params.condition_kind === "allergy") {
    if (triggers) {
      if (triggers.startsWith("אלרגיה")) return triggers;
      return `אלרגיה ל${triggers}`;
    }
    if (desc) return desc.startsWith("אלרגיה") ? desc : `אלרגיה — ${desc}`;
    return kind || "אלרגיה";
  }

  if (desc.startsWith("מצב רפואי:")) return desc;
  if (desc) return `מצב רפואי: ${desc}`;
  if (triggers) return `מצב רפואי: ${triggers}`;
  return kind || "מצב רפואי";
}

/**
 * When the reviewer edits allergy triggers_raw, keep description_raw in sync
 * so RPC snapshots / lists show the same allergen name.
 * Other-sensitivity description is independent of "ממה להיזהר" (triggers).
 */
export function syncDescriptionRawForSave(params: {
  condition_kind: string;
  triggers_raw: string | null;
  current_description_raw: string | null;
}): string {
  const triggers = String(params.triggers_raw ?? "").trim();
  const current = String(params.current_description_raw ?? "").trim();

  if (params.condition_kind === "allergy") {
    if (triggers) return triggers.startsWith("אלרגיה") ? triggers : `אלרגיה ל${triggers}`;
    return current || "אלרגיה (לפי דיווח הורה)";
  }

  return current || "רגישות/מצב נוסף (לפי דיווח הורה)";
}
