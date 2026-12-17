import { describe, expect, it } from "vitest";
import type { MedicalParentReport } from "@/lib/medical/types";
import {
  applySelectedReport,
  emptyVerificationRecord,
  parseVerificationRecord,
  questionnaireSnippet,
  serializeVerificationRecord,
  validateVerificationRecordForSave,
  verificationRecordFromBody,
} from "@/lib/medical/verificationRecord";

const report: MedicalParentReport = {
  id: "rep-1",
  parent_filled_at: "2026-01-15T10:00:00.000Z",
  filler_name: "רחל כהן",
  filler_phone: "0501112233",
  consent_raw: "מאשרת שיתוף עם צוות הסניף",
  raw_answers: { emergency_phones_raw: "050-1112233" },
  source_label: "demo-import",
};

describe("verification record", () => {
  it("round-trips structured fields without mixing source date into the summary-only legacy blob", () => {
    const rec = {
      sourceKind: "phone_call" as const,
      sourceOccurredAt: "2026-02-01",
      checkedWith: "אם",
      whatVerified: "אומתה עדכניות מול האם",
      reportId: null,
      reviewerConfirmedSufficient: false,
    };
    const stored = serializeVerificationRecord(rec);
    expect(stored).toContain("שיחת טלפון");
    expect(stored).toContain("אומתה עדכניות מול האם");
    expect(parseVerificationRecord(stored)).toMatchObject(rec);
  });

  it("treats a legacy free-text basis as other / whatVerified", () => {
    const parsed = parseVerificationRecord("שיחה מתועדת עם האם");
    expect(parsed.sourceKind).toBe("other");
    expect(parsed.whatVerified).toBe("שיחה מתועדת עם האם");
  });

  it("does not treat selecting a questionnaire as confirmation", () => {
    const next = applySelectedReport(emptyVerificationRecord(), report);
    expect(next.sourceKind).toBe("parent_questionnaire");
    expect(next.reportId).toBe("rep-1");
    expect(next.reviewerConfirmedSufficient).toBe(false);
    expect(next.sourceOccurredAt).toBe("2026-01-15");
    expect(next.checkedWith).toBe("רחל כהן");
    next.whatVerified = "אישור שיתוף כפי שנמסר בשאלון";
    expect(validateVerificationRecordForSave(next, "share", [report])).toMatch(/במפורש/);
  });

  it("requires an explicit reviewer confirmation before questionnaire documentation can be saved", () => {
    const rec = applySelectedReport(emptyVerificationRecord(), report);
    rec.whatVerified = "אישור שיתוף כפי שנמסר בשאלון";
    rec.reviewerConfirmedSufficient = true;
    expect(validateVerificationRecordForSave(rec, "share", [report])).toBeNull();
  });

  it("shows the relevant parent answer read-only by purpose", () => {
    expect(questionnaireSnippet(report, "share").answer).toContain("מאשרת שיתוף");
    expect(questionnaireSnippet(report, "contact").answer).toContain("050-1112233");
    expect(questionnaireSnippet(report, "freshness").empty).toBe(false);
  });

  it("ignores client-supplied documenter identity when reading the request body", () => {
    const rec = verificationRecordFromBody({
      verification: {
        sourceKind: "document",
        sourceOccurredAt: "2026-03-02",
        checkedWith: "אב",
        whatVerified: "מכתב מההורה",
        documented_by: "client-user-id",
        documented_at: "1999-01-01T00:00:00.000Z",
      },
    });
    expect(rec.sourceKind).toBe("document");
    expect(rec).not.toHaveProperty("documented_by");
    expect(JSON.stringify(rec)).not.toContain("client-user-id");
  });

  it("accepts display dates like DD/MM/YYYY for sourceOccurredAt", () => {
    const rec = verificationRecordFromBody({
      verification: {
        sourceKind: "phone_call",
        sourceOccurredAt: "15/12/2026",
        checkedWith: "אבא",
        whatVerified: "הכל",
      },
    });
    expect(rec.sourceOccurredAt).toBe("2026-12-15");
    expect(validateVerificationRecordForSave(rec, "freshness")).toBeNull();
  });

  it("explains invalid source dates instead of a silent failure", () => {
    expect(
      validateVerificationRecordForSave(
        {
          sourceKind: "phone_call",
          sourceOccurredAt: "32/13/2026",
          checkedWith: "אבא",
          whatVerified: "הכל",
        },
        "freshness",
      ),
    ).toMatch(/מועד המקור אינו תקין/);
  });
});
