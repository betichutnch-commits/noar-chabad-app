import type { MedicalCaseListItem, MedicalYouthFile } from "@/lib/medical/types";
import type { ExistingReportRef, ExistingYouthRef } from "@/lib/medical/import/preview";
import { MEDICAL_DEMO_CASES, MEDICAL_DEMO_FILES } from "@/lib/medical/demoData";

/**
 * In-memory demo import store (process memory only).
 * Never localStorage / never remote DB.
 */
export type ImportCommitStats = {
  rows_checked: number;
  reports_ingested: number;
  new_youth: number;
  reports_added_to_existing: number;
  duplicates_skipped: number;
  pending_review: number;
  unique_youth_files: number;
};

export type ImportYouthLink = {
  youth_id: string;
  href: string;
  display_name: string;
  kind: "new" | "existing";
  reports_in_batch: number;
};

type DemoBatch = {
  id: string;
  file_name: string;
  department: string;
  period_label: string;
  imported_at: string;
  stats: ImportCommitStats;
  youth_ids: string[];
  links: ImportYouthLink[];
  summary_he: string;
};

const g = globalThis as unknown as {
  __medicalDemoImport?: {
    files: Map<string, MedicalYouthFile>;
    cases: Map<string, MedicalCaseListItem>;
    reports: ExistingReportRef[];
    batches: Map<string, DemoBatch>;
  };
};

function store() {
  if (!g.__medicalDemoImport) {
    g.__medicalDemoImport = {
      files: new Map(),
      cases: new Map(),
      reports: [],
      batches: new Map(),
    };
  }
  return g.__medicalDemoImport;
}

export function listDemoYouthRefs(): ExistingYouthRef[] {
  const fromStatic = Object.values(MEDICAL_DEMO_FILES).map((f) => ({
    id: f.youth_id,
    identity_number: f.identity_number,
    first_name: f.first_name,
    last_name: f.last_name,
  }));
  const fromImport = Array.from(store().files.values()).map((f) => ({
    id: f.youth_id,
    identity_number: f.identity_number,
    first_name: f.first_name,
    last_name: f.last_name,
  }));
  const byId = new Map<string, ExistingYouthRef>();
  for (const row of [...fromStatic, ...fromImport]) byId.set(row.id, row);
  return Array.from(byId.values());
}

export async function listDemoReportRefs(): Promise<ExistingReportRef[]> {
  const { hashReportContent } = await import("@/lib/medical/dedupe");
  const fromStatic: ExistingReportRef[] = [];
  for (const file of Object.values(MEDICAL_DEMO_FILES)) {
    for (const report of file.reports) {
      const content_hash = await hashReportContent({
        raw_answers: report.raw_answers,
        source_label: report.source_label,
        parent_filled_at: report.parent_filled_at,
        identity_number: file.identity_number,
      });
      fromStatic.push({
        id: report.id,
        youth_id: file.youth_id,
        identity_number: file.identity_number,
        parent_filled_at: report.parent_filled_at,
        source_label: report.source_label,
        content_hash,
      });
    }
  }
  return [...fromStatic, ...store().reports];
}

export function getDemoImportedFile(youthId: string): MedicalYouthFile | null {
  return store().files.get(youthId) || null;
}

export function listDemoImportedCases(): MedicalCaseListItem[] {
  return Array.from(store().cases.values());
}

export function mergeDemoCases(staticCases: MedicalCaseListItem[]): MedicalCaseListItem[] {
  const map = new Map<string, MedicalCaseListItem>();
  for (const c of staticCases) map.set(c.youth_id, c);
  for (const c of listDemoImportedCases()) map.set(c.youth_id, c);
  return Array.from(map.values());
}

export function resolveDemoYouthFile(youthId: string): MedicalYouthFile | null {
  return getDemoImportedFile(youthId) || MEDICAL_DEMO_FILES[youthId] || null;
}

function mergeYouthFile(base: MedicalYouthFile, incoming: MedicalYouthFile): MedicalYouthFile {
  const newReports = incoming.reports.filter((r) => !base.reports.some((e) => e.id === r.id));
  const newFlags = incoming.flags.filter(
    (f) =>
      !base.flags.some(
        (e) => e.id === f.id || (e.code === f.code && e.explanation === f.explanation),
      ),
  );
  return {
    ...base,
    reports: [...base.reports, ...newReports],
    conditions: base.conditions.length ? base.conditions : incoming.conditions,
    contacts: base.contacts.length ? base.contacts : incoming.contacts,
    flags: [...base.flags, ...newFlags],
    freshness_status: newReports.length ? incoming.freshness_status : base.freshness_status,
    open_tasks: [...base.flags, ...newFlags].filter((f) => f.status === "open").length,
    has_approved_summary: base.has_approved_summary,
    approved_summary_note: base.approved_summary_note,
  };
}

function reportAlreadyStored(content_hash: string, source_label: string): boolean {
  return store().reports.some(
    (r) => r.content_hash === content_hash && String(r.source_label || "") === String(source_label || ""),
  );
}

export function commitDemoImport(params: {
  batchId: string;
  file_name: string;
  department: string;
  period_label: string;
  rows_checked: number;
  duplicates_skipped: number;
  rows: Array<{
    file: MedicalYouthFile;
    caseItem: MedicalCaseListItem;
    report: {
      id: string;
      youth_id: string;
      parent_filled_at: string | null;
      source_label: string;
      content_hash: string;
      identity_number?: string | null;
    };
    appendToExisting: boolean;
    pending_review?: boolean;
  }>;
}): DemoBatch {
  const s = store();
  const existedBeforeBatch = new Set<string>([
    ...Object.keys(MEDICAL_DEMO_FILES),
    ...Array.from(s.files.keys()),
  ]);
  const youthMeta = new Map<
    string,
    { display_name: string; kind: "new" | "existing"; reports_in_batch: number }
  >();
  let reportsAddedToExisting = 0;
  let pendingReview = 0;
  let reportsIngested = 0;
  let commitDuplicates = 0;

  for (const row of params.rows) {
    // Defense in depth: identical content+source must not be stored twice.
    if (reportAlreadyStored(row.report.content_hash, row.report.source_label)) {
      commitDuplicates += 1;
      continue;
    }

    const youthId = row.file.youth_id;
    const existedBefore = existedBeforeBatch.has(youthId);
    const current = s.files.get(youthId) || MEDICAL_DEMO_FILES[youthId] || null;
    const reportsBefore = current?.reports.length || 0;

    if (existedBefore || row.appendToExisting) {
      reportsAddedToExisting += 1;
    }

    if (row.pending_review) pendingReview += 1;
    reportsIngested += 1;

    if (current) {
      const merged = mergeYouthFile(current, row.file);
      if (existedBefore) {
        merged.first_name = current.first_name;
        merged.last_name = current.last_name;
        merged.identity_number = current.identity_number;
      }
      // If merge added nothing new (same report id), do not count as ingest.
      if (merged.reports.length === reportsBefore) {
        reportsIngested -= 1;
        if (existedBefore || row.appendToExisting) reportsAddedToExisting -= 1;
        if (row.pending_review) pendingReview -= 1;
        commitDuplicates += 1;
        continue;
      }
      s.files.set(youthId, merged);
      const baseCase =
        s.cases.get(youthId) ||
        MEDICAL_DEMO_CASES.find((c) => c.youth_id === youthId) ||
        row.caseItem;
      s.cases.set(youthId, {
        ...baseCase,
        first_name: merged.first_name,
        last_name: merged.last_name,
        last_report_at: row.caseItem.last_report_at,
        freshness_status: row.caseItem.freshness_status,
        open_tasks: merged.open_tasks,
        flags: merged.flags.filter((f) => f.status === "open").map((f) => f.explanation),
      });
    } else {
      s.files.set(youthId, row.file);
      s.cases.set(youthId, row.caseItem);
    }

    const saved = s.files.get(youthId)!;
    const prev = youthMeta.get(youthId);
    youthMeta.set(youthId, {
      display_name: `${saved.first_name} ${saved.last_name}`.trim(),
      kind: existedBefore ? "existing" : "new",
      reports_in_batch: (prev?.reports_in_batch || 0) + 1,
    });

    s.reports.push({
      id: row.report.id,
      youth_id: row.report.youth_id,
      identity_number: row.report.identity_number ?? row.file.identity_number,
      parent_filled_at: row.report.parent_filled_at,
      source_label: row.report.source_label,
      content_hash: row.report.content_hash,
    });
  }

  const newYouth = Array.from(youthMeta.values()).filter((m) => m.kind === "new").length;
  const uniqueYouth = youthMeta.size;
  const duplicatesSkipped = params.duplicates_skipped + commitDuplicates;
  const stats: ImportCommitStats = {
    rows_checked: params.rows_checked,
    reports_ingested: reportsIngested,
    new_youth: newYouth,
    reports_added_to_existing: reportsAddedToExisting,
    duplicates_skipped: duplicatesSkipped,
    pending_review: pendingReview,
    unique_youth_files: uniqueYouth,
  };

  const links: ImportYouthLink[] = Array.from(youthMeta.entries()).map(([youth_id, meta]) => ({
    youth_id,
    href: `/medical/youth/${youth_id}`,
    display_name: meta.display_name || "ללא שם",
    kind: meta.kind,
    reports_in_batch: meta.reports_in_batch,
  }));

  const summary_he =
    `נבדקו ${stats.rows_checked} שורות. ` +
    `נקלטו: ${stats.reports_ingested}. ` +
    `כפילויות (לא נקלטו): ${stats.duplicates_skipped}. ` +
    `ממתינים לבדיקה שנקלטו: ${stats.pending_review}. ` +
    `חניכים חדשים: ${stats.new_youth}. דיווחים לחניכים קיימים: ${stats.reports_added_to_existing}. ` +
    `תיקים ייחודיים שעודכנו בקליטה זו: ${stats.unique_youth_files}` +
    (stats.reports_ingested > 0 && stats.reports_ingested !== stats.unique_youth_files
      ? ` (כמה דיווחים שונים לאותו חניך).`
      : ".");

  const batch: DemoBatch = {
    id: params.batchId,
    file_name: params.file_name,
    department: params.department,
    period_label: params.period_label,
    imported_at: new Date().toISOString(),
    stats,
    youth_ids: links.map((l) => l.youth_id),
    links,
    summary_he,
  };
  s.batches.set(batch.id, batch);
  return batch;
}

export function getDemoBatch(id: string): DemoBatch | null {
  return store().batches.get(id) || null;
}

/** Test helper — clear in-memory demo import state. */
export function resetDemoImportStoreForTests() {
  g.__medicalDemoImport = {
    files: new Map(),
    cases: new Map(),
    reports: [],
    batches: new Map(),
  };
}
