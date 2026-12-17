import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canViewFullCase, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { syncDescriptionRawForSave } from "@/lib/medical/conditionDisplay";
import { isValidPhoneForPublish } from "@/lib/medical/staffCard";
import { mergeHumanOrigins } from "@/lib/medical/ai/origins";
import type { MedicalCondition, MedicalParentReport } from "@/lib/medical/types";
import {
  formatVerificationSummary,
  normalizeVerificationRecord,
  questionnaireSnippet,
  serializeVerificationRecord,
  validateVerificationRecordForSave,
  verificationRecordFromBody,
  type VerificationPurpose,
  type VerificationRecord,
} from "@/lib/medical/verificationRecord";

type RouteContext = { params: Promise<{ id: string }> };

type VerificationSaveOk = {
  record: VerificationRecord;
  basis: string;
  summary: string;
  sourceOccurredAt: string;
};

async function resolveVerificationForSave(params: {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  youthId: string;
  body: unknown;
  purpose: VerificationPurpose;
}): Promise<{ error: string } | VerificationSaveOk> {
  const record = normalizeVerificationRecord(
    verificationRecordFromBody(
      params.body && typeof params.body === "object" && !Array.isArray(params.body)
        ? (params.body as Record<string, unknown>)
        : null,
    ),
  );
  const localError = validateVerificationRecordForSave(record, params.purpose);
  if (localError) return { error: localError };

  if (record.sourceKind === "parent_questionnaire") {
    const { data: row } = await params.supabase
      .from("medical_parent_reports")
      .select("id, parent_filled_at, filler_name, filler_phone, consent_raw, raw_answers, source_label")
      .eq("id", record.reportId)
      .eq("youth_id", params.youthId)
      .maybeSingle();
    if (!row) return { error: "הדיווח שנבחר אינו שייך לתיק זה" };
    const report = {
      id: String(row.id),
      parent_filled_at: row.parent_filled_at || null,
      filler_name: row.filler_name || null,
      filler_phone: row.filler_phone || null,
      consent_raw: row.consent_raw || null,
      raw_answers: (row.raw_answers || {}) as Record<string, unknown>,
      source_label: String(row.source_label || ""),
    } satisfies MedicalParentReport;
    const snippet = questionnaireSnippet(report, params.purpose);
    if (snippet.empty) {
      return { error: "בדיווח שנבחר אין תשובה רלוונטית — בחרו דיווח או מקור אחר" };
    }
    if (!record.reviewerConfirmedSufficient) {
      return { error: "יש לאשר במפורש שהתשובה בשאלון מספיקה — האישור אינו מסומן אוטומטית" };
    }
  }

  return {
    record,
    basis: serializeVerificationRecord(record),
    summary: formatVerificationSummary(record),
    sourceOccurredAt: record.sourceOccurredAt,
  };
}

async function insertVerificationCallNote(params: {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  youthId: string;
  userId: string;
  purpose: VerificationPurpose;
  verified: VerificationSaveOk;
}) {
  const labels: Record<VerificationPurpose, string> = {
    share: "תיעוד אישור שיתוף",
    freshness: "תיעוד אימות עדכניות",
    contact: "תיעוד אימות איש קשר",
  };
  const { data } = await params.supabase
    .from("medical_call_notes")
    .insert({
      youth_id: params.youthId,
      occurred_at: `${params.verified.sourceOccurredAt}T12:00:00.000Z`,
      with_whom: params.verified.record.checkedWith,
      summary: `${labels[params.purpose]}: ${params.verified.summary}`,
      documented_by: params.userId,
    })
    .select("id, summary, occurred_at, created_at")
    .single();
  return data || null;
}

/**
 * Persist case-work actions (call note / task / treatment status).
 * Demo mode without DB: rejected (UI keeps local-only state).
 * Database mode: durable writes; never mutates parent report source rows.
 */
export async function POST(request: Request, { params }: RouteContext) {
  const { id: youthId } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const grants = await loadMedicalGrantsForUser(user);
  if (!hasAnyMedicalAccess(grants)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json(
      {
        error: "שמירה קבועה כבויה — במצב דמה השינויים נשארים במסך בלבד",
        demoMode: isMedicalDemoMode(),
        persistence: "demo_memory",
      },
      { status: 503 },
    );
  }

  const { data: aff } = await supabase
    .from("youth_affiliations")
    .select("department, branch_key")
    .eq("youth_id", youthId)
    .eq("is_active", true)
    .maybeSingle();

  if (!canViewFullCase(grants, aff ? { department: aff.department, branch_key: aff.branch_key } : null)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const action = String(body?.action || "");

  if (action === "add_call") {
    const summary = String(body?.summary || "").trim();
    if (!summary) return NextResponse.json({ error: "חסר סיכום שיחה" }, { status: 400 });
    const { data, error } = await supabase
      .from("medical_call_notes")
      .insert({
        youth_id: youthId,
        occurred_at: new Date().toISOString(),
        summary,
        documented_by: user.id,
      })
      .select("id, summary, occurred_at")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, call: data });
  }

  if (action === "add_task") {
    const title = String(body?.title || "").trim();
    if (!title) return NextResponse.json({ error: "חסרה משימה" }, { status: 400 });
    const { data, error } = await supabase
      .from("medical_tasks")
      .insert({
        youth_id: youthId,
        title,
        status: "open",
        created_by: user.id,
      })
      .select("id, title, status, created_at")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, task: data });
  }

  if (action === "toggle_task") {
    const taskId = String(body?.task_id || "");
    const next = body?.status === "done" ? "done" : "open";
    const { data, error } = await supabase
      .from("medical_tasks")
      .update({
        status: next,
        completed_at: next === "done" ? new Date().toISOString() : null,
      })
      .eq("id", taskId)
      .eq("youth_id", youthId)
      .select("id, title, status, created_at")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, task: data });
  }

  if (action === "set_treatment_status") {
    const status = String(body?.treatment_status || "");
    const allowed = ["new", "in_review", "waiting_completion", "ready_to_approve", "approved"];
    if (!allowed.includes(status)) {
      return NextResponse.json({ error: "סטטוס לא תקין" }, { status: 400 });
    }
    const { error } = await supabase.from("medical_case_state").upsert({
      youth_id: youthId,
      treatment_status: status,
      updated_at: new Date().toISOString(),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, treatment_status: status });
  }

  if (action === "update_condition_sections") {
    const conditionId = String(body?.condition_id || "").trim();
    if (!conditionId) return NextResponse.json({ error: "חסר מזהה מצב רפואי" }, { status: 400 });

    const allowedAnswer = ["yes", "no", "not_provided", "not_applicable", "unclear"];
    const lifeThreatening = String(body?.life_threatening || "unclear");
    const equipmentNeeded = String(body?.equipment_needed || "not_provided");
    const bringsOwnEquipment = String(body?.brings_own_equipment || "not_provided");
    if (
      !allowedAnswer.includes(lifeThreatening) ||
      !allowedAnswer.includes(equipmentNeeded) ||
      !allowedAnswer.includes(bringsOwnEquipment)
    ) {
      return NextResponse.json({ error: "ערך לא תקין באחד משדות הבחירה" }, { status: 400 });
    }

    const trimOrNull = (v: unknown) => {
      const s = String(v ?? "").trim();
      return s.length > 0 ? s : null;
    };

    const schoolAide = String(body?.school_aide || "not_provided");
    const recognizesSymptoms = String(body?.recognizes_symptoms || "not_provided");
    if (!allowedAnswer.includes(schoolAide) || !allowedAnswer.includes(recognizesSymptoms)) {
      return NextResponse.json({ error: "ערך לא תקין בסייעת/זיהוי תסמינים" }, { status: 400 });
    }

    const { data: existing, error: existingErr } = await supabase
      .from("medical_conditions")
      .select(
        "id, condition_kind, description_raw, exposure_modes, past_events_background, prevention_and_equipment, symptom_instructions",
      )
      .eq("id", conditionId)
      .eq("youth_id", youthId)
      .maybeSingle();
    if (existingErr) return NextResponse.json({ error: existingErr.message }, { status: 400 });
    if (!existing) return NextResponse.json({ error: "מצב רפואי לא נמצא" }, { status: 404 });

    const triggersRaw = trimOrNull(body?.triggers_raw);
    const descriptionRaw = syncDescriptionRawForSave({
      condition_kind: existing.condition_kind,
      triggers_raw: triggersRaw,
      current_description_raw: existing.description_raw,
    });

    const { data: revBefore } = await supabase
      .from("youth_participants")
      .select("draft_revision")
      .eq("id", youthId)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const sectionPatch = {
      exposure_modes: trimOrNull(body?.exposure_modes),
      past_events_background: trimOrNull(body?.past_events_background),
      prevention_and_equipment: trimOrNull(body?.prevention_and_equipment),
      symptom_instructions: trimOrNull(body?.symptom_instructions),
    };
    const originRead = await supabase
      .from("medical_conditions")
      .select("section_field_origins")
      .eq("id", conditionId)
      .eq("youth_id", youthId)
      .maybeSingle();
    const originsKnown = !originRead.error && originRead.data;
    const origins = originsKnown
      ? mergeHumanOrigins(
          {
            ...(existing as MedicalCondition),
            section_field_origins:
              ((originRead.data as { section_field_origins?: MedicalCondition["section_field_origins"] })
                .section_field_origins || null),
          },
          sectionPatch,
        )
      : null;

    const extendedPatch = {
      prevention_status: trimOrNull(body?.prevention_status),
      event_recognition_signs: trimOrNull(body?.event_recognition_signs),
      event_recognition_status: trimOrNull(body?.event_recognition_status),
      action_instructions_source_kind: trimOrNull(body?.action_instructions_source_kind),
      action_instructions_source_at: trimOrNull(body?.action_instructions_source_at),
      action_instructions_status: trimOrNull(body?.action_instructions_status),
      risk_source_kind: trimOrNull(body?.risk_source_kind),
      risk_source_at: trimOrNull(body?.risk_source_at),
      equipment_description: trimOrNull(body?.equipment_description),
      equipment_location: trimOrNull(body?.equipment_location),
      equipment_availability_checker: trimOrNull(body?.equipment_availability_checker),
      equipment_training_required: trimOrNull(body?.equipment_training_required),
      equipment_training_plan: trimOrNull(body?.equipment_training_plan),
      activity_support_needed: trimOrNull(body?.activity_support_needed),
      activity_support_notes: trimOrNull(body?.activity_support_notes),
      na_reasons:
        body?.na_reasons && typeof body.na_reasons === "object" && !Array.isArray(body.na_reasons)
          ? body.na_reasons
          : undefined,
    };

    const baseUpdate = {
      description_raw: descriptionRaw,
      life_threatening: lifeThreatening,
      risk_determination_source: trimOrNull(body?.risk_determination_source),
      triggers_raw: triggersRaw,
      exposure_raw: trimOrNull(body?.exposure_modes),
      past_reactions_raw: trimOrNull(body?.past_events_background),
      exposure_modes: sectionPatch.exposure_modes,
      past_events_background: sectionPatch.past_events_background,
      prevention_and_equipment: sectionPatch.prevention_and_equipment,
      equipment_needed: equipmentNeeded,
      brings_own_equipment: bringsOwnEquipment,
      school_aide: schoolAide,
      recognizes_symptoms: recognizesSymptoms,
      notes_raw: trimOrNull(body?.notes_raw),
      symptom_instructions: sectionPatch.symptom_instructions,
      symptom_instructions_origin: trimOrNull(body?.symptom_instructions_origin),
      completion_basis: trimOrNull(body?.completion_basis),
      updated_by: user.id,
      updated_at: nowIso,
      ...extendedPatch,
      ...(origins ? { section_field_origins: origins } : {}),
    };

    const returning =
      "id, condition_kind, description_raw, triggers_raw, life_threatening, equipment_needed, brings_own_equipment, school_aide, recognizes_symptoms, notes_raw, provenance, risk_determination_source, risk_source_kind, risk_source_at, exposure_modes, past_events_background, prevention_and_equipment, prevention_status, symptom_instructions, symptom_instructions_origin, action_instructions_source_kind, action_instructions_source_at, action_instructions_status, event_recognition_signs, event_recognition_status, equipment_description, equipment_location, equipment_availability_checker, equipment_training_required, equipment_training_plan, activity_support_needed, activity_support_notes, na_reasons, completion_basis";

    let { data, error } = await supabase
      .from("medical_conditions")
      .update(baseUpdate)
      .eq("id", conditionId)
      .eq("youth_id", youthId)
      .select(returning)
      .single();

    if (error && origins && /section_field_origins/i.test(error.message)) {
      const withoutOrigins = { ...baseUpdate };
      delete withoutOrigins.section_field_origins;
      const retry = await supabase
        .from("medical_conditions")
        .update(withoutOrigins)
        .eq("id", conditionId)
        .eq("youth_id", youthId)
        .select(returning)
        .single();
      data = retry.data;
      error = retry.error;
    }

    // Before document-gates migration: retry without extended columns.
    if (
      error &&
      /prevention_status|event_recognition|equipment_location|na_reasons|risk_source|activity_support|action_instructions_source/i.test(
        error.message,
      )
    ) {
      const legacyUpdate = { ...baseUpdate };
      for (const key of Object.keys(extendedPatch)) {
        delete (legacyUpdate as Record<string, unknown>)[key];
      }
      const retry = await supabase
        .from("medical_conditions")
        .update(legacyUpdate)
        .eq("id", conditionId)
        .eq("youth_id", youthId)
        .select(
          "id, condition_kind, description_raw, triggers_raw, life_threatening, equipment_needed, brings_own_equipment, school_aide, recognizes_symptoms, notes_raw, provenance, risk_determination_source, exposure_modes, past_events_background, prevention_and_equipment, symptom_instructions, symptom_instructions_origin, completion_basis",
        )
        .single();
      // Legacy row shape before document-gates columns; cast for assignability.
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!data) return NextResponse.json({ error: "השמירה לא החזירה מצב מעודכן" }, { status: 500 });

    const { data: revAfter } = await supabase
      .from("youth_participants")
      .select("draft_revision")
      .eq("id", youthId)
      .maybeSingle();

    return NextResponse.json({
      ok: true,
      condition: data,
      draft_revision: revAfter?.draft_revision ?? null,
      draft_revision_before: revBefore?.draft_revision ?? null,
    });
  }

  if (action === "set_condition_active_status") {
    const conditionId = String(body?.condition_id || "").trim();
    const isActive = Boolean(body?.is_active);
    const reason = String(body?.reason || "").trim();
    const sourceKind = String(body?.source_kind || "").trim();
    const sourceNote = String(body?.source_note || "").trim();
    if (!conditionId) {
      return NextResponse.json({ error: "חסר מזהה מצב רפואי" }, { status: 400 });
    }
    if (!reason) {
      return NextResponse.json({ error: "נדרשת סיבה מתועדת" }, { status: 400 });
    }
    if (!sourceNote) {
      return NextResponse.json({ error: "נדרש מקור מתועד (תיאור מזהה)" }, { status: 400 });
    }
    const allowedKinds = [
      "staff_documented",
      "parent_clarification",
      "medical_document",
      "other",
    ];
    if (!allowedKinds.includes(sourceKind)) {
      return NextResponse.json({ error: "סוג מקור לא תקין" }, { status: 400 });
    }

    const { data: existing } = await supabase
      .from("medical_conditions")
      .select("id")
      .eq("id", conditionId)
      .eq("youth_id", youthId)
      .maybeSingle();
    if (!existing) return NextResponse.json({ error: "מצב רפואי לא נמצא" }, { status: 404 });

    const { data: revBefore } = await supabase
      .from("youth_participants")
      .select("draft_revision")
      .eq("id", youthId)
      .maybeSingle();

    const { data, error } = await supabase.rpc("medical_set_condition_active_status", {
      p_condition_id: conditionId,
      p_is_active: isActive,
      p_reason: reason,
      p_source_kind: sourceKind,
      p_source_note: sourceNote,
    });
    if (error) {
      const msg = String(error.message || "");
      if (msg.includes("forbidden")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const { data: revAfter } = await supabase
      .from("youth_participants")
      .select("draft_revision")
      .eq("id", youthId)
      .maybeSingle();

    return NextResponse.json({
      ok: true,
      condition: data,
      draft_revision: revAfter?.draft_revision ?? null,
      draft_revision_before: revBefore?.draft_revision ?? null,
      has_pending_update: true,
    });
  }

  if (action === "set_share_status") {
    const shareStatus = String(body?.share_status || "");
    const allowed = ["granted", "not_granted", "needs_review", "unclear"];
    if (!allowed.includes(shareStatus)) {
      return NextResponse.json({ error: "סטטוס שיתוף לא תקין" }, { status: 400 });
    }
    const nowIso = new Date().toISOString();
    let verified: VerificationSaveOk | null = null;
    if (shareStatus === "granted") {
      const resolved = await resolveVerificationForSave({
        supabase,
        youthId,
        body,
        purpose: "share",
      });
      if ("error" in resolved) {
        return NextResponse.json({ error: resolved.error }, { status: 400 });
      }
      verified = resolved;
    }
    const call = verified
      ? await insertVerificationCallNote({
          supabase,
          youthId,
          userId: user.id,
          purpose: "share",
          verified,
        })
      : null;

    const { error } = await supabase.from("medical_case_state").upsert({
      youth_id: youthId,
      share_status: shareStatus,
      share_verified_at: shareStatus === "granted" ? nowIso : null,
      share_verified_by: shareStatus === "granted" ? user.id : null,
      share_verification_basis: shareStatus === "granted" ? verified?.basis || null : null,
      share_verification_call_id: shareStatus === "granted" ? call?.id || null : null,
      updated_at: nowIso,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({
      ok: true,
      share_status: shareStatus,
      share_verified_at: shareStatus === "granted" ? nowIso : null,
      share_verified_by: shareStatus === "granted" ? user.id : null,
      share_verification_basis: shareStatus === "granted" ? verified?.basis || null : null,
      call,
    });
  }

  if (action === "set_freshness") {
    const freshnessStatus = String(body?.freshness_status || "");
    const allowed = ["not_verified", "verified_with_parent", "needs_update"];
    if (!allowed.includes(freshnessStatus)) {
      return NextResponse.json({ error: "סטטוס עדכניות לא תקין" }, { status: 400 });
    }
    const nowIso = new Date().toISOString();
    const documentedAt = freshnessStatus === "verified_with_parent" ? nowIso.slice(0, 10) : null;
    let verified: VerificationSaveOk | null = null;
    if (freshnessStatus === "verified_with_parent") {
      const resolved = await resolveVerificationForSave({
        supabase,
        youthId,
        body,
        purpose: "freshness",
      });
      if ("error" in resolved) {
        return NextResponse.json({ error: resolved.error }, { status: 400 });
      }
      verified = resolved;
    }
    const call = verified
      ? await insertVerificationCallNote({
          supabase,
          youthId,
          userId: user.id,
          purpose: "freshness",
          verified,
        })
      : null;

    const { error } = await supabase.from("medical_case_state").upsert({
      youth_id: youthId,
      freshness_status: freshnessStatus,
      freshness_verified_at: documentedAt,
      freshness_verified_by: freshnessStatus === "verified_with_parent" ? user.id : null,
      freshness_verification_basis:
        freshnessStatus === "verified_with_parent" ? verified?.basis || null : null,
      freshness_verification_call_id:
        freshnessStatus === "verified_with_parent" ? call?.id || null : null,
      updated_at: nowIso,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({
      ok: true,
      freshness_status: freshnessStatus,
      freshness_verified_at: documentedAt,
      freshness_verified_by: freshnessStatus === "verified_with_parent" ? user.id : null,
      freshness_verification_basis:
        freshnessStatus === "verified_with_parent" ? verified?.basis || null : null,
      call,
    });
  }

  if (action === "verify_contact") {
    const contactId = String(body?.contact_id || "").trim();
    const name = String(body?.name || "").trim();
    const relation = String(body?.relation || "").trim();
    const phone = String(body?.phone || "").trim();
    if (!contactId) return NextResponse.json({ error: "חסר מזהה איש קשר" }, { status: 400 });
    if (!name || !relation) {
      return NextResponse.json({ error: "נדרש שם מלא וקרבה לאיש הקשר" }, { status: 400 });
    }
    if (!isValidPhoneForPublish(phone)) {
      return NextResponse.json({ error: "מספר הטלפון אינו תקין (נדרשות 9–15 ספרות)" }, { status: 400 });
    }
    const resolved = await resolveVerificationForSave({
      supabase,
      youthId,
      body,
      purpose: "contact",
    });
    if ("error" in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }
    const nowIso = new Date().toISOString();
    await insertVerificationCallNote({
      supabase,
      youthId,
      userId: user.id,
      purpose: "contact",
      verified: resolved,
    });
    const { data, error } = await supabase
      .from("medical_contacts")
      .update({
        name,
        relation,
        phone,
        needs_review: false,
        verified_with_parent: true,
        verified_at: nowIso,
        verified_by: user.id,
        verification_basis: resolved.basis,
      })
      .eq("id", contactId)
      .eq("youth_id", youthId)
      .select(
        "id, name, relation, phone, needs_review, verified_with_parent, verified_at, verification_basis",
      )
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, contact: data });
  }

  if (action === "add_contact") {
    const name = String(body?.name || "").trim();
    const relation = String(body?.relation || "").trim();
    const phone = String(body?.phone || "").trim();
    const verifiedWithParent = Boolean(body?.verified_with_parent);
    if (!name || !relation) {
      return NextResponse.json({ error: "נדרש שם מלא וקרבה לאיש הקשר" }, { status: 400 });
    }
    if (!isValidPhoneForPublish(phone)) {
      return NextResponse.json({ error: "מספר הטלפון אינו תקין (נדרשות 9–15 ספרות)" }, { status: 400 });
    }
    let resolved: VerificationSaveOk | null = null;
    if (verifiedWithParent) {
      const result = await resolveVerificationForSave({
        supabase,
        youthId,
        body,
        purpose: "contact",
      });
      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      resolved = result;
    }
    const nowIso = new Date().toISOString();
    if (resolved) {
      await insertVerificationCallNote({
        supabase,
        youthId,
        userId: user.id,
        purpose: "contact",
        verified: resolved,
      });
    }
    const { data, error } = await supabase
      .from("medical_contacts")
      .insert({
        youth_id: youthId,
        name,
        relation,
        phone,
        needs_review: false,
        provenance: "parent_said",
        verified_with_parent: verifiedWithParent,
        verified_at: verifiedWithParent ? nowIso : null,
        verified_by: verifiedWithParent ? user.id : null,
        verification_basis: verifiedWithParent ? resolved?.basis || null : null,
      })
      .select(
        "id, name, relation, phone, needs_review, verified_with_parent, verified_at, verification_basis",
      )
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, contact: data });
  }

  if (action === "resolve_flag") {
    const flagId = String(body?.flag_id || "").trim();
    if (!flagId) return NextResponse.json({ error: "חסר מזהה חוסר" }, { status: 400 });
    const resolutionNote = String(body?.resolution_note || body?.note || "").trim();
    if (!resolutionNote) {
      return NextResponse.json(
        { error: "נדרש תיעוד הפתרון לפני סגירת החוסר" },
        { status: 400 },
      );
    }
    const nowIso = new Date().toISOString();
    const { data: callData } = await supabase
      .from("medical_call_notes")
      .insert({
        youth_id: youthId,
        occurred_at: nowIso,
        summary: `סגירת חוסר: ${resolutionNote}`,
        documented_by: user.id,
      })
      .select("id, summary, occurred_at")
      .single();

    const { data, error } = await supabase
      .from("medical_flags")
      .update({
        status: "resolved",
        resolved_at: nowIso,
        resolved_by: user.id,
        resolution_note: resolutionNote,
        resolution_call_id: callData?.id || null,
      })
      .eq("id", flagId)
      .eq("youth_id", youthId)
      .select("id, code, explanation, status, resolution_note")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, flag: data, call: callData || null });
  }

  return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
}
