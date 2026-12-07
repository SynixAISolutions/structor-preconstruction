import { pathToFileURL } from "node:url";
import fs from "node:fs";
import zlib from "node:zlib";
const lib = await import(pathToFileURL("C:/structor-preconstruction/.claude/worktrees/ui-dark-main-ui/app/node_modules/pdfjs-dist/legacy/build/pdf.mjs").href);
const data = new Uint8Array(fs.readFileSync(process.argv[2]));
const out = process.argv[3];
const doc = await lib.getDocument({ data, useSystemFonts: true }).promise;
const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type), body]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(tb) >>> 0); return Buffer.concat([len, tb, crc]); };
function png(w, h, channels, pixels) {
  const stride = w * channels, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : channels === 3 ? 2 : 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i);
  const ops = await page.getOperatorList();
  for (let k = 0; k < ops.fnArray.length; k++) {
    if (ops.fnArray[k] !== lib.OPS.paintImageXObject) continue;
    const name = ops.argsArray[k][0];
    const img = await new Promise(r => page.objs.get(name, r));
    let { width: w, height: h, data: px, kind } = img;
    if (!px && img.bitmap) { console.log(`page ${i}: bitmap image (no raw data)`); continue; }
    const channels = kind === 3 ? 4 : kind === 2 ? 3 : 1;
    fs.writeFileSync(`${out}/page-${String(i).padStart(2, "0")}.png`, png(w, h, channels, px));
    console.log(`page ${i}: ${w}x${h} kind ${kind}`);
  }
}
