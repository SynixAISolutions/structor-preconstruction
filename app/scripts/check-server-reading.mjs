// Uploads read on the server (5 Dec, Marcel's Whittier upload again: "Array buffer allocation failed"). The browser now only
// sends the file; the server reads its pages a batch at a time from byte ranges of the stored copy (lib/pdf-page-text,
// app/api/project-files/read). These checks hold the server's reading to what the browser read before, and the browser's
// asking (readOnServer) to every page once, in order, through retries, halved batches and early stops.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const T = await import("../lib/pdf-page-text.ts");
const L = await import("../lib/local-pdf.ts");
const F = await import("../lib/project-files.ts");
const { PDFDocument, StandardFonts } = await import("pdf-lib");

// A small drawing set: each sheet's number printed large in the title-block corner, a note elsewhere, a second line.
const made = await PDFDocument.create(), font = await made.embedFont(StandardFonts.Helvetica);
// 3 MB of image-like bytes first, so the pages sit past the first megabyte range, as in a real set.
made.context.register(made.context.stream((await import("node:crypto")).randomBytes(3_000_000)));
for (let n = 1; n <= 30; n++) {
  const page = made.addPage([2592, 1728]);
  page.drawText(`GENERAL NOTE ${n}`, { x: 200, y: 1400, size: 18, font });
  page.drawText(`SEE DETAIL ${n}/A-501`, { x: 200, y: 1370, size: 18, font });
  page.drawText(`A-${100 + n}`, { x: 2300, y: 120, size: 48, font });
  page.drawText("A-999", { x: 2300, y: 300, size: 12, font });
}
const bytes = await made.save();
const read = async (begin, end) => bytes.slice(begin, end);

// The server's batch: the pages asked for, clipped to the document, with the sheet number from each title-block corner.
{
  const got = await T.readPdfPages(bytes.length, read, "drawings", 3, 7);
  assert.equal(got.pageCount, 30);
  assert.deepEqual(got.pages.map(p => p.page), [3, 4, 5, 6, 7], "The pages asked for, in order");
  assert.deepEqual(got.sheets.map(s => [s.page, s.sheet]), [[3, "A-103"], [4, "A-104"], [5, "A-105"], [6, "A-106"], [7, "A-107"]], "The largest number in the title-block corner, not the small one above it");
  assert.ok(got.pages[0].text.includes("GENERAL NOTE 3") && got.pages[0].text.includes("SEE DETAIL 3/A-501"), "The page's own text");
  const tail = await T.readPdfPages(bytes.length, read, "manual", 28, 40);
  assert.deepEqual(tail.pages.map(p => p.page), [28, 29, 30], "A batch past the end stops at the last page");
  assert.deepEqual(tail.sheets, [], "A manual's pages have no sheet numbers");

  // The same text, page by page, as the browser read before (lib/local-pdf, every page's text items joined).
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const before = [];
  await L.eachPageInRuns(() => L.openLocalPdf(pdfjs, new Blob([bytes]), { verbosity: 0 }), Array.from({ length: 30 }, (_, i) => i + 1), 1, async (doc, n) => {
    const page = await doc.getPage(n), view = page.getViewport({ scale: 1 });
    before[n - 1] = T.pageReading(n, "drawings", (await page.getTextContent()).items, view.width, view.height);
  });
  const all = await T.readPdfPages(bytes.length, read, "drawings", 1, 30);
  assert.deepEqual(all.pages, before.map(b => b.page), "Every page's text as the browser read it");
  assert.deepEqual(all.sheets, before.map(b => b.sheet), "Every sheet number as the browser read it");
}

// A range the store won't give fails the batch at once; pdf.js on its own would wait for it for ever.
{
  const started = Date.now();
  let calls = 0;
  const broken = (begin, end) => calls++ ? Promise.reject(new Error("The stored file could not be read (403).")) : read(begin, end);
  await assert.rejects(Promise.race([T.readPdfPages(bytes.length, broken, "drawings", 1, 5), new Promise((_, reject) => setTimeout(() => reject(new Error("still waiting")), 10_000))]), /could not be read \(403\)/);
  assert.ok(Date.now() - started < 10_000, "Failed, not left waiting");
}

// The browser asking: every page once, the first batch alone (it gives the page count), then several at a time.
{
  const C = await import("../lib/project-files-client.ts");
  const total = 263;
  const page = n => ({ page: n, text: `page ${n}` });
  const sheet = n => ({ page: n, sheet: `A-${n}`, title: "", date: "" });
  const serve = (first, last, upTo = last) => {
    const end = Math.min(upTo, last, total);
    const pages = Array.from({ length: end - first + 1 }, (_, i) => page(first + i));
    return { pageCount: total, pages, sheets: pages.map(p => sheet(p.page)) };
  };
  const source = { projectId: "p1", docId: "d1", url: "https://x.private.blob.vercel-storage.com/project-files/p1/d1/source.pdf", size: 1, kind: "drawings" };

  const asked = [], progress = [];
  let open = 0, most = 0;
  const got = await C.readOnServer(source, (done, of) => progress.push([done, of]), async (first, last) => {
    asked.push([first, last]); most = Math.max(most, ++open);
    await new Promise(resolve => setTimeout(resolve, 5));
    open--;
    return serve(first, last);
  }, [0, 0]);
  assert.deepEqual(asked[0], [1, F.READ_BATCH_PAGES.drawings], "The first batch is asked for alone");
  assert.ok(asked.every(([first, last]) => last - first + 1 <= F.READ_BATCH_PAGES.drawings && last - first + 1 <= F.MAX_READ_PAGES), "No batch bigger than the server takes");
  assert.equal(most, 3, "Three requests at once after the first");
  assert.deepEqual(got.pages, Array.from({ length: total }, (_, i) => page(i + 1)), "Every page once, in order");
  assert.deepEqual(got.sheets, Array.from({ length: total }, (_, i) => sheet(i + 1)), "Every sheet, in page order");
  assert.deepEqual(progress.at(-1), [total, total], "Progress ends at every page read");

  // A batch that fails twice is asked for a third time; one that keeps failing is split in halves until it reads.
  const tries = new Map();
  const flaky = await C.readOnServer(source, () => {}, async (first, last) => {
    const key = `${first}-${last}`;
    tries.set(key, (tries.get(key) ?? 0) + 1);
    if (first === 26 && tries.get(key) <= 2) throw new Error("Request failed (504).");
    if (first <= 60 && last >= 60 && last - first > 2) throw new Error("Request failed (500).");
    return serve(first, last);
  }, [0, 0]);
  assert.equal(tries.get("26-50"), 3, "Asked again after each failure");
  assert.deepEqual(flaky.pages.map(p => p.page), Array.from({ length: total }, (_, i) => i + 1), "Every page, the failing stretch read in smaller batches");

  // A page that can't be read at all fails the upload with the server's reason.
  await assert.rejects(C.readOnServer(source, () => {}, async (first, last) => {
    if (first <= 40 && last >= 40) throw new Error("Pages 40 to 40 could not be read (bad XRef).");
    return serve(first, last);
  }, [0, 0]), /bad XRef/);

  // The server stops early on pages with a lot of text: the rest of the batch is asked for again.
  const short = [];
  const early = await C.readOnServer({ ...source, kind: "manual" }, () => {}, async (first, last) => { short.push([first, last]); return serve(first, last, first + 9); }, [0, 0]);
  assert.deepEqual(early.pages.map(p => p.page), Array.from({ length: total }, (_, i) => i + 1), "Every page, ten at a time");
  assert.deepEqual(short[1], [11, 110], "The batches go on from the page after the first batch stopped");
  assert.deepEqual(early.sheets, [], "A manual keeps no sheet numbers");
}

// The route reads only the project's own stored copy, and only so many pages at a time; the store's key goes nowhere else.
{
  const { POST } = await import("../app/api/project-files/read/route.ts");
  const fetched = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => { fetched.push(String(args[0])); return new Response("no", { status: 500 }); };
  try {
    const ask = body => POST(new Request("http://x/api/project-files/read", { method: "POST", body: JSON.stringify(body) }));
    const good = { projectId: "proj0001", docId: "doc00001", url: "https://abc.private.blob.vercel-storage.com/project-files/proj0001/doc00001/source.pdf", size: 1000, kind: "drawings", first: 1, last: 25 };
    for (const [bad, why] of [
      [{ ...good, url: "https://evil.example.com/project-files/proj0001/doc00001/source.pdf" }, "another host"],
      [{ ...good, url: "https://abc.private.blob.vercel-storage.com/project-files/other001/doc00001/source.pdf" }, "another project's file"],
      [{ ...good, url: "http://abc.private.blob.vercel-storage.com/project-files/proj0001/doc00001/source.pdf" }, "not https"],
      [{ ...good, last: 101 }, "more than 100 pages"],
      [{ ...good, first: 5, last: 4 }, "an empty range"],
      [{ ...good, kind: "photos" }, "an unknown kind"],
      [{ ...good, projectId: "../x" }, "a bad project id"],
    ]) assert.equal((await ask(bad)).status, 400, `Refused: ${why}`);
    assert.deepEqual(fetched, [], "Nothing fetched for a refused request");
  } finally { globalThis.fetch = realFetch; }
}

console.log("server reading: ok");
