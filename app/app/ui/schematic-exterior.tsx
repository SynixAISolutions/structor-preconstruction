"use client";

// Exterior model (Marcel, 4 Dec 2026, item 4: "keep the name ... the building only, no Google Maps, but with the facade
// finishes"): the model the app built from the floor plans, its outside walls painted with the materials read from the
// exterior elevations (lib/facade-reading-client), and a list of those materials with their square feet as drawn and the
// sheet each comes from. The map is on its own screen, Site render.

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { facadeTotals, KIND_LABELS, materialColor, type FacadeReading } from "../../lib/facade-materials";
import { readFacade } from "../../lib/facade-reading-client";
import { useProjectDocuments } from "../../lib/project-files-client";
import type { Project } from "../../lib/projects";
import { setFacade, type SchematicModel } from "../../lib/schematic-model";
import { useSchematicModel } from "../../lib/schematic-model-client";
import { buildExterior, exteriorFaces, PX_PER_FT, UNNAMED_COLOR, type ExteriorFace } from "./schematic-exterior-geometry";
import { schematicCameraFit } from "./schematic-scene";
import { StoredDocumentViewer } from "./project-file-viewer";
import { Badge, Button, Empty, Modal, PageHeader, Panel, PreviewNote, type ViewProps } from "./shared";
import "./schematic-exterior.css";

const FOV = 40;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compass = (facing: number) => ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(facing / 45) % 8];
type Source = { documentId: string; sheet: string; page: number; quote?: string };
type FacePick = { face: ExteriorFace; counts: Map<number, number> };

function ExteriorCanvas({ model, faces, highlight, onPick, onError }: { model: SchematicModel; faces: ExteriorFace[]; highlight: string | null; onPick: (pick: FacePick | null) => void; onError: (message: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const picked = useRef(onPick); picked.current = onPick;
  const failed = useRef(onError); failed.current = onError;
  const shownFaces = useRef(faces); shownFaces.current = faces;
  const scene = useRef<{ setBuilding: (group: THREE.Group, counts: Map<number, number>[]) => void; fit: () => void } | null>(null);
  useEffect(() => {
    const mount = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { failed.current("3D graphics are unavailable in this browser. The materials list below still shows what was read."); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(0, 0); renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-label", "Exterior model. Drag to orbit, scroll to zoom, click a wall to see its materials.");
    mount.appendChild(renderer.domElement);
    const world = new THREE.Scene(), view = new THREE.PerspectiveCamera(FOV, 1, .1, 100000), controls = new OrbitControls(view, renderer.domElement);
    controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2.05;
    world.add(new THREE.HemisphereLight("#f4f6ff", "#8f958c", 2.1));
    const sun = new THREE.DirectionalLight("#fff6e8", 1.8); sun.position.set(180, 260, 220); world.add(sun);
    let building: THREE.Group | null = null, counts: Map<number, number>[] = [], frame = 0;
    const render = () => { frame = 0; if (controls.update()) invalidate(); renderer.render(world, view); };
    const invalidate = () => { if (!frame) frame = requestAnimationFrame(render); };
    const fit = () => {
      if (!building) return;
      const bounds = new THREE.Box3();
      building.children.forEach(child => { if (!child.userData.ground) bounds.expandByObject(child); });
      if (bounds.isEmpty()) return;
      const { center, position } = schematicCameraFit(bounds, FOV, view.aspect, false);
      controls.target.copy(center); view.position.copy(position); controls.update(); invalidate();
    };
    const resize = () => { const { clientWidth: w, clientHeight: h } = mount; renderer.setSize(w, h); view.aspect = w / Math.max(1, h); view.updateProjectionMatrix(); invalidate(); };
    const observer = new ResizeObserver(resize); observer.observe(mount); resize();
    controls.addEventListener("change", invalidate);
    const pointer = new THREE.Vector2(), ray = new THREE.Raycaster();
    let down: [number, number] | null = null;
    const pressed = (event: PointerEvent) => { down = [event.clientX, event.clientY]; };
    const released = (event: PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 4 || !building) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      ray.setFromCamera(pointer, view);
      const hit = ray.intersectObjects(building.children, false).find(h => typeof h.object.userData.face === "number");
      const index = hit?.object.userData.face as number | undefined;
      picked.current(index === undefined || !shownFaces.current[index] ? null : { face: shownFaces.current[index], counts: counts[index] });
    };
    renderer.domElement.addEventListener("pointerdown", pressed); renderer.domElement.addEventListener("pointerup", released);
    let first = true;
    scene.current = {
      setBuilding: (group, faceCounts) => {
        if (building) world.remove(building);
        building = group; counts = faceCounts; world.add(group);
        if (first) { first = false; fit(); }
        invalidate();
      },
      fit,
    };
    return () => {
      observer.disconnect(); controls.dispose(); cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener("pointerdown", pressed); renderer.domElement.removeEventListener("pointerup", released);
      renderer.dispose(); renderer.domElement.remove(); scene.current = null;
    };
  }, []);
  useEffect(() => {
    if (!scene.current) return;
    const built = buildExterior(model, faces, highlight);
    scene.current.setBuilding(built.group, built.counts);
    return () => built.dispose();
  }, [model, faces, highlight]);
  return <div className="sx-viewer"><div ref={host} className="sx-canvas"/><div className="sx-tools"><Button onClick={() => scene.current?.fit()}>Reset view</Button></div></div>;
}

/** The Exterior model screen for any project with a model built from its drawings. */
export function ExteriorModelStudio({ project, navigate, notify }: { project: Project } & Pick<ViewProps, "navigate" | "notify">) {
  const { model, run } = useSchematicModel(), { documents, ready } = useProjectDocuments();
  const [pending, setPending] = useState<FacadeReading | null>(null), [busy, setBusy] = useState(false), [progress, setProgress] = useState(""), [error, setError] = useState("");
  const [highlight, setHighlight] = useState<string | null>(null), [pick, setPick] = useState<FacePick | null>(null), [source, setSource] = useState<Source | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const shown = useMemo(() => model ? (pending ? setFacade(model, pending) : model) : null, [model, pending]);
  const facade = shown?.facade;
  const faces = useMemo(() => shown ? exteriorFaces(shown) : [], [shown]);
  const totals = useMemo(() => facade ? facadeTotals(facade) : [], [facade]);
  const covered = faces.filter(face => face.view).length;
  useEffect(() => { setPick(null); }, [shown]);
  async function read() {
    if (!model) return;
    const control = new AbortController(); abort.current = control; setBusy(true); setError(""); setProgress("Finding the exterior elevations…");
    try {
      const reading = await readFacade({ documents, model, signal: control.signal, onProgress: text => { if (!control.signal.aborted) setProgress(text); } });
      if (control.signal.aborted) return;
      setPending(reading); setHighlight(null);
      setProgress(`Read ${reading.elevations.length} elevation${reading.elevations.length === 1 ? "" : "s"}${reading.cost ? ` for $${reading.cost.toFixed(2)}` : ""}. Check the materials, then keep this reading.`);
    } catch (failure) { if (!control.signal.aborted) { setError(failure instanceof Error ? failure.message : "The facade could not be read."); setProgress(""); } }
    finally { if (abort.current === control) { setBusy(false); abort.current = null; } }
  }
  function keep() {
    if (!pending) return;
    const message = run(m => { if (!m) throw new Error("Build the model from the drawings first."); return setFacade(m, pending); });
    if (message) { setError(message); return; }
    setPending(null); setProgress(""); notify("Facade saved with the model. Check each material on its sheet.");
  }
  const sourceDoc = source && documents.find(doc => doc.id === source.documentId);
  const header = <PageHeader eyebrow={`${project.name} / Model studio`} title="Exterior model" description="The building from the drawings, its outside walls in the materials the exterior elevations name. Measured on the elevations, as drawn."
    actions={<>{busy ? <Button onClick={() => { abort.current?.abort(); setBusy(false); setProgress("Reading stopped. Nothing was saved."); }}>Stop reading</Button>
      : model && <Button variant={facade ? "secondary" : "primary"} disabled={!ready || !documents.length} onClick={read}>{facade ? "Read the facade again" : "Read the facade from the elevations"}</Button>}</>}/>;
  if (!model) return <div className="sm-studio sx-studio">{header}<Panel><Empty title="No model from the drawings yet" description="The exterior is drawn on the model the app builds from the floor plans. Build it on Interior finishes, then read the facade here." action={<Button variant="primary" onClick={() => navigate("model")}>Open Interior finishes</Button>}/></Panel></div>;
  const unnamed = facade?.elevations.reduce((sum, e) => sum + e.named.unnamed, 0) ?? 0;
  return <div className="sm-studio sx-studio">{header}
    <PreviewNote><strong>Facade read by the app</strong> · Areas follow the elevations' own lines; names come from their notes, tags and legend. Check them on the sheets.</PreviewNote>
    {(busy || progress) && <p role="status">{progress}</p>}{error && <p role="alert">{error}</p>}
    {pending && <div className="sm-review"><Badge tone="amber">AI reading · Not saved</Badge><Button variant="primary" onClick={keep}>Keep this facade</Button><Button onClick={() => { setPending(null); setProgress(""); }}>Discard</Button></div>}
    <div className="sx-workspace">
      <ExteriorCanvas model={shown!} faces={faces} highlight={highlight} onPick={setPick} onError={setError}/>
      <aside className="sx-side">
        {pick ? <Panel title={`${pick.face.levelName}, ${compass(pick.face.facing)} face`} subtitle={pick.face.view && facade ? `${facade.elevations[pick.face.view.elevation].title} · ${facade.elevations[pick.face.view.elevation].source.sheet}` : "No elevation shows this face"} action={<Button onClick={() => setPick(null)}>Close</Button>}>
          <ul className="sx-face">{[...pick.counts].filter(([, n]) => n > 0).sort((p, q) => q[1] - p[1]).map(([index, n]) => {
            const material = index >= 0 ? facade?.materials[index] : undefined;
            return <li key={index}><span className="sx-swatch" style={{ background: material && facade ? materialColor(material, facade.materials) : UNNAMED_COLOR }}/>{material ? material.name : "Not named"}<b>{number.format(n / PX_PER_FT ** 2)} sf</b></li>;
          })}</ul>
          <p className="sx-small">Square feet on this face of the model. The materials list gives them as measured on the elevations.</p>
          {pick.face.view && facade && <Button onClick={() => { const e = facade.elevations[pick.face.view!.elevation]; setSource({ ...e.source, quote: undefined }); }}>Open {facade.elevations[pick.face.view.elevation].source.sheet}</Button>}
        </Panel> : null}
        <Panel title="Facade materials" subtitle={facade ? `${facade.elevations.length} elevations read · ${covered} of ${faces.length} faces shown` : "Not read yet"}>
          {!facade ? <p className="sx-small">Read the facade to colour the model: the app finds the exterior elevation sheets, reads their legend and notes (about a cent per sheet) and takes each material's area from the drawing's own lines.</p> : <>
            <ul className="sx-materials">{totals.map(({ material, sf, elevations }) => <li key={material.id} className={highlight === material.id ? "active" : ""}>
              <button type="button" aria-pressed={highlight === material.id} onClick={() => setHighlight(highlight === material.id ? null : material.id)}>
                <span className="sx-swatch" style={{ background: materialColor(material, facade.materials) }}/>
                <span className="sx-name"><strong>{material.tag && material.tag !== material.name ? `${material.tag} · ` : ""}{material.name}</strong><small>{KIND_LABELS[material.kind]}{material.note ? ` · ${material.note}` : ""}</small></span>
                <b>{number.format(sf)} sf</b>
              </button>
              <div className="sx-where">{elevations.map(e => <span key={e.title + e.sheet}>{e.title.toLowerCase()} {number.format(e.sf)}</span>)}<button type="button" onClick={() => setSource(material.source)}>{material.source.sheet}</button></div>
            </li>)}</ul>
            {unnamed > 0 && <p className="sx-small"><span className="sx-swatch" style={{ background: UNNAMED_COLOR }}/> {unnamed} drawn areas have no note or tag naming them; they show plain.</p>}
          </>}
        </Panel>
        {facade && <details className="sx-details"><summary>Elevations read ({facade.elevations.length})</summary><ul>{facade.elevations.map((e, i) => <li key={i}>
          <button type="button" onClick={() => setSource(e.source)}>{e.source.sheet}</button> {e.title} <small>· faces {compass(e.facing)}{e.angled ? ", angled" : ""} · named by tag {e.named.tags}, note {e.named.notes}, matching hatch {e.named.hatch}{e.named.legend ? `, legend swatch ${e.named.legend}` : ""}; not named {e.named.unnamed}</small>
        </li>)}</ul>{facade.warnings.length > 0 && <ul className="sx-warnings">{facade.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}</details>}
      </aside>
    </div>
    {source && <Modal wide title={`${source.sheet} source drawing`} subtitle={`PDF page ${source.page}`} onClose={() => setSource(null)}>{sourceDoc ? <StoredDocumentViewer doc={sourceDoc} page={source.page} onPageChange={() => {}} range={{ first: source.page, last: source.page }} highlight={source.quote}/> : <p role="alert">This source document is unavailable. Open Project files to upload it again.</p>}</Modal>}
  </div>;
}
