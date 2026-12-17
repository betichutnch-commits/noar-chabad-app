import { describe, expect, it } from "vitest";
import {
  buildMedicalSheetFooterVersionLabel,
  type MedicalPreparationSheetData,
} from "@/components/medical/MedicalPreparationSheet";
import { buildMedicalSheetPdfFooterLine } from "@/lib/medical/exportSheetPdf";

const base: MedicalPreparationSheetData = {
  mode: "approved",
  studentName: "נועה ברקאי",
  department: "בת מלך",
  branch: "ראשון לציון",
  grade: "ט׳",
  sensitivities: [],
  contacts: [],
  updatedAt: "13/03/2026",
  versionTag: "1",
  reviewerName: "בודק",
  approverName: "מאשר",
  versionNumber: "גרסה 1 (מאושרת)",
};

describe("medical sheet print footer", () => {
  it("builds version label for approved and draft modes", () => {
    expect(buildMedicalSheetFooterVersionLabel(base)).toBe("גרסה 1");
    expect(
      buildMedicalSheetFooterVersionLabel({
        ...base,
        mode: "draft",
        versionTag: "טיוטה-4",
        versionNumber: "טיוטה",
      }),
    ).toBe("טיוטה-4");
  });

  it("builds the same footer line the PDF button paints on every page", () => {
    expect(buildMedicalSheetPdfFooterLine(base, 1, 2)).toBe(
      "נועה ברקאי | מידע רפואי סודי — לצוות מורשה בלבד | גרסה 1 | עמוד 1 מתוך 2",
    );
    expect(buildMedicalSheetPdfFooterLine(base, 2, 2)).toBe(
      "נועה ברקאי | מידע רפואי סודי — לצוות מורשה בלבד | גרסה 1 | עמוד 2 מתוך 2",
    );
  });
});
