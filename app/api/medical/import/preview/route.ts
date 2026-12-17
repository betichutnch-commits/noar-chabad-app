import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { canRunMedicalImport } from "@/lib/medical/import/auth";
import { buildImportPreview } from "@/lib/medical/import/preview";
import { listDemoReportRefs, listDemoYouthRefs } from "@/lib/medical/import/demoStore";
import { listDbReportRefs, listDbYouthRefs } from "@/lib/medical/db/existingRefs";
import {
  getMedicalPersistenceMode,
  isMedicalDatabasePersistenceEnabled,
} from "@/lib/medical/persistence";
import type { ColumnMapping } from "@/lib/medical/import/mapping";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const grants = await loadMedicalGrantsForUser(user);
  if (!canRunMedicalImport(grants)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const rows = body?.rows;
  const mapping = body?.mapping as ColumnMapping | undefined;
  const department = String(body?.department || "").trim();
  const period_label = String(body?.period_label || "").trim();
  const source_label = String(body?.source_label || "import").trim() || "import";

  if (!Array.isArray(rows) || !mapping || !department) {
    return NextResponse.json({ error: "חסרים נתונים לתצוגה מקדימה" }, { status: 400 });
  }

  const persistence = getMedicalPersistenceMode();
  const useDatabase = isMedicalDatabasePersistenceEnabled();

  const existingYouth = useDatabase
    ? await listDbYouthRefs(supabase)
    : isMedicalDemoMode()
      ? listDemoYouthRefs()
      : [];
  const existingReports = useDatabase
    ? await listDbReportRefs(supabase)
    : isMedicalDemoMode()
      ? await listDemoReportRefs()
      : [];

  const preview = await buildImportPreview({
    rows,
    mapping,
    department,
    period_label,
    source_label,
    existingYouth,
    existingReports,
  });

  const compactRows = preview.rows.map((r) => ({
    rowIndex: r.rowIndex,
    status: r.status,
    issues: r.issues,
    first_name: r.first_name,
    last_name: r.last_name,
    identity_number: r.identity_number,
    parent_filled_at: r.parent_filled_at,
    date_parse_note: r.date_parse_note,
    is_historical: r.is_historical,
    freshness_status: r.freshness_status,
    mapped_summary: r.mapped_summary,
    content_hash: r.content_hash,
    dedupe_action: r.dedupe.action,
    identity_status: r.identity_match.status,
  }));

  const includeCommitPayload = useDatabase || isMedicalDemoMode();

  return NextResponse.json({
    counts: preview.counts,
    rows: compactRows,
    demoMode: isMedicalDemoMode(),
    persistence,
    commitPayload: includeCommitPayload
      ? preview.rows
          .filter((r) => r.prepared_file && r.prepared_case && r.prepared_report)
          .map((r) => ({
            status: r.status,
            content_hash: r.content_hash,
            identity_match: r.identity_match,
            dedupe: r.dedupe,
            file: r.prepared_file,
            caseItem: r.prepared_case,
            report: {
              id: r.prepared_report!.id,
              youth_id: r.prepared_report!.youth_id,
              parent_filled_at: r.prepared_report!.parent_filled_at,
              source_label: r.prepared_report!.source_label,
              content_hash: r.content_hash,
              identity_number: r.identity_number,
            },
          }))
      : [],
  });
}
