import { applyMapping, type ColumnMapping } from "@/lib/medical/import/mapping";
import {
  asPlainText,
  buildConditionsFromMapped,
  buildContactsFromMapped,
  freshnessFromImport,
  interpretConsentShareStatus,
  isCallRequested,
  missingInfoFlags,
  parseParentFilledAt,
} from "@/lib/medical/import/normalizeAnswers";
import type { MedicalDemoTask } from "@/lib/medical/types";
import { decideReportDedupe, hashReportContent } from "@/lib/medical/dedupe";
import { resolveYouthIdentityMatch } from "@/lib/medical/identity";
import { normalizeBranchKey } from "@/lib/medical/normalize";
import type {
  MedicalCaseListItem,
  MedicalFlag,
  MedicalParentReport,
  MedicalYouthFile,
} from "@/lib/medical/types";

export type ExistingYouthRef = {
  id: string;
  identity_number: string | null;
  first_name: string;
  last_name: string;
};

export type ExistingReportRef = {
  id: string;
  youth_id: string;
  identity_number?: string | null;
  parent_filled_at?: string | null;
  source_label?: string | null;
  content_hash: string;
};

export type ImportPreviewRow = {
  rowIndex: number;
  status: "ok" | "missing_info" | "identity_review" | "duplicate" | "invalid";
  issues: string[];
  first_name: string;
  last_name: string;
  identity_number: string;
  parent_filled_at: string | null;
  date_parse_note: string;
  is_historical: boolean;
  freshness_status: MedicalYouthFile["freshness_status"];
  content_hash: string;
  raw_answers: Record<string, string>;
  mapped_summary: string;
  identity_match: ReturnType<typeof resolveYouthIdentityMatch>;
  dedupe: ReturnType<typeof decideReportDedupe>;
  prepared_file?: MedicalYouthFile;
  prepared_case?: MedicalCaseListItem;
  prepared_report?: MedicalParentReport & { youth_id: string };
};

export type ImportPreviewResult = {
  rows: ImportPreviewRow[];
  counts: {
    total: number;
    ok: number;
    missing_info: number;
    identity_review: number;
    duplicate: number;
    invalid: number;
  };
};

export async function buildImportPreview(params: {
  rows: Array<Record<string, string>>;
  mapping: ColumnMapping;
  department: string;
  period_label: string;
  source_label?: string;
  existingYouth: ExistingYouthRef[];
  existingReports: ExistingReportRef[];
}): Promise<ImportPreviewResult> {
  const source_label = params.source_label || "import";
  const out: ImportPreviewRow[] = [];
  const batchHashes = new Set<string>();
  const batchYouth: ExistingYouthRef[] = [...params.existingYouth];
  const batchReports: ExistingReportRef[] = [...params.existingReports];

  for (let i = 0; i < params.rows.length; i++) {
    const { mapped, raw_answers } = applyMapping(params.rows[i], params.mapping);
    const first_name = asPlainText(mapped.first_name);
    const last_name = asPlainText(mapped.last_name);
    const identity_number = asPlainText(mapped.identity_number);
    const filled = parseParentFilledAt(mapped.parent_filled_at);
    const issues = missingInfoFlags(mapped);
    const content_hash = await hashReportContent({
      raw_answers,
      source_label,
      parent_filled_at: filled.iso,
      identity_number,
    });

    const identity_match = resolveYouthIdentityMatch(
      { identity_number, first_name, last_name },
      batchYouth,
    );

    // Stable youth id without ת.ז. — content-based (no row index) so re-import resolves the same file.
    const provisionalYouthId =
      identity_match.status === "match" || identity_match.status === "needs_review"
        ? identity_match.youth_id
        : `import-youth-${content_hash.slice(0, 16)}`;

    // Include reports by youth, by ת.ז., OR by exact content hash (covers missing-identity rows).
    const reportsForDedupe = batchReports.filter((r) => {
      if (r.content_hash === content_hash) return true;
      if (r.youth_id === provisionalYouthId) return true;
      if (identity_match.status === "match" || identity_match.status === "needs_review") {
        return r.youth_id === identity_match.youth_id;
      }
      const id = asPlainText(r.identity_number);
      return Boolean(identity_number && id && id === identity_number);
    });

    let dedupe = decideReportDedupe(
      {
        identity_number,
        parent_filled_at: filled.iso,
        source_label,
        content_hash,
      },
      reportsForDedupe,
    );

    if (batchHashes.has(`${source_label}:${content_hash}`)) {
      dedupe = { action: "skip_duplicate", existing_id: "batch-earlier-row" };
    }

    let status: ImportPreviewRow["status"] = "ok";
    if (!first_name && !last_name && !identity_number) {
      status = "invalid";
      issues.push("שורה ריקה מזהות");
    } else if (dedupe.action === "skip_duplicate") {
      status = "duplicate";
      issues.push("דיווח זהה כבר קיים — לא תיווצר כפילות");
    } else if (identity_match.status === "needs_review") {
      status = "identity_review";
      issues.push(identity_match.reason);
    } else if (identity_match.status === "no_identity") {
      status = "missing_info";
      issues.push("אין ת.ז. תקינה — ייובא לבדיקה ידנית");
    } else if (issues.length > 0) {
      status = "missing_info";
    }

    if (filled.isHistorical) {
      issues.push("דיווח היסטורי — לא יסומן כעדכני/מאומת עקב הייבוא");
    }
    if (dedupe.action === "insert_and_flag_conflict") {
      issues.push("אותה ת.ז. וחותמת זמן עם תוכן שונה — יישמר ויסומן לבדיקה");
    }

    const freshness = freshnessFromImport(filled.isHistorical);
    const conditions = buildConditionsFromMapped(mapped);
    const contacts = buildContactsFromMapped(mapped);
    const branch_raw = asPlainText(mapped.branch_raw) || null;
    const grade = asPlainText(mapped.grade) || null;
    const consent_raw = asPlainText(mapped.consent_raw) || null;
    const share_status = interpretConsentShareStatus(consent_raw);

    const flags: MedicalFlag[] = [];
    if (status === "identity_review") {
      flags.push({
        id: `flag-id-${content_hash.slice(0, 12)}`,
        code: "identity_conflict",
        explanation: identity_match.status === "needs_review" ? identity_match.reason : "בדיקת זהות",
        status: "open",
      });
    }
    if (filled.isHistorical) {
      flags.push({
        id: `flag-stale-${content_hash.slice(0, 12)}`,
        code: "stale_report",
        explanation: "הדיווח ישן ועדכניותו טרם אומתה — הייבוא לא מסמן כמאומת כעת",
        status: "open",
      });
    }
    for (const miss of issues.filter((x) => x.startsWith("חסר"))) {
      flags.push({
        id: `flag-miss-${content_hash.slice(0, 10)}-${flags.length}`,
        code: "missing_info",
        explanation: miss,
        status: "open",
      });
    }

    const tasks: MedicalDemoTask[] = [];
    if (isCallRequested(mapped)) {
      // Deterministic ids from content_hash — re-import of same report skips entirely (no duplicate task).
      flags.push({
        id: `flag-call-${content_hash.slice(0, 16)}`,
        code: "call_requested",
        explanation: "ההורה ביקש שיחה עם מדריכה/מרכזת — משימת מעקב נוצרה מהייבוא",
        status: "open",
      });
      tasks.push({
        id: `task-call-${content_hash.slice(0, 16)}`,
        title: "שיחה עם הורה לפי בקשה בשאלון",
        status: "open",
        created_at: new Date().toISOString(),
      });
    }

    if (contacts.some((c) => c.needs_review)) {
      issues.push("אנשי קשר מחולצים מטקסט חופשי — טיוטה לבדיקה (ללא המצאת שם/קרבה)");
      if (status === "ok") status = "missing_info";
    }

    const youth_id = provisionalYouthId;

    // Deterministic report id from content (stable across re-imports; not random / not row-index).
    const report: MedicalParentReport & { youth_id: string } = {
      id: `import-rep-${content_hash.slice(0, 24)}`,
      youth_id,
      parent_filled_at: filled.iso,
      filler_name: asPlainText(mapped.filler_name) || null,
      filler_phone: asPlainText(mapped.filler_phone) || null,
      consent_raw,
      raw_answers,
      source_label,
      identity_time_content_conflict: dedupe.action === "insert_and_flag_conflict",
    };

    const openCount = flags.filter((f) => f.status === "open").length + tasks.length;
    const file: MedicalYouthFile = {
      youth_id,
      first_name: first_name || "לא נמסר",
      last_name: last_name || "לא נמסר",
      identity_number: identity_number || null,
      gender: null,
      affiliations: [
        {
          id: `aff-${youth_id}`,
          department: params.department,
          branch_raw: branch_raw || "לא נמסר",
          branch_key: normalizeBranchKey(branch_raw),
          grade,
          period_label: params.period_label || null,
          is_active: true,
        },
      ],
      reports: [report],
      conditions,
      contacts,
      flags,
      treatment_status: status === "ok" ? "new" : "waiting_completion",
      freshness_status: freshness,
      share_status,
      open_tasks: openCount,
      has_approved_summary: false,
      approved_summary_note: null,
      tasks,
      call_notes: [],
      documents: [],
    };

    const caseItem: MedicalCaseListItem = {
      youth_id,
      first_name: file.first_name,
      last_name: file.last_name,
      identity_number: file.identity_number,
      department: params.department,
      branch_raw: branch_raw,
      grade,
      conditions_summary:
        conditions.map((c) => c.description_raw).join(" · ") || "אין מצב פעיל מדווח",
      last_report_at: filled.iso,
      treatment_status: file.treatment_status,
      freshness_status: freshness,
      assignee_label: null,
      open_tasks: file.open_tasks,
      flags: flags.map((f) => f.explanation),
    };

    out.push({
      rowIndex: i + 1,
      status,
      issues,
      first_name: file.first_name,
      last_name: file.last_name,
      identity_number,
      parent_filled_at: filled.iso,
      date_parse_note: filled.displayNote,
      is_historical: filled.isHistorical,
      freshness_status: freshness,
      content_hash,
      raw_answers,
      mapped_summary: caseItem.conditions_summary,
      identity_match,
      dedupe,
      prepared_file: status === "duplicate" || status === "invalid" ? undefined : file,
      prepared_case: status === "duplicate" || status === "invalid" ? undefined : caseItem,
      prepared_report: status === "duplicate" || status === "invalid" ? undefined : report,
    });

    if (status !== "duplicate" && status !== "invalid") {
      batchHashes.add(`${source_label}:${content_hash}`);
      batchReports.push({
        id: report.id,
        youth_id,
        identity_number,
        parent_filled_at: filled.iso,
        source_label,
        content_hash,
      });
      if (!batchYouth.some((y) => y.id === youth_id)) {
        batchYouth.push({
          id: youth_id,
          identity_number: identity_number || null,
          first_name: file.first_name,
          last_name: file.last_name,
        });
      }
    }
  }

  const counts = {
    total: out.length,
    ok: out.filter((r) => r.status === "ok").length,
    missing_info: out.filter((r) => r.status === "missing_info").length,
    identity_review: out.filter((r) => r.status === "identity_review").length,
    duplicate: out.filter((r) => r.status === "duplicate").length,
    invalid: out.filter((r) => r.status === "invalid").length,
  };

  return { rows: out, counts };
}
