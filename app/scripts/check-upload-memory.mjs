// Uploads on a busy tab (4 Dec, Marcel's Whittier upload: "Array buffer allocation failed"). The PDF fingerprint read in pieces (lib/sha256, 4 Dec: Marcel's Vol 2 "Array buffer allocation failed") must equal
// the whole-file SHA-256 the uploads stored before, or a file uploaded again would no longer be found and reused.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const { Sha256, sha256OfBlob } = await import("../lib/sha256.ts");
const { isMemoryError, retryOnMemory, uploadFailure, MEMORY_RETRY_MS } = await import("../lib/local-pdf.ts");
const node = bytes => createHash("sha256").update(bytes).digest("hex");

assert.equal(new Sha256().hex(), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "Empty");
assert.equal(new Sha256().update(new TextEncoder().encode("abc")).hex(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "abc");
// Every length around the padding edges (55, 56, 63, 64, 65…), fed whole and in odd pieces.
for (const length of [1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 4096 + 13]) {
  const bytes = randomBytes(length);
  assert.equal(new Sha256().update(bytes).hex(), node(bytes), `${length} bytes whole`);
  const h = new Sha256();
  for (let at = 0; at < length; at += 7) h.update(bytes.subarray(at, at + 7));
  assert.equal(h.hex(), node(bytes), `${length} bytes in 7-byte pieces`);
}
// A file read in pieces that don't line up with SHA-256's 64-byte blocks gives the whole file's digest.
const file = new Blob([randomBytes(3 * 1024 * 1024 + 777)]);
const whole = node(new Uint8Array(await file.arrayBuffer()));
assert.equal(await sha256OfBlob(file, 1_000_003), whole, "Read in 1 MB pieces");
assert.equal(await sha256OfBlob(file), whole, "Read in the default 8 MB pieces");
const big = new Blob([randomBytes(64 * 1024 * 1024)]);
const started = Date.now();
assert.equal(await sha256OfBlob(big), node(new Uint8Array(await big.arrayBuffer())), "64 MB");
// Out of memory: what Chrome said on Marcel's upload, and what pdf.js or V8 say elsewhere.
assert.ok(isMemoryError(new RangeError("Array buffer allocation failed")));
assert.ok(isMemoryError(new Error("Out of memory")) && isMemoryError("RangeError: Invalid typed array length: 239075328"));
assert.ok(!isMemoryError(new Error("Failed to fetch")) && !isMemoryError(new Error("x.pdf is not a PDF.")));
assert.match(uploadFailure(new RangeError("Array buffer allocation failed")), /ran out of memory. Close other tabs/);
assert.equal(uploadFailure(new Error("x.pdf is not a PDF.")), "x.pdf is not a PDF.");
// A step that runs out of memory is tried again after each pause, then works; any other failure is not retried.
const waits = [], tries = [];
assert.equal(await retryOnMemory(async attempt => { tries.push(attempt); if (attempt < 2) throw new RangeError("Array buffer allocation failed"); return "read"; }, async ms => { waits.push(ms); }), "read");
assert.deepEqual([tries, waits], [[0, 1, 2], MEMORY_RETRY_MS]);
await assert.rejects(retryOnMemory(async () => { throw new RangeError("Array buffer allocation failed"); }, async () => {}), /allocation failed/, "Gives up after the last pause");
let other = 0;
await assert.rejects(retryOnMemory(async () => { other++; throw new Error("Failed to fetch"); }, async () => {}), /Failed to fetch/);
assert.equal(other, 1, "Not retried");

console.log(`Upload memory checked: memory errors retried after a pause with a clear message; the fingerprint read in pieces equals the whole-file digest at every padding edge; 64 MB in ${Date.now() - started} ms.`);
