"use client";

// Reading one trade's scope with the AI (Marcel, 15 Oct: from the project manual and the drawings): its
// specification sections, merged into bid-form lines when the findings run long, and the project's green-building
// sections for its own part (Danial, 27 Nov), then up to six of its drawing sheets with their highlights, the quotes
// the AI read from a sheet's image checked on it with OCR.
// Shared by Write scopes with AI and the automatic run after an upload (lib/auto-scopes), so both read a
// trade the same way.

import { extractDrawingScope, extractTradeScope, chunkPages, type ScopeRunResult } from "./ai-client";
import { checkMemoryLines, consolidateScope, readDrawingNotes } from "./ai-more-client";
import { leaveRemovals, noteBatches, type TradeNote } from "./drawing-notes";
import { keepToPart } from "./part-scope";
import type { Dropped } from "./ai-jobs";
import type { DraftInput } from "./extraction";
import type { PageInput } from "./drawing-flip";
import type { ManualSection } from "./manual-sections";
import type { TradePackage } from "./procurement";
import type { RegisterRow, StoredDocument, VolumeSection } from "./project-files";
import { readPageTextBoxes, readStoredText, renderStoredPage } from "./project-files-client";
import { findInSheetImage } from "./sheet-ocr";
import { checkImageQuotes, pinFindings, type TextBox } from "./text-anchor";
import { NO_COUNTS, type TradeCounts } from "./run-time-left";
import { checkScheduleTags, dropBorrowedTags, isFinishSchedule, leaveOthersItems, type ReadPage, type ScheduleSheet, type TagOwner } from "./finish-schedule";
import { lineCheckDrafts, linesLeft, otherPages, planLineCheck, type CheckPage, type ExistingLine, type LineCheckRequest, type MemoryLine } from "./memory-check";
import { greenBrief, greenFor, greenNote } from "./green-sections";
import { pageFurniture, paragraphBatches, specParagraphs } from "./spec-paragraphs";
import { readSpecParagraphs } from "./spec-paragraphs-client";

/** `counts` says how far the reading is in requests and sheets, for the automatic run's time left (lib/run-time-left). */
export type TradeReadProgress = { note: string; done: number; total: number; counts: TradeCounts };

/** One trade's specification and drawing readings as one run (both documents cited). */
export const mergeRuns = (a: ScopeRunResult, b: ScopeRunResult): ScopeRunResult => {
  const drafts = [...a.input.drafts, ...b.input.drafts];
  return {
    input: { ...a.input, documents: [...a.input.documents, ...b.input.documents.filter(d => !a.input.documents.some(x => x.name === d.name))], drafts, finishedAt: b.input.finishedAt, error: drafts.length ? undefined : a.input.error ?? b.input.error },
    dropped: [...a.dropped, ...b.dropped], failures: [...a.failures, ...b.failures], drawingPages: [...(a.drawingPages ?? []), ...(b.drawingPages ?? [])],
  };
};

/**
 * Reads a trade: its `sections`, each from the specification volume it is in (lib/project-files
 * specificationSections), and its `sheets`, side by side (2 Nov: the sheets waited for the specification, so a big
 * trade's sheet images and their OCR checks, the slowest part of a run, only started once its last page was read).
 * `addFlipPages` puts the sheets that carry a highlight on Drawing Flip (it returns why it couldn't, or null).
 * Resolves to the run to record, specification findings first, or throws when the trade has nothing to read.
 */
export async function readTradeScope(args: {
  pkg: Pick<TradePackage, "id" | "name" | "code">; sections: VolumeSection[]; sheets: RegisterRow[];
  signal: AbortSignal; onProgress: (progress: TradeReadProgress) => void; addFlipPages: (pages: PageInput[]) => string | null;
  /** The contractor's approved memory for this trade (lib/memory contextPack); empty reads as before. */
  memory?: string;
  /**
   * Who carries a section on this project (lib/project-scopes sectionOwners). With it, the trade's finish schedules
   * are checked once both halves are read (lib/finish-schedule checkScheduleTags): its tags no line names get a line,
   * and lines from the schedule for another trade's tags are left to that trade.
   */
  owners?: (section: string) => TagOwner[];
  /** The trade's approved "doesn't carry" lines (lib/memory leftOut), so a finish tag for work it leaves out gets no line. */
  leavesOut?: string[];
  /**
   * Tags the memory borrows from other projects' bid forms (lib/finish-schedule borrowedTags): a line naming one that
   * nothing the trade read prints is left out (dropBorrowedTags).
   */
  borrowed?: Set<string>;
  /**
   * The tag families printed on the project's drawings (lib/finish-schedule tagFamilies over every sheet's text), for
   * that check. Without it the check is skipped: nothing is dropped on what one trade read alone.
   */
  printed?: Set<string>;
  /**
   * Every line the contractor's memory gives this trade (lib/memory-check tradeLines). Each one the reading didn't
   * write is looked for on the pages it read, and written where a page calls for it.
   */
  memoryLines?: MemoryLine[];
  /**
   * Every page of the project's documents (lib/project-pages-client projectCheckPages): the memory lines the trade's own
   * pages don't settle are looked for on the others. Without it they are looked for on the trade's pages only, as before.
   */
  projectPages?: () => Promise<CheckPage[]>;
  /**
   * The trade's notes from the AI's read of every sheet (lib/drawing-notes tradeNotes) on the sheets it doesn't read whole:
   * written into bid-form lines from their text, each highlighted on the note it quotes.
   */
  notes?: TradeNote<StoredDocument>[];
  /** Sections the trade reads only for its part (lib/memory rememberedSections partial): its lines there are install lines (lib/part-scope). */
  partOnly?: string[];
  /**
   * The project's Division 01 green-building sections (lib/green-sections greenSections), read after the trade's own
   * with greenBrief, so its bid form gets its own part of them (Drywall: recycled content of the board, low-VOC joint
   * compound, sorting its scrap), each line citing its page and checked like the rest. A trade they ask nothing of
   * writes nothing from them.
   */
  green?: VolumeSection[];
}): Promise<ScopeRunResult> {
  const { pkg, sections: stored, sheets, signal, memory } = args;
  const green = greenFor(args.green ?? [], stored);
  // Every specification page and drawing sheet the reading read, with its text, for checkTags.
  const readPages: ReadPage[] = [];
  // The same pages with where each is (its section, or its sheet), for the memory check.
  const checkPages: CheckPage[] = [];
  // Both halves report at once: "Reading part 3 of 46 · Reading drawing sheet 2 of 6".
  const notes = { specification: stored.length || green.length ? "Loading section text…" : "", sheets: sheets.length ? "Reading drawing sheets…" : "" };
  const counts: TradeCounts = { ...NO_COUNTS, specDone: !stored.length && !green.length };
  const say = (half: keyof typeof notes, note: string) => { notes[half] = note; args.onProgress({ note: [notes.specification, notes.sheets].filter(Boolean).join(" · "), done: 0, total: 0, counts: { ...counts } }); };
  say("specification", notes.specification);

  async function readSpecification(): Promise<ScopeRunResult | null> {
    let outcome: ScopeRunResult | null = null, greenRun: ScopeRunResult | null = null;
    // One reading per volume, so every finding cites the file its words are in: the trade's own sections, then the
    // green-building sections with their brief, for its own part of them (lib/green-sections). A section whose text has
    // its numbered paragraphs is read paragraph by paragraph, every paragraph decided (lib/spec-paragraphs: the same
    // requirements come out every run); one that hasn't (a scan without numbering) is read a few pages at a time, as before.
    const inVolumes = (list: VolumeSection[], brief?: string) => Promise.all([...Map.groupBy(list, s => s.doc.id).values()].map(async group => {
      const doc = group[0].doc;
      const text = await readStoredText(doc, { first: Math.min(...group.map(s => s.first)), last: Math.max(...group.map(s => s.last)) });
      const sections: ManualSection[] = group.map(s => ({ section: s.section, title: s.title, firstPage: s.first, lastPage: s.last, pages: text.filter(p => p.page >= s.first && p.page <= s.last && p.text.trim()) })).filter(s => s.pages.length);
      // The architect's and project's lines on every page of the volume, and each section's own header lines.
      const furniture = pageFurniture(text.filter(p => p.text.trim()));
      const split = sections.map(s => ({ s, paragraphs: specParagraphs(s.pages, new Set([...furniture, ...pageFurniture(s.pages)]), s.section) }));
      const byParagraph = split.filter(x => x.paragraphs.length).map(x => ({ section: x.s.section, title: x.s.title, paragraphs: x.paragraphs }));
      const asBefore = split.filter(x => !x.paragraphs.length).map(x => x.s);
      const chunks = byParagraph.reduce((n, s) => n + paragraphBatches(s.paragraphs).length, 0) + asBefore.reduce((n, s) => n + chunkPages(s.pages).length, 0);
      return { doc, sections, byParagraph, asBefore, chunks, brief };
    }));
    const volumes = (await Promise.all([inVolumes(stored), inVolumes(green, greenBrief(pkg.name))])).flat();
    for (const { doc, sections } of volumes) for (const s of sections) for (const p of s.pages) {
      readPages.push({ document: doc.name, page: p.page, text: p.text });
      checkPages.push({ document: doc.name, page: p.page, text: p.text, where: s.section, sheet: null });
    }
    let total = volumes.reduce((n, v) => n + v.chunks, 0);
    counts.parts = total;
    let before = 0, asBeforeRun: ScopeRunResult | null = null;
    const mergeInto = (run: ScopeRunResult | null, read: ScopeRunResult) => run ? mergeRuns(run, read) : read;
    for (const { doc, sections, byParagraph, asBefore, chunks, brief } of volumes) {
      if (!sections.length || signal.aborted) continue;
      const progress = (done: number) => { counts.partsDone = before + done; say("specification", `Reading part ${Math.min(before + done + 1, total)} of ${total}`); };
      // Asking again about paragraphs an answer left undecided adds requests: the part count follows.
      const asked = byParagraph.reduce((n, s) => n + paragraphBatches(s.paragraphs).length, 0);
      let again = 0;
      if (byParagraph.length && !signal.aborted) {
        const read = await readSpecParagraphs({ pkg, document: { name: doc.name, pages: doc.pageCount }, sections: byParagraph, brief, memory, signal, onProgress: (done, requests) => {
          if (requests - asked > again) { total += requests - asked - again; again = requests - asked; counts.parts = total; }
          progress(done);
        } });
        if (brief) greenRun = mergeInto(greenRun, read); else outcome = mergeInto(outcome, read);
      }
      if (asBefore.length && !signal.aborted) {
        const read = await extractTradeScope({ pkg, manual: { name: doc.name, pageCount: doc.pageCount }, sections: asBefore, brief, memory, signal, onProgress: done => progress(asked + again + done) });
        if (brief) greenRun = mergeInto(greenRun, read); else asBeforeRun = mergeInto(asBeforeRun, read);
      }
      before += chunks + again;
    }
    // Findings read a few pages at a time are merged into bid-form lines, one line per thing the subcontractor prices.
    // Lines read paragraph by paragraph already are (every paragraph decided, a line for each priced item), and
    // drawing findings are one per item, their highlights pointing at their keys.
    if (asBeforeRun && asBeforeRun.input.drafts.length > 12 && !signal.aborted) {
      say("specification", "Writing bid-form lines…");
      try {
        const lines = await consolidateScope(pkg.name, asBeforeRun.input.drafts, signal, Object.fromEntries(stored.map(s => [s.section, s.title])), (done, asked) => { counts.lines = asked; counts.linesDone = done; });
        asBeforeRun.input = { ...asBeforeRun.input, drafts: lines.drafts };
        if (lines.merged) asBeforeRun.dropped.push({ what: `${lines.merged} paragraph findings`, reason: `Merged into ${lines.drafts.filter(d => d.kind === "scope").length} bid-form lines${lines.dropped ? `; ${lines.dropped} judged boilerplate` : ""}.` });
      } catch (error) {
        asBeforeRun.dropped.push({ what: "Bid-form lines", reason: `Could not merge findings (${error instanceof Error ? error.message : "AI error"}); every paragraph finding is listed.` });
      }
    }
    if (asBeforeRun) outcome = mergeInto(outcome, asBeforeRun);
    // The green lines join after the trade's own as written: their brief already asks for one line per requirement, the
    // way Marcel's forms list them, so they aren't merged like paragraph findings (nine findings would become three
    // lines). A line repeating one of the trade's own is joined to it on the bid form (lib/same-work). Nothing in them for
    // this trade is no failure: a trade they ask nothing of writes nothing.
    if (greenRun) {
      const written = greenRun.input.drafts.length;
      if (!written && !greenRun.failures.length) greenRun.input = { ...greenRun.input, error: undefined };
      greenRun.dropped.push(greenNote(pkg.name, volumes.filter(v => v.brief).flatMap(v => v.sections), written, greenRun.failures.length));
      outcome = outcome ? mergeRuns(outcome, greenRun) : greenRun;
    }
    counts.specDone = true;
    say("specification", "");
    return outcome;
  }

  // The finish schedules this trade read, for checkTags once both halves are in.
  const schedules: { row: RegisterRow; text: string; aspects: Map<number, number> }[] = [];

  async function readSheets(): Promise<ScopeRunResult[]> {
    const runs: ScopeRunResult[] = [];
    let done = 0;
    for (const rows of Map.groupBy(sheets, r => r.doc.id).values()) {
      if (signal.aborted) break;
      const doc = rows[0].doc, aspects = new Map<number, number>();
      const text = await readStoredText(doc, { first: Math.min(...rows.map(r => r.page)), last: Math.max(...rows.map(r => r.page)) });
      for (const row of rows.filter(r => isFinishSchedule(r.title))) schedules.push({ row, text: text.find(p => p.page === row.page)?.text ?? "", aspects });
      for (const row of rows) {
        const pageText = text.find(p => p.page === row.page)?.text ?? "";
        readPages.push({ document: doc.name, page: row.page, text: pageText });
        if (pageText.trim()) checkPages.push({ document: doc.name, page: row.page, text: pageText, where: row.sheet, sheet: row.sheet });
      }
      const drawn = await extractDrawingScope({
        pkg, document: doc.name, pageCount: doc.pageCount, memory, signal, onProgress: d => { counts.sheetsRead = done + d; say("sheets", `Reading drawing sheet ${Math.min(done + d + 1, sheets.length)} of ${sheets.length}`); },
        pages: rows.map(r => ({ page: r.page, sheet: r.sheet, text: text.find(p => p.page === r.page)?.text ?? "" })),
        render: page => renderStoredPage(doc, page, 2000, true).then(r => { aspects.set(page, r.aspect); return { image: r.image }; }),
      });
      done += rows.length;
      counts.sheetsRead = done; counts.sheetsSettled = done;
      // Quotes the AI read from a sheet's image, not its text layer, are looked for on the image with OCR: one
      // that isn't printed there holds its finding back from the bid form (lib/extraction notOnSheet). The sheets are
      // checked side by side, spread over the OCR workers (lib/sheet-ocr).
      const ocr = new Map<string, TextBox[]>();
      await Promise.all((drawn.drawingPages ?? []).map(async p => {
        const quotes = [...new Set(drawn.input.drafts.flatMap(d => d.citations).filter(c => c.verification === "image" && c.document === doc.name && c.page === p.page).map(c => c.quote))];
        if (!quotes.length || signal.aborted) return;
        counts.checks++;
        try {
          const read = await findInSheetImage(doc, p.page, quotes, r => say("sheets", `Checking the AI's quotes on sheet ${p.sheet}: reading the image, part ${r.done + 1} of ${r.total}`), signal);
          ocr.set(p.sheet, read.words);
          drawn.input = { ...drawn.input, drafts: checkImageQuotes(drawn.input.drafts, { document: doc.name, page: p.page }, read.words, read.wholeSheet) };
        } catch (error) {
          drawn.dropped.push({ what: `Quotes read from sheet ${p.sheet}'s image`, reason: `Not checked on the sheet (${error instanceof Error ? error.message : "OCR failed"}); check them against the sheet yourself.` });
        }
        counts.checksDone++;
        say("sheets", notes.sheets);
      }));
      // Marks go where the cited words are printed; the AI's own outlines stay only where the text can't place them.
      const boxes = new Map<string, TextBox[]>();
      await Promise.all((drawn.drawingPages ?? []).map(async p => { try { boxes.set(p.sheet, await readPageTextBoxes(doc, p.page)); } catch { /* no text layer: outlines stay approximate */ } }));
      // Text-first, like Wyre (28 Oct): a highlight sits on the printed words or isn't made; the AI's outline alone is dropped.
      drawn.input = { ...drawn.input, drafts: pinFindings(drawn.input.drafts, boxes, ocr, false) };
      const highlighted = new Set(drawn.input.drafts.filter(d => d.kind === "region").map(d => (d as { sheet: string }).sheet));
      const flipError = args.addFlipPages((drawn.drawingPages ?? []).filter(p => highlighted.has(p.sheet)).map(p => ({ sheet: p.sheet, title: rows.find(r => r.page === p.page)?.title ?? p.sheet, discipline: rows.find(r => r.page === p.page)?.discipline ?? "", revision: "", documentId: doc.id, documentName: doc.name, pageNumber: p.page, aspect: aspects.get(p.page) })));
      if (flipError) drawn.dropped.push({ what: "Drawing highlights", reason: flipError });
      runs.push(drawn);
    }
    say("sheets", "");
    return runs;
  }

  /**
   * The tag checks (lib/finish-schedule) over every line the trade's reading wrote: lines naming a tag borrowed from
   * another project go, then the finish schedules add this trade's tags no line names.
   */
  async function checkTags(outcome: ScopeRunResult): Promise<void> {
    // A reading that failed outright stays failed: legend lines alone would make it look done.
    if (outcome.input.error && !outcome.input.drafts.length) return;
    if (args.borrowed?.size && args.printed) {
      const kept = dropBorrowedTags({ drafts: outcome.input.drafts, pkg, pages: readPages, printed: args.printed, borrowed: args.borrowed });
      outcome.dropped.push(...kept.dropped);
      outcome.input = { ...outcome.input, drafts: kept.drafts };
    }
    const read: ScheduleSheet[] = schedules.filter(s => s.text.trim()).map(s => ({ document: s.row.doc.name, page: s.row.page, sheet: s.row.sheet, text: s.text }));
    if (!read.length || !args.owners) return;
    const checked = checkScheduleTags({ drafts: outcome.input.drafts, pkg, schedules: read, owners: args.owners, leavesOut: args.leavesOut });
    outcome.dropped.push(...checked.dropped);
    outcome.input = { ...outcome.input, drafts: checked.drafts };
    if (!checked.added.length) return;
    // Each added line is highlighted on its printed row, and its sheet goes on Drawing Flip.
    const boxes = new Map<string, TextBox[]>();
    await Promise.all(schedules.map(async s => { try { boxes.set(s.row.sheet, await readPageTextBoxes(s.row.doc, s.row.page)); } catch { /* no text layer: no highlight */ } }));
    const added = pinFindings(checked.added, boxes, new Map(), false);
    outcome.input = { ...outcome.input, drafts: [...checked.drafts, ...added] };
    const tags = checked.added.map(d => d.kind === "scope" ? d.title.replace(/^Include (\S+).*$/, "$1") : "").filter(Boolean);
    outcome.dropped.push({ what: "Finish legend", reason: `Added a line for ${tags.join(", ")}: the legend lists ${tags.length === 1 ? "it" : "them"} for this trade and no line named ${tags.length === 1 ? "it" : "them"}.` });
    const highlighted = new Set(added.filter(d => d.kind === "region").map(d => (d as { sheet: string }).sheet));
    const flipError = args.addFlipPages(schedules.filter(s => highlighted.has(s.row.sheet)).map(s => ({ sheet: s.row.sheet, title: s.row.title, discipline: s.row.discipline ?? "", revision: "", documentId: s.row.doc.id, documentName: s.row.doc.name, pageNumber: s.row.page, aspect: s.aspects.get(s.row.page) })));
    if (flipError) outcome.dropped.push({ what: "Finish legend highlights", reason: flipError });
  }

  /**
   * The contractor's lines for this trade (lib/memory-check), each the reading didn't write looked for on the pages it
   * read, then each those pages didn't settle on the project's other pages (`projectPages`): written where a page calls
   * for it, with the page's words; the rest reported, never written.
   */
  async function checkLines(outcome: ScopeRunResult): Promise<void> {
    const lines = args.memoryLines ?? [];
    if (!lines.length || (outcome.input.error && !outcome.input.drafts.length)) return;
    const written = (): ExistingLine[] => outcome.input.drafts.flatMap(d => d.kind === "scope" ? [{ text: `${d.title} ${d.detail}`, source: d.source, cites: d.citations.map(c => `${c.document}#${c.page}`) }] : []);
    const plan = planLineCheck(lines, checkPages, written());
    const tally = { found: 0, elsewhere: 0, failed: 0, leftToOthers: 0 };
    const answered = new Set<string>();
    // One round: the lines found are added, except an item another trade carries here, which is left to it (toilet
    // partitions on Whittier, lib/finish-schedule).
    const check = async (requests: LineCheckRequest[], note: string): Promise<number> => {
      if (!requests.length) return 0;
      say("specification", `${note}…`);
      const checked = await checkMemoryLines(pkg, requests, signal, (done, total) => say("specification", `${note}: ${Math.min(done + 1, total)} of ${total}`));
      for (const answer of checked.answers) for (const f of answer.found) answered.add(f.line);
      const drafts = lineCheckDrafts(checked.answers, pkg.id, written());
      const others = args.owners ? leaveOthersItems({ drafts, pkg, reads: stored.map(s => s.section), owners: args.owners }) : { drafts, dropped: [] };
      tally.failed += checked.failed; tally.leftToOthers += others.dropped.length;
      // A run lists every file its findings cite (lib/extraction recordRun refuses the run otherwise: 2626, 1 Dec, a line
      // citing a sheet of the civil set): a line from a page of the rest of the project brings its file in, with its page count.
      const listed = new Set(outcome.input.documents.map(d => d.name));
      const fileSize = new Map(requests.flatMap(r => r.pages).flatMap(p => p.documentPages ? [[p.document, p.documentPages] as const] : []));
      const citable = others.drafts.filter(d => d.citations.every(c => listed.has(c.document) || fileSize.has(c.document)));
      for (const d of others.drafts.filter(d => !citable.includes(d))) outcome.dropped.push({ what: (d.kind === "scope" ? d.title : "A finding").slice(0, 80), reason: "It cites a file this reading can't list, so it isn't on the bid form." });
      const files = [...new Set(citable.flatMap(d => d.citations.map(c => c.document)))].filter(name => !listed.has(name)).map(name => ({ name, pages: fileSize.get(name)! }));
      outcome.input = { ...outcome.input, documents: [...outcome.input.documents, ...files], drafts: [...outcome.input.drafts, ...citable] };
      outcome.dropped.push(...checked.dropped, ...others.dropped);
      return citable.length;
    };
    let wider = false, unplaced = plan.unplaced.length;
    try {
      tally.found = await check(plan.requests, "Checking your bid-form lines on this project");
      // What the trade's own pages didn't settle, on the project's other pages: a section another package reads (2626's
      // insulation went to Waterproofing), Division 01's green building, the sheets this trade wasn't given.
      const left = linesLeft(lines, plan, answered);
      if (left.length && args.projectPages && !signal.aborted) {
        const elsewhere = planLineCheck(left, otherPages(await args.projectPages(), checkPages, pkg.code), written());
        wider = true; unplaced = elsewhere.unplaced.length;
        tally.elsewhere = await check(elsewhere.requests, "Looking for your bid-form lines on the rest of the project");
      }
    } catch (error) {
      if (signal.aborted) return;
      outcome.dropped.push({ what: "Your bid-form lines", reason: `Not checked on this project (${error instanceof Error ? error.message : "AI error"}).` });
      return;
    } finally { say("specification", ""); }
    const notFound = Math.max(0, lines.length - plan.covered - tally.found - tally.elsewhere - tally.leftToOthers);
    outcome.dropped.push({ what: "Your bid-form lines", reason: `${lines.length} lines from your bid forms and scope checklists checked against ${wider ? "this project's documents" : "the pages read"}: ${plan.covered} already written, ${tally.found} found on the pages this trade read and added with their quotes, ${wider ? `${tally.elsewhere} found elsewhere in the project and added, ` : ""}${tally.leftToOthers ? `${tally.leftToOthers} left to the trade that carries the item on this project, ` : ""}${notFound} not called for ${wider ? "in the project's documents" : "on these pages"}${unplaced ? ` (${unplaced} of them on no page at all)` : ""}${tally.failed ? `; ${tally.failed} check request(s) failed` : ""}.` });
  }

  /**
   * The trade's notes on every other sheet (lib/drawing-notes), after the specification and its own sheets, so the lines
   * those wrote are already on the bid form and aren't written again. Each line cites the notes it was written from, and
   * its highlight sits on them.
   */
  async function readNotes(outcome: ScopeRunResult | null): Promise<ScopeRunResult | null> {
    const notes = args.notes ?? [];
    if (!notes.length || signal.aborted) return outcome;
    const startedAt = new Date().toISOString();
    const drafts: DraftInput[] = [], dropped: Dropped[] = [], documents: { name: string; pages: number }[] = [];
    let failed = 0, model = "";
    for (const group of Map.groupBy(notes, n => n.doc.id).values()) {
      if (signal.aborted) break;
      const doc = group[0].doc;
      documents.push({ name: doc.name, pages: doc.pageCount });
      const existing = [...(outcome?.input.drafts ?? []), ...drafts].flatMap(d => d.kind === "scope" ? [d.title] : []);
      const batches = noteBatches(group).map(b => b.map(n => ({ sheet: n.sheet, title: n.title, page: n.page, lines: n.lines })));
      const read = await readDrawingNotes(pkg, doc.name, batches, existing, memory, signal, (done, total) => say("sheets", `Reading this trade's notes on ${group.length} more sheets: part ${Math.min(done + 1, total)} of ${total}`));
      failed += read.failed; model = read.model || model; dropped.push(...read.dropped);
      for (const n of group) {
        const text = n.lines.join("\n");
        readPages.push({ document: doc.name, page: n.page, text });
        checkPages.push({ document: doc.name, page: n.page, text, where: n.sheet, sheet: n.sheet });
      }
      // Each line's highlight on the note it quotes, where the sheet's text layer prints it.
      const cited = new Set(read.drafts.flatMap(d => d.citations.map(c => c.sheet ?? "")));
      const boxes = new Map<string, TextBox[]>();
      await Promise.all(group.filter(n => cited.has(n.sheet)).map(async n => { try { boxes.set(n.sheet, await readPageTextBoxes(doc, n.page)); } catch { /* no text layer: no highlight */ } }));
      // Removal shown only on the demolition sheets is the demolition trade's (lib/drawing-notes leaveRemovals).
      const demolition = args.owners?.("02 41 19").find(o => o.id !== pkg.id) ?? null;
      const kept = leaveRemovals(pinFindings(read.drafts, boxes, new Map(), false), pkg, group, demolition);
      dropped.push(...kept.dropped);
      const pinned = kept.drafts;
      drafts.push(...pinned);
      const highlighted = new Set(pinned.filter(d => d.kind === "region").map(d => (d as { sheet: string }).sheet));
      const flipError = args.addFlipPages(group.filter(n => highlighted.has(n.sheet)).map(n => ({ sheet: n.sheet, title: n.title, discipline: "", revision: "", documentId: doc.id, documentName: doc.name, pageNumber: n.page })));
      if (flipError) dropped.push({ what: "Drawing highlights", reason: flipError });
    }
    say("sheets", "");
    const written = drafts.filter(d => d.kind === "scope").length;
    dropped.push({ what: "Notes on every sheet", reason: `${pkg.name}'s notes on ${notes.length} more sheets (${notes.reduce((n, x) => n + x.lines.length, 0)} notes) read: ${written} lines written, each with the notes it quotes${failed ? `; ${failed} request(s) failed` : ""}.` });
    const run: ScopeRunResult = { input: { packageIds: [pkg.id], engine: { mode: "live", model: model || "unknown" }, documents, startedAt, finishedAt: new Date().toISOString(), drafts, ...(drafts.length ? {} : { error: "No lines were written from the notes." }) }, dropped, failures: [] };
    return outcome ? mergeRuns(outcome, run) : run;
  }

  const [specification, drawings] = await Promise.all([stored.length || green.length ? readSpecification() : null, sheets.length ? readSheets() : []]);
  const outcome = await readNotes(drawings.reduce<ScopeRunResult | null>((run, drawn) => run ? mergeRuns(run, drawn) : drawn, specification));
  if (!outcome) throw new Error("This trade has no specification sections or drawing sheets to read.");
  if (!signal.aborted) await checkTags(outcome);
  if (!signal.aborted) await checkLines(outcome);
  // Every line from a section the trade reads only in part is an install line (lib/part-scope).
  const part = keepToPart(outcome.input.drafts, pkg, args.partOnly ?? []);
  if (part.dropped.length || part.rewritten) {
    outcome.input = { ...outcome.input, drafts: part.drafts };
    outcome.dropped.push(...part.dropped);
    if (part.rewritten) outcome.dropped.push({ what: "Install-only sections", reason: `${part.rewritten} "furnish and install" line${part.rewritten === 1 ? "" : "s"} from sections ${pkg.name} reads only for its part became install lines, furnished by others.` });
  }
  return outcome;
}
