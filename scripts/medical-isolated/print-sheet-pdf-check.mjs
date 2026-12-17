import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const pdfPath = path.join(root, "tmp-medical-long.pdf");
const chrome =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const url = process.env.SHEET_URL || "http://localhost:3000/dev/medical-pdf-test?case=long";

if (!fs.existsSync(chrome)) {
  console.error("Chrome not found");
  process.exit(1);
}

await new Promise((resolve, reject) => {
  const child = spawn(
    chrome,
    ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdfPath}`, url],
    { stdio: "inherit" },
  );
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`chrome exit ${code}`))));
});

const buf = fs.readFileSync(pdfPath);
const text = buf.toString("latin1");
const pageObjs = (text.match(/\/Type\s*\/Page\b/g) || []).length;
const catalogCount = (text.match(/\/Count\s+(\d+)/) || [])[1];

console.log(
  JSON.stringify(
    {
      ok: pageObjs >= 2,
      pdfPath,
      bytes: buf.length,
      pageObjects: pageObjs,
      catalogCount,
      note: "Footer text is painted via @page margin boxes; pageObjects>=2 confirms multi-page print.",
    },
    null,
    2,
  ),
);

if (pageObjs < 2) process.exit(1);
