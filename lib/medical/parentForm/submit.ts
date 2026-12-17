import type { SupabaseClient } from "@supabase/supabase-js";
import { hashReportContent } from "@/lib/medical/dedupe";
import {
  asPlainText,
  buildContactsFromMapped,
  freshnessFromImport,
  interpretConsentShareStatus,
  isCallRequested,
  parseYesNoNotProvided,
} from "@/lib/medical/import/normalizeAnswers";
import type { MedicalImportFieldKey } from "@/lib/medical/import/fields";
import type { MedicalCondition, MedicalFlag } from "@/lib/medical/types";
import { assertInviteYouthScope } from "@/lib/medical/parentForm/access";
import { mapConditionBlockToMedical, parentSourceLabel } from "@/lib/medical/parentForm/mapConditions";
import type { InviteRow } from "@/lib/medical/parentForm/inviteServer";
import { recordInviteEvent } from "@/lib/medical/parentForm/inviteServer";
import {
  UNKNOWN_ANSWER,
  sanitizeParentFormAnswers,
  type ParentFormAnswers,
  type ParentInviteStatus,
} from "@/lib/medical/parentForm/types";
import { validateParentFormAnswers } from "@/lib/medical/parentForm/validate";

function isUniqueViolation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "23505" || String(err.message || "").toLowerCase().includes("duplicate");
}

function buildConditionsFromAnswers(
  answers: ParentFormAnswers,
  filledAtIso: string,
  inviteId: string,
): MedicalCondition[] {
  const clean = sanitizeParentFormAnswers(answers);
  const allergyYes = parseYesNoNotProvided(clean.fields.has_allergy_yes_no) === "yes";
  const otherYes = parseYesNoNotProvided(clean.fields.other_sensitivity_prompt) === "yes";
  const sourceLabel = parentSourceLabel({
    fillerName: clean.fields.filler_name,
    filledAtIso,
    inviteId,
  });
  const out: MedicalCondition[] = [];
  if (allergyYes) {
    for (const block of clean.allergies) {
      out.push(
        mapConditionBlockToMedical({
          block,
          kind: "allergy",
          id: `cond-allergy-${block.id}`,
          sourceLabel,
          filledAtIso,
          notesRaw: asPlainText(clean.fields.notes_raw) || null,
        }),
      );
    }
  }
  if (otherYes) {
    for (const [idx, block] of clean.other_conditions.entries()) {
      out.push(
        mapConditionBlockToMedical({
          block,
          kind: "other_sensitivity",
          id: `cond-other-${block.id}`,
          sourceLabel,
          filledAtIso,
          notesRaw: idx === 0 && !allergyYes ? asPlainText(clean.fields.notes_raw) || null : null,
        }),
      );
    }
  }
  return out;
}

function buildUnclearFlags(answers: ParentFormAnswers, hints: string[]): MedicalFlag[] {
  const flags: MedicalFlag[] = [];
  for (const [i, hint] of hints.entries()) {
    flags.push({
      id: `flag-unclear-${i}`,
      code: "missing_info",
      explanation: `מהשאלון המקוון: ${hint}`,
      status: "open",
    });
  }
  for (const key of answers.unknown_fields) {
    flags.push({
      id: `flag-unknown-${key}`,
      code: "missing_info",
      explanation: `ההורה סימן „לא ידוע / נדרש בירור” בשדה: ${key}`,
      status: "open",
    });
  }
  return flags;
}

async function releaseProcessing(
  supabase: SupabaseClient,
  inviteId: string,
  youthId: string,
  sessionHash: string,
) {
  await supabase
    .from("medical_parent_invites")
    .update({ processing_at: null })
    .eq("id", inviteId)
    .eq("youth_id", youthId)
    .eq("session_binding_hash", sessionHash)
    .is("submitted_report_id", null);
}

async function deletePartialReport(supabase: SupabaseClient, youthId: string, reportId: string) {
  await supabase.from("medical_conditions").delete().eq("source_report_id", reportId).eq("youth_id", youthId);
  await supabase.from("medical_contacts").delete().eq("source_report_id", reportId).eq("youth_id", youthId);
  await supabase.from("medical_flags").delete().eq("source_ref", reportId).eq("youth_id", youthId);
  // medical_documents has no source_report_id; storage objects stay private under invite path.
  await supabase.from("medical_parent_reports").delete().eq("id", reportId).eq("youth_id", youthId);
}

async function findReportForInvite(
  supabase: SupabaseClient,
  inviteId: string,
  youthId: string,
): Promise<string | null> {
  const source_label = `parent_form:${inviteId}`;
  const { data } = await supabase
    .from("medical_parent_reports")
    .select("id")
    .eq("youth_id", youthId)
    .eq("source_label", source_label)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.id || null;
}

export type ParentSubmitResult = {
  reportId: string;
  inserted: boolean;
  needsCompletion: boolean;
  completionHints: string[];
  status: Extract<ParentInviteStatus, "submitted" | "needs_completion">;
  alreadyFinalized?: boolean;
};

/**
 * Claim → write report+derived → finalize invite.
 * On mid-flight failure: release processing, delete partial report if any, allow retry.
 * Double-click / retry: finalize existing report for this invite without duplicates.
 */
export async function submitParentFormAnswers(params: {
  supabase: SupabaseClient;
  invite: InviteRow;
  sessionHash: string;
  answers: ParentFormAnswers;
}): Promise<ParentSubmitResult> {
  assertInviteYouthScope({
    invite: params.invite,
    youthId: params.invite.youth_id,
    sessionHash: params.sessionHash,
  });

  if (params.invite.submitted_report_id) {
    return {
      reportId: params.invite.submitted_report_id,
      inserted: false,
      needsCompletion: params.invite.status === "needs_completion",
      completionHints: [],
      status: params.invite.status === "needs_completion" ? "needs_completion" : "submitted",
      alreadyFinalized: true,
    };
  }

  const answers = sanitizeParentFormAnswers(params.answers);
  const validation = validateParentFormAnswers(answers);
  if (!validation.ok) {
    throw new Error(validation.errors.join(" · "));
  }

  const youthId = params.invite.youth_id;
  const inviteId = params.invite.id;

  // If a previous attempt left a report but did not finalize, recover.
  const existingReportId = await findReportForInvite(params.supabase, inviteId, youthId);
  if (existingReportId) {
    const nextStatus: Extract<ParentInviteStatus, "submitted" | "needs_completion"> =
      validation.needsCompletion ? "needs_completion" : "submitted";
    const { error: finErr } = await params.supabase
      .from("medical_parent_invites")
      .update({
        status: nextStatus,
        submitted_at: new Date().toISOString(),
        submitted_report_id: existingReportId,
        processing_at: null,
        draft_payload: answers,
      })
      .eq("id", inviteId)
      .eq("youth_id", youthId)
      .eq("session_binding_hash", params.sessionHash)
      .is("submitted_report_id", null);
    if (!finErr) {
      await recordInviteEvent(params.supabase, inviteId, nextStatus, {
        recovered: true,
        needs_completion: validation.needsCompletion,
      });
      return {
        reportId: existingReportId,
        inserted: false,
        needsCompletion: validation.needsCompletion,
        completionHints: validation.completionHints,
        status: nextStatus,
        alreadyFinalized: true,
      };
    }
  }

  // Clear stale processing for this session so retries are not blocked.
  await releaseProcessing(params.supabase, inviteId, youthId, params.sessionHash);

  const { data: claimed, error: claimErr } = await params.supabase.rpc(
    "medical_parent_invite_claim_submit",
    {
      p_invite_id: inviteId,
      p_youth_id: youthId,
      p_session_hash: params.sessionHash,
    },
  );

  if (claimErr) {
    throw new Error(claimErr.message || "תפיסת הגשה נכשלה");
  }
  if (!claimed) {
    const { data: current } = await params.supabase
      .from("medical_parent_invites")
      .select("id, status, submitted_report_id")
      .eq("id", inviteId)
      .eq("youth_id", youthId)
      .maybeSingle();
    if (current?.submitted_report_id) {
      return {
        reportId: current.submitted_report_id,
        inserted: false,
        needsCompletion: current.status === "needs_completion",
        completionHints: [],
        status: current.status === "needs_completion" ? "needs_completion" : "submitted",
        alreadyFinalized: true,
      };
    }
    throw new Error("לא ניתן להגיש כעת — ייתכן שכבר הוגש או שהסשן אינו תואם");
  }

  let createdReportId: string | null = null;
  try {
    const fields = { ...answers.fields };
    for (const key of answers.unknown_fields) {
      const k = key as MedicalImportFieldKey;
      if (!asPlainText(fields[k])) fields[k] = UNKNOWN_ANSWER;
    }

    const source_label = `parent_form:${inviteId}`;
    const parent_filled_at = new Date().toISOString();
    const raw_answers: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v != null && String(v).trim() !== "") raw_answers[k] = String(v);
    }
    if (answers.allergies.length) {
      raw_answers.allergies_json = JSON.stringify(answers.allergies);
    }
    if (answers.other_conditions.length) {
      raw_answers.additional_conditions_json = JSON.stringify(answers.other_conditions);
    }
    if (answers.freshness_declaration) {
      raw_answers.freshness_declaration = answers.freshness_declaration;
    }
    if (answers.unknown_fields.length) {
      raw_answers.unknown_fields_json = JSON.stringify(answers.unknown_fields);
    }
    if (answers.attachments.length) {
      raw_answers.attachment_ids_json = JSON.stringify(
        answers.attachments.map((a) => ({
          id: a.id,
          file_name: a.file_name,
          storage_path: a.storage_path,
        })),
      );
    }

    const content_hash = await hashReportContent({
      raw_answers,
      source_label,
      parent_filled_at: null,
      identity_number: null,
    });

    const share_status = interpretConsentShareStatus(fields.consent_raw);
    const conditions = buildConditionsFromAnswers(answers, parent_filled_at, inviteId);
    const contacts = buildContactsFromMapped(fields);
    const flags = buildUnclearFlags(answers, validation.completionHints);
    if (isCallRequested(fields)) {
      flags.push({
        id: "flag-call",
        code: "call_requested",
        explanation: "ההורה ביקש שיחה עם המדריכה/מרכזת",
        status: "open",
      });
    }

    const { data: batch, error: batchErr } = await params.supabase
      .from("medical_import_batches")
      .insert({
        file_name: `parent-form-${inviteId}`,
        department: "parent_form",
        period_label: null,
        imported_by: params.invite.created_by || null,
        stats: { source: "parent_form", invite_id: inviteId },
      })
      .select("id")
      .single();
    if (batchErr || !batch) {
      throw new Error(batchErr?.message || "יצירת אצוות הגשה נכשלה");
    }

    let reportId: string | null = null;
    let inserted = true;
    const { data: reportRow, error: reportErr } = await params.supabase
      .from("medical_parent_reports")
      .insert({
        youth_id: youthId,
        batch_id: batch.id,
        parent_filled_at,
        filler_name: asPlainText(fields.filler_name) || null,
        filler_phone: asPlainText(fields.filler_phone) || null,
        consent_raw: asPlainText(fields.consent_raw) || null,
        consent_share_status: share_status,
        raw_answers,
        normalized: {
          via: "parent_form",
          invite_id: inviteId,
          needs_completion: validation.needsCompletion,
        },
        source_label,
        content_hash,
        identity_time_content_conflict: false,
      })
      .select("id")
      .maybeSingle();

    if (reportErr) {
      if (isUniqueViolation(reportErr)) {
        const { data: existing } = await params.supabase
          .from("medical_parent_reports")
          .select("id")
          .eq("content_hash", content_hash)
          .eq("source_label", source_label)
          .maybeSingle();
        if (!existing?.id) throw new Error(reportErr.message);
        reportId = existing.id;
        inserted = false;
      } else {
        throw new Error(reportErr.message);
      }
    } else {
      reportId = reportRow?.id || null;
      if (reportId) createdReportId = reportId;
    }
    if (!reportId) throw new Error("שמירת דיווח ההורה נכשלה");

    if (inserted) {
      for (const condition of conditions) {
        await params.supabase.from("medical_conditions").insert({
          youth_id: youthId,
          source_report_id: reportId,
          condition_kind: condition.condition_kind,
          description_raw: condition.description_raw,
          triggers_raw: condition.triggers_raw ?? null,
          exposure_raw: condition.exposure_modes ?? null,
          past_reactions_raw: condition.past_events_background ?? null,
          life_threatening: condition.life_threatening,
          equipment_needed: condition.equipment_needed,
          brings_own_equipment: condition.brings_own_equipment,
          school_aide: condition.school_aide ?? "not_provided",
          recognizes_symptoms: condition.recognizes_symptoms ?? "not_provided",
          notes_raw: condition.notes_raw ?? null,
          provenance: condition.provenance,
          risk_determination_source: condition.risk_determination_source ?? null,
          risk_source_kind: condition.risk_source_kind ?? null,
          risk_source_at: condition.risk_source_at ?? null,
          exposure_modes: condition.exposure_modes ?? null,
          past_events_background: condition.past_events_background ?? null,
          prevention_and_equipment: condition.prevention_and_equipment ?? null,
          symptom_instructions: condition.symptom_instructions ?? null,
          symptom_instructions_origin: condition.symptom_instructions_origin ?? null,
          action_instructions_source_kind: condition.action_instructions_source_kind ?? null,
          action_instructions_source_at: condition.action_instructions_source_at ?? null,
          action_instructions_status: condition.action_instructions_status ?? null,
          event_recognition_signs: condition.event_recognition_signs ?? null,
          event_recognition_status: condition.event_recognition_status ?? null,
          completion_basis: condition.completion_basis ?? null,
          equipment_description: condition.equipment_description ?? null,
          equipment_availability_checker: condition.equipment_availability_checker ?? null,
          section_field_origins: condition.section_field_origins ?? null,
        });
      }

      for (const contact of contacts) {
        await params.supabase.from("medical_contacts").insert({
          youth_id: youthId,
          source_report_id: reportId,
          name: contact.name,
          relation: contact.relation,
          phone: contact.phone,
          needs_review: contact.needs_review,
        });
      }

      for (const flag of flags) {
        const { error: flagErr } = await params.supabase.from("medical_flags").insert({
          youth_id: youthId,
          code: flag.code,
          explanation: flag.explanation,
          source_ref: reportId,
          status: flag.status,
        });
        if (flagErr && !isUniqueViolation(flagErr)) throw new Error(flagErr.message);
      }

      for (const hint of validation.completionHints) {
        await params.supabase.from("medical_tasks").insert({
          youth_id: youthId,
          title: `השלמה משאלון הורה: ${hint}`,
          status: "open",
          created_by: params.invite.created_by || null,
        });
      }

      for (const att of answers.attachments) {
        if (!att.storage_path.startsWith(`parent-form/${inviteId}/`)) {
          throw new Error("נתיב מסמך אינו שייך להזמנה זו");
        }
        await params.supabase.from("medical_documents").insert({
          youth_id: youthId,
          storage_bucket: "medical-files",
          storage_path: att.storage_path,
          doc_type: "parent_upload",
          received_at: parent_filled_at.slice(0, 10),
          uploaded_by: params.invite.created_by || null,
        });
      }

      await params.supabase.from("medical_case_state").upsert({
        youth_id: youthId,
        treatment_status: "waiting_completion",
        freshness_status: freshnessFromImport(false),
        share_status,
        updated_at: new Date().toISOString(),
      });
    }

    const nextStatus: Extract<ParentInviteStatus, "submitted" | "needs_completion"> =
      validation.needsCompletion ? "needs_completion" : "submitted";

    const { error: finErr } = await params.supabase
      .from("medical_parent_invites")
      .update({
        status: nextStatus,
        submitted_at: new Date().toISOString(),
        submitted_report_id: reportId,
        processing_at: null,
        draft_payload: answers,
      })
      .eq("id", inviteId)
      .eq("youth_id", youthId)
      .eq("session_binding_hash", params.sessionHash);

    if (finErr) throw new Error(finErr.message);

    await recordInviteEvent(params.supabase, inviteId, nextStatus, {
      report_inserted: inserted,
      needs_completion: validation.needsCompletion,
    });

    createdReportId = null; // ownership transferred; do not delete on success path
    return {
      reportId,
      inserted,
      needsCompletion: validation.needsCompletion,
      completionHints: validation.completionHints,
      status: nextStatus,
    };
  } catch (err) {
    if (createdReportId) {
      await deletePartialReport(params.supabase, youthId, createdReportId);
    }
    await releaseProcessing(params.supabase, inviteId, youthId, params.sessionHash);
    throw err;
  }
}

export { parseYesNoNotProvided };
