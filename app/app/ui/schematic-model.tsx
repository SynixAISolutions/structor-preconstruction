"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildSchematicModel, readWallLayers, useSchematicModel } from "../../lib/schematic-model-client";
import { editColumn, editDoorNumber, editGlazing, editPartition, editStair, editWall, heightSheet, keptWalls, levelFootprints, levelSpaces, longestWallOfType, moveOutlinePoint, partitionTypeSheet, planSource, polygonArea, setLevelHeight, setOpenToBelow, setPartitionTypes, setUntaggedWallType, stairRise, type Point, type SchematicLevel, type SchematicModel } from "../../lib/schematic-model";
import { glazingTotals, scheduleRow, wallTypeTotals, type PartitionType } from "../../lib/tag-placement";
import { dimensionedWallLayers, inchesLabel, layerColor, layersFit, parseInches } from "../../lib/wall-assemblies";
import { openStoredPdf, renderStoredPage, useProjectDocuments } from "../../lib/project-files-client";
import { drawingRegister, type StoredDocument } from "../../lib/project-files";
import type { Project } from "../../lib/projects";
import { useLocalDraft } from "../../lib/use-local-draft";
import { floorAssemblyForSurface, floorPlanAreaAt, floorSurfaces, type FloorSurface } from "../../lib/schematic-floor-details";
import { AssemblyLayerList, FloorLayersCard } from "./schematic-assembly-card";
import { addSchematicPlanGeometry, disposeSchematicGroup as disposeGroup, floorLayerGroup, alignSheetFrame, footprintValid, openOutline, printedSheetFrame, wallLayerGroup, schematicGeometry, sheetPoint, wallTotals, type SheetFrame } from "./schematic-geometry";
import { Badge, Button, Empty, Modal, PageHeader, Panel, PreviewNote, type ViewProps } from "./shared";
import { SchematicObjectInspector } from "./schematic-object-inspector";
import { SchematicHeightEvidence } from "./schematic-height-evidence";
import type { DimensionSource } from "../../lib/section-datums";
import { detachedTraceCount, reviewSchematicPlacement } from "../../lib/schematic-plan-review";
import { CUTAWAY_HEIGHT, isSportsFloor, schematicCameraFit, schematicObjectPick, type FloorPick, type SchematicPick, type WallPick } from "./schematic-scene";
import { StoredDocumentViewer } from "./project-file-viewer";
import { inside, type Room } from "../../lib/room-detection";
import { stairPieces } from "../../lib/stair-detection";
import { SiteContext, type SiteLocationDraft } from "./site-context";
import { SchematicSiteRender } from "./schematic-site-render";
import { symbolLabel } from "../../lib/plan-symbols";
import { addSymbolMarkers, pickedSymbol, symbolHalo, symbolMarkers } from "./schematic-symbols";
import { SymbolCard, SymbolsDetails } from "./schematic-symbol-card";
import "./schematic-model.css";

const colors = ["#6d9e9a", "#a193b8", "#d4a66c", "#8fa7c0", "#98ad80"];
type CameraApi = { home: () => void; top: () => void; zoom: (factor: number) => void };
function roomLabel(text: string) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 72;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(255,255,255,.94)"; ctx.fillRect(0, 0, 512, 72);
  ctx.strokeStyle = "#809894"; ctx.strokeRect(1, 1, 510, 70);
  ctx.font = "600 40px Arial"; ctx.fillStyle = "#294744"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, 256, 36, 490);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
}
const NO_TYPES: PartitionType[] = [];
/** Where a level sits in the view: its elevation, or spread apart when the levels are exploded. */
const levelBase = (model: SchematicModel, level: SchematicLevel, explode: boolean) => level.elevation + (explode ? model.levels.indexOf(level) * 15 : 0);
const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
/** The opening: the wall shows its layers in place, then they slide apart; the labels come in as they settle (ms). */
const OPEN_DELAY = 250, OPEN_TIME = 800, FOV = 42;
/** How far the camera stands from an opened wall: enough for its length, its height with the labels above, and the layers' spread. */
const openedDistance = (length: number, height: number, gap: number, count: number) => Math.min(260, Math.max(18, Math.hypot(length, height * 1.6, gap * (count + 1)) / 2 / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) * 1.1));
function layerLabel(text: string, swatch: string) {
  const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 72;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(255,255,255,.96)"; ctx.fillRect(0, 0, 640, 72);
  ctx.strokeStyle = "#7c3aed"; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 638, 70);
  ctx.fillStyle = swatch; ctx.fillRect(14, 16, 40, 40); ctx.strokeStyle = "#5b5568"; ctx.lineWidth = 1; ctx.strokeRect(14, 16, 40, 40);
  ctx.font = "600 34px Arial"; ctx.fillStyle = "#2e2440"; ctx.textBaseline = "middle"; ctx.fillText(text, 70, 37, 556);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, opacity: 0 }));
}
type SceneApi = {
  group: THREE.Group; opened: THREE.Group; highlight: THREE.Group; pickables: THREE.Object3D[];
  fit: (top?: boolean, building?: boolean) => void; focus: (wall: THREE.Object3D) => void;
  focusFloor: (floor: THREE.Object3D) => void; isolate: (open: boolean) => void;
  labelsTowardCamera: (wall: THREE.Object3D) => void; invalidate: () => void;
};
function SchematicCanvas({ model, spacesByLevel, floorsByLevel, visible, explode, pins, walls, cutaway, showOutline3D, symbols, schedule, selection, onPick, camera, onError }: {
  model: SchematicModel; spacesByLevel: ReadonlyMap<string, Room[]>; floorsByLevel: ReadonlyMap<string, FloorSurface[]>; visible: string[]; explode: boolean; pins: boolean;
  walls: boolean; cutaway: boolean; showOutline3D: boolean; /** The legends' symbols as markers (the Symbols checkbox). */ symbols: boolean; schedule: PartitionType[];
  selection: SchematicPick | null; onPick: (pick: SchematicPick | null) => void;
  camera: React.RefObject<CameraApi | null>; onError: (error: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null), sceneRef = useRef<SceneApi | null>(null), fitted = useRef("");
  const pick = selection?.kind === "wall" || selection?.kind === "floor" ? selection : null;
  const error = useRef(onError); error.current = onError;
  const picked = useRef(onPick); picked.current = onPick;
  const shownModel = useRef(model); shownModel.current = model;
  useEffect(() => {
    const mount = host.current!; let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { error.current("3D graphics are unavailable. Source drawings, heights and outline corrections remain available below."); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(0, 0); renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.tabIndex = 0; renderer.domElement.setAttribute("aria-label", "Schematic building model. Drag to orbit, scroll to zoom, and click a wall, door, floor or symbol to inspect it. Escape clears the selection. Use the object inspector and level controls for keyboard access."); mount.append(renderer.domElement);
    const scene = new THREE.Scene(), group = new THREE.Group(), opened = new THREE.Group(), highlight = new THREE.Group(); scene.add(group, opened, highlight);
    // The geometry runs plan y (down the sheet) toward -z, which on its own is the building's mirror image. The group flips it
    // back, so south is toward the viewer and east to the right, as on the plan and in the prepared model.
    group.scale.z = -1; opened.scale.z = -1;
    scene.add(new THREE.HemisphereLight("#f5f7ff", "#90968e", 1.9)); const sun = new THREE.DirectionalLight("#fff7ed", 2.0); sun.position.set(100, 250, 150); scene.add(sun);
    const view = new THREE.PerspectiveCamera(FOV, 1, .1, 100000), controls = new OrbitControls(view, renderer.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2.02;
    let frame = 0;
    const invalidate = () => { if (!frame) frame = requestAnimationFrame(render); };
    let tween: { start: number; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; fromPos: THREE.Vector3; toPos: THREE.Vector3 } | null = null;
    controls.addEventListener("start", () => { tween = null; }); // the estimator's own drag wins over the move to a wall
    let beforeIsolation: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
    const fit = (top = false, building = false) => {
      tween = null;
      const bounds = new THREE.Box3().setFromObject(building || group.visible ? group : opened); if (bounds.isEmpty()) return;
      const { center, position } = schematicCameraFit(bounds, FOV, view.aspect, top);
      controls.target.copy(center); view.position.copy(position); view.lookAt(center); controls.update(); invalidate();
      if (building && !group.visible) beforeIsolation = { target: center, position };
    };
    const isolate = (open: boolean) => {
      if (open === !group.visible) return;
      group.visible = !open;
      if (open) beforeIsolation = { target: controls.target.clone(), position: view.position.clone() };
      else if (beforeIsolation) {
        tween = null;
        controls.target.copy(beforeIsolation.target);
        view.position.copy(beforeIsolation.position);
        controls.update();
        beforeIsolation = null;
      }
      invalidate();
    };
    // A picked wall's axes in the world: its middle, along its length, across its thickness (each pointing toward the camera).
    const axes = (wall: THREE.Object3D) => {
      wall.updateWorldMatrix(true, false);
      const center = wall.getWorldPosition(new THREE.Vector3()), along = new THREE.Vector3(1, 0, 0).transformDirection(wall.matrixWorld), across = new THREE.Vector3(0, 0, 1).transformDirection(wall.matrixWorld);
      const from = view.position.clone().sub(center), end = along.dot(from) < 0 ? -1 : 1;
      if (across.dot(from) < 0) across.negate(); if (end < 0) along.negate();
      return { center, along, across, end };
    };
    // Turns the camera to look at a picked wall from its end and side, at an angle that shows each opened layer and the gaps.
    const focus = (wall: THREE.Object3D) => {
      const { center, along, across } = axes(wall), { distance, stack } = wall.userData as { distance: number; stack: number };
      const target = center.clone().add(new THREE.Vector3(0, stack / 2, 0));
      const toPos = target.clone().addScaledVector(along.multiplyScalar(.45).addScaledVector(across, .89).normalize(), distance).add(new THREE.Vector3(0, distance * .4, 0));
      // On a wide screen the layer list covers the view's right side (schematic-model.css): the wall goes in the open part.
      if (window.innerWidth > 800) { const right = target.clone().sub(toPos).cross(new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(distance * .23); target.add(right); toPos.add(right); }
      tween = { start: performance.now(), fromTarget: controls.target.clone(), toTarget: target, fromPos: view.position.clone(), toPos };
      invalidate();
    };
    const focusFloor = (floor: THREE.Object3D) => {
      floor.updateWorldMatrix(true, true);
      const bounds = new THREE.Box3().setFromObject(floor);
      if (bounds.isEmpty()) return;
      bounds.min.y -= floor.userData.spread ?? 0;
      const { center, position } = schematicCameraFit(bounds, FOV, view.aspect, false);
      if (window.innerWidth > 800) {
        const right = center.clone().sub(position).cross(new THREE.Vector3(0, 1, 0)).normalize()
          .multiplyScalar(position.distanceTo(center) * .16);
        center.add(right); position.add(right);
      }
      tween = { start: performance.now(), fromTarget: controls.target.clone(), toTarget: center, fromPos: view.position.clone(), toPos: position };
      invalidate();
    };
    // The layer labels go to the wall's end nearer the camera (they are drawn at its -x end).
    const labelsTowardCamera = (wall: THREE.Object3D) => {
      const { end } = axes(wall);
      wall.children.forEach(part => { if (part.userData.label) { if ((part as THREE.Sprite).isSprite) part.position.x = end < 0 ? part.userData.x0 : -part.userData.x0; else part.scale.x = -end; } });
    };
    const api: SceneApi = { group, opened, highlight, pickables: [], fit, focus, focusFloor, isolate, labelsTowardCamera, invalidate };
    sceneRef.current = api;
    camera.current = { home: () => fit(), top: () => fit(true), zoom: factor => {
      tween = null;
      view.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
      controls.update();
      invalidate();
    } };
    const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
    const hitAt = (x: number, y: number): SchematicPick | null => {
      const box = renderer.domElement.getBoundingClientRect();
      if (!box.width || !box.height) return null;
      pointer.set((x - box.left) / box.width * 2 - 1, -(y - box.top) / box.height * 2 + 1);
      ray.setFromCamera(pointer, view);
      const layers: THREE.Object3D[] = [];
      opened.traverse(o => { if (o.userData.layer !== undefined || o.userData.whole) layers.push(o); });
      const hits = ray.intersectObjects(group.visible ? api.pickables : layers, false);
      // Symbol markers draw over everything, so one is picked before a wall behind it.
      const marker = hits.find(hit => typeof hit.object.userData.symbol === "number");
      for (const hit of marker ? [marker, ...hits] : hits) {
        const layer = hit.object;
        if (layer.userData.layer !== undefined || layer.userData.whole) {
          const assembly = layer.parent?.userData.pick as WallPick | FloorPick | undefined;
          if (assembly) return { ...assembly, layer: layer.userData.layer };
        }
        const pick = schematicObjectPick(hit);
        if (pick) return pick;
      }
      return null;
    };
    let down: [number, number] | null = null, hoverFrame = 0;
    const onDown = (e: PointerEvent) => { down = e.button === 0 ? [e.clientX, e.clientY] : null; };
    const onUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return;
      picked.current(hitAt(e.clientX, e.clientY));
    };
    const onCancel = () => { down = null; };
    const onMove = (e: PointerEvent) => {
      if (e.buttons || hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const hit = hitAt(e.clientX, e.clientY);
        renderer.domElement.style.cursor = hit ? "pointer" : "";
        // A symbol's name and trade on hover (Danial, 27 Nov); a click opens its card.
        const symbol = hit?.kind === "symbol" ? pickedSymbol(shownModel.current, hit) : null;
        renderer.domElement.title = symbol ? symbolLabel(symbol.type) : "";
      });
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") picked.current(null); };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointercancel", onCancel);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("keydown", onKey);

    const resize = () => {
      const width = mount.clientWidth, height = mount.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      view.aspect = width / height;
      view.updateProjectionMatrix();
      invalidate();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();
    controls.addEventListener("change", invalidate);

    function render(now: number) {
      frame = 0;
      if (tween) {
        const k = ease(Math.min(1, (now - tween.start) / OPEN_TIME));
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
        view.position.lerpVectors(tween.fromPos, tween.toPos, k);
        if (k >= 1) tween = null;
      }
      let opening = false;
      opened.children.forEach(assembly => {
        const t = Math.min(1, Math.max(0, (now - assembly.userData.start - OPEN_DELAY) / OPEN_TIME));
        const k = ease(t), labels = Math.min(1, Math.max(0, (t - .55) / .45));
        opening ||= t < 1;
        assembly.children.forEach(part => {
          const { closed, opened, axis } = part.userData as { closed?: number; opened: number; axis: "y" | "z" };
          if (closed !== undefined) part.position[axis] = closed + (opened - closed) * k;
          if (part.userData.label) ((part as THREE.Sprite | THREE.Line).material as THREE.Material).opacity = labels;
        });
      });
      controls.update();
      renderer.render(scene, view);
      if (tween || opening) invalidate();
    }
    invalidate();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      observer.disconnect();
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointercancel", onCancel);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("keydown", onKey);
      disposeGroup(group); disposeGroup(opened); disposeGroup(highlight);
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
      camera.current = null;
      fitted.current = "";
    };
  }, []);

  useEffect(() => {
    const current = sceneRef.current;
    if (!current) return;
    disposeGroup(current.group);
    current.pickables = [];
    const errors: string[] = [];
    for (const [index, level] of model.levels.entries()) {
      if (!visible.includes(level.id)) continue;
      const scope = new THREE.Group();
      scope.position.y = levelBase(model, level, explode);
      try {
        const display = cutaway ? { ...level, height: Math.min(level.height, CUTAWAY_HEIGHT) } : level;
        const spaces = spacesByLevel.get(level.id) ?? [];
        if (walls) addSchematicPlanGeometry(scope, level, floorsByLevel.get(level.id) ?? [], stairRise(model, level), cutaway ? CUTAWAY_HEIGHT : undefined);

        if (showOutline3D) for (const outline of levelFootprints(level)) {
          const geometry = schematicGeometry({ ...level, outline });
          const body = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            color: colors[index % colors.length], transparent: true, opacity: .24, roughness: .86, depthWrite: false,
          }));
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), new THREE.LineBasicMaterial({
            color: "#7290a2", transparent: true, opacity: .7,
          }));
          scope.add(body, edges);
        }
        if (walls) for (const room of level.rooms) {
          const space = spaces.find(s => s.name === room.name && s.number === room.number);
          const sports = space && isSportsFloor(space);
          if (!pins && !sports) continue;
          const label = roomLabel([room.number, room.name].filter(Boolean).join(" ") + (space ? " · " + space.area.toLocaleString() + " SF" : ""));
          label.position.set(room.at[0], sports ? .9 : display.height + 1.7, -room.at[1]);
          label.scale.set(sports ? 30 : 22, sports ? 4.2 : 3.1, 1);
          scope.add(label);
        }
        if (symbols) addSymbolMarkers(scope, level.id, symbolMarkers(level, model.symbolTypes ?? [], display.height));
        scope.traverse(object => {
          const data = object.userData;
          if (data.walls || data.doors || data.glazing || data.floorIndex !== undefined || data.symbol !== undefined) current.pickables.push(object);
        });
        if (scope.children.length) current.group.add(scope);
      } catch (failure) {
        disposeGroup(scope);
        errors.push(failure instanceof Error ? failure.message : "The schematic could not be drawn.");
      }
    }
    error.current(errors.join(" "));
    const fitKey = [model.builtAt, explode, ...visible].join(":");
    if (current.group.children.length && fitted.current !== fitKey) {
      current.fit(false, true);
      fitted.current = fitKey;
    }
    current.invalidate();
  }, [model, spacesByLevel, floorsByLevel, visible, explode, pins, walls, cutaway, showOutline3D, symbols]);

  useEffect(() => {
    const current = sceneRef.current;
    if (!current) return;
    disposeGroup(current.highlight);
    if (selection?.kind === "door" || selection?.kind === "glazing") {
      current.group.updateWorldMatrix(true, true);
      const matrix = new THREE.Matrix4();
      for (const object of current.pickables) {
        if (object.userData.levelId !== selection.levelId) continue;
        const mesh = object as THREE.Mesh | THREE.InstancedMesh;
        const addOutline = (transform: THREE.Matrix4) => {
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: "#608cff" }));
          edges.matrix.copy(transform);
          edges.matrixAutoUpdate = false;
          current.highlight.add(edges);
        };
        if ((selection.kind === "door" || selection.kind === "glazing") && mesh instanceof THREE.InstancedMesh) {
          const indices = selection.kind === "door" ? object.userData.doors : object.userData.glazing;
          (indices as number[] | undefined)?.forEach((index, i) => {
            const wrongPart = selection.kind === "glazing" && selection.part !== undefined && object.userData.glazingParts?.[i] !== selection.part;
            if (index === selection.index && !wrongPart) {
              mesh.getMatrixAt(i, matrix);
              addOutline(new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, matrix));
            }
          });
        }
      }
    }
    if (selection?.kind === "symbol") {
      const marker = current.pickables.find(object => object.userData.levelId === selection.levelId && object.userData.symbol === selection.index);
      if (marker) current.highlight.add(symbolHalo(marker));
    }
    current.invalidate();
  }, [model, selection, visible, explode, pins, walls, cutaway, showOutline3D, symbols, spacesByLevel]);

  const shown = useRef("");
  useEffect(() => {
    const current = sceneRef.current;
    if (!current) return;
    disposeGroup(current.opened);
    const level = pick && model.levels.find(level => level.id === pick.levelId);
    if (!pick || !level || !walls || !visible.includes(level.id)) {
      current.isolate(false);
      shown.current = "";
      return;
    }

    let opened: THREE.Group | null = null;
    if (pick.kind === "floor") {
      const room = floorsByLevel.get(level.id)?.[pick.index];
      const mesh = current.pickables.find(object => object.userData.levelId === level.id && object.userData.floorIndex === pick.index) as
        THREE.Mesh<THREE.ShapeGeometry> | undefined;
      if (mesh && room && !room.open) {
        opened = floorLayerGroup(mesh.geometry, floorAssemblyForSurface(level, room, model.floorDetails));
        opened.position.copy(mesh.position);
      }
    } else {
      const wall = level.walls?.[pick.index];
      if (wall && !wall.excluded) {
        const row = wall.type && !wall.tagReview ? scheduleRow(wall.type, schedule) : null;
        const layers = row ? row.layers ?? [] : [];
        const dimensioned = row && !wall.tagReview && wall.tagRead?.basis !== "image" && dimensionedWallLayers(layers, row.thickness, wall.thickness).length > 0;
        opened = wallLayerGroup(level, pick.index, layers, !dimensioned);
        if (opened) {
          const { length, height, gap } = opened.userData as { length: number; height: number; gap: number };
          const distance = openedDistance(length, height, gap, layers.length), tall = distance * .032, width = tall * 640 / 72;
          opened.userData.distance = distance;
          opened.userData.stack = layers.length ? 1 + layers.length * tall * 1.3 : 0;
          const parts = [...opened.children];
          for (const part of parts) {
            const index = part.userData.layer as number | undefined;
            if (index === undefined) continue;
            const material = layers[index].material;
            const label = layerLabel((index + 1) + "  " + material, layerColor(material));
            const y = height / 2 + 1 + tall / 2 + index * tall * 1.3, z = part.userData.opened;
            label.position.set(-length / 2 + width / 2, y, z);
            label.scale.set(width, tall, 1);
            label.userData = { label: true, x0: label.position.x };
            label.renderOrder = 2;
            opened.add(label);
          }
        }
      }
    }

    if (!opened) {
      current.isolate(false);
      shown.current = "";
      return;
    }
    opened.position.y += levelBase(model, level, explode);
    opened.userData.pick = { kind: pick.kind, levelId: level.id, index: pick.index };
    if (pick.layer !== undefined) opened.children.forEach(part => {
      if (part.userData.layer === pick.layer) {
        ((part as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.set("#5b21b6").multiplyScalar(.5);
      }
    });
    const key = [model.builtAt, level.id, pick.kind, pick.index, explode, ...visible].join(":");
    const fresh = key !== shown.current;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    opened.userData.start = fresh && !reducedMotion ? performance.now() : -Infinity;
    current.opened.add(opened);
    current.isolate(true);
    if (pick.kind === "wall") current.labelsTowardCamera(opened);
    if (fresh) {
      if (reducedMotion) {
        opened.children.forEach(part => {
          if (part.userData.axis === "y") part.position.y = part.userData.opened;
          if (part.userData.axis === "z") part.position.z = part.userData.opened;
        });
        current.fit();
      } else if (pick.kind === "floor") current.focusFloor(opened);
      else current.focus(opened);
    }
    shown.current = key;
    current.invalidate();
  }, [model, visible, explode, pins, walls, cutaway, showOutline3D, schedule, floorsByLevel,
    pick?.kind, pick?.levelId, pick?.index, pick?.layer]);

  return <div className="sm-canvas" ref={host}/>;
}

type PlanPick = { kind: "wall" | "door" | "glazing" | "partition" | "column"; index: number };
type PlanFocus = { levelId: string; kind: "wall" | "door" | "glazing"; index: number; at: number };
type Change = { type?: string; excluded?: boolean };
/** The estimator's correction of the wall, door, glass, operable partition, guardrail or column picked on the plan. */
function PickEditor({ level, pick, types, onWall, onDoor, onGlazing, onPartition, onColumn, onClose }: { level: SchematicLevel; pick: PlanPick; types: string[]; onWall: (change: Change) => void; onDoor: (number: string) => void; onGlazing: (change: Change) => void; onPartition: (excluded: boolean) => void; onColumn: (excluded: boolean) => void; onClose: () => void }) {
  const wall = pick.kind === "wall" ? level.walls![pick.index] : null, door = pick.kind === "door" ? level.doors![pick.index] : null, glass = pick.kind === "glazing" ? level.glazing![pick.index] : null, partition = pick.kind === "partition" ? level.partitions![pick.index] : null, column = pick.kind === "column" ? level.columns![pick.index] : null;
  const [value, setValue] = useState(wall ? wall.type ?? "" : glass ? glass.type ?? "" : door?.number ?? "");
  const run = wall ?? glass ?? partition, length = run ? Math.round(Math.hypot(run.b[0] - run.a[0], run.b[1] - run.a[1]) * 10) / 10 : 0;
  if (partition) { const rail = partition.kind === "railing", what = rail ? "guardrail" : "partition"; return <div className="sm-pick" role="group" aria-label={`${rail ? "Guardrail" : "Operable partition"} ${pick.index + 1}`}>
    <p><strong>{rail ? "Guardrail" : "Operable partition"} {pick.index + 1}</strong> · {length} ft · {Math.round(partition.thickness * 12 * 10) / 10}" thick · {partition.outsidePlan ? "Detached trace · review" : partition.excluded ? `marked not a ${what}` : "divides the spaces either side"}</p>
    <Button onClick={() => onPartition(!partition.excluded)}>{partition.excluded ? `Restore this ${what}` : `Not a ${what}`}</Button>
    <Button onClick={onClose}>Close</Button>
  </div>; }
  if (column) return <div className="sm-pick" role="group" aria-label={`Column ${pick.index + 1}`}>
    <p><strong>Column {pick.index + 1}</strong> · {Math.round(column.width * 12)}" x {Math.round(column.depth * 12)}"{column.outsidePlan ? " · Detached trace · review" : column.excluded ? " · marked not a column" : ""}</p>
    <Button onClick={() => onColumn(!column.excluded)}>{column.excluded ? "Restore this column" : "Not a column"}</Button>
    <Button onClick={onClose}>Close</Button>
  </div>;
  return <form className="sm-pick" aria-label={wall ? `Wall ${pick.index + 1}` : glass ? `Glass ${pick.index + 1}` : `Door ${door?.number ?? pick.index + 1}`} onSubmit={e => { e.preventDefault(); if (wall) onWall({ type: value }); else if (glass) onGlazing({ type: value }); else onDoor(value); }}>
    {wall ? <p><strong>Wall {pick.index + 1}</strong> · {length} ft · {Math.round(wall.thickness * 12 * 10) / 10}" thick · {wall.outsidePlan ? "Detached trace · review" : wall.excluded ? "marked not a wall" : wall.type ? `${wall.type} ${wall.edited ? "(set by you)" : wall.typeSet ? "(set for untagged walls)" : "(from the plan's tag)"}` : "no type"}</p>
      : glass ? <p><strong>Glass {pick.index + 1}</strong> · {length} ft · {glass.outsidePlan ? "Detached trace · review" : glass.excluded ? "marked not glass" : glass.type ?? "no storefront or window type"}</p>
      : <p><strong>Door{door?.number ? ` ${door.number}` : ""}</strong> · {door?.basis === "tagged-gap" ? "tagged opening" : door?.leaves === 2 ? "pair" : "single"} · {door?.width} ft wide{door?.outsidePlan ? " · Detached trace · review" : ""}</p>}
    <label className="ui-field">{wall ? "Wall type" : glass ? "Storefront or window type" : "Door number"}<input autoFocus maxLength={16} value={value} onChange={e => setValue(e.target.value)} list={wall ? "sm-wall-types" : undefined}/></label>
    {wall && <datalist id="sm-wall-types">{types.map(t => <option key={t} value={t}/>)}</datalist>}
    <Button type="submit" variant="primary">{wall ? "Save wall type" : glass ? "Save glass type" : "Save door number"}</Button>
    {wall && <Button onClick={() => onWall({ excluded: !wall.excluded })}>{wall.excluded ? "Restore this wall" : "Not a wall"}</Button>}
    {glass && <Button onClick={() => onGlazing({ excluded: !glass.excluded })}>{glass.excluded ? "Restore this glass" : "Not glass"}</Button>}
    <Button onClick={onClose}>Close</Button>
  </form>;
}

function OutlineSheet({ focus, onPickWall, level, areaIndex, spaces, doc, frameKey, frames, saveFrame, onMove, editable, types, onEditWall, onEditDoor, onEditGlazing, onEditPartition, onEditColumn }: { /** An opening or wall to locate in the source plan. */ focus?: PlanFocus | null; /** A wall picked on the plan, to open in 3D too. */ onPickWall?: (index: number) => void; level: SchematicLevel; areaIndex: number; spaces: Room[]; doc: StoredDocument; frameKey: string; frames: Record<string, SheetFrame>; saveFrame: (key: string, frame: SheetFrame) => void; onMove: (index: number, point: Point) => void; editable: boolean; types: string[]; onEditWall: (index: number, change: Change) => void; onEditDoor: (index: number, number: string) => void; onEditGlazing: (index: number, change: Change) => void; onEditPartition: (index: number, excluded: boolean) => void; onEditColumn: (index: number, excluded: boolean) => void }) {
  const area = level.planAreas?.[areaIndex];
  const source = planSource(level, areaIndex), areaOutline = area?.outline ?? level.outline;
  const [originX, originY] = area?.offset ?? [0, 0];
  const { widthFeet: width, heightFeet: height } = area?.frame ?? {};
  const [pick, setPick] = useState<PlanPick | null>(null);
  const [page, setPage] = useState<{ image: string; frame: SheetFrame | null } | null>(null), [error, setError] = useState("");
  const [aligning, setAligning] = useState(false), [drag, setDrag] = useState<{ index: number; point: Point } | null>(null), [corner, setCorner] = useState(0);
  const [coordinates, setCoordinates] = useState<Point>(areaOutline[0]), [zoom, setZoom] = useState(1), [showWalls, setShowWalls] = useState(true);
  const svg = useRef<SVGSVGElement>(null), scroller = useRef<HTMLDivElement>(null), image = useRef<HTMLImageElement>(null);
  const focusedElement = focus && (focus.kind === "door" ? level.doors?.[focus.index] : focus.kind === "glazing" ? level.glazing?.[focus.index] : level.walls?.[focus.index]);
  useEffect(() => {
    if (focus && focusedElement) { setPick({ kind: focus.kind, index: focus.index }); setShowWalls(true); setZoom(z => Math.max(z, 2)); }
  }, [focus?.at]);
  useEffect(() => {
    const sheet = frames[frameKey] ?? page?.frame;
    if (!focusedElement || !sheet || !image.current) return;
    let live = true;
    image.current.decode().catch(() => undefined).then(() => requestAnimationFrame(() => {
      const box = scroller.current; if (!live || !box) return;
      const x = ((focusedElement.a[0] + focusedElement.b[0]) / 2 - originX) / sheet.width, y = ((focusedElement.a[1] + focusedElement.b[1]) / 2 - originY) / sheet.height;
      box.scrollTo({ left: x * box.scrollWidth - box.clientWidth / 2, top: y * box.scrollHeight - box.clientHeight / 2, behavior: "smooth" });
    }));
    return () => { live = false; };
  }, [focus?.at, page, zoom, originX, originY]);
  useEffect(() => {
    let live = true; setPage(null); setError(""); setAligning(false); setDrag(null); setCorner(0);
    Promise.all([renderStoredPage(doc, source.page, 2400), openStoredPdf(doc).then(pdf => pdf.getPage(source.page))]).then(([render, pdfPage]) => {
      const viewport = pdfPage.getViewport({ scale: 1 });
      if (live) setPage({ image: render.image, frame: width && height ? { width, height } : printedSheetFrame(level.sizing, viewport.width / 72, viewport.height / 72) });
    }, failure => { if (live) setError(failure instanceof Error ? failure.message : "The source sheet could not be opened."); });
    return () => { live = false; };
  }, [doc.id, level.id, source.page, level.sizing, width, height]);
  const points = openOutline(areaOutline);
  useEffect(() => { setCoordinates(points[corner] ?? points[0]); }, [corner, areaOutline]);
  const frame = frames[frameKey] ?? page?.frame, outline = points.map((p, i) => drag?.index === i ? drag.point : p);
  function fraction(event: React.PointerEvent): Point { const box = svg.current!.getBoundingClientRect(); return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]; }
  function fromSheet(fraction: Point, frame: SheetFrame): Point {
    const [x, y] = sheetPoint(fraction, frame);
    return [x + originX, y + originY];
  }
  function toSheet([x, y]: Point): Point { return [x - originX, y - originY]; }
  function commit(index: number, point: Point) {
    if (!footprintValid(points.map((p, i) => i === index ? point : p)) && footprintValid(points)) { setError("Keep a non-crossing outline with at least one square foot of area."); return; }
    setError(""); onMove(index, point);
  }
  return <div className="sm-outline"><p>{source.sheet} · PDF page {source.page} · {level.sizing}</p>{error && <p role="alert">{error}</p>}{!page && !error && <p role="status">Opening the original plan…</p>}{page && <>
    {!frame && <PreviewNote>Align the sheet before dragging. No printed scale was read; the model's area-based sizing is retained.</PreviewNote>}
    <div className="sm-outline-tools"><label>Outline corner<select aria-label="Outline corner to align or move" value={corner} onChange={e => setCorner(Number(e.target.value))}>{points.map((p, i) => <option key={i} value={i}>Corner {i + 1} · {p[0]}, {p[1]} ft</option>)}</select></label>{editable && <Button onClick={() => { setAligning(!aligning); setError(""); }}>{aligning ? "Cancel alignment" : frame ? "Realign sheet" : "Align sheet"}</Button>}{!!level.walls?.length && <Button aria-pressed={showWalls} onClick={() => setShowWalls(v => !v)}>{showWalls ? "Hide walls and doors read from the plan" : "Show walls and doors read from the plan"}</Button>}</div>
    <form className="sm-corner-form" onSubmit={event => { event.preventDefault(); if (frame) commit(corner, fromSheet([(coordinates[0] - originX) / frame.width, (coordinates[1] - originY) / frame.height], frame)); }}>{(["X", "Y"] as const).map((axis, i) => <label className="ui-field" key={axis}>Corner {axis} · ft<input disabled={!editable || !frame} type="number" step=".1" min={i ? originY : originX} max={frame ? i ? originY + frame.height : originX + frame.width : undefined} required value={coordinates[i]} onChange={e => setCoordinates(p => i ? [p[0], Number(e.target.value)] : [Number(e.target.value), p[1]])}/></label>)}<Button disabled={!editable || !frame} type="submit">Apply corner</Button><Button disabled={zoom <= 1} onClick={() => setZoom(z => Math.max(1, z - .5))}>Zoom out plan</Button><Button disabled={zoom >= 3} onClick={() => setZoom(z => Math.min(3, z + .5))}>Zoom in plan</Button></form>
    {aligning && <p role="status">Click the source plan at corner {corner + 1}'s matching location. The alignment is saved with this model version.</p>}
    <div className="sm-plan-scroll" ref={scroller}><div style={{ width: `${zoom * 100}%` }} className={`sm-plan-image ${aligning ? "is-aligning" : ""}`}><img ref={image} src={page.image} alt={`${source.sheet} original floor plan with schematic outline`}/><svg ref={svg} viewBox={frame ? `${originX} ${originY} ${frame.width} ${frame.height}` : "0 0 1 1"} preserveAspectRatio="none" aria-label="Editable schematic outline over source drawing" onPointerDown={event => {
      if (!aligning) return;
      try { saveFrame(frameKey, alignSheetFrame(toSheet(points[corner]), fraction(event))); setAligning(false); setError(""); } catch (failure) { setError(failure instanceof Error ? failure.message : "The sheet could not be aligned."); }
    }} onPointerMove={event => { if (drag && frame) setDrag({ ...drag, point: fromSheet(fraction(event), frame) }); }} onPointerUp={event => { if (drag && frame) { commit(drag.index, fromSheet(fraction(event), frame)); setDrag(null); } }} onPointerCancel={() => setDrag(null)}>
      {frame && showWalls && <g aria-label={`${level.walls?.length ?? 0} walls read from the plan's lines`}>
        {spaces.map((r, i) => area && !inside(r.at, areaOutline) ? null : <g key={`r${i}`} pointerEvents="none">
          <path d={[r.outline, ...(r.holes ?? [])].map(ring => `M${ring.map(p => p.join(",")).join("L")}Z`).join(" ")}
            fillRule="evenodd" fill={r.open ? "none" : r.name ? "#d9a44a33" : "#94a3b833"}/>
          <text x={r.at[0]} y={r.at[1] + (r.name ? frame.width / 140 : 0)} fontSize={frame.width / 260} fill="#78350f" textAnchor="middle">{r.open ? "Open to below · " : ""}{r.area.toLocaleString()} SF</text>
        </g>)}
        {level.walls?.map((w, i) => { if ((w.planArea ?? 0) !== areaIndex) return null; const on = pick?.kind === "wall" && pick.index === i; return <g key={i} onClick={editable && !aligning ? () => { setPick({ kind: "wall", index: i }); if (!w.excluded) onPickWall?.(i); } : undefined} style={{ cursor: editable ? "pointer" : undefined }}>
          <line x1={w.a[0]} y1={w.a[1]} x2={w.b[0]} y2={w.b[1]} stroke={on ? "#7c3aed" : w.excluded ? "#9ca3af" : "#c2410c"} strokeOpacity={.85} strokeDasharray={w.excluded ? `${frame.width / 300}` : undefined} strokeWidth={Math.max(w.thickness, frame.width / (on ? 450 : 900))}/>
          {on && w.tagRead?.at && <circle cx={w.tagRead.at[0]} cy={w.tagRead.at[1]} r={frame.width / 135}
            fill="none" stroke="#2563eb" strokeWidth={frame.width / 900} pointerEvents="none" role="img" aria-label="Printed wall type tag"/>}
          <line x1={w.a[0]} y1={w.a[1]} x2={w.b[0]} y2={w.b[1]} stroke="transparent" strokeWidth={frame.width / 150}><title>Wall {i + 1}{w.type ? ` · ${w.type}` : ""}{w.excluded ? " · not a wall" : ""}</title></line></g>; })}
        {level.doors?.map((d, i) => { if ((d.planArea ?? 0) !== areaIndex) return null; const on = pick?.kind === "door" && pick.index === i; return <g key={`d${i}`} onClick={editable && !aligning ? () => setPick({ kind: "door", index: i }) : undefined} style={{ cursor: editable ? "pointer" : undefined }}><line x1={d.a[0]} y1={d.a[1]} x2={d.b[0]} y2={d.b[1]} stroke={on ? "#7c3aed" : d.excluded ? "#9ca3af" : "#1d4ed8"} strokeDasharray={d.excluded ? `${frame.width / 300}` : undefined} strokeWidth={frame.width / (on ? 300 : 500)}/>{d.hinges.map((h, j) => <line key={j} x1={h[0]} y1={h[1]} x2={d.openTo[j][0]} y2={d.openTo[j][1]} stroke={d.excluded ? "#9ca3af" : "#15803d"} strokeWidth={frame.width / 700}/>)}<line x1={d.a[0]} y1={d.a[1]} x2={d.b[0]} y2={d.b[1]} stroke="transparent" strokeWidth={frame.width / 150}><title>Door{d.number ? ` ${d.number}` : ` ${i + 1}`}{d.outsidePlan ? " · Detached trace" : ""}</title></line>{d.number && <text x={(d.a[0] + d.b[0]) / 2} y={(d.a[1] + d.b[1]) / 2 - frame.width / 400} fontSize={frame.width / 260} fill="#1d4ed8" textAnchor="middle" fontWeight="600" pointerEvents="none">{d.number}</text>}</g>; })}
        {level.glazing?.map((g, i) => { if ((g.planArea ?? 0) !== areaIndex) return null; const on = pick?.kind === "glazing" && pick.index === i; return <g key={`g${i}`} onClick={editable && !aligning ? () => setPick({ kind: "glazing", index: i }) : undefined} style={{ cursor: editable ? "pointer" : undefined }}><line x1={g.a[0]} y1={g.a[1]} x2={g.b[0]} y2={g.b[1]} stroke={on ? "#7c3aed" : g.excluded ? "#9ca3af" : "#0d9488"} strokeDasharray={g.excluded ? `${frame.width / 300}` : undefined} strokeWidth={frame.width / (on ? 300 : 550)}/><line x1={g.a[0]} y1={g.a[1]} x2={g.b[0]} y2={g.b[1]} stroke="transparent" strokeWidth={frame.width / 150}><title>Glass{g.type ? ` · ${g.type}` : ""}{g.excluded ? " · not glass" : ""}</title></line>{g.type && !g.excluded && <text x={(g.a[0] + g.b[0]) / 2} y={(g.a[1] + g.b[1]) / 2 - frame.width / 400} fontSize={frame.width / 280} fill="#0f766e" textAnchor="middle" pointerEvents="none">{g.type}</text>}</g>; })}
        {level.partitions?.map((p, i) => { if ((p.planArea ?? 0) !== areaIndex) return null; const on = pick?.kind === "partition" && pick.index === i; return <g key={`p${i}`} onClick={editable && !aligning ? () => setPick({ kind: "partition", index: i }) : undefined} style={{ cursor: editable ? "pointer" : undefined }}><line x1={p.a[0]} y1={p.a[1]} x2={p.b[0]} y2={p.b[1]} stroke={on ? "#7c3aed" : p.excluded ? "#9ca3af" : p.kind === "railing" ? "#78350f" : "#a21caf"} strokeDasharray={p.excluded ? `${frame.width / 300}` : undefined} strokeWidth={frame.width / (on ? 300 : 550)}/><line x1={p.a[0]} y1={p.a[1]} x2={p.b[0]} y2={p.b[1]} stroke="transparent" strokeWidth={frame.width / 150}><title>{p.kind === "railing" ? "Guardrail" : "Operable partition"}{p.excluded ? " · not one" : ""}</title></line></g>; })}
        {level.columns?.map((c, i) => { if ((c.planArea ?? 0) !== areaIndex) return null; const on = pick?.kind === "column" && pick.index === i; return <g key={`c${i}`} transform={`translate(${c.at[0]} ${c.at[1]}) rotate(${c.angle * 180 / Math.PI})`} onClick={editable && !aligning ? () => setPick({ kind: "column", index: i }) : undefined} style={{ cursor: editable ? "pointer" : undefined }}><rect x={-c.width / 2} y={-c.depth / 2} width={c.width} height={c.depth} fill={on ? "#7c3aed" : c.excluded ? "#9ca3af" : "#1f2937"} fillOpacity={c.excluded ? .5 : .85}/><rect x={-1.2} y={-1.2} width={2.4} height={2.4} fill="transparent"><title>Column{c.excluded ? " · not a column" : ""}</title></rect></g>; })}
        {level.walls?.map((w, i) => (w.planArea ?? 0) === areaIndex && w.type && !w.typeSet && !w.excluded ? <text key={`t${i}`} x={(w.a[0] + w.b[0]) / 2} y={(w.a[1] + w.b[1]) / 2 + frame.width / 250} fontSize={frame.width / 280} fill="#7c2d12" textAnchor="middle" pointerEvents="none">{w.type}</text> : null)}</g>}
      {frame && <><polygon points={outline.map(p => p.join(",")).join(" ")} fill="#4b92ba33" stroke="#245e95" strokeWidth={frame.width / 600} pointerEvents="none"/>{outline.map((point, i) => <circle key={i} cx={point[0]} cy={point[1]} r={frame.width / 90} fill={i === corner ? "#ed7541" : "#fff"} stroke="#245e95" strokeWidth={frame.width / 650} tabIndex={editable ? 0 : -1} role="button" aria-label={`Move outline corner ${i + 1}; ${point[0]}, ${point[1]} feet`} onPointerDown={event => { if (!editable || aligning) return; event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); setCorner(i); setDrag({ index: i, point }); }} onKeyDown={event => {
        if (!editable || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return; event.preventDefault(); const step = event.shiftKey ? .1 : 1; const p: Point = [point[0] + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0), point[1] + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0)]; commit(i, fromSheet([(p[0] - originX) / frame.width, (p[1] - originY) / frame.height], frame));
      }}><title>Corner {i + 1}: {point[0]}, {point[1]} ft</title></circle>)}</>}
    </svg></div></div>
    {pick && (pick.kind === "wall" ? level.walls?.[pick.index] : pick.kind === "door" ? level.doors?.[pick.index] : pick.kind === "partition" ? level.partitions?.[pick.index] : pick.kind === "column" ? level.columns?.[pick.index] : level.glazing?.[pick.index]) && <PickEditor key={`${pick.kind}${pick.index}`} level={level} pick={pick} types={types} onWall={(change) => onEditWall(pick.index, change)} onDoor={number => onEditDoor(pick.index, number)} onGlazing={(change) => onEditGlazing(pick.index, change)} onPartition={excluded => onEditPartition(pick.index, excluded)} onColumn={excluded => onEditColumn(pick.index, excluded)} onClose={() => setPick(null)}/>}
    {editable && showWalls && !!level.walls?.length && <p>Click a wall, door, glass, operable partition, guardrail or column on the plan to correct it, or to mark one that isn't what was read.</p>}
    <p>{editable && frame ? "Drag a corner to correct the outline, or enter its coordinates above. Keyboard: focus a corner, then use arrows for 1 ft or Shift + arrows for 0.1 ft. Changes save when you release." : "Review the outline against the original. Align the source sheet to enable corrections."}</p>
  </>}</div>;
}

/** The rooms the walls enclose, with their areas, and the room names on the plan that have no enclosed space of their own. */
function RoomsDetails({ level, spaces, onOpen }: { level: SchematicLevel; spaces: Room[]; /** Missing on the lowest level, or while building. */ onOpen?: (space: Room, open: boolean) => void }) {
  const loose = level.rooms.filter(r => !spaces.some(s => s.name === r.name && s.number === r.number));
  const sorted = [...spaces].sort((a, b) => Number(!!b.name) - Number(!!a.name) || a.number.localeCompare(b.number, undefined, { numeric: true }) || b.area - a.area);
  const floors = spaces.filter(r => !r.open), open = spaces.length - floors.length;
  const label = (r: Room) => `${r.number} ${r.name || "unnamed space"} (${r.area.toLocaleString()} SF)`.trim();
  return <details><summary>{spaces.length ? `Rooms · ${floors.length} enclosed by the walls, ${floors.filter(r => r.name).length} named · ${floors.reduce((n, r) => n + r.area, 0).toLocaleString()} SF${open ? ` · ${open} open to below, not counted` : ""}` : `${level.rooms.length} room names`} · Check against the plan</summary>
    {!!spaces.length && <div className="sm-table-wrap"><table className="ui-table"><thead><tr><th>Number</th><th>Room</th><th>Area · SF</th>{onOpen && <th>Floor</th>}</tr></thead><tbody>{sorted.map((r, i) => <tr key={i}><td>{r.number}</td><td>{r.name || "Unnamed space"}{r.open ? " · open to below" : ""}</td><td>{r.open ? <s>{r.area.toLocaleString()}</s> : r.area.toLocaleString()}</td>{onOpen && <td><button type="button" className="ui-btn secondary" aria-label={r.open ? `Restore the floor of ${label(r)}` : `Mark ${label(r)} open to below`} onClick={() => onOpen(r, !r.open)}>{r.open ? "Restore floor" : "Open to below"}</button></td>}</tr>)}</tbody></table></div>}
    {!!loose.length && <p>{spaces.length ? "Named on the plan without an enclosed space of their own (open to another space, or a wall wasn't read)" : "Room names read on the plan"}: {loose.map(r => `${r.number} ${r.name}`.trim()).join(" · ")}.</p>}
    {!!spaces.length && <p>Areas are measured to the wall centerlines, from the walls, doors and glass read on the plan; marking something not a wall or not glass updates them.{onOpen ? " A space open to the level below (a gym's upper volume, an atrium) has no floor in the model and isn't counted; the plan marks these with a large X, and you can correct them here." : ""}</p>}
  </details>;
}

/** The stairs arriving at a level from the one below: what the plan shows, how they rise, and the estimator's "Not a stair". */
function StairsDetails({ level, rise, onExclude }: { level: SchematicLevel; rise: number | null; onExclude?: (index: number, excluded: boolean) => void }) {
  if (!level.stairs?.length || !rise) return null;
  // To the nearest quarter inch, as a drawing prints it: 4'-4 1/4".
  const inches = (feet: number) => { const quarters = Math.round(feet * 48), ft = Math.floor(quarters / 48), whole = Math.floor((quarters % 48) / 4), part = ["", " 1/4", " 1/2", " 3/4"][quarters % 4]; return ft ? `${ft}'-${whole}${part}"` : `${whole}${part}"`; };
  const kept = level.stairs.filter(s => !s.excluded);
  return <details><summary>Stairs · {kept.length} up from the level below · {inches(rise)} floor to floor</summary>
    <div className="sm-table-wrap"><table className="ui-table"><thead><tr><th>Stair</th><th>Flights on the plan</th><th>Risers</th><th>Width</th>{onExclude && <th>Check</th>}</tr></thead><tbody>{level.stairs.map((stair, i) => {
      const pieces = stairPieces(stair.flights, rise), widths = stair.flights.map(f => inches(f.width));
      return <tr key={i}><td>Stair {i + 1}{stair.excluded ? " · marked not a stair" : ""}</td><td>{stair.flights.map(f => f.risers).join(" + ")} risers{pieces?.repeated ? ` · goes round ${pieces.runs - stair.flights.length} more ${pieces.runs - stair.flights.length === 1 ? "time" : "times"} under them to reach the floor below` : ""}</td><td>{pieces ? `${pieces.risers} of ${inches(pieces.riser)}` : "Not read"}</td><td>{[...new Set(widths)].join(", ")}</td>{onExclude && <td><button type="button" className="ui-btn secondary" aria-label={`${stair.excluded ? "Restore" : "Not a stair:"} stair ${i + 1}`} onClick={() => onExclude(i, !stair.excluded)}>{stair.excluded ? "Restore" : "Not a stair"}</button></td>}</tr>;
    })}</tbody></table></div>
    <p>Read from the treads and walkline arrow on this level's plan. Risers are the tread lines the plan shows; where they would rise more than 7" each, the stair goes round again under the flights shown. Check them against the stair sections.</p>
  </details>;
}

/**
 * The wall picked in the 3D view: what it is, its layers as the partition type sheet gives them (from the tag side), whether
 * they add up to the schedule's thickness, and where to check it: on the plan, and on the partition type sheet.
 */
function WallLayersCard({ level, index, layer, schedule, sheet, reading, onLayer, onClose, onShowPlan, onOpenSheet, onRead }: { level: SchematicLevel; index: number; layer?: number; schedule: PartitionType[]; sheet?: string; reading: boolean; onLayer: (layer: number) => void; onClose: () => void; onShowPlan: () => void; onOpenSheet?: () => void; /** Missing while building, or when the sheet already gave layers. */ onRead?: () => void }) {
  const wall = level.walls?.[index];
  if (!wall) return null;
  const length = Math.round(Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]) * 10) / 10, row = wall.type && !wall.tagReview ? scheduleRow(wall.type, schedule) : null;
  const layers = row?.layers ?? [], fit = row ? layersFit(layers, row.thickness) : "unknown";
  const hasLayerGeometry = !!row && !wall.tagReview && wall.tagRead?.basis !== "image" && dimensionedWallLayers(layers, row.thickness, wall.thickness).length > 0;
  const measured = Math.round(wall.thickness * 12 * 10) / 10;
  const printed = row ? parseInches(row.thickness) : null;
  const mismatch = printed !== null && Math.abs(measured - printed) > .5;
  const why = !wall.type ? "Awaiting a wall type from the plan."
    : !row ? "This type needs a unique match in the wall assembly drawings."
    : "The matching detail still needs readable layer labels.";
  return <section className="sm-layers" aria-label={`Wall ${index + 1} layers`}>
    <header>
      <div><strong>Wall {index + 1}{wall.type ? " · " + wall.type : ""}</strong><span>{level.name} · {length} ft long · {measured}" thick on the plan</span></div>
      <button type="button" className="sm-layers-close" aria-label="Return to model" onClick={onClose}>×</button>
    </header>
    {wall.tagReview ? <p className="sm-layers-warn">Type tags disagree on this wall. Check the printed plan.</p>
      : wall.type && <p>{wall.tagRead?.basis === "printed" ? "Printed type tag" : wall.tagRead?.basis === "continuation" ? "Continues a wall with a printed tag" : wall.typeSet || wall.edited ? "Adjusted type" : "Type tag needs plan review"}</p>}
    {row && <p>{[row.description, row.thickness && row.thickness + " on the detail", row.rating].filter(Boolean).join(" · ")}</p>}
    {mismatch && <p className="sm-layers-warn">Plan thickness {measured}" differs from the detail's {row!.thickness}. Check the type on the plan.</p>}
    {layers.length ? <>
      <AssemblyLayerList rows={layers.map(layer => ({ material: layer.material, size: layer.inches === null ? undefined : inchesLabel(layer.inches) }))}
        active={layer} onLayer={onLayer}/>
      {!hasLayerGeometry && <p>Layer spacing is illustrative. Check the drawing for thicknesses.</p>}
      {fit === "off" && <p className="sm-layers-warn">The listed thicknesses differ from the overall detail dimension.</p>}
    </> : <p>{why}</p>}
    <div className="sm-layers-actions">
      <Button onClick={onShowPlan}>Show on the plan</Button>
      {onOpenSheet && <Button onClick={onOpenSheet}>Open detail · {row?.source?.sheet ?? sheet}</Button>}
      {onRead && sheet && wall.type && !layers.length && (!schedule.length || row && !schedule.some(type => type.layers?.length)) &&
        <Button disabled={reading} onClick={onRead}>{reading ? "Reading the layers…" : "Read wall layers"}</Button>}
    </div>
  </section>;

}

export function SchematicModelStudio({ project, navigate, notify, site }: { project: Project; site: SiteLocationDraft } & Pick<ViewProps, "navigate" | "notify">) {
  const { model, run } = useSchematicModel(), { documents, ready } = useProjectDocuments();
  const [pending, setPending] = useState<SchematicModel | null>(null), [busy, setBusy] = useState(false), [progress, setProgress] = useState(""), [error, setError] = useState(""), [graphicsError, setGraphicsError] = useState("");
  const [selected, setSelected] = useState(""), [shown, setShown] = useState<string[] | null>(null), [explode, setExplode] = useState(false), [pins, setPins] = useState(false), [walls, setWalls] = useState(true), [showOutlineEditor, setShowOutlineEditor] = useState(false), [source, setSource] = useState<{ documentId: string; sheet: string; page: number; label: string; quote?: string } | null>(null);
  const [cutaway, setCutaway] = useState(true), [outlinePreference, setOutlinePreference] = useState<boolean | null>(null), [symbols, setSymbols] = useState(true);
  const [untaggedType, setUntaggedType] = useState("");
  const [height, setHeight] = useState("14"), [frames, setFrames] = useLocalDraft<Record<string, SheetFrame>>("schematic-sheet-frames", {});
  const [selection, setSelection] = useState<SchematicPick | null>(null), [planFocus, setPlanFocus] = useState<PlanFocus | null>(null), [readingLayers, setReadingLayers] = useState(false);
  const abort = useRef<AbortController | null>(null), layersAbort = useRef<AbortController | null>(null), camera = useRef<CameraApi | null>(null), viewer = useRef<HTMLDivElement>(null), outlinePanel = useRef<HTMLDivElement>(null);
  const loaded = pending ?? model;
  const current = useMemo(() => {
    if (!loaded) return loaded;
    const levels = reviewSchematicPlacement(loaded.levels);
    return levels === loaded.levels ? loaded : { ...loaded, levels };
  }, [loaded]);
  const firstLevelId = current?.levels[0]?.id;
  const stackLevels = current?.levels.filter(item => !item.alignmentUnverified).map(item => item.id) ?? [];
  const visible = useMemo(() => current?.levels.filter(l => shown ? shown.includes(l.id) : l.id === firstLevelId).map(l => l.id) ?? [], [current, shown, firstLevelId]);
  const level = current?.levels.find(l => l.id === selected && (!visible.length || visible.includes(l.id))) ??
    current?.levels.find(l => visible.includes(l.id)) ?? current?.levels[0];
  const spacesByLevel = useMemo(() => new Map(current?.levels.map(item => [item.id, levelSpaces(item)])), [current]);
  const floorsByLevel = useMemo(() => new Map(current?.levels.map(item => [item.id, floorSurfaces(item, spacesByLevel.get(item.id) ?? [])])), [current, spacesByLevel]);
  const buildSiteModel = useMemo(() => current?.levels.length ? async () => {
    const { schematicSiteGlb } = await import("./schematic-site-model");
    return schematicSiteGlb(current, floorsByLevel);
  } : undefined, [current, floorsByLevel]);
  const sitePanel = useRef<HTMLDivElement>(null);
  const [siteRender, setSiteRender] = useState(false);
  const spaces = (level && spacesByLevel.get(level.id)) ?? [];
  const detached = level ? detachedTraceCount(level) : 0;
  const hasPlanDetails = current?.levels.some(item => visible.includes(item.id) && (
    item.walls?.some(wall => !wall.excluded) || item.doors?.some(door => door.kind === "door" && !door.excluded) ||
    [item.glazing, item.partitions, item.columns, item.stairs].some(parts => parts?.some(part => !part.excluded))
  ));
  // Older readings with just a footprint open with it visible, until the user chooses otherwise.
  const showOutline3D = outlinePreference ?? !hasPlanDetails;
  const pickedLevel = selection && current?.levels.find(item => item.id === selection.levelId);
  const heldPick = selection?.kind === "door" ? pickedLevel?.doors?.[selection.index]?.excluded :
    selection?.kind === "glazing" ? pickedLevel?.glazing?.[selection.index]?.excluded :
    selection?.kind === "wall" ? pickedLevel?.walls?.[selection.index]?.excluded : false;
  const activePick = walls && selection && !heldPick && visible.includes(selection.levelId) ? selection : null;
  const wallPick = activePick?.kind === "wall" ? activePick : null;
  // A symbol's marker shows with the Symbols checkbox, whatever the plan details show.
  const symbolPick = symbols && selection?.kind === "symbol" && visible.includes(selection.levelId) ? selection : null;
  const symbolPicked = symbolPick && current ? pickedSymbol(current, symbolPick) : null;
  const symbolCount = current?.levels.reduce((count, item) => count + (item.symbols?.filter(symbol => !symbol.excluded).length ?? 0), 0) ?? 0;
  const [planChoice, setPlanChoice] = useState<{ levelId: string; area: number } | null>(null);
  const areaIndex = planChoice?.levelId === level?.id ? planChoice?.area ?? 0 : 0;
  const doc = documents.find(d => level && d.id === planSource(level, areaIndex).documentId), sourceDoc = documents.find(d => d.id === source?.documentId);
  const register = drawingRegister(documents), section = heightSheet(register);
  const schedule = current?.partitionTypes ?? NO_TYPES, typeSheet = partitionTypeSheet(register), typeSheetName = current?.partitionSheet ?? typeSheet?.sheet;
  const typeSheetRow = register.find(r => r.sheet === typeSheetName), pickLevel = wallPick ? current?.levels.find(l => l.id === wallPick.levelId) : undefined;
  const wallType = wallPick && pickLevel?.walls?.[wallPick.index]?.type;
  const wallDetail = wallType ? scheduleRow(wallType, schedule)?.source : undefined;
  const floorPick = activePick?.kind === "floor" ? activePick : null;
  const floorLevel = floorPick && current?.levels.find(item => item.id === floorPick.levelId);
  const floorRoom = floorPick && floorsByLevel.get(floorPick.levelId)?.[floorPick.index];
  const floorAssembly = floorLevel && floorRoom ? floorAssemblyForSurface(floorLevel, floorRoom, current?.floorDetails) : null;
  const floorPlan = floorLevel && floorRoom ? (floorRoom.structural ? floorLevel.structuralSlab?.source : undefined) ??
    planSource(floorLevel, floorPlanAreaAt(floorLevel, floorRoom.at) ?? 0) : null;
  useEffect(() => () => { abort.current?.abort(); layersAbort.current?.abort(); }, []);
  useEffect(() => { setSelection(null); setPlanFocus(null); setPlanChoice(null); }, [current?.builtAt]);
  useEffect(() => { if (planFocus) outlinePanel.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [planFocus]);
  function inspect(pick: SchematicPick) {
    setWalls(true);
    if (!visible.includes(pick.levelId)) { setShown([pick.levelId]); setExplode(false); }
    if (planFocus?.levelId !== pick.levelId) setPlanFocus(null);
    setSelected(pick.levelId);
    setSelection(pick);
  }
  function toggleLevel(item: SchematicLevel, checked: boolean) {
    const next = checked
      ? item.alignmentUnverified ? [item.id] : [...visible.filter(id => stackLevels.includes(id)), item.id]
      : visible.filter(id => id !== item.id);
    setShown(next);
    if (checked && item.alignmentUnverified) { setSelected(item.id); setExplode(false); }
    if (selection && !next.includes(selection.levelId)) setSelection(null);
  }
  function openWall(levelId: string, index: number) {
    inspect({ kind: "wall", levelId, index });
    viewer.current?.scrollIntoView({ block: "nearest" });
  }
  function showOnPlan(levelId: string, kind: PlanFocus["kind"], index: number) {
    const item = current?.levels.find(level => level.id === levelId);
    const part = kind === "door" ? item?.doors?.[index] : kind === "glazing" ? item?.glazing?.[index] : item?.walls?.[index];
    setPlanChoice({ levelId, area: part?.planArea ?? 0 });
    setSelected(levelId);
    setShowOutlineEditor(true);
    setPlanFocus({ levelId, kind, index, at: Date.now() });
  }
  function openDimension(dimension: DimensionSource, label: string) {
    setSource({ ...dimension, label });
  }
  async function readLayers() {
    const control = new AbortController(); layersAbort.current = control; setReadingLayers(true); setError("");
    try {
      const read = await readWallLayers(documents, control.signal);
      if (control.signal.aborted) return;
      change(m => setPartitionTypes(m, read.partitionTypes, read.partitionSheet));
      const withLayers = read.partitionTypes.filter(t => t.layers?.length).length;
      notify(withLayers ? `Layers read for ${withLayers} of ${read.partitionTypes.length} wall types on ${read.partitionSheet}. Check them on the sheet.` : `${read.partitionSheet}'s legend and sections didn't give the wall types' layers.`);
    } catch (failure) { if (!control.signal.aborted) setError(failure instanceof Error ? failure.message : "The wall layers could not be read."); }
    finally { if (layersAbort.current === control) { setReadingLayers(false); layersAbort.current = null; } }
  }
  useEffect(() => { setHeight(String(level?.height ?? 14)); }, [level?.id, level?.height]);
  async function build() {
    const control = new AbortController(); abort.current = control; setBusy(true); setError(""); setProgress("Finding floor plans…");
    try { const built = await buildSchematicModel({ documents, project, signal: control.signal, onProgress: text => { if (!control.signal.aborted) setProgress(text); } }); if (!control.signal.aborted) { setPending(built); setShown(null); setSelected(built.levels[0]?.id ?? ""); setProgress("Review the schematic and its source sheets before saving."); } }
    catch (failure) { if (!control.signal.aborted) setError(failure instanceof Error ? failure.message : "The schematic model could not be built."); }
    finally { if (abort.current === control) { setBusy(false); abort.current = null; } }
  }
  function change(action: (m: SchematicModel) => SchematicModel) {
    if (pending) {
      try { setPending(action(pending)); }
      catch (failure) {
        setError(failure instanceof Error ? failure.message : "The preview could not be corrected.");
        return;
      }
      setError("");
    } else {
      const message = run(m => {
        if (!m) throw new Error("Build and accept a schematic first.");
        return action(m);
      });
      setError(message ?? "");
      if (message) return;
    }
    // Room polygons are derived from the corrected drawing geometry and may have different indices.
    setSelection(pick => pick?.kind === "floor" ? null : pick);
  }
  return <div className="sm-studio"><PageHeader eyebrow={`${project.name} / Model studio`} title="Schematic model" description="Inspect the rooms, openings and levels read from your floor plans." actions={<><Button onClick={() => navigate("documents")}>Project files</Button>{busy ? <Button onClick={() => { abort.current?.abort(); setProgress("Build stopped. The saved model is retained."); }}>Stop building</Button> : <Button disabled={!ready || !documents.length} variant="primary" onClick={build}>{model || pending ? "Rebuild schematic model" : "Build a schematic model from the drawings"}</Button>}</>}/>
    <PreviewNote><strong>Schematic: not measured</strong> · Check the footprint, scale and heights. Room names are read by AI; check them.</PreviewNote>
    {(busy || progress) && <p role="status">{progress}</p>}{error && <p role="alert">{error}</p>}
    {pending && <div className="sm-review"><Badge tone="amber">AI preview · Not saved</Badge><Button disabled={busy} variant="primary" onClick={() => { if (pending.levels.some(l => levelFootprints(l).some(outline => !footprintValid(outline)) || !Number.isFinite(l.height) || l.height < 6 || l.height > 60)) { setError("Correct crossing or collapsed outlines and heights outside 6 to 60 ft before saving."); return; } const message = run(() => pending); if (message) setError(message); else { setPending(null); setProgress(""); notify("Schematic saved. Check its source sheets and correct the outline or heights as needed."); } }}>Use this schematic model</Button><Button onClick={() => { setPending(null); setProgress(""); }}>Discard preview</Button></div>}
    {!current ? <Panel><Empty title={documents.length ? "Ready to read your floor plans" : "Upload floor plans and building sections"} description="Architectural floor-plan titles identify levels. A section or elevation sheet provides floor heights. Missing scales or heights are labelled as assumptions." action={<Button onClick={() => navigate("documents")}>Open project files</Button>}/></Panel> : <>
      <div className="ms-source-switch">
        <div role="group" aria-label="Schematic model view">
          <button type="button" aria-pressed={!siteRender} className={!siteRender ? "active" : ""} onClick={() => setSiteRender(false)}>Drawing model</button>
          <button type="button" aria-pressed={siteRender} className={siteRender ? "active" : ""} onClick={() => setSiteRender(true)}>Site render</button>
        </div>
      </div>
      {siteRender && buildSiteModel ? <SchematicSiteRender site={site[0]} projectAddress={project.location} buildModel={buildSiteModel} onSiteAddress={() => {
        sitePanel.current?.scrollIntoView({ block: "start" });
        sitePanel.current?.focus({ preventScroll: true });
      }}/> : <div className="sm-workspace">
        <div className="sm-viewer" ref={viewer}>
          <div className="sm-toolbar">
            <span className="sm-view-caption">{visible.length === 1 ? current.levels.find(item => item.id === visible[0])?.name : "Drawing model"}</span>
            <div className="sm-view-buttons">
              <Button onClick={() => { setSelection(null); camera.current?.home(); }}>Reset view</Button>
              <Button onClick={() => { setSelection(null); camera.current?.top(); }}>Top view</Button>
              <div className="sm-zoom" role="group" aria-label="Model zoom">
                <button type="button" className="ui-btn secondary" aria-label="Zoom out" onClick={() => camera.current?.zoom(1.2)}>−</button>
                <button type="button" className="ui-btn secondary" aria-label="Zoom in" onClick={() => camera.current?.zoom(1 / 1.2)}>+</button>
              </div>
            </div>
          </div>
          {!visible.length && <p className="sm-empty-view" role="status">Select a level to show its model.</p>}
          {!!visible.length && !showOutline3D && (!hasPlanDetails || !walls) &&
            <p className="sm-empty-view" role="status">Turn on the 3D outline to see the footprint.</p>}
          <div className="sm-canvas-wrap">
            <SchematicCanvas model={current} spacesByLevel={spacesByLevel} floorsByLevel={floorsByLevel} visible={visible} explode={explode} pins={pins}
              walls={walls} cutaway={cutaway} showOutline3D={showOutline3D} symbols={symbols} schedule={schedule}
              selection={symbolPick ?? (activePick?.kind === "symbol" ? null : activePick)} onPick={pick => { setSelection(pick); if (pick) setSelected(pick.levelId); }}
              camera={camera} onError={setGraphicsError}/>
            {wallPick && pickLevel && <WallLayersCard key={pickLevel.id + ":" + wallPick.index} level={pickLevel} index={wallPick.index}
              layer={wallPick.layer} schedule={schedule} sheet={typeSheetName} reading={readingLayers}
              onLayer={layer => setSelection({ ...wallPick, layer: wallPick.layer === layer ? undefined : layer })}
              onClose={() => setSelection(null)} onShowPlan={() => showOnPlan(pickLevel.id, "wall", wallPick.index)}
              onOpenSheet={wallDetail ? () => openDimension(wallDetail, "Wall assembly") : typeSheetRow ? () => setSource({ documentId: typeSheetRow.doc.id, sheet: typeSheetRow.sheet, page: typeSheetRow.page, label: "Partition types" }) : undefined}
              onRead={busy || !typeSheet ? undefined : readLayers}/>}
            {floorPick && floorRoom && floorLevel && <FloorLayersCard room={floorRoom} level={floorLevel.name} structuralSheet={floorRoom.structural ? floorPlan?.sheet : undefined}
              assembly={floorAssembly} active={floorPick.layer} onClose={() => setSelection(null)}
              onLayer={layer => setSelection({ ...floorPick, layer: floorPick.layer === layer ? undefined : layer })}
              onOpen={floorAssembly ? () => openDimension(floorAssembly.source, "Floor assembly") : undefined}
              onPlan={floorPlan ? () => setSource({ ...floorPlan, label: floorLevel.name }) : undefined}/>}
            {symbolPicked && (({ level: symbolLevel, symbol, type }) => {
              const plan = planSource(symbolLevel, symbol.planArea ?? 0), open = (id: string) => documents.some(document => document.id === id);
              return <SymbolCard key={symbolLevel.id + ":" + symbolPick?.index} level={symbolLevel} type={type}
                count={(symbolLevel.symbols ?? []).filter(item => item.type === type.key && !item.excluded).length} onClose={() => setSelection(null)}
                onPlan={open(plan.documentId) ? () => setSource({ ...plan, label: symbolLevel.name }) : undefined}
                onLegend={open(type.source.documentId) ? () => setSource({ ...type.source, label: "Symbol legend" }) : undefined}/>;
            })(symbolPicked)}
          </div>
          {graphicsError && <p className="sm-empty-view" role="alert">{graphicsError}</p>}
          <div className="sm-options" role="group" aria-label="Model display options">
            <label><input type="checkbox" checked={cutaway} onChange={e => setCutaway(e.target.checked)}/>Cutaway walls</label>
            <label><input type="checkbox" checked={pins} onChange={e => setPins(e.target.checked)}/>All room labels</label>
            <label><input type="checkbox" checked={showOutline3D} onChange={e => setOutlinePreference(e.target.checked)}/>Show 3D outline</label>
            <label><input type="checkbox" checked={walls} onChange={e => setWalls(e.target.checked)}/>Plan details</label>
            <label title={symbolCount ? `${symbolCount} symbols from the legends` : current.symbolTypes?.length ? "None of the legends' symbols were found on the plans." : "No symbol legend was read. Rebuild the model to read the legends."}>
              <input type="checkbox" checked={symbols && symbolCount > 0} disabled={!symbolCount} onChange={e => setSymbols(e.target.checked)}/>Symbols</label>
            {stackLevels.length > 1 && <label><input type="checkbox" checked={explode} onChange={e => {
              setExplode(e.target.checked);
              if (e.target.checked) setShown(stackLevels);
            }}/>Explode levels</label>}
          </div>
          <small>Drag to orbit · Scroll to zoom · Select an element to inspect</small>
        </div>
        <aside className="sm-levels">
          <SchematicObjectInspector levels={current.levels} spaces={floorsByLevel} floorFinishes={current.floorFinishes}
            pick={activePick?.kind === "wall" || activePick?.kind === "symbol" ? null : activePick} canOpenPlan={plan => documents.some(document => document.id === plan.documentId)}
            onPick={(pick, isolateLevel) => {
              inspect(pick);
              if (isolateLevel) {
                setShown([pick.levelId]); setCutaway(true); setExplode(false);
              }
              if (pick.kind === "floor") viewer.current?.scrollIntoView({ block: "nearest" });
            }}
            onClose={() => setSelection(null)} onDimension={openDimension} onPlan={(item, pick, plan) => {
              if (pick.kind === "door" || pick.kind === "glazing") showOnPlan(item.id, pick.kind, pick.index);
              else setSource({ ...plan, label: item.name });
            }}/>
          <Panel title="Levels and sources" subtitle={current.levels.length + (current.levels.length === 1 ? " level" : " levels")} action={stackLevels.length > 1 && stackLevels.some(id => !visible.includes(id)) ? <Button onClick={() => setShown(stackLevels)}>{stackLevels.length === current.levels.length ? "Show all" : "Show aligned levels"}</Button> : undefined}>{current.levels.map((l, i) => <article key={l.id} className={level?.id === l.id ? "active" : ""}><div className="sm-level-heading"><input type="checkbox" aria-label={"Show " + l.name} checked={visible.includes(l.id)} onChange={e => toggleLevel(l, e.target.checked)}/><span aria-hidden="true" style={{ background: colors[i % colors.length] }}/><button type="button" onClick={() => { setSelected(l.id); setShown([l.id]); setExplode(false); setSelection(null); setPlanFocus(null); }}>{l.name}</button></div>{l.alignmentUnverified && <p>View separately · alignment needs review</p>}<p>Elevation {l.elevation} ft · Height {l.height} ft<br/>{Math.round(levelFootprints(l).reduce((area, outline) => area + polygonArea(outline), 0)).toLocaleString()} SF footprint · {l.rooms.length} rooms<br/>{(t => t ? `${t.count.toLocaleString()} walls · ${t.feet.toLocaleString()} ft of wall${t.doors === null ? "" : ` · ${t.doors} doors${t.compartments ? ` (+${t.compartments} toilet-stall doors)` : ""}`}${t.glassFeet === null ? "" : ` · ${t.glassFeet.toLocaleString()} ft of glass`}${t.partitionFeet ? ` · ${t.partitionFeet.toLocaleString()} ft of operable partition` : ""}${t.railingFeet ? ` · ${t.railingFeet.toLocaleString()} ft of guardrail` : ""}${t.columns ? ` · ${t.columns} columns` : ""}${t.stairs ? ` · ${t.stairs} ${t.stairs === 1 ? "stair" : "stairs"} up from the level below` : ""}` : "Rebuild to read walls from the plan's lines")(wallTotals(l))}</p><p>{l.sizing}</p>{(l.planAreas?.map(area => area.source) ?? [l.source]).map(plan => <button key={plan.sheet} className="sm-source-link" onClick={() => { setSelected(l.id); setSource({ ...plan, label: l.name }); }}>{plan.sheet} · PDF page {plan.page}{plan.quote && " · " + plan.quote}</button>)}{l.unplacedPlans?.map(plan => <button key={plan.sheet} className="sm-source-link" onClick={() => setSource({ ...plan, label: l.name })}>{plan.sheet} · Alignment needed</button>)}</article>)}</Panel>
      {level && <Panel title={`${level.name} corrections`}>
        <SchematicHeightEvidence level={level} onOpen={openDimension}/>
        {detached > 0 && <p>{detached} detached {detached === 1 ? "trace stays" : "traces stay"} off the 3D model. Open the source plan to review.</p>}
        <form onSubmit={event => { event.preventDefault(); change(m => setLevelHeight(m, level.id, Number(height))); }}>
          <label className="ui-field">Floor-to-floor height · ft<input disabled={busy} type="number" min="6" max="60" step=".001" required value={height} onChange={event => setHeight(event.target.value)}/></label>
          <Button disabled={busy} type="submit">Apply height</Button>
        </form>
        <p>Levels above move when you apply a new height.</p>
        {section && !level.vertical?.datum && <Button onClick={() => setSource({ documentId: section.doc.id, sheet: section.sheet, page: section.page, label: "Height source" })}>Check heights on {section.sheet}</Button>}
        <button type="button" className="ui-btn secondary" aria-expanded={showOutlineEditor} onClick={() => setShowOutlineEditor(v => !v)}>{showOutlineEditor ? "Close outline editor" : "Edit outline on source sheet"}</button>
        {level.wallNote && <p>Walls: {level.wallNote} They are read from the drawing's own lines, not traced by hand; check them on the sheet. Wall quantities are not priced yet.</p>}
      {!!level.walls?.length && <details><summary>Wall length by type · {keptWalls(level).filter(w => w.type && !w.typeSet && !w.edited).length} walls typed from the plan's tags{level.walls.some(w => w.edited || w.excluded && !w.outsidePlan) ? ` · ${level.walls.filter(w => w.edited || w.excluded && !w.outsidePlan).length} corrected by you` : ""}</summary>
        <div className="sm-table-wrap"><table className="ui-table"><thead><tr><th>Type</th><th>What it is</th><th>Rough thickness</th><th>Rating</th><th>Walls</th><th>Length · ft</th><th>Face area · SF</th><th>Layers</th></tr></thead><tbody>{wallTypeTotals(keptWalls(level), level.height).map(t => {
          const row = t.type === "Untagged" ? null : scheduleRow(t.type, current.partitionTypes ?? []), wall = longestWallOfType(level, t.type);
          return <tr key={t.type}><td>{t.type}</td><td>{t.type === "Untagged" ? "No tag on the plan" : row ? row.description : current.partitionTypes?.length ? <strong>Not in the partition schedule: check the tag on the plan</strong> : "—"}</td><td>{row?.thickness ?? ""}</td><td>{row?.rating ?? ""}</td><td>{t.walls}</td><td>{t.feet.toLocaleString()}</td><td>{t.squareFeet.toLocaleString()}</td><td>{wall >= 0 && <button type="button" className="ui-btn secondary" aria-label={`Open the longest ${t.type === "Untagged" ? "untagged wall" : `${t.type} wall`} in 3D${row?.layers?.length ? " to see its layers" : ""}`} onClick={() => openWall(level.id, wall)}>{row?.layers?.length ? `${row.layers.length} layers · Open in 3D` : "Open in 3D"}</button>}</td></tr>;
        })}</tbody></table></div>
        {!!level.glazing?.filter(g => !g.excluded).length && <p>Glass: {glazingTotals(level.glazing.filter(g => !g.excluded)).map(t => `${t.type} ${t.feet.toLocaleString()} ft`).join(" · ")}</p>}
        <p>Types come from the partition tags on the plan{current.partitionSheet ? `; what each one is, from the partition schedule on ${current.partitionSheet}` : ""}. Typical partitions are often not tagged; set them below once you have checked the general notes.</p>
        <form onSubmit={e => { e.preventDefault(); change(m => setUntaggedWallType(m, level.id, untaggedType)); }}><label className="ui-field">Set untagged walls to<input disabled={busy} maxLength={16} value={untaggedType} onChange={e => setUntaggedType(e.target.value)} placeholder="e.g. SA3.10"/></label><Button disabled={busy} type="submit">{untaggedType.trim() ? "Apply to untagged walls" : "Clear the type I set"}</Button></form>
      </details>}<SymbolsDetails level={level} types={current.symbolTypes ?? []}/><StairsDetails level={level} rise={stairRise(current, level)} onExclude={busy ? undefined : (index, excluded) => change(m => editStair(m, level.id, index, excluded))}/><RoomsDetails level={level} spaces={spaces} onOpen={busy || level.order === Math.min(...current.levels.map(l => l.order)) ? undefined : (space, open) => change(m => setOpenToBelow(m, level.id, space, open))}/></Panel>}</aside></div>}
      {current.warnings.length > 0 && <Panel title="Sizing and reading warnings"><ul>{current.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></Panel>}
      {showOutlineEditor && level && <div ref={outlinePanel} className="sm-outline-panel"><Panel title={`${level.name} outline correction`} subtitle="Uses the original stored plan. Printed scale or your explicit alignment fixes the image-to-feet conversion.">{level.planAreas && level.planAreas.length > 1 && <label className="ui-field">Area plan<select value={areaIndex} onChange={event => { setPlanChoice({ levelId: level.id, area: Number(event.target.value) }); setPlanFocus(null); }}>{level.planAreas.map((area, index) => <option key={area.source.sheet} value={index}>{area.source.sheet}</option>)}</select></label>}{doc ? <OutlineSheet key={`${current.builtAt}:${level.id}:${areaIndex}`} areaIndex={areaIndex} focus={planFocus?.levelId === level.id ? planFocus : null} onPickWall={index => inspect({ kind: "wall", levelId: level.id, index })} level={level} spaces={spaces} doc={doc} frameKey={[current.builtAt, level.id, ...(level.planAreas?.length ? [areaIndex] : [])].join(":")} frames={frames} saveFrame={(key, frame) => setFrames(values => ({ ...values, [key]: frame }))} editable={!busy} types={[...new Set([...current.levels.flatMap(l => (l.walls ?? []).map(w => w.type).filter((t): t is string => !!t)), ...(current.partitionTypes ?? []).map(t => t.tag)])].sort()} onEditWall={(index, edit) => change(m => editWall(m, level.id, index, edit))} onEditDoor={(index, number) => change(m => editDoorNumber(m, level.id, index, number))} onEditGlazing={(index, edit) => change(m => editGlazing(m, level.id, index, edit))} onEditPartition={(index, excluded) => change(m => editPartition(m, level.id, index, excluded))} onEditColumn={(index, excluded) => change(m => editColumn(m, level.id, index, excluded))} onMove={(index, point) => change(m => { const original = m.levels.find(l => l.id === level.id)!; const outline = original.planAreas?.[areaIndex]?.outline ?? original.outline; const moved = moveOutlinePoint(m, level.id, index, point, areaIndex); return index === 0 && openOutline(outline).length !== outline.length ? moveOutlinePoint(moved, level.id, outline.length - 1, point, areaIndex) : moved; })}/> : <p role="alert">The original source document is unavailable. Restore it in Project files to correct this outline.</p>}</Panel></div>}
    </>}
    <div ref={sitePanel} className="sm-site-panel" tabIndex={-1}><SiteContext project={project} draft={site}/></div>
    {source && <Modal wide title={`${source.sheet} source drawing`} subtitle={`${source.label} · PDF page ${source.page}`} onClose={() => setSource(null)}>{sourceDoc ? <StoredDocumentViewer doc={sourceDoc} page={source.page} onPageChange={() => {}} range={{ first: source.page, last: source.page }} highlight={source.quote}/> : <p role="alert">This source document is unavailable. Open Project files to restore it.</p>}</Modal>}
  </div>;
}
