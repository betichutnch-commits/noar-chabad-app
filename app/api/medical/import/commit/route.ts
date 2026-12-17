import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { canRunMedicalImport } from "@/lib/medical/import/auth";
import { commitDemoImport } from "@/lib/medical/import/demoStore";
import { commitImportToDatabase } from "@/lib/medical/import/dbCommit";
import {
  getMedicalPersistenceMode,
  isMedicalDatabasePersistenceEnabled,
} from "@/lib/medical/persistence";
import type { MedicalCaseListItem, MedicalYouthFile } from "@/lib/medical/types";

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
  const confirmed = body?.confirm === true;
  if (!confirmed) {
    return NextResponse.json({ error: "נדרש אישור קליטה מפורש (confirm: true)" }, { status: 400 });
  }

  const persistence = getMedicalPersistenceMode();
  const useDatabase = isMedicalDatabasePersistenceEnabled();

  if (!useDatabase && !isMedicalDemoMode()) {
    return NextResponse.json(
      {
        error: "כתיבה למסד כבויה — הפעילו MEDICAL_PERSISTENCE=database מול מסד מבודד, או מצב דמה",
        persistence,
      },
      { status: 503 },
    );
  }

  const department = String(body?.department || "").trim();
  const period_label = String(body?.period_label || "").trim();
  const file_name = String(body?.file_name || "import.xlsx");
  const items = Array.isArray(body?.items) ? body.items : [];
  const previewCounts = body?.preview_counts || {};
  const rowsChecked = Number(previewCounts.total || body?.rows_checked || items.length) || items.length;
  const duplicatesSkipped = Number(previewCounts.duplicate || body?.duplicates_skipped || 0) || 0;

  if (!department) {
    return NextResponse.json({ error: "חסרה מחלקה" }, { status: 400 });
  }

  type CommitItem = {
    status?: string;
    dedupe?: { action?: string };
    file?: MedicalYouthFile;
    caseItem?: MedicalCaseListItem;
    report?: {
      id: string;
      youth_id: string;
      parent_filled_at: string | null;
      source_label: string;
      content_hash: string;
      identity_number?: string | null;
    };
    identity_match?: { status?: string; youth_id?: string; reason?: string };
  };

  const rows = (items as CommitItem[])
    .filter((item) => {
      if (!item?.file || !item?.caseItem || !item?.report) return false;
      if (item.dedupe?.action === "skip_duplicate") return false;
      return true;
    })
    .map((item) => ({
      file: item.file!,
      caseItem: item.caseItem!,
      report: item.report!,
      identity_match: {
        status: item.identity_match?.status || "new",
        youth_id: item.identity_match?.youth_id,
        reason: item.identity_match?.reason,
      },
      appendToExisting:
        item.identity_match?.status === "match" || item.identity_match?.status === "needs_review",
      pending_review:
        item.status === "identity_review" || item.identity_match?.status === "needs_review",
    }));

  if (useDatabase) {
    try {
      const result = await commitImportToDatabase({
        supabase,
        actorId: user.id,
        file_name,
        department,
        period_label,
        rows_checked: rowsChecked,
        duplicates_skipped: duplicatesSkipped,
        rows: rows.map((r) => ({
          file: r.file,
          report: r.report,
          identity_match: r.identity_match,
          appendToExisting: r.appendToExisting,
          pending_review: r.pending_review,
        })),
      });
      return NextResponse.json({
        ok: true,
        demo: false,
        persistence: "database",
        batch: { id: result.batch_id, stats: result.stats, links: result.links, summary_he: result.summary_he },
        stats: result.stats,
        summary_he: result.summary_he,
        links: result.links,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "קליטה למסד נכשלה";
      return NextResponse.json({ error: message, persistence: "database" }, { status: 400 });
    }
  }

  const batch = commitDemoImport({
    batchId: `demo-batch-${Date.now()}`,
    file_name,
    department,
    period_label,
    rows_checked: rowsChecked,
    duplicates_skipped: duplicatesSkipped,
    rows,
  });

  return NextResponse.json({
    ok: true,
    demo: true,
    persistence: "demo_memory",
    warning: "נתונים זמניים בזיכרון השרת בלבד — לא נשמרו במסד ולא ב־localStorage. מתאפסים עם אתחול השרת.",
    batch,
    stats: batch.stats,
    summary_he: batch.summary_he,
    links: batch.links,
  });
}
