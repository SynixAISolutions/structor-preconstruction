// The Revit model as IFC (roadmap: "the Revit model, as IFC, beside the drawings"; Marcel, 4 Dec 2026: he exports IFC
// from Revit). An IFC file is STEP text: one entity per statement, "#12=IFCWALL('guid',#5,'Name',...);". Structor reads
// it as it streams in and keeps only what the takeoff needs, never the geometry that makes up most of the file: each
// building element with its class, type, level and tag, and its quantities, from the base quantities (Qto_…) Revit
// writes when "Export base quantities" is on, else from the dimensions in its property sets. Quantities come out in
// feet (LF, SF, CF) whatever units the model was drawn in. Grouped by class, type and level, it is a model takeoff that
// a trade's estimate can price. Pure apart from the streaming reader at the end.

// ── STEP values ──

export type StepValue = string | number | boolean | null | StepRef | StepEnum | StepTyped | StepValue[];
export type StepRef = { ref: number };
export type StepEnum = { enum: string };
export type StepTyped = { type: string; value: StepValue };
export type StepEntity = { id: number; type: string; args: StepValue[] };

const isRef = (v: StepValue): v is StepRef => typeof v === "object" && v !== null && !Array.isArray(v) && "ref" in v;
const isTyped = (v: StepValue): v is StepTyped => typeof v === "object" && v !== null && !Array.isArray(v) && "type" in v;
const isEnum = (v: StepValue): v is StepEnum => typeof v === "object" && v !== null && !Array.isArray(v) && "enum" in v;

/** STEP strings escape non-ASCII as \X2\00E9\X0\ (UTF-16 hex) or \X\E9 (one ISO 8859-1 byte); '' is a quote. */
export function decodeStepString(raw: string): string {
  return raw
    .replace(/\\X2\\((?:[0-9A-Fa-f]{4})+)\\X0\\/g, (_m, hex: string) => String.fromCharCode(...(hex.match(/.{4}/g) ?? []).map(h => parseInt(h, 16))))
    .replace(/\\X\\([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\S\\(.)/g, (_m, ch: string) => String.fromCharCode(ch.charCodeAt(0) + 128))
    .replace(/''/g, "'");
}

/** The parameter list of one entity, "('a',#5,$,(1.,2.),.T.,IFCLABEL('x'))", as values. */
export function parseArgs(text: string): StepValue[] {
  let i = 0;
  const skip = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  function value(): StepValue {
    skip();
    const ch = text[i];
    if (ch === "(") { i++; const list: StepValue[] = []; skip(); if (text[i] === ")") { i++; return list; } for (;;) { list.push(value()); skip(); if (text[i] === ",") { i++; continue; } if (text[i] === ")") { i++; return list; } throw new Error(`Bad list at ${i}`); } }
    if (ch === "'") {
      i++; let out = "";
      for (;;) {
        const next = text.indexOf("'", i);
        if (next < 0) throw new Error("Unclosed string");
        if (text[next + 1] === "'") { out += text.slice(i, next + 2); i = next + 2; continue; }
        out += text.slice(i, next); i = next + 1; break;
      }
      return decodeStepString(out);
    }
    if (ch === "$" || ch === "*") { i++; return null; }
    if (ch === "#") { const m = /^#(\d+)/.exec(text.slice(i)); i += m![0].length; return { ref: Number(m![1]) }; }
    if (ch === ".") { const end = text.indexOf(".", i + 1); const name = text.slice(i + 1, end); i = end + 1; return name === "T" ? true : name === "F" ? false : name === "U" ? null : { enum: name }; }
    const number = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(text.slice(i, i + 40));
    if (number) { i += number[0].length; return Number(number[0]); }
    const typed = /^([A-Z][A-Z0-9_]*)\s*\(/.exec(text.slice(i, i + 80));
    if (typed) { i += typed[0].length - 1; const inner = value() as StepValue[]; return { type: typed[1], value: inner.length === 1 ? inner[0] : inner }; }
    throw new Error(`Unexpected "${text.slice(i, i + 12)}"`);
  }
  const all = value();
  return Array.isArray(all) ? all : [all];
}

/** "#12=IFCWALL(...)" → its id, type and the raw parameter text; null for anything else. */
export function splitStatement(statement: string): { id: number; type: string; args: string } | null {
  const m = /^\s*#(\d+)\s*=\s*([A-Z][A-Z0-9_]*)\s*(\([\s\S]*\))\s*$/.exec(statement.replace(/^\s*(?:\/\*[\s\S]*?\*\/\s*)+/, ""));
  return m ? { id: Number(m[1]), type: m[2], args: m[3] } : null;
}

// ── What the takeoff keeps ──

/** Building elements, by IFC class, with the name an estimator knows them by. */
export const ELEMENT_CLASSES: Record<string, string> = {
  IFCWALL: "Walls", IFCWALLSTANDARDCASE: "Walls", IFCWALLELEMENTEDCASE: "Walls", IFCCURTAINWALL: "Curtain walls",
  IFCSLAB: "Floors and slabs", IFCROOF: "Roofs", IFCCOVERING: "Finishes (coverings)", IFCCEILING: "Ceilings",
  IFCDOOR: "Doors", IFCWINDOW: "Windows", IFCCOLUMN: "Columns", IFCBEAM: "Beams", IFCMEMBER: "Members",
  IFCPLATE: "Plates and panels", IFCFOOTING: "Footings", IFCPILE: "Piles", IFCSTAIR: "Stairs", IFCSTAIRFLIGHT: "Stairs",
  IFCRAMP: "Ramps", IFCRAMPFLIGHT: "Ramps", IFCRAILING: "Railings", IFCSPACE: "Rooms and spaces",
  IFCFURNISHINGELEMENT: "Furniture", IFCFURNITURE: "Furniture", IFCBUILDINGELEMENTPROXY: "Other elements",
  IFCDUCTSEGMENT: "Ducts", IFCDUCTFITTING: "Duct fittings", IFCPIPESEGMENT: "Pipes", IFCPIPEFITTING: "Pipe fittings",
  IFCFLOWSEGMENT: "Ducts and pipes", IFCFLOWFITTING: "Fittings", IFCFLOWTERMINAL: "Fixtures and terminals",
  IFCAIRTERMINAL: "Air terminals", IFCSANITARYTERMINAL: "Plumbing fixtures", IFCLIGHTFIXTURE: "Light fixtures",
  IFCELECTRICAPPLIANCE: "Electrical equipment", IFCOUTLET: "Outlets", IFCSWITCHINGDEVICE: "Switches",
  IFCFIRESUPPRESSIONTERMINAL: "Sprinklers", IFCCABLECARRIERSEGMENT: "Cable trays and conduit", IFCFLOWCONTROLLER: "Valves and dampers",
  IFCENERGYCONVERSIONDEVICE: "Mechanical equipment", IFCFLOWMOVINGDEVICE: "Pumps and fans", IFCTRANSPORTELEMENT: "Elevators",
};
const KEEP = new Set([
  ...Object.keys(ELEMENT_CLASSES), "IFCBUILDINGSTOREY", "IFCRELCONTAINEDINSPATIALSTRUCTURE", "IFCRELDEFINESBYTYPE", "IFCRELDEFINESBYPROPERTIES",
  "IFCELEMENTQUANTITY", "IFCQUANTITYLENGTH", "IFCQUANTITYAREA", "IFCQUANTITYVOLUME", "IFCQUANTITYCOUNT", "IFCQUANTITYWEIGHT",
  "IFCPROPERTYSET", "IFCPROPERTYSINGLEVALUE", "IFCUNITASSIGNMENT", "IFCSIUNIT", "IFCCONVERSIONBASEDUNIT", "IFCPROJECT",
]);
/** Kept for its name: any IFC type object (IFCWALLTYPE, IFCDOORSTYLE…). */
const isTypeClass = (type: string) => /TYPE$|STYLE$/.test(type) && type !== "IFCPROPERTYSET";

/** Whether a statement's entity is one the takeoff reads (everything geometric is passed over unparsed). */
export const keepsEntity = (type: string) => KEEP.has(type) || isTypeClass(type);

/** Revit writes every parameter of every element as a property: only the measurements and their sets are kept. */
const DIMENSION_PROPERTY = /^(?:net|gross|outer|total)?\s*(?:side\s*)?(?:area|volume|length|perimeter|surface\s*area|floor\s*area)$/i;
const DIMENSION_SET = /dimension|quantit|qto/i;

/** Whether to keep a statement, from its head alone: cheap enough to run on every line of a large model. */
export function keepsStatement(type: string, statement: string): boolean {
  if (type === "IFCPROPERTYSINGLEVALUE") { const m = /=\s*IFCPROPERTYSINGLEVALUE\s*\(\s*'([^']*)'/.exec(statement); return Boolean(m && DIMENSION_PROPERTY.test(m[1].trim())); }
  if (type === "IFCPROPERTYSET") { const m = /=\s*IFCPROPERTYSET\s*\(\s*'[^']*'\s*,\s*[^,]*,\s*'([^']*)'/.exec(statement); return Boolean(m && DIMENSION_SET.test(m[1])); }
  return keepsEntity(type);
}

/** A statement without the comments before it ("/* … *\/"). */
const uncommented = (statement: string) => statement.replace(/^\s*(?:\/\*[\s\S]*?\*\/\s*)+/, "");

// ── Units ──

export type UnitScale = { length: number; area: number; volume: number; lengthName: string };
const PREFIX: Record<string, number> = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 100, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 0.001, MICRO: 1e-6, NANO: 1e-9 };
const M_TO_FT = 3.280839895013123;

/** How to turn the model's lengths, areas and volumes into feet, square feet and cubic feet. */
export function unitScale(entities: ReadonlyMap<number, StepEntity>): UnitScale {
  const scale: UnitScale = { length: M_TO_FT, area: M_TO_FT ** 2, volume: M_TO_FT ** 3, lengthName: "metre" };
  const project = [...entities.values()].find(e => e.type === "IFCPROJECT");
  const assignment = project && isRef(project.args[8]) ? entities.get(project.args[8].ref) : [...entities.values()].find(e => e.type === "IFCUNITASSIGNMENT");
  const units = assignment && Array.isArray(assignment.args[0]) ? assignment.args[0] : [];
  for (const u of units) {
    const unit = isRef(u) ? entities.get(u.ref) : undefined;
    if (!unit) continue;
    const kind = isEnum(unit.args[1]) ? unit.args[1].enum : null;
    if (unit.type === "IFCSIUNIT") {
      const prefix = isEnum(unit.args[2]) ? PREFIX[unit.args[2].enum] ?? 1 : 1;
      if (kind === "LENGTHUNIT") { scale.length = prefix * M_TO_FT; scale.lengthName = `${isEnum(unit.args[2]) ? unit.args[2].enum.toLowerCase() : ""}metre`; }
      if (kind === "AREAUNIT") scale.area = prefix ** 2 * M_TO_FT ** 2;
      if (kind === "VOLUMEUNIT") scale.volume = prefix ** 3 * M_TO_FT ** 3;
    } else if (unit.type === "IFCCONVERSIONBASEDUNIT") {
      const name = String(unit.args[2] ?? "").toUpperCase();
      const feet = /INCH/.test(name) ? 1 / 12 : /FOOT|FEET/.test(name) ? 1 : /YARD/.test(name) ? 3 : null;
      if (feet === null) continue;
      if (kind === "LENGTHUNIT") { scale.length = feet; scale.lengthName = name.toLowerCase(); }
      if (kind === "AREAUNIT") scale.area = feet ** 2;
      if (kind === "VOLUMEUNIT") scale.volume = feet ** 3;
    }
  }
  return scale;
}

// ── The model takeoff ──

export type ElementQuantities = { length?: number; area?: number; volume?: number; count?: number };
export type IfcElement = { id: number; guid: string; ifcClass: string; group: string; name: string; type: string; tag: string; level: string; quantities: ElementQuantities };
/** One line of the model takeoff: a group, a type and a level, with how many and how much. */
export type IfcTakeoffRow = { key: string; group: string; type: string; level: string; count: number; length: number | null; area: number | null; volume: number | null; tags: string[] };
export type IfcModel = { fileName: string; schema: string; units: string; elements: number; rows: IfcTakeoffRow[]; levels: string[]; readAt: string; withQuantities: number };

const text = (v: StepValue | undefined): string => typeof v === "string" ? v.trim() : isTyped(v ?? null) ? text((v as StepTyped).value) : "";
const num = (v: StepValue | undefined): number | null => typeof v === "number" ? v : isTyped(v ?? null) ? num((v as StepTyped).value) : null;
const refs = (v: StepValue | undefined): number[] => Array.isArray(v) ? v.filter(isRef).map(r => r.ref) : isRef(v ?? null) ? [(v as StepRef).ref] : [];

/** The quantity names Revit and the IFC base quantities use, in order of preference, per measure. */
const LENGTH_NAMES = ["length", "netlength", "grosslength", "perimeter"];
const AREA_NAMES = ["netsidearea", "netarea", "netfloorarea", "grosssidearea", "grossarea", "grossfloorarea", "area", "netsurfacearea", "outersurfacearea", "crosssectionarea"];
const VOLUME_NAMES = ["netvolume", "grossvolume", "volume"];
const pick = (found: Map<string, number>, names: string[]) => { for (const n of names) if (found.has(n)) return found.get(n)!; return undefined; };

/** Every building element of the model, with its type, level, tag and quantities in feet. */
export function modelElements(entities: ReadonlyMap<number, StepEntity>): IfcElement[] {
  const scale = unitScale(entities);
  const typeOf = new Map<number, string>(), levelOf = new Map<number, string>();
  const measured = new Map<number, { q: Map<string, number>; p: Map<string, number> }>();
  const slot = (id: number) => { let s = measured.get(id); if (!s) measured.set(id, s = { q: new Map(), p: new Map() }); return s; };
  for (const e of entities.values()) {
    if (e.type === "IFCRELDEFINESBYTYPE") {
      const type = isRef(e.args[5]) ? entities.get(e.args[5].ref) : undefined;
      const name = type ? text(type.args[2]) : "";
      if (name) for (const id of refs(e.args[4])) typeOf.set(id, name);
    } else if (e.type === "IFCRELCONTAINEDINSPATIALSTRUCTURE") {
      const storey = isRef(e.args[5]) ? entities.get(e.args[5].ref) : undefined;
      const name = storey?.type === "IFCBUILDINGSTOREY" ? text(storey.args[2]) || text(storey.args[7]) : "";
      if (name) for (const id of refs(e.args[4])) levelOf.set(id, name);
    } else if (e.type === "IFCRELDEFINESBYPROPERTIES") {
      const def = isRef(e.args[5]) ? entities.get(e.args[5].ref) : undefined;
      if (!def) continue;
      if (def.type === "IFCELEMENTQUANTITY") {
        for (const qid of refs(def.args[5])) {
          const q = entities.get(qid);
          if (!q) continue;
          const name = text(q.args[0]).toLowerCase().replace(/[^a-z]/g, "");
          const value = num(q.args[3]);
          if (value === null) continue;
          const converted = q.type === "IFCQUANTITYLENGTH" ? value * scale.length : q.type === "IFCQUANTITYAREA" ? value * scale.area : q.type === "IFCQUANTITYVOLUME" ? value * scale.volume : value;
          const key = q.type === "IFCQUANTITYLENGTH" ? `l:${name}` : q.type === "IFCQUANTITYAREA" ? `a:${name}` : q.type === "IFCQUANTITYVOLUME" ? `v:${name}` : q.type === "IFCQUANTITYCOUNT" ? `c:${name}` : `w:${name}`;
          for (const id of refs(e.args[4])) slot(id).q.set(key, converted);
        }
      } else if (def.type === "IFCPROPERTYSET" && DIMENSION_SET.test(text(def.args[2]))) {
        // Revit without base quantities: "PSet_Revit_Dimensions" carries Area, Volume, Length, typed as measures.
        for (const pid of refs(def.args[4])) {
          const p = entities.get(pid);
          if (!p || p.type !== "IFCPROPERTYSINGLEVALUE" || !isTyped(p.args[2])) continue;
          const name = text(p.args[0]).toLowerCase().replace(/[^a-z]/g, "");
          const value = num(p.args[2]);
          if (value === null) continue;
          const measure = (p.args[2] as StepTyped).type;
          const key = /AREAMEASURE/.test(measure) ? `a:${name}` : /VOLUMEMEASURE/.test(measure) ? `v:${name}` : /LENGTHMEASURE/.test(measure) ? `l:${name}` : null;
          if (!key) continue;
          const converted = key[0] === "a" ? value * scale.area : key[0] === "v" ? value * scale.volume : value * scale.length;
          for (const id of refs(e.args[4])) slot(id).p.set(key, converted);
        }
      }
    }
  }
  const out: IfcElement[] = [];
  for (const e of entities.values()) {
    const group = ELEMENT_CLASSES[e.type];
    if (!group) continue;
    const found = measured.get(e.id);
    const all = new Map<string, number>([...(found?.p ?? []), ...(found?.q ?? [])]);
    const by = (prefix: string) => new Map([...all].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(2), v]));
    const quantities: ElementQuantities = {};
    const length = pick(by("l:"), LENGTH_NAMES), area = pick(by("a:"), AREA_NAMES), volume = pick(by("v:"), VOLUME_NAMES), count = pick(by("c:"), ["count"]);
    if (length !== undefined) quantities.length = length;
    if (area !== undefined) quantities.area = area;
    if (volume !== undefined) quantities.volume = volume;
    if (count !== undefined) quantities.count = count;
    // Revit names an element "Family:Type:12345"; its type object, when there is one, is the cleaner name.
    const name = text(e.args[2]);
    // A room is its number and name ("101 · Lounge"); its "tag" slot holds the name.
    const room = e.type === "IFCSPACE";
    const type = room ? [name, text(e.args[7])].filter(Boolean).join(" · ") || "(no name)" : typeOf.get(e.id) || text(e.args[4]) || name.replace(/:\d+$/, "") || "(no type)";
    out.push({ id: e.id, guid: text(e.args[0]), ifcClass: e.type, group, name, type, tag: room ? "" : text(e.args[7]), level: levelOf.get(e.id) ?? "No level", quantities });
  }
  return out;
}

const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

/** The model takeoff: elements grouped by class, type and level, their quantities summed. */
export function modelTakeoff(elements: readonly IfcElement[]): IfcTakeoffRow[] {
  type Sum = { group: string; type: string; level: string; count: number; tags: string[]; length: number | null; area: number | null; volume: number | null };
  const add = (total: number | null, value: number | undefined) => value === undefined ? total : (total ?? 0) + value;
  const sums = new Map<string, Sum>();
  for (const e of elements) {
    const key = `${e.group}|${e.type}|${e.level}`;
    const row = sums.get(key) ?? { group: e.group, type: e.type, level: e.level, count: 0, tags: [], length: null, area: null, volume: null };
    sums.set(key, {
      ...row, count: row.count + (e.quantities.count ?? 1),
      length: add(row.length, e.quantities.length), area: add(row.area, e.quantities.area), volume: add(row.volume, e.quantities.volume),
      tags: e.tag && row.tags.length < 50 && !row.tags.includes(e.tag) ? [...row.tags, e.tag] : row.tags,
    });
  }
  const order = Object.values(ELEMENT_CLASSES).filter((g, i, all) => all.indexOf(g) === i);
  const r1 = (n: number | null) => n === null ? null : round(n);
  return [...sums].map(([key, r]) => ({ key, ...r, length: r1(r.length), area: r1(r.area), volume: r1(r.volume) }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.type.localeCompare(b.type) || a.level.localeCompare(b.level, undefined, { numeric: true }));
}

/** The quantity a takeoff row prices by: walls by area, railings by length, doors by count… */
export function pricingQuantity(row: IfcTakeoffRow): { value: number; unit: string } {
  const byArea = /Walls|Curtain|Floors|Roofs|Finishes|Ceilings|Plates|Rooms/.test(row.group);
  const byLength = /Railings|Beams|Members|Ducts|Pipes|Cable/.test(row.group);
  const byVolume = /Footings|Piles|Columns/.test(row.group);
  if (byArea && row.area !== null) return { value: row.area, unit: "SF" };
  if (byLength && row.length !== null) return { value: row.length, unit: "LF" };
  if (byVolume && row.volume !== null) return { value: round(row.volume / 27, 2), unit: "CY" };
  return { value: row.count, unit: "EA" };
}

/** Reads a whole IFC text (a test file, a small model); a large one goes through readIfcStream. */
export function parseIfc(content: string, fileName = "model.ifc", readAt = new Date().toISOString()): IfcModel {
  const entities = new Map<number, StepEntity>();
  let schema = "";
  for (const statement of statements(content)) {
    if (!schema) { const m = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(statement); if (m) schema = m[1]; }
    const parts = splitStatement(statement);
    if (parts && keepsStatement(parts.type, uncommented(statement))) entities.set(parts.id, { id: parts.id, type: parts.type, args: parseArgs(parts.args) });
  }
  return summarize(entities, fileName, schema, readAt);
}

export function summarize(entities: ReadonlyMap<number, StepEntity>, fileName: string, schema: string, readAt: string): IfcModel {
  const elements = modelElements(entities);
  const rows = modelTakeoff(elements);
  const scale = unitScale(entities);
  return {
    fileName, schema: schema || "IFC", units: scale.lengthName, elements: elements.length, rows, readAt,
    levels: [...new Set(elements.map(e => e.level))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    withQuantities: elements.filter(e => Object.keys(e.quantities).length).length,
  };
}

/** The statements of STEP text, split at the semicolons outside strings. */
export function* statements(content: string): Generator<string> {
  let start = 0, quoted = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content.charCodeAt(i);
    if (ch === 39 /* ' */) quoted = !quoted;
    else if (ch === 59 /* ; */ && !quoted) { yield content.slice(start, i); start = i + 1; }
  }
}

/**
 * Reads an IFC file as it streams in, a chunk at a time, keeping only the entities the takeoff needs: a model of
 * hundreds of megabytes never sits in memory whole. `progress` gets the share read so far.
 */
export async function readIfcStream(stream: ReadableStream<Uint8Array>, size: number, fileName: string, progress?: (share: number) => void): Promise<IfcModel> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  const entities = new Map<number, StepEntity>();
  let carry = "", quoted = false, read = 0, schema = "";
  for (;;) {
    const { value, done } = await reader.read();
    const chunk = done ? decoder.decode() : decoder.decode(value, { stream: true });
    if (value) read += value.length;
    const text = carry + chunk;
    let start = 0;
    // Quote state carries over from the last chunk's unfinished statement, which `carry` re-scans from its start.
    quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (ch === 39) quoted = !quoted;
      else if (ch === 59 && !quoted) {
        const statement = text.slice(start, i);
        start = i + 1;
        if (!schema) { const m = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(statement); if (m) schema = m[1]; }
        const clean = uncommented(statement);
        const head = /^\s*#(\d+)\s*=\s*([A-Z][A-Z0-9_]*)/.exec(clean);
        if (!head || !keepsStatement(head[2], clean)) continue;
        const parts = splitStatement(statement);
        if (parts) { try { entities.set(parts.id, { id: parts.id, type: parts.type, args: parseArgs(parts.args) }); } catch { /* one unreadable entity doesn't stop the model */ } }
      }
    }
    carry = text.slice(start);
    progress?.(size ? Math.min(1, read / size) : 0);
    if (done) break;
  }
  return summarize(entities, fileName, schema, new Date().toISOString());
}
