import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeBranchKey } from "@/lib/medical/normalize";
import { normalizeIdentityNumber } from "@/lib/medical/normalize";
import type { MedicalYouthFile } from "@/lib/medical/types";
import type { ImportCommitStats, ImportYouthLink } from "@/lib/medical/import/demoStore";

export type DbCommitRow = {
  file: MedicalYouthFile;
  report: {
    content_hash: string;
    source_label: string;
    parent_filled_at: string | null;
    identity_number?: string | null;
  };
  identity_match: { status: string; youth_id?: string; reason?: string };
  pending_review?: boolean;
  appendToExisting?: boolean;
};

export type DbCommitResult = {
  batch_id: string;
  stats: ImportCommitStats;
  links: ImportYouthLink[];
  summary_he: string;
};

function isUniqueViolation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "23505" || String(err.message || "").toLowerCase().includes("duplicate");
}

async function findYouthByIdentity(
  supabase: SupabaseClient,
  identity: string | null,
): Promise<{ id: string; first_name: string; last_name: string } | null> {
  if (!identity) return null;
  const { data } = await supabase
    .from("youth_participants")
    .select("id, first_name, last_name, identity_number")
    .eq("identity_number", identity)
    .maybeSingle();
  return data || null;
}

async function findReportByContent(
  supabase: SupabaseClient,
  content_hash: string,
  source_label: string,
): Promise<{ id: string; youth_id: string } | null> {
  const { data } = await supabase
    .from("medical_parent_reports")
    .select("id, youth_id")
    .eq("content_hash", content_hash)
    .eq("source_label", source_label)
    .maybeSingle();
  return data || null;
}

/**
 * Persist import rows to medical_* tables using the same preview decisions.
 * Relies on unique content_source_key + RPC medical_insert_parent_report for concurrency.
 */
export async function commitImportToDatabase(params: {
  supabase: SupabaseClient;
  actorId: string;
  file_name: string;
  department: string;
  period_label: string;
  rows_checked: number;
  duplicates_skipped: number;
  rows: DbCommitRow[];
}): Promise<DbCommitResult> {
  const { data: batch, error: batchErr } = await params.supabase
    .from("medical_import_batches")
    .insert({
      file_name: params.file_name,
      department: params.department,
      period_label: params.period_label || null,
      imported_by: params.actorId,
      stats: {},
    })
    .select("id")
    .single();

  if (batchErr || !batch) {
    throw new Error(batchErr?.message || "יצירת אצוות ייבוא נכשלה");
  }

  let reportsIngested = 0;
  let newYouth = 0;
  let addedToExisting = 0;
  let pendingReview = 0;
  let commitDuplicates = params.duplicates_skipped;
  const youthMeta = new Map<string, ImportYouthLink>();

  for (const row of params.rows) {
    const source = row.report.source_label || "import";
    const identity = normalizeIdentityNumber(row.report.identity_number || row.file.identity_number);

    // Exact content already in DB → skip (not proof of youth identity for matching new people).
    const existingReport = await findReportByContent(params.supabase, row.report.content_hash, source);
    if (existingReport) {
      commitDuplicates += 1;
      continue;
    }

    let youthId: string | null = null;
    let existed = false;
    let displayName = `${row.file.first_name} ${row.file.last_name}`.trim();

    if (identity) {
      const byId = await findYouthByIdentity(params.supabase, identity);
      if (byId) {
        youthId = byId.id;
        existed = true;
        displayName = `${byId.first_name} ${byId.last_name}`.trim();
        if (row.identity_match.status === "needs_review" || row.pending_review) {
          await params.supabase
            .from("youth_participants")
            .update({
              identity_match_status: "needs_review",
              identity_review_notes: row.identity_match.reason || "סתירת זהות בייבוא",
            })
            .eq("id", youthId);
          pendingReview += 1;
        }
      }
    }

    // No ת.ז.: create review youth — identical content already skipped above; content ≠ identity.
    if (!youthId) {
      const insertYouth = await params.supabase
        .from("youth_participants")
        .insert({
          identity_number: identity,
          first_name: row.file.first_name || "",
          last_name: row.file.last_name || "",
          identity_match_status: identity ? "ok" : "needs_review",
          identity_review_notes: identity ? null : "אין תעודת זהות — לבדיקה ידנית",
        })
        .select("id, first_name, last_name")
        .single();

      if (insertYouth.error) {
        if (identity && isUniqueViolation(insertYouth.error)) {
          const again = await findYouthByIdentity(params.supabase, identity);
          if (!again) throw new Error(insertYouth.error.message);
          youthId = again.id;
          existed = true;
          displayName = `${again.first_name} ${again.last_name}`.trim();
          addedToExisting += 1;
        } else {
          throw new Error(insertYouth.error.message);
        }
      } else {
        youthId = insertYouth.data!.id;
        newYouth += 1;
        if (!identity) pendingReview += 1;
      }
    } else {
      addedToExisting += 1;
    }

    const aff = row.file.affiliations.find((a) => a.is_active) || row.file.affiliations[0];
    if (aff) {
      await params.supabase
        .from("youth_affiliations")
        .update({ is_active: false })
        .eq("youth_id", youthId)
        .eq("is_active", true);
      await params.supabase.from("youth_affiliations").insert({
        youth_id: youthId,
        department: params.department || aff.department,
        branch_raw: aff.branch_raw || "",
        branch_key: aff.branch_key || normalizeBranchKey(aff.branch_raw),
        grade: aff.grade,
        period_label: params.period_label || aff.period_label,
        is_active: true,
      });
    }

    const { data: reportRpc, error: reportErr } = await params.supabase.rpc(
      "medical_insert_parent_report",
      {
        p_youth_id: youthId,
        p_batch_id: batch.id,
        p_parent_filled_at: row.report.parent_filled_at,
        p_filler_name: row.file.reports[0]?.filler_name ?? null,
        p_filler_phone: row.file.reports[0]?.filler_phone ?? null,
        p_consent_raw: row.file.reports[0]?.consent_raw ?? null,
        p_consent_share_status: row.file.share_status || "unclear",
        p_raw_answers: row.file.reports[0]?.raw_answers ?? {},
        p_normalized: {},
        p_source_label: source,
        p_content_hash: row.report.content_hash,
        p_identity_time_content_conflict: Boolean(
          row.file.reports[0]?.identity_time_content_conflict,
        ),
      },
    );

    if (reportErr) {
      throw new Error(reportErr.message);
    }

    const rpcRow = Array.isArray(reportRpc) ? reportRpc[0] : reportRpc;
    const inserted = Boolean(rpcRow?.inserted);
    if (!inserted) {
      commitDuplicates += 1;
      if (!existed && newYouth > 0) {
        // We may have created an empty youth just before conflict — leave for review cleanup later.
      }
      continue;
    }

    reportsIngested += 1;

    for (const condition of row.file.conditions) {
      await params.supabase.from("medical_conditions").insert({
        youth_id: youthId,
        source_report_id: rpcRow.report_id,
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
        exposure_modes: condition.exposure_modes ?? null,
        past_events_background: condition.past_events_background ?? null,
        prevention_and_equipment: condition.prevention_and_equipment ?? null,
        symptom_instructions: condition.symptom_instructions ?? null,
        symptom_instructions_origin: condition.symptom_instructions_origin ?? null,
        completion_basis: condition.completion_basis ?? null,
      });
    }

    for (const contact of row.file.contacts) {
      await params.supabase.from("medical_contacts").insert({
        youth_id: youthId,
        source_report_id: rpcRow.report_id,
        name: contact.name,
        relation: contact.relation,
        phone: contact.phone,
        needs_review: contact.needs_review,
      });
    }

    for (const flag of row.file.flags) {
      const { error: flagErr } = await params.supabase.from("medical_flags").insert({
        youth_id: youthId,
        code: flag.code,
        explanation: flag.explanation,
        source_ref: rpcRow.report_id,
        status: flag.status,
      });
      if (flagErr && !isUniqueViolation(flagErr)) {
        throw new Error(flagErr.message);
      }
    }

    await params.supabase.from("medical_case_state").upsert({
      youth_id: youthId,
      treatment_status: row.file.treatment_status,
      freshness_status: row.file.freshness_status,
      share_status: row.file.share_status,
      updated_at: new Date().toISOString(),
    });

    for (const task of row.file.tasks || []) {
      await params.supabase.from("medical_tasks").insert({
        youth_id: youthId,
        title: task.title,
        status: task.status === "done" ? "done" : "open",
        created_by: params.actorId,
        completed_at: task.status === "done" ? new Date().toISOString() : null,
      });
    }

    const prev = youthMeta.get(youthId!);
    youthMeta.set(youthId!, {
      youth_id: youthId!,
      href: `/medical/youth/${youthId}`,
      display_name: displayName || "ללא שם",
      kind: existed ? "existing" : "new",
      reports_in_batch: (prev?.reports_in_batch || 0) + 1,
    });
  }

  const stats: ImportCommitStats = {
    rows_checked: params.rows_checked,
    reports_ingested: reportsIngested,
    new_youth: newYouth,
    reports_added_to_existing: addedToExisting,
    duplicates_skipped: commitDuplicates,
    pending_review: pendingReview,
    unique_youth_files: youthMeta.size,
  };

  const links = Array.from(youthMeta.values());
  const summary_he =
    `נבדקו ${stats.rows_checked} שורות. נקלטו: ${stats.reports_ingested}. ` +
    `כפילויות: ${stats.duplicates_skipped}. ממתינים לבדיקה: ${stats.pending_review}. ` +
    `חניכים חדשים: ${stats.new_youth}. דיווחים לחניכים קיימים: ${stats.reports_added_to_existing}. ` +
    `תיקים ייחודיים: ${stats.unique_youth_files}.`;

  await params.supabase
    .from("medical_import_batches")
    .update({ stats })
    .eq("id", batch.id);

  return { batch_id: batch.id, stats, links, summary_he };
}
