// Green-building lines on every trade's bid form (Danial, 27 Nov). Marcel's 2626 Penn Ave Drywall form ends with nine
// of them: recycled content of the drywall, the studs and the ceiling tile, low-VOC compound and sealants, vacuum
// sanders, materials from within 500 miles, debris sorting for recycling, LEED documentation. No AI reading wrote any:
// they come from Division 01 (on 2626, 01 81 13 Sustainable Design Requirements, the DC Green Construction Code, and
// 01 74 19 Construction Waste Management), which every trade's reading leaves to the General section
// (lib/project-scopes sectionsByTrade). So each trade also reads its project's Division 01 green-building sections,
// for its own part only (lib/scope-reading readTradeScope), and what it writes goes on its own bid form, each line citing
// its page. Pure.

import type { Dropped } from "./ai-jobs";
import type { StoredSection } from "./project-files";

/**
 * Division 01 sections about green building by number: 01 81 xx (sustainable design, IAQ), 01 74 19 (waste), 01 33 29
 * (reporting), 01 61 16 (VOC content limits).
 */
const GREEN_NUMBER = /^01(81\d\d|7419|3329|6116)/;
/** ... or by title, in Division 01 only. */
const GREEN_TITLE = /sustainab|\bgreen (building|construction|code)|\bleed\b|\bwell building|waste management|indoor (air|environmental) quality|\biaq\b|low[- ]emitting|recycl|environmental (product|requirements)|\bvoc\b|volatile organic/i;
const sectionKey = (section: string) => section.replace(/\s+/g, "");

/** The project's Division 01 green-building sections: every trade reads them for its own part. */
export function greenSections<S extends StoredSection>(sections: S[]): S[] {
  return sections.filter(s => {
    const code = sectionKey(s.section);
    return code.startsWith("01") && (GREEN_NUMBER.test(code) || GREEN_TITLE.test(s.title));
  });
}

/** The green sections a trade reads on top of its own: one it already reads as its own is read once, as its own. */
export const greenFor = <S extends StoredSection>(green: S[], own: StoredSection[]): S[] =>
  green.filter(g => !own.some(s => sectionKey(s.section) === sectionKey(g.section)));

/** Pages one trade's green reading sends. */
export const greenPages = (sections: StoredSection[]): number => sections.reduce((n, s) => n + s.last - s.first + 1, 0);

/**
 * What the green reading adds to `trades` trades' readings, for the cost shown before a reading (lib/ai-cost
 * estimateCost, through lib/auto-scope-plan readingWork and Write scopes with AI): every trade reads every green page,
 * a request for every five pages of a section (lib/ai-client PAGES_PER_CALL).
 */
export function greenWork(sections: StoredSection[], trades = 1): { pages: number; requests: number } {
  return { pages: greenPages(sections) * trades, requests: sections.reduce((n, s) => n + Math.ceil((s.last - s.first + 1) / 5), 0) * trades };
}

/**
 * What a trade writes from the green-building sections (the scope job's brief, lib/ai-jobs): its own products' and
 * work's requirements, one line each, the way Marcel's forms list them; never the program, other trades' products or the
 * general contractor's duties. The products to skip are an example for one trade, not a list every trade skips: the
 * brief goes to Flooring and Roofing too.
 */
export function greenBrief(trade: string): string {
  return [
    `These pages are the project's Division 01 green-building requirements, which bind every trade. Write only what they require of ${trade}'s own products and work, one line for each requirement, naming ${trade}'s materials and the limit or standard the pages set:`,
    `- recycled content, regional materials (from within a set distance of the site), environmental product declarations and other certifications for the products ${trade} furnishes;`,
    `- emission and VOC limits for the adhesives, sealants, paints and coatings, flooring, composite wood, insulation, boards and ceiling products ${trade} installs, and the efficiency or water-use ratings of the equipment and fixtures it furnishes;`,
    `- sorting and recycling ${trade}'s own construction waste, and the indoor air quality measures for its work: dust control, and protecting its work and stored materials;`,
    `- the green-building submittals and documentation ${trade} must provide for its products.`,
    `Skip requirements for other trades' products (a drywall contractor skips lamps, flooring and plumbing fixtures), the general contractor's and owner's duties, the building's energy, water and site targets, inspections and testing the contractor schedules, and the program's administration. If nothing on these pages applies to ${trade}, return no findings.`,
  ].join("\n");
}

/** What a trade's green reading did, for the run's notes: the sections read and the lines written from them. */
export function greenNote(trade: string, sections: Pick<StoredSection, "section" | "title">[], written: number, failed: number): Dropped {
  const read = sections.map(s => `${s.section} ${s.title}`.trim()).join(", ");
  const outcome = written ? `${written} line${written === 1 ? "" : "s"} written, each citing its page` : failed ? "no lines written" : "nothing in them applies to this trade";
  return { what: "Green-building sections", reason: `${read} read for ${trade}'s own products and work: ${outcome}${failed ? `; ${failed} request(s) failed` : ""}.` };
}
