/** Some drawing exports title the architectural plan "Floor plan L0" and use L0 in place of an A-series sheet number. */
export function compactFloorPlanTitle(title: string): { sheet: string; level: number; title: string } | null {
  const id = /^(?:FLOOR\s+PLAN\s+(L\d{1,2})|(L\d{1,2})\s+FLOOR\s+PLAN)$/i.exec(title.trim());
  if (!id) return null;
  const sheet = (id[1] ?? id[2]).toUpperCase();
  return { sheet, level: Number(sheet.slice(1)), title: `Floor plan ${sheet}` };
}

/** Read a unique, stand-alone floor plan title from the PDF text. Sheet references and notes do not count. */
export function compactFloorPlanFromText(text: string): ReturnType<typeof compactFloorPlanTitle> {
  const titles = new Map<string, NonNullable<ReturnType<typeof compactFloorPlanTitle>>>();
  for (const line of text.split(/\r?\n/)) {
    const plan = compactFloorPlanTitle(line);
    if (plan) titles.set(plan.sheet, plan);
  }
  return titles.size === 1 ? titles.values().next().value ?? null : null;
}

const namedFloors: Record<string, number> = { GROUND: 1, FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4, FIFTH: 5, SIXTH: 6, SEVENTH: 7, EIGHTH: 8, NINTH: 9, TENTH: 10 };

function floorNumber(label: string): number | undefined {
  const name = label.trim().replace(/^LEVELS?\s+|\s+LEVEL$/g, "");
  // Whittier's lower level is printed "LEVEL U1" and named "LOWER LEVEL": the first level below Level 01.
  const lower = /^U([1-9])$/.exec(name);
  if (lower) return -Number(lower[1]);
  if (name === "LOWER") return -1;
  const basement = /^(?:BASEMENT\s+)?B([1-9]\d?)$/.exec(name);
  if (basement) return -Number(basement[1]);
  const floor = /^L?(\d{1,2})(?:ST|ND|RD|TH)?$/.exec(name);
  return floor ? Number(floor[1]) : namedFloors[name];
}

/** The levels explicitly named by a plan caption or sheet title, including a printed typical-floor range. */
export function printedPlanLevels(title: string): number[] {
  const name = title.toUpperCase().replace(/\(\s*TYP(?:ICAL)?\.?\s*\)/g, "").trim();
  // "2ND-5TH FLOOR PLAN", or the levels after the plan as Whittier prints them: "FLOOR PLAN-OVERALL- LEVEL U1" under a
  // view, "OVERALL PLANS - LOWER LEVEL AND LEVEL 01" as the sheet's title (Marcel, 7 Dec).
  const caption = /^(.*?)\s+FLOOR\s+PLANS?$/.exec(name)
    ?? /^(?:FLOOR\s+PLANS?|OVERALL\s+(?:FLOOR\s+)?PLANS?)(?:\s*[-–:]\s*OVERALL)?\s*[-–:]\s*(.+)$/.exec(name);
  if (!caption) return [];
  const levels: number[] = [];
  for (const label of caption[1].split(/\s*(?:&|,|\/|\bAND\b)\s*/)) {
    const [first, last, extra] = label.split(/\s*(?:[-–—]|\bTO\b|\bTHROUGH\b)\s*/);
    const from = floorNumber(first), to = last === undefined ? from : floorNumber(last);
    if (from === undefined || to === undefined || extra !== undefined || Math.abs(to - from) > 30) return [];
    for (let level = Math.min(from, to); level <= Math.max(from, to); level++) levels.push(level);
  }
  return [...new Set(levels)].sort((a, b) => a - b);
}

/**
 * The floor-plan view caption printed on a sheet, as a title the schematic model reads (lib/schematic-model
 * levelPlanSheets): "AREA PLAN - LEVEL 01" or "FLOOR PLAN-OVERALL- LEVEL 02". Marcel, 6 Dec: Whittier's title blocks were
 * read as "Revision", so its plans were never found though they print their captions. A lower level ("LEVEL U1") is
 * written as basement level B1. Null when the text has no caption that names a floor or area plan and its level.
 */
export function printedPlanCaption(text: string): string | null {
  // A view's caption starts with its drawing number ("A1 FLOOR PLAN - LEVEL 01 - AREA A").
  const captions = text.toUpperCase().split(/\n+/).map(line => line.trim().replace(/\s+/g, " ").replace(/^[A-Z]{1,2}\d{1,2} (?=(?:AREA|FLOOR) PLAN\b)/, ""))
    .filter(line => line.length <= 60 && /^(?:AREA|FLOOR) PLAN\b/.test(line) && /\bLEVEL ?(?:0?\d{1,2}|U\d)\b/.test(line) && !/NOTES|LEGEND|ENLARGED/.test(line));
  // A detail plan before an overall one: two levels on one overall sheet would be read as one. Of the detail plans, the one
  // naming its area: Whittier's title block breaks "AREA PLAN - LEVEL 01" from "- AREA A", and the view's caption has both,
  // so a level's area sheets stay apart (Marcel, 7 Dec: the model used one area of each level).
  const detail = captions.filter(c => !/OVERALL/.test(c));
  const caption = detail.find(c => /\bAREA\s+(?:[A-Z]|\d{1,2}|[A-Z]\d{1,2})(?=\s|[-–—]|$)/.test(c)) ?? detail[0] ?? captions[0];
  if (!caption) return null;
  const lower = /\bLEVEL ?U(\d)\b/.exec(caption);
  return lower ? `LEVEL B${lower[1]} ${caption.replace(lower[0], "").replace(/[-– ]+$/, "").trim()}` : caption;
}
