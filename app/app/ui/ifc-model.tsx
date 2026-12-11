"use client";

import { useMemo, useRef, useState } from "react";
import { Download, FileUp, Plus } from "lucide-react";
import { pricingQuantity, readIfcStream, type IfcModel, type IfcTakeoffRow } from "../../lib/ifc";
import { addModelQuantity } from "../../lib/estimate";
import type { Project } from "../../lib/projects";
import { scopeWorkbook } from "../../lib/scope-export";
import { useEstimate } from "../../lib/use-estimate";
import { useLocalDraft } from "../../lib/use-local-draft";
import { Badge, Button, Empty, Modal, PageHeader, Panel, SearchBox, Stats, type ViewProps } from "./shared";
import "./ifc-model.css";

const number = (n: number | null, places = 0) => n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: places, minimumFractionDigits: places });
const cubicYards = (cf: number | null) => cf === null ? null : cf / 27;

/**
 * The Revit model as IFC (roadmap; Marcel, 4 Dec 2026: he exports IFC from Revit): choose the .ifc file and Structor
 * reads every building element with its type, level and quantities (lib/ifc), grouped as a model takeoff. A row can be
 * priced in a trade's estimate, and the takeoff downloads as Excel. The file is read in this browser as it loads and
 * never uploaded; the takeoff is saved with the project.
 */
export function IfcModelView({ project, notify, navigate }: ViewProps & { project: Project }) {
  const [model, setModel] = useLocalDraft<IfcModel | null>("ifc-model", null);
  const estimate = useEstimate();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [level, setLevel] = useState("All levels");
  const [group, setGroup] = useState("All elements");
  const [query, setQuery] = useState("");
  const [pricing, setPricing] = useState<IfcTakeoffRow | null>(null);
  const [packageId, setPackageId] = useState("");
  const [rate, setRate] = useState("");
  const lastShare = useRef(0);

  async function open(file: File | undefined) {
    if (!file) return;
    if (!/\.ifc$/i.test(file.name)) { setError("Choose the model's .ifc file (Revit: File > Export > IFC). A .rvt file can't be read outside Revit."); return; }
    setError(""); setProgress(0); lastShare.current = 0;
    try {
      const read = await readIfcStream(file.stream(), file.size, file.name, share => { if (share - lastShare.current >= 0.01 || share === 1) { lastShare.current = share; setProgress(share); } });
      if (!read.elements) { setError("No building elements were found in this file. Check it's an IFC export of the model."); return; }
      setModel(read); setLevel("All levels"); setGroup("All elements");
      notify(`${read.elements.toLocaleString("en-US")} elements read from ${file.name}: ${read.rows.length} takeoff lines.`);
    } catch (e) {
      setError(e instanceof Error ? `The file couldn't be read: ${e.message}` : "The file couldn't be read.");
    } finally { setProgress(null); }
  }

  const rows = useMemo(() => (model?.rows ?? []).filter(r => (level === "All levels" || r.level === level) && (group === "All elements" || r.group === group)
    && (!query.trim() || `${r.group} ${r.type} ${r.tags.join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()))), [model, level, group, query]);
  const groups = useMemo(() => [...new Set((model?.rows ?? []).map(r => r.group))], [model]);
  // Model lines already in a trade's estimate, by takeoff line, with the trade.
  const priced = useMemo(() => {
    const out = new Map<string, string>();
    for (const r of estimate.rows) if (r.origin?.kind === "model" && r.origin.rowId.startsWith("ifc:")) out.set(r.origin.rowId, estimate.procurement.packages.find(p => p.id === r.packageId)?.name ?? "a trade");
    return out;
  }, [estimate.rows, estimate.procurement.packages]);

  function download() {
    if (!model) return;
    void import("xlsx").then(XLSX => {
      const sheet = { name: "Model takeoff", widths: [22, 44, 18, 8, 12, 12, 12, 12, 40], rows: [
        ["Element", "Type", "Level", "Count", "Length (LF)", "Area (SF)", "Volume (CF)", "Volume (CY)", "Tags"],
        ...model.rows.map(r => [r.group, r.type, r.level, r.count, r.length ?? "", r.area ?? "", r.volume ?? "", r.volume === null ? "" : Math.round((r.volume / 27) * 100) / 100, r.tags.join(", ")]),
      ] };
      XLSX.writeFile(scopeWorkbook([sheet], XLSX), `${project.name} model takeoff.xlsx`.replace(/[\\/:*?"<>|]+/g, "-"));
      notify("Model takeoff downloaded.");
    });
  }

  function price() {
    if (!pricing || !model) return;
    if (!packageId) { setError("Choose the trade that prices it."); return; }
    const { value, unit } = pricingQuantity(pricing);
    const message = estimate.run(current => addModelQuantity(current, estimate.procurement, packageId, { rowId: `ifc:${pricing.key}`, label: `${pricing.type}, ${pricing.level}`, unit, value, source: `Revit model, ${model.fileName}` }, Number(rate.replace(/[$,\s]/g, "")) || 0));
    if (message) { setError(message); return; }
    notify(`${pricing.type} (${number(value, unit === "CY" ? 2 : 0)} ${unit}) added to ${estimate.procurement.packages.find(p => p.id === packageId)?.name}'s estimate.`);
    setPricing(null); setError(""); setRate("");
  }

  return <div className="ifc-view">
    <PageHeader eyebrow={`${project.name} / 3D model studio`} title="Revit model (IFC)" description="The Revit model's elements, counted and measured by type and level: a model takeoff to check against the drawings and price by trade."
      actions={<>{model && <Button onClick={download}><Download size={15}/>Download Excel</Button>}
        <label className="ui-btn primary ifc-pick"><FileUp size={15}/>{model ? "Read a newer IFC" : "Choose the IFC file"}<input type="file" accept=".ifc" onChange={event => { void open(event.target.files?.[0]); event.target.value = ""; }}/></label></>}/>
    {progress !== null && <div className="ifc-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.round(progress * 100)}%` }}/><small>Reading the model… {Math.round(progress * 100)}%</small></div>}
    {error && <p className="ifc-error" role="alert">{error}</p>}
    {!model ? <Panel title="No model yet" subtitle="Export the model as IFC from Revit, then choose the file here.">
      <ol className="ifc-steps">
        <li>In Revit, open the model and choose <strong>File &gt; Export &gt; IFC</strong>.</li>
        <li>Choose <strong>IFC 2x3 Coordination View 2.0</strong> (or IFC4 Reference View), then <strong>Modify setup</strong>.</li>
        <li>On the <strong>Property Sets</strong> tab, tick <strong>Export base quantities</strong>, so walls, floors and roofs carry their lengths, areas and volumes.</li>
        <li>Export, then choose the .ifc file above. It is read here as it loads and isn&apos;t uploaded; the takeoff is saved with the project for the team.</li>
      </ol>
    </Panel> : <>
      <Stats items={[
        { label: "Elements", value: model.elements.toLocaleString("en-US"), detail: `${model.fileName} · ${model.schema}` },
        { label: "With quantities", value: `${Math.round((model.withQuantities / Math.max(1, model.elements)) * 100)}%`, detail: model.withQuantities < model.elements / 2 ? "Export base quantities in Revit for more" : `${model.withQuantities.toLocaleString("en-US")} measured` },
        { label: "Levels", value: model.levels.length },
        { label: "Takeoff lines", value: model.rows.length, detail: `Read ${model.readAt.slice(0, 10)}, drawn in ${model.units}` },
      ]}/>
      <Panel title="Model takeoff" subtitle="Each type on each level: how many, and the length, area and volume the model measures. Price a line to add it to a trade's estimate, Not checked, to check against the drawings."
        action={<div className="ifc-filters">
          <SearchBox value={query} onChange={setQuery} placeholder="Find a type or tag"/>
          <select aria-label="Element" value={group} onChange={event => setGroup(event.target.value)}><option>All elements</option>{groups.map(g => <option key={g}>{g}</option>)}</select>
          <select aria-label="Level" value={level} onChange={event => setLevel(event.target.value)}><option>All levels</option>{model.levels.map(l => <option key={l}>{l}</option>)}</select>
        </div>}>
        {!rows.length ? <Empty title="Nothing matches" description="Try another element, level or search."/> :
          <div className="ui-table-wrap"><table className="ui-table ifc-table"><thead><tr><th>Element</th><th>Type</th><th>Level</th><th>Count</th><th>Length (LF)</th><th>Area (SF)</th><th>Volume (CY)</th><th/></tr></thead><tbody>
            {rows.map(r => { const inTrade = priced.get(`ifc:${r.key}`); return <tr key={r.key}>
              <td>{r.group}</td>
              <td><strong>{r.type}</strong>{r.tags.length > 0 && <small>{r.tags.slice(0, 8).join(", ")}{r.tags.length > 8 ? ` +${r.tags.length - 8}` : ""}</small>}</td>
              <td>{r.level}</td><td>{number(r.count)}</td><td>{number(r.length)}</td><td>{number(r.area)}</td><td>{number(cubicYards(r.volume), 1)}</td>
              <td>{inTrade ? <Badge tone="green">In {inTrade}</Badge> : <Button onClick={() => { setPricing(r); setError(""); }}><Plus size={14}/>Price it</Button>}</td>
            </tr>; })}
          </tbody></table></div>}
      </Panel>
    </>}
    {pricing && <Modal title="Price it in a trade" subtitle={`${pricing.type}, ${pricing.level}: ${number(pricingQuantity(pricing).value, pricingQuantity(pricing).unit === "CY" ? 2 : 0)} ${pricingQuantity(pricing).unit} from the model.`} onClose={() => setPricing(null)}>
      <div className="ifc-price">
        <label className="ui-field"><span>Trade</span><select value={packageId} onChange={event => setPackageId(event.target.value)}>
          <option value="">Choose the trade…</option>{estimate.procurement.packages.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label>
        <label className="ui-field"><span>Unit price (optional)</span><input inputMode="decimal" value={rate} onChange={event => setRate(event.target.value)} placeholder={`$ per ${pricingQuantity(pricing).unit}`}/></label>
        <p className="ifc-note">The line goes in the trade&apos;s estimate in Quantity takeoffs, Not checked, with the model&apos;s quantity kept so a newer model shows the change.</p>
        <div className="ifc-price-foot"><Button onClick={() => setPricing(null)}>Cancel</Button><Button onClick={() => navigate("takeoffs")}>Open Quantity takeoffs</Button><Button variant="primary" onClick={price}>Add to the estimate</Button></div>
      </div>
    </Modal>}
  </div>;
}
