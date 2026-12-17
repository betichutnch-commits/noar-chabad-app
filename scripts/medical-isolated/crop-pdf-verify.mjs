import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, "tmp-pdf-pages");

for (const page of [1, 2]) {
  const src = path.join(out, `tmp-medical-long-stamped_page_${page}.png`);
  const meta = await sharp(src).metadata();
  const h = meta.height;
  const w = meta.width;
  await sharp(src)
    .extract({ left: 0, top: Math.floor(h * 0.9), width: w, height: Math.floor(h * 0.1) })
    .resize({ width: Math.min(2400, w * 2), kernel: "lanczos3" })
    .png()
    .toFile(path.join(out, `footer_hi_${page}.png`));
  await sharp(src)
    .extract({ left: 0, top: 0, width: w, height: Math.floor(h * 0.2) })
    .resize({ width: Math.min(2000, w * 2) })
    .png()
    .toFile(path.join(out, `top_hi_${page}.png`));
  console.log(JSON.stringify({ page, w, h }));
}
