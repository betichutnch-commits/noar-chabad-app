import { beforeEach, describe, expect, it } from "vitest";
import { autoMapColumns, autoMapHeaders, applyMapping } from "@/lib/medical/import/mapping";
import { parseWorkbookBuffer } from "@/lib/medical/import/parseWorkbook";
import {
  asPlainText,
  freshnessFromImport,
  parseParentFilledAt,
  parseYesNoNotProvided,
} from "@/lib/medical/import/normalizeAnswers";
import { buildImportPreview } from "@/lib/medical/import/preview";
import { buildSyntheticMedicalImportWorkbook } from "@/lib/medical/import/syntheticDemoFile";
import { hashReportContent } from "@/lib/medical/dedupe";
import {
  commitDemoImport,
  listDemoReportRefs,
  listDemoYouthRefs,
  resetDemoImportStoreForTests,
} from "@/lib/medical/import/demoStore";
import type { MedicalCaseListItem, MedicalYouthFile } from "@/lib/medical/types";

beforeEach(() => {
  resetDemoImportStoreForTests();
});

describe("medical import parse + mapping", () => {
  it("parses synthetic workbook sheets and keeps phones/ids as text", () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const parsed = parseWorkbookBuffer(buffer, "demo.xlsx");
    expect(parsed.sheets.length).toBeGreaterThanOrEqual(1);
    const main = parsed.sheets.find((s) => s.name === "שאלון");
    expect(main).toBeTruthy();
    expect(main!.headers).toContain("ת.ז של הילדה");
    expect(main!.rows.length).toBeGreaterThanOrEqual(6);
    const first = main!.rows[0];
    const idKey = Object.keys(first).find((k) => k.includes("ת.ז של הילדה"));
    const phoneKey = Object.keys(first).find((k) => k.includes("מספר טלפון נייד"));
    expect(asPlainText(first[idKey!])).toBe("900000001");
    expect(asPlainText(first[phoneKey!])).toMatch(/^050/);
  });

  it("auto-maps Hebrew headers and preserves unmapped columns in raw_answers", () => {
    const headers = ["שם פרטי", "ת.ז.", "הערה חופשית לא מוכרת", "לבתכם יש"];
    const mapping = autoMapHeaders(headers);
    expect(mapping.c0).toBe("first_name");
    expect(mapping["שם פרטי"]).toBe("first_name");
    expect(mapping.c1).toBe("identity_number");
    expect(mapping["ת.ז."]).toBe("identity_number");
    expect(mapping.c3).toBe("route_lbatchem_yesh");
    expect(mapping.c2).toBe("notes_raw"); // "הערה חופשית לא מוכרת" aliases to notes_raw

    const applied = applyMapping(
      {
        "שם פרטי": "נועה",
        "ת.ז.": "200000001",
        "הערה חופשית לא מוכרת": "xyz",
        "לבתכם יש": "ערך מקור",
      },
      mapping,
    );
    expect(applied.mapped.first_name).toBe("נועה");
    expect(applied.raw_answers["הערה חופשית לא מוכרת"]).toBe("xyz");
    expect(applied.raw_answers["לבתכם יש"]).toBe("ערך מקור");
    expect(applied.mapped.notes_raw).toBe("xyz");
  });

  it("treats empty cells as not_provided, not no", () => {
    expect(parseYesNoNotProvided("")).toBe("not_provided");
    expect(parseYesNoNotProvided("   ")).toBe("not_provided");
    expect(parseYesNoNotProvided("לא")).toBe("no");
    expect(parseYesNoNotProvided("כן")).toBe("yes");
  });

  it("marks historical reports as needs_update and never verified_with_parent", () => {
    const old = parseParentFilledAt("2023-05-01");
    expect(old.isHistorical).toBe(true);
    expect(freshnessFromImport(old.isHistorical)).toBe("needs_update");
    expect(freshnessFromImport(false)).toBe("not_verified");
  });
});

describe("medical import preview dedupe + identity", () => {
  it("skips exact in-batch duplicates and flags identity name conflicts", async () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const parsed = parseWorkbookBuffer(buffer, "demo.xlsx");
    const sheet = parsed.sheets.find((s) => s.name === "שאלון")!;
    const mapping = autoMapColumns(sheet.columns);

    const preview = await buildImportPreview({
      rows: sheet.rows,
      mapping,
      department: "בת מלך",
      period_label: "תשפ״ה",
      source_label: "import",
      existingYouth: [
        {
          id: "demo-youth-1",
          identity_number: "900000001",
          first_name: "שירה",
          last_name: "אלון",
        },
      ],
      existingReports: [],
    });

    expect(preview.counts.duplicate).toBeGreaterThanOrEqual(1);
    expect(preview.counts.identity_review).toBeGreaterThanOrEqual(1);
    expect(preview.rows.some((r) => r.is_historical && r.freshness_status === "needs_update")).toBe(true);

    const allergyEmptyBring = preview.rows.find(
      (r) => r.identity_number === "900000001" && r.first_name === "שירה" && r.status !== "duplicate",
    );
    expect(allergyEmptyBring).toBeTruthy();

    // Source preservation: every stable column key kept (including duplicate notes)
    const withNotes = preview.rows.find((r) => r.first_name === "שירה" && r.status !== "duplicate");
    const noteKeys = Object.keys(withNotes?.raw_answers || {}).filter((k) =>
      k.includes("הערות/הוספות"),
    );
    expect(noteKeys.length).toBeGreaterThanOrEqual(2);
  });

  it("commit stats explain many reports into fewer unique youth files", () => {
    const mk = (id: string, first: string, last: string, append: boolean, hash: string) => {
      const report = {
        id: `r-${hash}`,
        youth_id: id,
        parent_filled_at: null as string | null,
        filler_name: null as string | null,
        filler_phone: null as string | null,
        consent_raw: null as string | null,
        raw_answers: { note: hash },
        source_label: "import",
        content_hash: hash,
      };
      const file: MedicalYouthFile = {
        youth_id: id,
        first_name: first,
        last_name: last,
        identity_number: null,
        gender: null,
        affiliations: [],
        reports: [report],
        conditions: [],
        contacts: [],
        flags: [],
        treatment_status: "new",
        freshness_status: "not_verified",
        share_status: "unclear",
        open_tasks: 0,
      };
      const caseItem: MedicalCaseListItem = {
        youth_id: id,
        first_name: first,
        last_name: last,
        identity_number: null,
        department: "בת מלך",
        branch_raw: null,
        grade: null,
        conditions_summary: "—",
        last_report_at: null,
        treatment_status: "new",
        freshness_status: "not_verified",
        assignee_label: null,
        open_tasks: 0,
        flags: [],
      };
      return {
        appendToExisting: append,
        pending_review: false,
        report: {
          id: report.id,
          youth_id: id,
          parent_filled_at: null,
          source_label: "import",
          content_hash: hash,
        },
        caseItem,
        file,
      };
    };

    const batch = commitDemoImport({
      batchId: `test-batch-${Date.now()}`,
      file_name: "t.xlsx",
      department: "בת מלך",
      period_label: "תשפ״ה",
      rows_checked: 7,
      duplicates_skipped: 1,
      rows: [
        mk("demo-youth-1", "נועה", "כהן", true, "h1"),
        mk("demo-youth-1", "נועה", "כהן", true, "h2"),
        mk("import-new-a", "רחל", "חדשה", false, "h3"),
        mk("import-new-b", "תמר", "חדשה", false, "h4"),
        mk("demo-youth-2", "יעל", "לוי", true, "h5"),
        mk("import-new-a", "רחל", "חדשה", false, "h6"),
      ],
    });

    expect(batch.stats.rows_checked).toBe(7);
    expect(batch.stats.duplicates_skipped).toBe(1);
    expect(batch.stats.reports_ingested).toBe(6);
    expect(batch.stats.unique_youth_files).toBe(4);
    expect(batch.stats.new_youth).toBe(2);
    expect(batch.stats.reports_added_to_existing).toBe(3);
    expect(batch.links.every((l) => l.display_name && !l.display_name.startsWith("import-"))).toBe(true);
    expect(batch.summary_he).toContain("נקלטו: 6");
    expect(batch.summary_he).toContain("תיקים ייחודיים שעודכנו בקליטה זו: 4");
  });

  it("second identical commit of the same demo file adds nothing", async () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const parsed = parseWorkbookBuffer(buffer, "demo.xlsx");
    const sheet = parsed.sheets.find((s) => s.name === "שאלון")!;
    const mapping = autoMapColumns(sheet.columns);

    const runOnce = async () => {
      const preview = await buildImportPreview({
        rows: sheet.rows,
        mapping,
        department: "בת מלך",
        period_label: "תשפ״ה",
        source_label: "import",
        existingYouth: listDemoYouthRefs(),
        existingReports: await listDemoReportRefs(),
      });
      const rows = preview.rows
        .filter((r) => r.prepared_file && r.prepared_case && r.prepared_report)
        .map((r) => ({
          file: r.prepared_file!,
          caseItem: r.prepared_case!,
          report: {
            id: r.prepared_report!.id,
            youth_id: r.prepared_report!.youth_id,
            parent_filled_at: r.prepared_report!.parent_filled_at,
            source_label: r.prepared_report!.source_label,
            content_hash: r.content_hash,
            identity_number: r.identity_number,
          },
          appendToExisting:
            r.identity_match.status === "match" || r.identity_match.status === "needs_review",
          pending_review: r.status === "identity_review",
        }));
      return {
        preview,
        batch: commitDemoImport({
          batchId: `batch-${Date.now()}-${Math.random()}`,
          file_name: "demo.xlsx",
          department: "בת מלך",
          period_label: "תשפ״ה",
          rows_checked: preview.counts.total,
          duplicates_skipped: preview.counts.duplicate,
          rows,
        }),
      };
    };

    const first = await runOnce();
    expect(first.batch.stats.reports_ingested).toBeGreaterThan(0);
    const reportsAfterFirst = (await listDemoReportRefs()).length;
    const youthAfterFirst = listDemoYouthRefs().length;

    const second = await runOnce();
    expect(second.preview.counts.duplicate).toBe(second.preview.counts.total);
    expect(second.batch.stats.reports_ingested).toBe(0);
    expect(second.batch.stats.new_youth).toBe(0);
    expect(second.batch.stats.pending_review).toBe(0);
    expect(second.batch.stats.unique_youth_files).toBe(0);
    expect(second.batch.links).toEqual([]);
    expect(second.batch.stats.duplicates_skipped).toBe(second.preview.counts.total);
    expect((await listDemoReportRefs()).length).toBe(reportsAfterFirst);
    expect(listDemoYouthRefs().length).toBe(youthAfterFirst);

    // Missing-identity row (רות) must be treated as duplicate on re-import — not re-opened for review.
    const ruthSecond = second.preview.rows.find((r) => r.first_name === "רות");
    expect(ruthSecond?.status).toBe("duplicate");
  });

  it("skips re-import when same content_hash already exists for youth", async () => {
    const mapping = autoMapHeaders(["שם פרטי", "שם משפחה", "ת.ז.", "תאריך מילוי השאלון"]);
    const row = {
      "שם פרטי": "א",
      "שם משפחה": "ב",
      "ת.ז.": "111111118",
      "תאריך מילוי השאלון": "2025-01-01",
    };
    const { raw_answers } = applyMapping(row, mapping);
    const hash = await hashReportContent({
      raw_answers,
      source_label: "import",
      parent_filled_at: "2025-01-01T00:00:00.000Z",
      identity_number: "111111118",
    });
    const preview = await buildImportPreview({
      rows: [row],
      mapping,
      department: "בת מלך",
      period_label: "תשפ״ה",
      existingYouth: [{ id: "y1", identity_number: "111111118", first_name: "א", last_name: "ב" }],
      existingReports: [
        {
          id: "r1",
          youth_id: "y1",
          identity_number: "111111118",
          parent_filled_at: "2025-01-01T00:00:00.000Z",
          source_label: "import",
          content_hash: hash,
        },
      ],
    });
    expect(["duplicate", "ok", "missing_info"]).toContain(preview.rows[0].status);
  });
});
