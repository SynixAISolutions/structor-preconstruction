"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Move, RotateCcw, RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocalDraft } from "../../lib/use-local-draft";
import { Button, Panel } from "./shared";
import { HAS_GOOGLE_3D_MAP, SiteMap, type Coordinates, type GoogleScene } from "./site-map";
import { geocodeSite, type SiteLocation } from "./site-context";
import "./schematic-site-render.css";

type BuildModel = () => Promise<ArrayBuffer>;
type Placement = Coordinates & { heading: number; heightFt: number };
type SavedPlacement = { site: string; position: Placement };
type PlacementTool = "move" | "rotate";
type MapClick = Event & { position?: Coordinates };

const radians = Math.PI / 180;
const wrapHeading = (degrees: number) => ((degrees % 360) + 360) % 360;

function headingToward(origin: Coordinates, point: Coordinates): number | null {
  const from = origin.lat * radians, to = point.lat * radians;
  const longitude = (point.lng - origin.lng) * radians;
  const east = Math.sin(longitude) * Math.cos(to);
  const north = Math.cos(from) * Math.sin(to) - Math.sin(from) * Math.cos(to) * Math.cos(longitude);
  return Math.hypot(east, north) < .0000001 ? null : wrapHeading(Math.atan2(east, north) / radians);
}

function modelDataUrl(binary: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("The drawing model couldn't be read."));
    reader.onerror = () => reject(new Error("The drawing model couldn't be read."));
    reader.readAsDataURL(new Blob([binary], { type: "model/gltf-binary" }));
  });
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
  const [scene, setScene] = useState<GoogleScene | null>(null);
  const [building, setBuilding] = useState<{ build: BuildModel; url?: string; error?: string } | null>(null);
  const [modelError, setModelError] = useState("");
  const model = useRef<InstanceType<GoogleScene["Model3D"]> | null>(null);
  const savedForSite = saved?.site === siteKey ? saved.position : null;
  const baseline = useMemo<Placement>(() => savedForSite ?? { lat: site.lat, lng: site.lng, heading: 0, heightFt: 0 },
    [savedForSite, site.lat, site.lng]);
  const { lat, lng, heading, heightFt } = preview ?? baseline;
  const url = building?.build === buildModel ? building.url : undefined;
  const buildError = building?.build === buildModel ? building.error : undefined;
  const sceneReady = !!scene;
  const ready = sceneReady && !!url && !modelError;

  const stagePlacement = useCallback((change: Partial<Placement>) => {
    setPreview(current => {
      const next = { ...(current ?? baseline), ...change };
      return next.lat === baseline.lat && next.lng === baseline.lng &&
        next.heading === baseline.heading && next.heightFt === baseline.heightFt ? null : next;
    });
  }, [baseline]);

  useEffect(() => {
    if (!scene || !ready || !tool) return;
    const map = scene.map;
    const pickPoint = (event: Event) => {
      const point = (event as MapClick).position;
      if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng) ||
        Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return;
      event.preventDefault();
      if (tool === "move") stagePlacement({ lat: point.lat, lng: point.lng });
      else {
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
    buildModel().then(modelDataUrl).then(src => {
      if (live) setBuilding({ build: buildModel, url: src });
    }).catch(error => {
      if (live) setBuilding({ build: buildModel, error: error instanceof Error ? error.message : "The drawing model couldn't be prepared." });
    });
    return () => { live = false; };
  }, [buildModel, sceneReady]);

  useEffect(() => {
    if (!scene || !url) return;
    setModelError("");
    try {
      model.current = new scene.Model3D({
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
    if (!scene || !object) return;
    object.altitudeMode = heightFt ? "RELATIVE_TO_GROUND" : "CLAMP_TO_GROUND";
    object.position = { lat, lng, altitude: .3048 * heightFt };
    // As in Google’s glTF example, rotate the model’s Y-up axes into the map’s Z-up frame.
    object.orientation = { heading, tilt: 270 };
    if (!object.parentNode) {
      scene.map.append(object);
      if (lat !== site.lat || lng !== site.lng) scene.map.center = { lat, lng, altitude: 0 };
    }
  }, [scene, url, lat, lng, heading, heightFt, site.lat, site.lng]);

  const cameraTarget = { lat, lng, altitude: 0 };

  function centerOnBuilding() {
    if (!scene) return;
    scene.map.center = cameraTarget;
    scene.map.range = 250;
    scene.map.tilt = 62;
    scene.map.heading = 25;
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
    const oneFoot = .3048 / 6371008.8 / radians;
    const nextLat = Math.max(-90, Math.min(90, lat + north * oneFoot));
    const nextLng = wrapHeading(lng + 180 + east * oneFoot / Math.max(.0001, Math.cos(lat * radians))) - 180;
    stagePlacement({ lat: nextLat, lng: nextLng });
  }

  function finishPlacement(keep: boolean) {
    if (keep && preview) save({ site: siteKey, position: preview });
    setPreview(null);
    setTool(null);
  }

  const notice = tool === "move" ? "Click or tap where the center of the building should sit."
    : tool === "rotate" ? "Pick a direction on the map or drag the rotation slider."
    : preview ? "Placement preview. Save it to use these settings next time."
    : savedForSite ? "Saved site placement. Check it against the site survey."
    : "Approximate placement from the site address. Align the building against the site plan or survey.";
  const rotation = Math.round(heading) % 360;

  return <>
    {ready && <div className="sm-site-toolbar">
      <div className="sm-site-tool-group" role="group" aria-label="Building placement">
        <button type="button" className={`ui-btn ${tool === "move" ? "primary" : "secondary"}`} aria-pressed={tool === "move"}
          onClick={() => setTool(current => current === "move" ? null : "move")}><Move size={16} aria-hidden="true"/>Move building</button>
        <button type="button" className={`ui-btn ${tool === "rotate" ? "primary" : "secondary"}`} aria-pressed={tool === "rotate"}
          onClick={() => setTool(current => current === "rotate" ? null : "rotate")}><RotateCw size={16} aria-hidden="true"/>Rotate building</button>
      </div>
      <div className="sm-site-tool-group" role="group" aria-label="Site camera">
        <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Orbit view left" title="Orbit view left" onClick={() => orbitBuilding(-30)}><RotateCcw size={16} aria-hidden="true"/></button>
        <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Orbit view right" title="Orbit view right" onClick={() => orbitBuilding(30)}><RotateCw size={16} aria-hidden="true"/></button>
        <Button onClick={topView}>Top view</Button>
        <Button onClick={centerOnBuilding}>Center on building</Button>
      </div>
    </div>}
    <div className="sm-site-status">
      <p className="site-note" role="status">{notice}</p>
      {ready && preview && <div className="sm-site-tool-group">
        <Button onClick={() => finishPlacement(false)}>Discard preview</Button>
        <Button variant="primary" onClick={() => finishPlacement(true)}>Save placement</Button>
      </div>}
    </div>
    {ready && tool === "move" && <div className="sm-site-nudge" role="group" aria-label="Nudge building by one foot">
      <span>Nudge 1 ft</span>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building north 1 foot" title="North" onClick={() => nudgeBuilding(1, 0)}><ArrowUp size={16} aria-hidden="true"/></button>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building west 1 foot" title="West" onClick={() => nudgeBuilding(0, -1)}><ArrowLeft size={16} aria-hidden="true"/></button>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building south 1 foot" title="South" onClick={() => nudgeBuilding(-1, 0)}><ArrowDown size={16} aria-hidden="true"/></button>
      <button type="button" className="ui-btn secondary sm-site-icon" aria-label="Move building east 1 foot" title="East" onClick={() => nudgeBuilding(0, 1)}><ArrowRight size={16} aria-hidden="true"/></button>
    </div>}
    {ready && tool === "rotate" && <label className="sm-site-rotation">
      <span>Building rotation</span>
      <input type="range" min="0" max="359" step="1" value={rotation} aria-valuetext={rotation + " degrees clockwise from north"}
        onChange={event => stagePlacement({ heading: event.currentTarget.valueAsNumber })}/>
      <output aria-hidden="true">{rotation}°</output>
    </label>}
    <div className={tool ? "sm-site-targeting" : undefined}>
      <SiteMap lat={site.lat} lng={site.lng} label="Building in its photorealistic surroundings" mode="SATELLITE" onReady={setScene}/>
    </div>
    {(buildError || modelError) && <p className="site-error" role="alert">{buildError || modelError}</p>}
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
