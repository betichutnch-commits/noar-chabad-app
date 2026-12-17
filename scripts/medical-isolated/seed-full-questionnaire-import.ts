/**
 * Seeds NEW synthetic youth from the full original questionnaire demo workbook.
 * Direct admin inserts (does NOT rewrite existing parent reports).
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/medical-isolated/seed-full-questionnaire-import.ts
 */
import { createClient } from "@supabase/supabase-js";
import { autoMapColumns } from "@/lib/medical/import/mapping";
import { parseWorkbookBuffer } from "@/lib/medical/import/parseWorkbook";
import { buildImportPreview } from "@/lib/medical/import/preview";
import { buildSyntheticMedicalImportWorkbook } from "@/lib/medical/import/syntheticDemoFile";
import { normalizeBranchKey } from "@/lib/medical/normalize";

const SOURCE = "synthetic_full_questionnaire";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  const admin = createClient(url, key, { auth: { persistSession: false } });

  const buffer = buildSyntheticMedicalImportWorkbook();
  const parsed = parseWorkbookBuffer(buffer, "medical-import-full-questionnaire.xlsx");
  const sheet = parsed.sheets[0];
  if (!sheet) throw new Error("No sheet in synthetic workbook");
  const mapping = autoMapColumns(sheet.columns);

  const { data: existingReports } = await admin
    .from("medical_parent_reports")
    .select("id, youth_id, content_hash, source_label, parent_filled_at");

  const preview = await buildImportPreview({
    rows: sheet.rows,
    mapping,
    department: "בת מלך",
    period_label: "תשפ״ו-סינתטי-מלא",
    source_label: SOURCE,
    existingYouth: [],
    existingReports: (existingReports || []).map((r) => ({
      id: r.id,
      youth_id: r.youth_id,
      content_hash: r.content_hash,
      source_label: r.source_label,
      parent_filled_at: r.parent_filled_at,
    })),
  });

  const { data: batch, error: batchErr } = await admin
    .from("medical_import_batches")
    .insert({
      file_name: "medical-import-full-questionnaire.xlsx",
      department: "בת מלך",
      period_label: "תשפ״ו-סינתטי-מלא",
      imported_by: null,
      stats: preview.counts,
    })
    .select("id")
    .single();
  if (batchErr || !batch) throw new Error(batchErr?.message || "batch insert failed");

  const links: Array<{ youth_id: string; href: string; display_name: string; status: string }> = [];
  let ingested = 0;
  let skipped = 0;

  for (const row of preview.rows) {
    if (!row.prepared_file || !row.prepared_report || row.status === "duplicate" || row.status === "invalid") {
      skipped += 1;
      continue;
    }

    // Skip if this exact content+source already exists (never rewrite).
    const { data: dup } = await admin
      .from("medical_parent_reports")
      .select("id")
      .eq("content_hash", row.content_hash)
      .eq("source_label", SOURCE)
      .maybeSingle();
    if (dup) {
      skipped += 1;
      continue;
    }

    const file = row.prepared_file;
    const identity = file.identity_number || null;

    let youthId: string | null = null;
    if (identity) {
      const { data: existing } = await admin
        .from("youth_participants")
        .select("id, first_name, last_name")
        .eq("identity_number", identity)
        .maybeSingle();
      if (existing) youthId = existing.id;
    }

    if (!youthId) {
      const { data: created, error } = await admin
        .from("youth_participants")
        .insert({
          identity_number: identity,
          first_name: file.first_name,
          last_name: file.last_name,
          identity_match_status:
            row.status === "identity_review" || !identity ? "needs_review" : "ok",
          identity_review_notes:
            row.status === "identity_review"
              ? row.issues.join("; ")
              : !identity
                ? "אין תעודת זהות — לבדיקה ידנית"
                : null,
        })
        .select("id")
        .single();
      if (error || !created) throw new Error(error?.message || "youth insert failed");
      youthId = created.id;
    }

    const aff = file.affiliations[0];
    if (aff) {
      await admin.from("youth_affiliations").update({ is_active: false }).eq("youth_id", youthId).eq("is_active", true);
      await admin.from("youth_affiliations").insert({
        youth_id: youthId,
        department: "בת מלך",
        branch_raw: aff.branch_raw || "",
        branch_key: aff.branch_key || normalizeBranchKey(aff.branch_raw),
        grade: aff.grade,
        period_label: "תשפ״ו-סינתטי-מלא",
        is_active: true,
      });
    }

    const { data: report, error: reportErr } = await admin
      .from("medical_parent_reports")
      .insert({
        youth_id: youthId,
        batch_id: batch.id,
        parent_filled_at: file.reports[0]?.parent_filled_at ?? null,
        filler_name: file.reports[0]?.filler_name ?? null,
        filler_phone: file.reports[0]?.filler_phone ?? null,
        consent_raw: file.reports[0]?.consent_raw ?? null,
        consent_share_status: file.share_status,
        raw_answers: file.reports[0]?.raw_answers ?? {},
        normalized: {},
        source_label: SOURCE,
        content_hash: row.content_hash,
        identity_time_content_conflict: Boolean(file.reports[0]?.identity_time_content_conflict),
      })
      .select("id")
      .single();
    if (reportErr || !report) throw new Error(reportErr?.message || "report insert failed");

    for (const condition of file.conditions) {
      const { error } = await admin.from("medical_conditions").insert({
        youth_id: youthId,
        source_report_id: report.id,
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
      if (error) throw new Error(error.message);
    }

    for (const contact of file.contacts) {
      const { error } = await admin.from("medical_contacts").insert({
        youth_id: youthId,
        source_report_id: report.id,
        name: contact.name,
        relation: contact.relation,
        phone: contact.phone,
        needs_review: contact.needs_review,
      });
      if (error) throw new Error(error.message);
    }

    for (const flag of file.flags) {
      await admin.from("medical_flags").insert({
        youth_id: youthId,
        code: flag.code,
        explanation: flag.explanation,
        source_ref: report.id,
        status: flag.status,
      });
    }

    for (const task of file.tasks || []) {
      await admin.from("medical_tasks").insert({
        youth_id: youthId,
        title: task.title,
        status: task.status === "done" ? "done" : "open",
      });
    }

    await admin.from("medical_case_state").upsert({
      youth_id: youthId,
      treatment_status: file.treatment_status,
      freshness_status: file.freshness_status,
      share_status: file.share_status,
      updated_at: new Date().toISOString(),
    });

    ingested += 1;
    links.push({
      youth_id: youthId!,
      href: `/medical/youth/${youthId}`,
      display_name: `${file.first_name} ${file.last_name}`.trim(),
      status: row.status,
    });
  }

  const preferred =
    links.find((l) => l.display_name.includes("שמש")) ||
    links.find((l) => l.display_name.includes("אלון")) ||
    links[0];

  console.log(
    JSON.stringify(
      {
        preview_counts: preview.counts,
        ingested,
        skipped,
        columns_in_demo: sheet.columns.length,
        preferred_href: preferred ? `http://localhost:3000${preferred.href}` : null,
        preferred_name: preferred?.display_name || null,
        links,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
