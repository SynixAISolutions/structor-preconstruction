"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LocateFixed, Move, RotateCcw, RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useLocalDraft } from "../../lib/use-local-draft";
import { Button, Panel } from "./shared";
import { HAS_GOOGLE_3D_MAP, SiteMap, type Coordinates, type GoogleScene } from "./site-map";
import { geocodeSite, type SiteLocation } from "./site-context";
import { offsetSitePosition, radians, siteDragProjection, wrapHeading } from "./schematic-site-drag";
import { prepareSiteModel, type SiteModelAsset } from "./schematic-site-highlight";
import "./schematic-site-render.css";

type BuildModel = () => Promise<ArrayBuffer>;
type Placement = Coordinates & { heading: number; heightFt: number };
type SavedPlacement = { site: string; position: Placement };
type PlacementTool = "move" | "place" | "rotate";
type MapClick = Event & { position?: Coordinates & { altitude?: number } };
type SiteDrag = {
  id: number;
  x: number;
  y: number;
  origin: Coordinates;
  at: (x: number, y: number) => Coordinates | null;
  frame: number | null;
  next: Coordinates | null;
};

function headingToward(origin: Coordinates, point: Coordinates): number | null {
  const from = origin.lat * radians, to = point.lat * radians;
  const longitude = (point.lng - origin.lng) * radians;
  const east = Math.sin(longitude) * Math.cos(to);
  const north = Math.cos(from) * Math.sin(to) - Math.sin(from) * Math.cos(to) * Math.cos(longitude);
  return Math.hypot(east, north) < .0000001 ? null : wrapHeading(Math.atan2(east, north) / radians);
}

export function SchematicSiteRender({ site, projectAddress, buildModel, onSiteAddress }: {
  site: SiteLocation; projectAddress: string; buildModel: BuildModel; onSiteAddress: () => void;
}) {
  const address = (site.address || projectAddress).trim();
  return <Panel title="Site render" className="sm-site-render"><div className="site-body">
    {!HAS_GOOGLE_3D_MAP ? <p className="site-note">The photorealistic background requires a Google Maps key.</p>
      : site.lat !== null && site.lng !== null
        ? <LocatedSiteRender key={`${site.lat},${site.lng}`} site={{ lat: site.lat, lng: site.lng }} buildModel={buildModel}/>
        : <SiteRenderFromAddress key={address} address={address} buildModel={buildModel} onSiteAddress={onSiteAddress}/>}
  </div></Panel>;
}

function SiteRenderFromAddress({ address, buildModel, onSiteAddress }: {
  address: string; buildModel: BuildModel; onSiteAddress: () => void;
}) {
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!address) return;
    let live = true;
    // An address preview should not edit the project's saved map location.
    geocodeSite(address).then(site => { if (live) setCoordinates(site); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [address]);

  if (coordinates) return <LocatedSiteRender site={coordinates} buildModel={buildModel}/>;
  return <div className="sm-site-empty">
    <p className="site-note" role="status">{failed ? "The project address couldn't be located. Check the site street address."
      : address ? "Finding the project site…" : "Set a site address to place the building in its surroundings."}</p>
    <Button onClick={onSiteAddress}>Set site address</Button>
  </div>;
}

function LocatedSiteRender({ site, buildModel }: { site: Coordinates; buildModel: BuildModel }) {
  const siteKey = `${site.lat},${site.lng}`;
  const [saved, save] = useLocalDraft<SavedPlacement | null>("site-model-placement", null);
  const [preview, setPreview] = useState<Placement | null>(null);
  const [tool, setTool] = useState<PlacementTool | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<SiteDrag | null>(null);
  const dragSurface = useRef<HTMLDivElement>(null);
  const modelHover = useRef<{ altitude?: number } | null>(null);
  const modelHitAltitude = useRef<number | undefined>(undefined);
  const [scene, setScene] = useState<GoogleScene | null>(null);
  const [building, setBuilding] = useState<{ build: BuildModel; asset?: SiteModelAsset; error?: string } | null>(null);
  const [highlight, setHighlight] = useState<{ build: BuildModel; failed?: boolean } | null>(null);
  const [modelError, setModelError] = useState("");
  const model = useRef<InstanceType<GoogleScene["Model3D"]> | null>(null);
  const locator = useRef<InstanceType<NonNullable<GoogleScene["Marker3D"]>> | null>(null);
  const savedForSite = saved?.site === siteKey ? saved.position : null;
  const baseline = useMemo<Placement>(() => savedForSite ?? { lat: site.lat, lng: site.lng, heading: 0, heightFt: 0 },
    [savedForSite, site.lat, site.lng]);
  const { lat, lng, heading, heightFt } = preview ?? baseline;
  const built = building?.build === buildModel ? building : null;
  const asset = built?.asset;
  const url = asset?.url;
  const buildError = built?.error;
  const sceneReady = !!scene;
  const ready = sceneReady && !!url && !modelError;
  const highlighted = highlight?.build === buildModel && !highlight.failed;
  const highlightFailed = highlight?.build === buildModel && highlight.failed;
  const showLocator = ready && highlighted;

  const stagePlacement = useCallback((change: Partial<Placement>) => {
    setPreview(current => {
      const next = { ...(current ?? baseline), ...change };
      return next.lat === baseline.lat && next.lng === baseline.lng &&
        next.heading === baseline.heading && next.heightFt === baseline.heightFt ? null : next;
    });
  }, [baseline]);

  useEffect(() => {
    if (!scene || !ready || (tool !== "place" && tool !== "rotate")) return;
    const map = scene.map;
    const pickPoint = (event: Event) => {
      const point = (event as MapClick).position;
      if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng) ||
        Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return;
      event.preventDefault();
      if (tool === "place") {
        stagePlacement({ lat: point.lat, lng: point.lng });
        setTool("move");
      } else {
        const heading = headingToward({ lat, lng }, point);
        if (heading !== null) stagePlacement({ heading: Math.round(heading) % 360 });
      }
    };
    map.addEventListener("gmp-click", pickPoint);
    return () => map.removeEventListener("gmp-click", pickPoint);
  }, [scene, ready, tool, lat, lng, stagePlacement]);

  useEffect(() => {
    if (!sceneReady) return;
    let live = true;
    buildModel().then(prepareSiteModel).then(asset => {
      if (live) setBuilding({ build: buildModel, asset });
    }).catch(error => {
      if (live) setBuilding({ build: buildModel, error: error instanceof Error ? error.message : "The drawing model couldn't be prepared." });
    });
    return () => { live = false; };
  }, [buildModel, sceneReady]);

  useEffect(() => {
    if (!scene || !url) return;
    setModelError("");
    try {
      const Model = scene.InteractiveModel3D ?? scene.Model3D;
      model.current = new Model({
        src: url, altitudeMode: "CLAMP_TO_GROUND",
        position: { lat: site.lat, lng: site.lng, altitude: 0 },
        orientation: { heading: 0, tilt: 270 },
      });
    } catch {
      setModelError("Google Maps couldn't display the building.");
    }
    return () => { model.current?.remove(); model.current = null; };
  }, [scene, url, site.lat, site.lng]);

  useEffect(() => {
    const object = model.current;
    if (!object || !asset) return;
    if (!highlighted) {
      if (object.src !== asset.url) object.src = asset.url;
      return;
    }
    let live = true;
    asset.highlightUrl().then(src => {
      if (live) object.src = src;
    }).catch(() => {
      if (live) setHighlight({ build: buildModel, failed: true });
    });
    return () => { live = false; };
  }, [scene, asset, buildModel, highlighted]);

  useEffect(() => {
    const Marker = scene?.Marker3D;
    if (!showLocator || !Marker) return;
    const pin = new Marker({ altitudeMode: "RELATIVE_TO_GROUND", drawsWhenOccluded: true });
    locator.current = pin;
    return () => { pin.remove(); locator.current = null; };
  }, [scene, showLocator]);

  useEffect(() => {
    const object = model.current;
    if (!scene || !object) return;
    const position = { lat, lng, altitude: .3048 * heightFt };
    object.altitudeMode = heightFt ? "RELATIVE_TO_GROUND" : "CLAMP_TO_GROUND";
    object.position = position;
    // As in Google’s glTF example, rotate the model’s Y-up axes into the map’s Z-up frame.
    object.orientation = { heading, tilt: 270 };
    if (!object.parentNode) {
      scene.map.append(object);
      if (lat !== site.lat || lng !== site.lng) scene.map.center = { lat, lng, altitude: 0 };
    }
    const pin = locator.current;
    if (pin) {
      pin.position = position;
      if (!pin.parentNode) scene.map.append(pin);
    }
  }, [scene, url, lat, lng, heading, heightFt, site.lat, site.lng, showLocator]);

  useEffect(() => {
    const object = model.current;
    if (!object || !scene?.InteractiveModel3D) return;
    const rememberHit = (event: Event) => {
      modelHover.current = { altitude: (event as MapClick).position?.altitude };
    };
    const clearHit = () => { modelHover.current = null; };
    const selectBuilding = (event: Event) => {
      if (tool === "place" || tool === "rotate") return;
      event.stopPropagation();
      modelHitAltitude.current = (event as MapClick).position?.altitude;
      setTool("move");
    };
    object.addEventListener("gmp-pointerover", rememberHit);
    object.addEventListener("gmp-pointermove", rememberHit);
    object.addEventListener("gmp-pointerout", clearHit);
    object.addEventListener("gmp-click", selectBuilding);
    return () => {
      object.removeEventListener("gmp-pointerover", rememberHit);
      object.removeEventListener("gmp-pointermove", rememberHit);
      object.removeEventListener("gmp-pointerout", clearHit);
      object.removeEventListener("gmp-click", selectBuilding);
      clearHit();
    };
  }, [scene, url, tool]);

  useEffect(() => () => {
    const frame = drag.current?.frame;
    if (frame != null) cancelAnimationFrame(frame);
  }, []);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!ready || !scene || drag.current || !event.isPrimary || event.button !== 0 ||
      event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || tool === "place" || tool === "rotate") return;
    const onDragSurface = event.target === dragSurface.current;
    if (!onDragSurface && !modelHover.current) return;
    const x = event.clientX, y = event.clientY, origin = { lat, lng };
    const altitude = modelHover.current?.altitude ?? modelHitAltitude.current;
    const projection = siteDragProjection(scene.map, origin, x, y, altitude);
    if (!projection) return;
    modelHitAltitude.current = altitude;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x, y, origin, at: projection, frame: null, next: null };
    setTool("move");
    setDragging(true);
  }

  function trackDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    if (!active.next && Math.hypot(event.clientX - active.x, event.clientY - active.y) < 3) return;
    const next = active.at(event.clientX, event.clientY);
    if (!next) return;
    active.next = next;
    if (active.frame !== null) return;
    active.frame = requestAnimationFrame(() => {
      active.frame = null;
      if (active.next) stagePlacement(active.next);
    });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    drag.current = null;
    if (active.frame !== null) cancelAnimationFrame(active.frame);
    if (event.currentTarget.hasPointerCapture(active.id)) event.currentTarget.releasePointerCapture(active.id);
    if (canceled) stagePlacement(active.origin);
    else if (active.next || Math.hypot(event.clientX - active.x, event.clientY - active.y) >= 3) {
      const next = active.at(event.clientX, event.clientY) ?? active.next;
      if (next) stagePlacement(next);
    }
    setDragging(false);
  }

  const cameraTarget = { lat, lng, altitude: 0 };

  function centerOnBuilding() {
    if (!scene) return;
    scene.map.center = cameraTarget;
    scene.map.range = 250;
    scene.map.tilt = 62;
    scene.map.heading = 25;
  }

  function toggleBuildingHighlight() {
    if (!highlighted) centerOnBuilding();
    setHighlight(highlighted ? null : { build: buildModel });
  }

  function orbitBuilding(turn: number) {
    if (!scene) return;
    const heading = scene.map.heading;
    scene.map.center = cameraTarget;
    scene.map.heading = wrapHeading(heading + turn);
  }

  function topView() {
    if (!scene) return;
    scene.map.center = cameraTarget;
    scene.map.tilt = 0;
  }

  function nudgeBuilding(north: number, east: number) {
    stagePlacement(offsetSitePosition({ lat, lng }, east * .3048, north * .3048));
  }

  function finishPlacement(keep: boolean) {
    if (keep && preview) save({ site: siteKey, position: preview });
    setPreview(null);
    setTool(null);
  }

  const moving = tool === "move" || tool === "place";
  const notice = dragging ? "Release to preview the new position."
    : tool === "move" ? "Drag the building to reposition it."
    : tool === "place" ? "Click or tap where the center of the building should sit."
    : tool === "rotate" ? "Pick a direction on the map or drag the rotation slider."
    : preview ? "Placement preview. Save it to use these settings next time."
    : savedForSite ? "Saved site placement. Check it against the site survey."
    : "Approximate placement from the site address. Align the building against the site plan or survey.";
  const rotation = Math.round(heading) % 360;

  return <>
    {ready && <div className="sm-site-toolbar">
      <div className="sm-site-tool-group" role="group" aria-label="Building placement">
        <button type="button" className={`ui-btn ${moving ? "primary" : "secondary"}`} aria-pressed={moving} disabled={dragging}
          onClick={() => setTool(moving ? null : "move")}><Move size={16} aria-hidden="true"/>Move building</button>
        <button type="button" className={`ui-btn ${tool === "rotate" ? "primary" : "secondary"}`} aria-pressed={tool === "rotate"} disabled={dragging}
          onClick={() => setTool(current => current === "rotate" ? null : "rotate")}><RotateCw size={16} aria-hidden="true"/>Rotate building</button>
      </div>
      <div className="sm-site-tool-group" role="group" aria-label="Site camera">
        <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Orbit view left" title="Orbit view left" disabled={dragging} onClick={() => orbitBuilding(-30)}><RotateCcw size={16} aria-hidden="true"/></button>
        <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Orbit view right" title="Orbit view right" disabled={dragging} onClick={() => orbitBuilding(30)}><RotateCw size={16} aria-hidden="true"/></button>
        <Button disabled={dragging} onClick={topView}>Top view</Button>
        <Button disabled={dragging} onClick={centerOnBuilding}>Center on building</Button>
      </div>
    </div>}
    <div className="sm-site-status">
      <p className="site-note" role="status">{notice}</p>
      {ready && <div className="sm-site-tool-group">
        <Button disabled={!preview || dragging} onClick={() => finishPlacement(false)}>Discard preview</Button>
        <Button variant="primary" disabled={!preview || dragging} onClick={() => finishPlacement(true)}>Save placement</Button>
      </div>}
    </div>
    {ready && tool === "rotate" && <label className="sm-site-rotation">
      <span>Building rotation</span>
      <input type="range" min="0" max="359" step="1" value={rotation} aria-valuetext={rotation + " degrees clockwise from north"}
        onChange={event => stagePlacement({ heading: event.currentTarget.valueAsNumber })}/>
      <output aria-hidden="true">{rotation}°</output>
    </label>}
    <div className="sm-site-viewport">
      <div className={`sm-site-map-stage ${tool ? "sm-site-targeting" : ""} ${dragging ? "is-dragging" : ""}`}
        onPointerDownCapture={startDrag} onPointerMove={trackDrag} onPointerUp={endDrag}
        onPointerCancel={event => endDrag(event, true)} onLostPointerCapture={event => endDrag(event, true)}
        onPointerLeave={() => { modelHover.current = null; }}>
        <SiteMap lat={site.lat} lng={site.lng} label="Building in its photorealistic surroundings" mode="SATELLITE" onReady={setScene}/>
        {ready && tool === "move" && <div className="sm-site-drag-surface" ref={dragSurface} aria-hidden="true"/>}
      </div>
      {ready && <button type="button" className="sm-site-find" aria-pressed={highlighted} disabled={dragging}
        onClick={toggleBuildingHighlight}><LocateFixed size={17} aria-hidden="true"/>Find the Building</button>}
    </div>
    {ready && moving && <div className="sm-site-nudge" role="group" aria-label="Adjust building position">
      <button type="button" className="ui-btn secondary" aria-pressed={tool === "place"}
        onClick={() => setTool(tool === "place" ? "move" : "place")}>Pick a spot</button>
      <span>Nudge 1 ft</span>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building north 1 foot" title="North" onClick={() => nudgeBuilding(1, 0)}><ArrowUp size={16} aria-hidden="true"/></button>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building west 1 foot" title="West" onClick={() => nudgeBuilding(0, -1)}><ArrowLeft size={16} aria-hidden="true"/></button>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building south 1 foot" title="South" onClick={() => nudgeBuilding(-1, 0)}><ArrowDown size={16} aria-hidden="true"/></button>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building east 1 foot" title="East" onClick={() => nudgeBuilding(0, 1)}><ArrowRight size={16} aria-hidden="true"/></button>
    </div>}
    {(buildError || modelError) && <p className="site-error" role="alert">{buildError || modelError}</p>}
    {highlightFailed && <p className="site-error" role="alert">The building couldn't be highlighted. Try Find the Building again.</p>}
    {sceneReady && !url && !buildError && <p className="site-note sm-site-loading" role="status">Preparing the drawing model for the site…</p>}
    {ready && <details className="sm-site-height">
      <summary>Ground height</summary>
      <label className="ui-field">Ground-floor offset above terrain (ft)
        <input key={heightFt} type="number" step="any" defaultValue={heightFt}
          onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onBlur={event => {
            const height = event.currentTarget.valueAsNumber;
            if (Number.isFinite(height)) stagePlacement({ heightFt: height });
            else event.currentTarget.value = String(heightFt);
          }}/>
      </label>
    </details>}
  </>;
}
