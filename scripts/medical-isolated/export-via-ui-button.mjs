/**
 * Drive the regular "הפקת PDF" button path (exportMedicalSheetPdf) and save the blob.
 * Does NOT use the separate Chrome print + stamp pipeline.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outPdf = path.join(root, "tmp-medical-ui-button.pdf");
const outDir = path.join(root, "tmp-pdf-pages-ui");
const chrome =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const url = "http://localhost:3000/dev/medical-pdf-test?case=long";

async function loadPuppeteer() {
  try {
    return require("puppeteer-core");
  } catch {
    // install locally into node_modules if missing
    await new Promise((resolve, reject) => {
      const child = spawn(
        "npm",
        ["install", "--no-save", "puppeteer-core@24"],
        { stdio: "inherit", shell: true, cwd: root },
      );
      child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`npm ${code}`))));
    });
    return require("puppeteer-core");
  }
}

const puppeteer = await loadPuppeteer();
fs.mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu"],
});

try {
  const page = await browser.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto(url, { waitUntil: "networkidle0" });

  // Wait for sheet + enabled PDF button (approved mode).
  await page.waitForFunction(() => {
    const btn = [...document.querySelectorAll("button")].find((b) =>
      (b.textContent || "").includes("הפקת PDF"),
    );
    return btn && !btn.disabled;
  });

  // Hook the same export path the button uses, then downloadBlob — capture blob before click.
  const result = await page.evaluate(async () => {
    const article = document.querySelector("article.medical-sheet-page, article");
    if (!article) throw new Error("sheet article not found");

    const btn = [...document.querySelectorAll("button")].find((b) =>
      (b.textContent || "").includes("הפקת PDF"),
    );
    if (!btn || btn.disabled) throw new Error("PDF button missing or disabled");

    // Patch downloadBlob after dynamic import by intercepting anchor download.
    const blobs = [];
    const OrigURL = window.URL;
    const origCreate = OrigURL.createObjectURL.bind(OrigURL);
    OrigURL.createObjectURL = (obj) => {
      if (obj instanceof Blob) blobs.push(obj);
      return origCreate(obj);
    };

    btn.click();

    // Wait until a PDF blob appears (exportMedicalSheetPdf → downloadBlob).
    const started = Date.now();
    while (blobs.length === 0 && Date.now() - started < 90_000) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!blobs.length) throw new Error("no PDF blob captured from button path");

    const blob = blobs[blobs.length - 1];
    const buf = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < buf.length; i += chunk) {
      binary += String.fromCharCode(...buf.subarray(i, i + chunk));
    }
    return {
      base64: btoa(binary),
      size: buf.length,
      type: blob.type,
    };
  });

  const pdfBytes = Buffer.from(result.base64, "base64");
  fs.writeFileSync(outPdf, pdfBytes);
  console.log(JSON.stringify({ saved: outPdf, size: result.size, type: result.type }, null, 2));
} finally {
  await browser.close();
}

// Rasterize for visual inspection
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith(".png")) fs.unlinkSync(path.join(outDir, f));
}

await new Promise((resolve, reject) => {
  const child = spawn(
    "npx",
    [
      "--yes",
      "pdf-to-png-converter",
      outPdf,
      "--output-folder",
      outDir,
      "--viewport-scale",
      "2.2",
      "--pages-to-process",
      "1,2",
    ],
    { stdio: "inherit", shell: true, cwd: root },
  );
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`raster ${code}`))));
});

const sharp = require("sharp");
const pngs = fs.readdirSync(outDir).filter((f) => f.endsWith(".png")).sort();
console.log("pngs", pngs);

for (let i = 0; i < Math.min(2, pngs.length); i++) {
  const src = path.join(outDir, pngs[i]);
  const meta = await sharp(src).metadata();
  const h = meta.height;
  const w = meta.width;
  await sharp(src)
    .extract({ left: 0, top: Math.floor(h * 0.88), width: w, height: Math.floor(h * 0.12) })
    .resize({ width: Math.min(2400, w * 2) })
    .png()
    .toFile(path.join(outDir, `ui_footer_${i + 1}.png`));
  await sharp(src)
    .extract({ left: 0, top: 0, width: w, height: Math.floor(h * 0.2) })
    .resize({ width: Math.min(2000, w * 2) })
    .png()
    .toFile(path.join(outDir, `ui_top_${i + 1}.png`));
}

console.log(
  JSON.stringify(
    {
      ok: true,
      pdf: outPdf,
      pages: pngs.length,
      footers: ["ui_footer_1.png", "ui_footer_2.png"],
      tops: ["ui_top_1.png", "ui_top_2.png"],
    },
    null,
    2,
  ),
);
