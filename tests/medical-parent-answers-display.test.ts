import { describe, expect, it } from "vitest";
import {
  buildParentReportsDiff,
  classifyParentAnswerQuestion,
  countRawAnswers,
  groupParentRawAnswers,
  sortReportsLatestFirst,
} from "@/lib/medical/parentAnswersDisplay";
import type { MedicalParentReport } from "@/lib/medical/types";

describe("parent answers display grouping", () => {
  it("classifies demo and original-style headers into the requested groups", () => {
    expect(classifyParentAnswerQuestion("שם פרטי")).toBe("details_consent");
    expect(classifyParentAnswerQuestion("הסכמה לשיתוף")).toBe("details_consent");
    expect(classifyParentAnswerQuestion("לבתכם יש")).toBe("details_consent");
    expect(classifyParentAnswerQuestion("לאילו מוצרים או חומרים יש אלרגיה")).toBe("allergy");
    expect(classifyParentAnswerQuestion("האם האלרגיה מסכנת חיים")).toBe("allergy");
    expect(classifyParentAnswerQuestion("מהי הרגישות הבריאותית")).toBe("other_condition");
    expect(classifyParentAnswerQuestion("האם יש רגישות בריאותית נוספת")).toBe("other_condition");
    expect(classifyParentAnswerQuestion("נדרש ציוד")).toBe("equipment");
    expect(classifyParentAnswerQuestion("מביאה ציוד")).toBe("equipment");
    expect(classifyParentAnswerQuestion("שם איש קשר")).toBe("contacts_notes");
    expect(classifyParentAnswerQuestion("הערה חופשית לא מוכרת")).toBe("contacts_notes");
  });

  it("keeps every raw answer, including empty cells, and groups without dropping unknowns", () => {
    const groups = groupParentRawAnswers(
      {
        "שם פרטי": "נועה",
        "מביאה ציוד": "",
        "לאילו מוצרים או חומרים יש אלרגיה": "בוטנים",
        "מהי הרגישות הבריאותית": "",
        "הערה חופשית לא מוכרת": "הערה א",
      },
      { consentRaw: "מאשר/ת ליידע את המרכזת והמדריכה" },
    );

    const flat = groups.flatMap((g) => g.entries);
    expect(flat).toHaveLength(6); // 5 raw + consent row
    expect(flat.find((e) => e.question === "מביאה ציוד")?.answer).toBe("לא נמסר");
    expect(flat.find((e) => e.question === "הערה חופשית לא מוכרת")?.answer).toBe("הערה א");
    expect(groups.map((g) => g.id)).toEqual([
      "details_consent",
      "allergy",
      "other_condition",
      "equipment",
      "contacts_notes",
    ]);
  });

  it("does not hide conflicting answers when comparing reports", () => {
    const reports: MedicalParentReport[] = [
      {
        id: "r-new",
        parent_filled_at: "2025-06-01T00:00:00.000Z",
        filler_name: "הורה",
        filler_phone: null,
        consent_raw: "מאשרת",
        source_label: "import",
        raw_answers: {
          "לאילו מוצרים או חומרים יש אלרגיה": "בוטנים ושקדים",
          "מביאה ציוד": "כן",
        },
      },
      {
        id: "r-old",
        parent_filled_at: "2024-09-12T00:00:00.000Z",
        filler_name: "הורה",
        filler_phone: null,
        consent_raw: "מאשרת",
        source_label: "import",
        raw_answers: {
          "לאילו מוצרים או חומרים יש אלרגיה": "בוטנים",
          "מביאה ציוד": "",
        },
      },
    ];

    const sorted = sortReportsLatestFirst(reports);
    expect(sorted[0].id).toBe("r-new");
    expect(countRawAnswers(sorted[0].raw_answers)).toBe(2);

    const diff = buildParentReportsDiff(sorted);
    const allergy = diff.find((r) => r.question === "לאילו מוצרים או חומרים יש אלרגיה");
    expect(allergy?.differs).toBe(true);
    expect(allergy?.answersByReport).toEqual(["בוטנים ושקדים", "בוטנים"]);

    const equipment = diff.find((r) => r.question === "מביאה ציוד");
    expect(equipment?.differs).toBe(true);
    expect(equipment?.answersByReport).toEqual(["כן", "לא נמסר"]);
  });
});
