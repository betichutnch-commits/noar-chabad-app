import {
  isContactVerifiedForPublish,
  isValidPhoneForPublish,
} from "@/lib/medical/contactChecks";
import { computeDocumentPublishBlockers } from "@/lib/medical/publishRequirements";
import type { MedicalYouthFile, PublishBlocker } from "@/lib/medical/types";

export { isContactVerifiedForPublish, isValidPhoneForPublish };

/**
 * Mirrors (and extends organizationally) `medical_compute_card_draft_internal` publish rules.
 * The DB RPC remains the authoritative enforcement gate once the matching migration is applied.
 */
export function computePublishBlockers(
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
): PublishBlocker[] {
  return computeDocumentPublishBlockers({
    first_name: file.first_name,
    last_name: file.last_name,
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
    conditions: file.conditions || [],
  });
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export type StaffCardSnapshot = {
  first_name: string;
  last_name: string;
  department: string | null;
  branch_raw: string | null;
  grade: string | null;
  freshness_status: MedicalYouthFile["freshness_status"];
  share_status: MedicalYouthFile["share_status"];
  conditions: Array<{
    id?: string;
    condition_kind: "allergy" | "other_sensitivity";
    description_raw: string;
    triggers_raw: string | null;
    life_threatening: string;
    risk_determination_source?: string | null;
    exposure_modes?: string | null;
    past_events_background?: string | null;
    prevention_and_equipment?: string | null;
    equipment_needed: string;
    brings_own_equipment: string;
    school_aide?: string;
    recognizes_symptoms?: string;
    notes_raw?: string | null;
    completion_basis?: string | null;
    symptom_instructions?: string | null;
    symptom_instructions_origin?: string | null;
  }>;
  emergency_contacts: Array<{
    name: string | null;
    relation: string | null;
    phone: string;
  }>;
};

export type StaffCardPreviewPayload = {
  youth_id: string;
  draft_revision: number;
  draft_hash: string;
  snapshot: StaffCardSnapshot;
  sources: Array<{
    id: string;
    source_label: string;
    parent_filled_at: string | null;
    filler_name: string | null;
  }>;
  freshness_status: MedicalYouthFile["freshness_status"];
  share_status: MedicalYouthFile["share_status"];
  open_flags: Array<{ id: string; code: string; explanation: string }>;
  publish_blockers: PublishBlocker[];
};

/**
 * Derive the staff-safe snapshot (NO raw_answers, NO internal_note conditions,
 * NO call_notes, NO tasks, NO unapproved documents, NO identity_number).
 */
export function buildStaffCardSnapshot(file: MedicalYouthFile): StaffCardSnapshot {
  const active = file.affiliations.find((a) => a.is_active) || file.affiliations[0] || null;
  return {
    first_name: file.first_name || "",
    last_name: file.last_name || "",
    department: active?.department ?? null,
    branch_raw: active?.branch_raw ?? null,
    grade: active?.grade ?? null,
    freshness_status: file.freshness_status,
    share_status: file.share_status,
    conditions: file.conditions
      .filter((c) => c.provenance !== "internal_note" && c.is_active !== false)
      .map((c) => ({
        id: c.id,
        condition_kind: c.condition_kind,
        description_raw: c.description_raw,
        triggers_raw: c.triggers_raw ?? null,
        life_threatening: c.life_threatening,
        risk_determination_source: c.risk_determination_source ?? null,
        exposure_modes: c.exposure_modes ?? null,
        past_events_background: c.past_events_background ?? null,
        prevention_and_equipment: c.prevention_and_equipment ?? null,
        equipment_needed: c.equipment_needed,
        brings_own_equipment: c.brings_own_equipment,
        school_aide: c.school_aide ?? "not_provided",
        recognizes_symptoms: c.recognizes_symptoms ?? "not_provided",
        notes_raw: c.notes_raw ?? null,
        completion_basis: c.completion_basis ?? null,
        symptom_instructions: c.symptom_instructions ?? null,
        symptom_instructions_origin: c.symptom_instructions_origin ?? null,
      })),
    emergency_contacts: file.contacts
      .filter(isContactVerifiedForPublish)
      .map((c) => ({
        name: c.name?.trim() || null,
        relation: c.relation?.trim() || null,
        phone: c.phone.trim(),
      })),
  };
}

export async function computeMedicalDraftHash(file: MedicalYouthFile): Promise<string> {
  const snapshot = buildStaffCardSnapshot(file);
  const openFlags = file.flags
    .filter((f) => f.status === "open")
    .map((f) => `${f.code}:${f.explanation}`)
    .sort();
  const reportIds = file.reports.map((r) => r.id).sort();
  return sha256Hex(
    JSON.stringify({
      snapshot,
      openFlags,
      reportIds,
    }),
  );
}

export async function buildStaffCardPreview(
  file: MedicalYouthFile,
): Promise<StaffCardPreviewPayload> {
  const snapshot = buildStaffCardSnapshot(file);
  const draft_hash = await computeMedicalDraftHash(file);
  return {
    youth_id: file.youth_id,
    draft_revision: file.draft_revision ?? 1,
    draft_hash,
    snapshot,
    sources: file.reports.map((r) => ({
      id: r.id,
      source_label: r.source_label,
      parent_filled_at: r.parent_filled_at,
      filler_name: r.filler_name,
    })),
    freshness_status: file.freshness_status,
    share_status: file.share_status,
    open_flags: file.flags
      .filter((f) => f.status === "open")
      .map((f) => ({ id: f.id, code: f.code, explanation: f.explanation })),
    publish_blockers: computePublishBlockers(file),
  };
}
