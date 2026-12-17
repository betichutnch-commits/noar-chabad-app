import type { SupabaseClient } from "@supabase/supabase-js";
import type { MedicalCaseListItem, MedicalYouthFile } from "@/lib/medical/types";
import {
  computeMedicalDraftHash,
  type StaffCardSnapshot,
} from "@/lib/medical/staffCard";

export async function loadMedicalCasesFromDb(
  supabase: SupabaseClient,
): Promise<MedicalCaseListItem[]> {
  const { data: states, error } = await supabase.from("medical_case_state").select(
    "youth_id, treatment_status, freshness_status, share_status, assignee_id",
  );
  if (error || !states?.length) return [];

  const youthIds = states.map((s) => s.youth_id);
  const { data: youths } = await supabase
    .from("youth_participants")
    .select("id, first_name, last_name, identity_number")
    .in("id", youthIds);
  const { data: affs } = await supabase
    .from("youth_affiliations")
    .select("youth_id, department, branch_raw, grade, is_active")
    .in("youth_id", youthIds)
    .eq("is_active", true);
  const { data: conditions } = await supabase
    .from("medical_conditions")
    .select("youth_id, description_raw")
    .in("youth_id", youthIds);
  const { data: flags } = await supabase
    .from("medical_flags")
    .select("youth_id, explanation, status")
    .in("youth_id", youthIds)
    .eq("status", "open");
  const { data: tasks } = await supabase
    .from("medical_tasks")
    .select("youth_id, status")
    .in("youth_id", youthIds)
    .eq("status", "open");
  const { data: reports } = await supabase
    .from("medical_parent_reports")
    .select("youth_id, parent_filled_at")
    .in("youth_id", youthIds)
    .order("parent_filled_at", { ascending: false });

  const youthMap = new Map((youths || []).map((y) => [y.id, y]));
  const affMap = new Map((affs || []).map((a) => [a.youth_id, a]));

  return states.map((state) => {
    const y = youthMap.get(state.youth_id);
    const aff = affMap.get(state.youth_id);
    const conds = (conditions || []).filter((c) => c.youth_id === state.youth_id);
    const openFlags = (flags || []).filter((f) => f.youth_id === state.youth_id);
    const openTasks = (tasks || []).filter((t) => t.youth_id === state.youth_id).length;
    const lastReport = (reports || []).find((r) => r.youth_id === state.youth_id);
    return {
      youth_id: state.youth_id,
      first_name: y?.first_name || "",
      last_name: y?.last_name || "",
      identity_number: y?.identity_number || null,
      department: aff?.department || null,
      branch_raw: aff?.branch_raw || null,
      grade: aff?.grade || null,
      conditions_summary: conds.map((c) => c.description_raw).join(" · ") || "אין מצב פעיל מדווח",
      last_report_at: lastReport?.parent_filled_at || null,
      treatment_status: state.treatment_status,
      freshness_status: state.freshness_status,
      assignee_label: null,
      open_tasks: openTasks,
      flags: openFlags.map((f) => f.explanation),
    } as MedicalCaseListItem;
  });
}

export async function loadMedicalYouthFileFromDb(
  supabase: SupabaseClient,
  youthId: string,
): Promise<MedicalYouthFile | null> {
  const { data: youth } = await supabase
    .from("youth_participants")
    .select("id, first_name, last_name, identity_number, gender, draft_revision, identity_match_status")
    .eq("id", youthId)
    .maybeSingle();
  if (!youth) return null;

  const [
    { data: affiliations },
    { data: reports },
    { data: conditions },
    { data: contacts },
    { data: flags },
    { data: state },
    { data: tasks },
    { data: calls },
    { data: cardRow },
  ] = await Promise.all([
    supabase.from("youth_affiliations").select("*").eq("youth_id", youthId),
    supabase.from("medical_parent_reports").select("*").eq("youth_id", youthId).order("created_at", { ascending: true }),
    supabase.from("medical_conditions").select("*").eq("youth_id", youthId),
    supabase.from("medical_contacts").select("*").eq("youth_id", youthId),
    supabase.from("medical_flags").select("*").eq("youth_id", youthId),
    supabase.from("medical_case_state").select("*").eq("youth_id", youthId).maybeSingle(),
    supabase.from("medical_tasks").select("*").eq("youth_id", youthId).order("created_at", { ascending: true }),
    supabase.from("medical_call_notes").select("*").eq("youth_id", youthId).order("occurred_at", { ascending: false }),
    supabase.from("medical_staff_cards").select("approved_version_id, published").eq("youth_id", youthId).maybeSingle(),
  ]);

  let approvedVersion: {
    id: string;
    approved_at: string;
    based_on_draft_hash: string;
    based_on_draft_revision?: number | null;
    published: boolean;
    unpublish_reason: string | null;
    snapshot?: unknown;
  } | null = null;
  if (cardRow?.approved_version_id) {
    const { data: ver } = await supabase
      .from("medical_approved_versions")
      .select(
        "id, approved_at, based_on_draft_hash, based_on_draft_revision, published, unpublish_reason, snapshot",
      )
      .eq("id", cardRow.approved_version_id)
      .maybeSingle();
    approvedVersion = ver || null;
  }

  const currentRev = Number(youth.draft_revision ?? 1);

  const baseFile: MedicalYouthFile = {
    youth_id: youth.id,
    first_name: youth.first_name,
    last_name: youth.last_name,
    identity_number: youth.identity_number,
    identity_match_status: youth.identity_match_status || null,
    gender: youth.gender,
    draft_revision: currentRev,
    affiliations: (affiliations || []).map((a) => ({
      id: a.id,
      department: a.department,
      branch_raw: a.branch_raw,
      branch_key: a.branch_key,
      grade: a.grade,
      period_label: a.period_label,
      is_active: a.is_active,
    })),
    reports: (reports || []).map((r) => ({
      id: r.id,
      parent_filled_at: r.parent_filled_at,
      filler_name: r.filler_name,
      filler_phone: r.filler_phone,
      consent_raw: r.consent_raw,
      raw_answers: (r.raw_answers || {}) as Record<string, unknown>,
      source_label: r.source_label,
      identity_time_content_conflict: r.identity_time_content_conflict,
    })),
    conditions: (conditions || []).map((c) => ({
      id: c.id,
      condition_kind: c.condition_kind,
      description_raw: c.description_raw,
      triggers_raw: c.triggers_raw,
      life_threatening: c.life_threatening,
      equipment_needed: c.equipment_needed,
      brings_own_equipment: c.brings_own_equipment,
      school_aide: c.school_aide || "not_provided",
      recognizes_symptoms: c.recognizes_symptoms || "not_provided",
      notes_raw: c.notes_raw || null,
      provenance: c.provenance,
      is_active: c.is_active !== false,
      inactive_at: c.inactive_at || null,
      inactive_by: c.inactive_by || null,
      inactive_reason: c.inactive_reason || null,
      inactive_source_kind: c.inactive_source_kind || null,
      inactive_source_note: c.inactive_source_note || null,
      reactivated_at: c.reactivated_at || null,
      reactivated_by: c.reactivated_by || null,
      risk_determination_source: c.risk_determination_source || null,
      risk_source_kind: c.risk_source_kind || null,
      risk_source_at: c.risk_source_at || null,
      // Prefer document-section columns; fall back to legacy exposure_raw / past_reactions_raw.
      exposure_modes: c.exposure_modes || c.exposure_raw || null,
      past_events_background: c.past_events_background || c.past_reactions_raw || null,
      prevention_and_equipment: c.prevention_and_equipment || null,
      prevention_status: c.prevention_status || null,
      symptom_instructions: c.symptom_instructions || null,
      symptom_instructions_origin: c.symptom_instructions_origin || null,
      action_instructions_source_kind: c.action_instructions_source_kind || null,
      action_instructions_source_at: c.action_instructions_source_at || null,
      action_instructions_status: c.action_instructions_status || null,
      event_recognition_signs: c.event_recognition_signs || null,
      event_recognition_status: c.event_recognition_status || null,
      equipment_description: c.equipment_description || null,
      equipment_location: c.equipment_location || null,
      equipment_availability_checker: c.equipment_availability_checker || null,
      equipment_training_required: c.equipment_training_required || null,
      equipment_training_plan: c.equipment_training_plan || null,
      activity_support_needed: c.activity_support_needed || null,
      activity_support_notes: c.activity_support_notes || null,
      na_reasons: c.na_reasons || null,
      requirement_statuses: c.requirement_statuses || null,
      completion_basis: c.completion_basis || null,
      section_field_origins: c.section_field_origins || null,
    })),
    contacts: (contacts || []).map((c) => ({
      id: c.id,
      name: c.name,
      relation: c.relation,
      phone: c.phone,
      needs_review: c.needs_review,
      verified_with_parent: Boolean(c.verified_with_parent),
      verified_at: c.verified_at || null,
      verified_by: c.verified_by || null,
      verification_basis: c.verification_basis || null,
    })),
    flags: (flags || []).map((f) => ({
      id: f.id,
      code: f.code,
      explanation: f.explanation,
      status: f.status,
      resolution_note: f.resolution_note || null,
    })),
    treatment_status: state?.treatment_status || "new",
    freshness_status: state?.freshness_status || "not_verified",
    freshness_verified_at: state?.freshness_verified_at || null,
    freshness_verified_by: state?.freshness_verified_by || null,
    freshness_verification_basis: state?.freshness_verification_basis || null,
    share_status: state?.share_status || "unclear",
    share_verified_at: state?.share_verified_at || null,
    share_verified_by: state?.share_verified_by || null,
    share_verification_basis: state?.share_verification_basis || null,
    open_tasks: (tasks || []).filter((t) => t.status === "open").length,
    has_approved_summary: Boolean(cardRow?.published && approvedVersion?.published),
    approved_card: approvedVersion
      ? {
          version_id: approvedVersion.id,
          approved_at: approvedVersion.approved_at,
          based_on_draft_hash: approvedVersion.based_on_draft_hash,
          based_on_draft_revision:
            approvedVersion.based_on_draft_revision != null
              ? Number(approvedVersion.based_on_draft_revision)
              : null,
          published: Boolean(cardRow?.published && approvedVersion.published),
          unpublish_reason: approvedVersion.unpublish_reason,
          snapshot: (approvedVersion.snapshot as StaffCardSnapshot | null) || null,
        }
      : null,
    tasks: (tasks || []).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status === "done" ? "done" : "open",
      created_at: t.created_at,
    })),
    call_notes: (calls || []).map((c) => ({
      id: c.id,
      summary: c.summary,
      created_at: c.occurred_at || c.created_at,
    })),
    documents: [],
  };

  if (baseFile.has_approved_summary && approvedVersion) {
    if (approvedVersion.based_on_draft_revision != null) {
      baseFile.has_pending_update =
        currentRev !== Number(approvedVersion.based_on_draft_revision);
    } else {
      const currentHash = await computeMedicalDraftHash(baseFile);
      baseFile.has_pending_update = currentHash !== approvedVersion.based_on_draft_hash;
    }
  } else {
    baseFile.has_pending_update = false;
  }

  return baseFile;
}
