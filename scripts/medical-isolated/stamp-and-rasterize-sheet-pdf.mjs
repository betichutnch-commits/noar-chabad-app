import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pdfPath = path.join(root, "tmp-medical-long-stamped.pdf");
const outDir = path.join(root, "tmp-pdf-pages");
const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const url = "http://localhost:3000/dev/medical-pdf-test?case=long";

fs.mkdirSync(outDir, { recursive: true });

await new Promise((resolve, reject) => {
  const child = spawn(
    chrome,
    ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdfPath}`, url],
    { stdio: "inherit" },
  );
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`chrome exit ${code}`))));
});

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

const pdfDoc = await PDFDocument.load(fs.readFileSync(pdfPath));
pdfDoc.registerFontkit(fontkit);
const font = await pdfDoc.embedFont(fs.readFileSync("C:\\Windows\\Fonts\\arial.ttf"), {
  subset: true,
});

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
  page.drawRectangle({ x: 14, y: 8, width: width - 28, height: 32, color: rgb(1, 1, 1) });
  page.drawText(line, {
    x: Math.max(18, (width - textWidth) / 2),
    y: 20,
    size: fontSize,
    font,
    color: rgb(0.29, 0.33, 0.39),
  });
}

fs.writeFileSync(pdfPath, await pdfDoc.save());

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
      "2.2",
      "--pages-to-process",
      Array.from({ length: total }, (_, i) => i + 1).join(","),
    ],
    { stdio: "inherit", shell: true, cwd: root },
  );
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`raster exit ${code}`))));
});

console.log(
  JSON.stringify(
    {
      pages: total,
      pdfPath,
      pngs: fs.readdirSync(outDir).filter((f) => f.endsWith(".png")),
    },
    null,
    2,
  ),
);
