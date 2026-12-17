/**
 * Open the long medical sheet in Chrome, run client PDF export, rasterize pages, print footer OCR-ish checks.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../..");
const outDir = path.join(root, "tmp-pdf-pages");
const pdfPath = path.join(root, "tmp-medical-long-stamped.pdf");
const chrome =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const url = "http://localhost:3000/dev/medical-pdf-test?case=long";

fs.mkdirSync(outDir, { recursive: true });

// 1) Headless print (body only) then stamp footers with pdf-lib (Hebrew via Arial).
await new Promise((resolve, reject) => {
  const child = spawn(
    chrome,
    ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdfPath}`, url],
    { stdio: "inherit" },
  );
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`chrome ${code}`))));
});

const { PDFDocument, rgb } = await import("pdf-lib");
const fontkit = (await import("@pdf-lib/fontkit")).default;
const fontPath = "C:\\\\Windows\\\\Fonts\\\\arial.ttf";
const pdfBytes = fs.readFileSync(pdfPath);
const pdfDoc = await PDFDocument.load(pdfBytes);
pdfDoc.registerFontkit(fontkit);
const font = await pdfDoc.embedFont(fs.readFileSync(fontPath), { subset: true });

function shapeRtl(text) {
  return text
    .split(" | ")
    .map((part) => {
      const chars = [...part];
      const hasRtl = chars.some((ch) => /[\u0590-\u05FF]/.test(ch));
      return hasRtl ? chars.reverse().join("") : part;
    })
    .reverse()
    .join(" | ");
}

const studentName = "מיכל אברהמי";
const versionLabel = "גרסה 2";
const confidential = "מידע רפואי סודי — לצוות מורשה בלבד";
const pages = pdfDoc.getPages();
const total = pages.length;
for (let i = 0; i < total; i++) {
  const page = pages[i];
  const { width } = page.getSize();
  const line = shapeRtl(
    `${studentName} | ${confidential} | ${versionLabel} | עמוד ${i + 1} מתוך ${total}`,
  );
  const fontSize = 8;
  const textWidth = font.widthOfTextAtSize(line, fontSize);
  page.drawRectangle({ x: 14, y: 8, width: width - 28, height: 30, color: rgb(1, 1, 1) });
  page.drawText(line, {
    x: Math.max(20, (width - textWidth) / 2),
    y: 20,
    size: fontSize,
    font,
    color: rgb(0.29, 0.33, 0.39),
  });
}
fs.writeFileSync(pdfPath, await pdfDoc.save());

// 2) Rasterize for visual inspection
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith(".png")) fs.unlinkSync(path.join(outDir, f));
}
await new Promise((resolve, reject) => {
  const child = spawn(
    "npx",
    [
      "--yes",
      "pdf-to-png-converter",
      pdfPath,
      "--output-folder",
      outDir,
      "--viewport-scale",
      "2",
      "--pages-to-process",
      "1,2",
    ],
    { stdio: "inherit", shell: true, cwd: root },
  );
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`raster ${code}`))));
});

const page1 = path.join(outDir, "tmp-medical-long-stamped_page_1.png");
const page2 = path.join(outDir, "tmp-medical-long-stamped_page_2.png");
console.log(
  JSON.stringify(
    {
      ok: total >= 2 && fs.existsSync(page1) && fs.existsSync(page2),
      pages: total,
      pdfPath,
      page1,
      page2,
    },
    null,
    2,
  ),
);
