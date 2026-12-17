import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";
import fs from "node:fs";
import path from "node:path";

export type MedicalPdfFooterFields = {
  studentName: string;
  versionLabel: string;
  confidentialLine?: string;
};

function resolveHebrewFontPath(): string {
  const candidates = [
    process.env.MEDICAL_PDF_FONT_PATH,
    "C:\\\\Windows\\\\Fonts\\\\arial.ttf",
    "C:\\\\Windows\\\\Fonts\\\\arialuni.ttf",
    "C:\\\\Windows\\\\Fonts\\\\segoeui.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ].filter(Boolean) as string[];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("No Hebrew-capable TTF font found for PDF footer stamping");
}

/** pdf-lib draws LTR; reverse runs of Hebrew/Arabic letters for visual RTL. */
function shapeRtlForPdf(text: string): string {
  return text
    .split(" | ")
    .map((part) => {
      const chars = [...part];
      const hasRtl = chars.some((ch) => /[\u0590-\u05FF\u0600-\u06FF]/.test(ch));
      return hasRtl ? chars.reverse().join("") : part;
    })
    .reverse()
    .join(" | ");
}

/**
 * Stamp a compact running footer on every page:
 * name | confidential | version | עמוד X מתוך Y
 * Drawn in the bottom margin so it does not overlap body content.
 */
export async function stampMedicalPdfFooter(
  pdfBytes: Uint8Array,
  fields: MedicalPdfFooterFields,
): Promise<Uint8Array> {
  const confidential = fields.confidentialLine || "מידע רפואי סודי — לצוות מורשה בלבד";
  const pdfDoc = await PDFDocument.load(pdfBytes);
  pdfDoc.registerFontkit(fontkit);
  const fontBytes = fs.readFileSync(resolveHebrewFontPath());
  const font = await pdfDoc.embedFont(fontBytes, { subset: true });

  const pages = pdfDoc.getPages();
  const total = pages.length;
  const fontSize = 8;
  const bottomOffset = 22; // points from bottom edge (~7.8mm)

  for (let i = 0; i < total; i++) {
    const page = pages[i];
    const { width } = page.getSize();
    const line = shapeRtlForPdf(
      `${fields.studentName} | ${confidential} | ${fields.versionLabel} | עמוד ${i + 1} מתוך ${total}`,
    );
    const textWidth = font.widthOfTextAtSize(line, fontSize);
    const x = Math.max(24, (width - textWidth) / 2);

    // Clear a thin band so any prior chrome does not collide.
    page.drawRectangle({
      x: 16,
      y: 10,
      width: width - 32,
      height: 28,
      color: rgb(1, 1, 1),
    });
    page.drawText(line, {
      x,
      y: bottomOffset,
      size: fontSize,
      font,
      color: rgb(0.29, 0.33, 0.39),
    });
  }

  return pdfDoc.save();
}

export function defaultMedicalPdfFontNote(): string {
  try {
    return resolveHebrewFontPath();
  } catch {
    return path.join("C:", "Windows", "Fonts", "arial.ttf");
  }
}
