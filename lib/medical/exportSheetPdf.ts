import type { MedicalPreparationSheetData } from "@/components/medical/MedicalPreparationSheet";

function versionLabel(data: MedicalPreparationSheetData): string {
  if (data.mode === "draft") {
    const tag = String(data.versionTag || "").trim();
    if (tag) return tag.startsWith("טיוטה") ? tag : `טיוטה ${tag}`;
    return "טיוטה";
  }
  const tag = String(data.versionTag || "").trim();
  if (tag && /^\d+$/.test(tag)) return `גרסה ${tag}`;
  const fromNumber = String(data.versionNumber || "").match(/גרסה\s*(\d+)/);
  if (fromNumber) return `גרסה ${fromNumber[1]}`;
  return tag ? `גרסה ${tag}` : "גרסה 1";
}

function pdfFileName(data: MedicalPreparationSheetData): string {
  const cleanName = data.studentName
    .replace(/\(.*?\)/g, "")
    .trim()
    .replace(/[^\u0590-\u05FFa-zA-Z0-9\s-]/g, "")
    .replace(/\s+/g, "_");
  const datePart =
    data.approvedDateIso && /^\d{4}-\d{2}-\d{2}$/.test(data.approvedDateIso)
      ? data.approvedDateIso
      : new Date().toISOString().slice(0, 10);
  const verPart = data.versionTag ? `v${data.versionTag}` : "v1";
  return `דף_היערכות_רפואית_${cleanName || "חניכה"}_${datePart}_${verPart}.pdf`;
}

export function buildMedicalSheetPdfFooterLine(
  data: MedicalPreparationSheetData,
  page: number,
  total: number,
): string {
  return `${data.studentName} | מידע רפואי סודי — לצוות מורשה בלבד | ${versionLabel(data)} | עמוד ${page} מתוך ${total}`;
}

function drawFooterOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  text: string,
): void {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  ctx.strokeStyle = "#d1d5db";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Math.round(canvasWidth * 0.02), 6);
  ctx.lineTo(Math.round(canvasWidth * 0.98), 6);
  ctx.stroke();
  ctx.fillStyle = "#4b5563";
  const fontPx = Math.max(14, Math.round(canvasWidth * 0.014));
  ctx.font = `${fontPx}px Arial, "Noto Sans Hebrew", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = "rtl";
  const maxWidth = canvasWidth - Math.round(canvasWidth * 0.04);
  ctx.fillText(text, canvasWidth / 2, canvasHeight / 2 + 2, maxWidth);
  ctx.restore();
}

/** Match print density so html2canvas pages land close to Chrome print pagination. */
function prepareElementForCapture(element: HTMLElement): () => void {
  const prev = {
    padding: element.style.padding,
    border: element.style.border,
    borderRadius: element.style.borderRadius,
    boxShadow: element.style.boxShadow,
    width: element.style.width,
    maxWidth: element.style.maxWidth,
    fontSize: element.style.fontSize,
    lineHeight: element.style.lineHeight,
    background: element.style.background,
  };
  element.style.padding = "0";
  element.style.border = "0";
  element.style.borderRadius = "0";
  element.style.boxShadow = "none";
  element.style.width = "178mm";
  element.style.maxWidth = "178mm";
  element.style.fontSize = "11.5pt";
  element.style.lineHeight = "1.45";
  element.style.background = "#ffffff";
  return () => {
    element.style.padding = prev.padding;
    element.style.border = prev.border;
    element.style.borderRadius = prev.borderRadius;
    element.style.boxShadow = prev.boxShadow;
    element.style.width = prev.width;
    element.style.maxWidth = prev.maxWidth;
    element.style.fontSize = prev.fontSize;
    element.style.lineHeight = prev.lineHeight;
    element.style.background = prev.background;
  };
}

/**
 * Client-side A4 PDF export used by the regular "הפקת PDF" button.
 * Footers (name | confidential | version | page X of Y) are painted into every page
 * during this export — not by a separate post-process script.
 */
export async function exportMedicalSheetPdf(params: {
  data: MedicalPreparationSheetData;
  element: HTMLElement;
}): Promise<{ blob: Blob; fileName: string }> {
  const html2canvas = (await import("html2canvas")).default;
  const { jsPDF } = await import("jspdf");

  const restore = prepareElementForCapture(params.element);
  let source: HTMLCanvasElement;
  try {
    // Allow layout to settle after density tweaks.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    source = await html2canvas(params.element, {
      scale: 1.75,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false,
    });
  } finally {
    restore();
  }

  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  // ~14mm / ~14mm / ~16mm — mirrors @page medical-sheet margins.
  const marginX = 40;
  const marginTop = 40;
  const marginBottom = 28;
  const footerBandPt = 26;
  const bodyWidthPt = pageWidth - marginX * 2;
  const bodyHeightPt = pageHeight - marginTop - marginBottom - footerBandPt;

  const scale = bodyWidthPt / source.width;
  const pageSliceHeightPx = bodyHeightPt / scale;
  const totalPages = Math.max(1, Math.ceil(source.height / pageSliceHeightPx));
  const footerBandPx = Math.max(36, Math.round(footerBandPt / scale));

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    if (pageIndex > 0) pdf.addPage();

    const sx = 0;
    const sy = Math.round(pageIndex * pageSliceHeightPx);
    const sWidth = source.width;
    const sHeight = Math.min(Math.round(pageSliceHeightPx), source.height - sy);

    const bodyCanvas = document.createElement("canvas");
    bodyCanvas.width = sWidth;
    bodyCanvas.height = Math.max(1, Math.round(pageSliceHeightPx));
    const bodyCtx = bodyCanvas.getContext("2d");
    if (!bodyCtx) throw new Error("canvas unsupported");
    bodyCtx.fillStyle = "#ffffff";
    bodyCtx.fillRect(0, 0, bodyCanvas.width, bodyCanvas.height);
    bodyCtx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, sWidth, sHeight);

    const footerCanvas = document.createElement("canvas");
    footerCanvas.width = sWidth;
    footerCanvas.height = footerBandPx;
    const footerCtx = footerCanvas.getContext("2d");
    if (!footerCtx) throw new Error("canvas unsupported");
    drawFooterOnCanvas(
      footerCtx,
      footerCanvas.width,
      footerCanvas.height,
      buildMedicalSheetPdfFooterLine(params.data, pageIndex + 1, totalPages),
    );

    const bodyImg = bodyCanvas.toDataURL("image/jpeg", 0.92);
    const footerImg = footerCanvas.toDataURL("image/jpeg", 0.92);
    pdf.addImage(bodyImg, "JPEG", marginX, marginTop, bodyWidthPt, bodyHeightPt);
    pdf.addImage(
      footerImg,
      "JPEG",
      marginX,
      pageHeight - marginBottom - footerBandPt,
      bodyWidthPt,
      footerBandPt,
    );
  }

  const fileName = pdfFileName(params.data);
  const blob = pdf.output("blob");
  return { blob, fileName };
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
