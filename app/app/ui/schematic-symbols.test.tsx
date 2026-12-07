import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import type { SymbolType } from "../../lib/plan-symbols";
import { schematicObjectPick } from "./schematic-scene";
import { addSymbolMarkers, MARKER_SIZE, pickedSymbol, symbolBadge, symbolColor, symbolHalo, symbolMarkers } from "./schematic-symbols";

const source = { documentId: "set", sheet: "G-001", page: 3 };
const types: SymbolType[] = [
  { key: "FEC:FEC", name: "FIRE EXTINGUISHER CABINET", what: "A fire extinguisher in a cabinet in or on the wall", trade: "drywall", furnishedBy: "specialties", shape: "rectangle", letters: "FEC", source },
  { key: "FLOORDRAIN:FD", name: "FLOOR DRAIN", what: "A drain set in the floor", trade: "plumbing", shape: "circle", letters: "FD", source },
  { key: "EXITSIGN", name: "EXIT SIGN", what: "A lit exit sign", trade: "electrical", shape: "circle", letters: "", source },
  { key: "FLOORBOXX", name: "OWNER DEVICE", what: "", trade: "", shape: "mark", letters: "", source },
];
const level = { id: "L1", symbols: [
  { type: "FEC:FEC", at: [12, 30] as [number, number] },
  { type: "FLOORDRAIN:FD", at: [40, 8] as [number, number] },
  { type: "EXITSIGN", at: [20, 20] as [number, number] },
  { type: "EXITSIGN", at: [90, 90] as [number, number], excluded: true, outsidePlan: true },
  { type: "GONE", at: [1, 1] as [number, number] },
  { type: "FLOORBOXX", at: [5, 5] as [number, number] },
] };

test("each copy is a marker at its place on its floor, as high as its kind is mounted, in its trade's colour", () => {
  const markers = symbolMarkers(level, types, 14);
  assert.deepEqual(markers.map(m => [m.index, m.at, m.badge]), [[0, [12, 4, -30], "FEC"], [1, [40, .6, -8], "FD"], [2, [20, 8, -20], "ES"], [5, [5, 4, -5], "OD"]],
    "Plan y runs to -z, as the rooms' labels do; one held off the floor, or of a type the legend lost, isn't shown");
  assert.equal(markers[0].label, "FIRE EXTINGUISHER CABINET · Installed by Drywall · furnished by Specialties");
  assert.equal(markers[3].label, "OWNER DEVICE · Trade not known");
  assert.deepEqual(markers.map(m => m.color), [symbolColor("drywall"), symbolColor("plumbing"), symbolColor("electrical"), "#64748b"]);
  assert.deepEqual(symbolMarkers(level, types, 5).map(m => m.at[1]), [4, .6, 4.5, 4], "Under cutaway walls nothing floats over the cut");
  assert.deepEqual(symbolMarkers({}, types, 14), [], "A model built before symbols were read has none");
  assert.equal(symbolBadge({ name: "ACCESS PANEL", letters: "" }), "AP");
});

test("markers are sprites the same size on screen at any distance, picked as the copy on its level", () => {
  const scope = new THREE.Group();
  const sprites = addSymbolMarkers(scope, "L1", symbolMarkers(level, types, 14), () => null);
  assert.equal(sprites.length, 4);
  assert.deepEqual(sprites.map(s => s.userData.symbol), [0, 1, 2, 5]);
  assert.ok(sprites.every(s => s.userData.levelId === "L1" && s.material.sizeAttenuation === false && s.material.depthTest === false));
  assert.equal(sprites[0].scale.x, MARKER_SIZE);
  assert.equal((sprites[1].material.color as THREE.Color).getHexString(), symbolColor("plumbing").slice(1), "Without a badge picture, its trade's colour");
  const stems = scope.children.find(o => o instanceof THREE.LineSegments) as THREE.LineSegments;
  assert.deepEqual([...stems.geometry.getAttribute("position").array].slice(0, 6).map(n => Math.round(n * 100) / 100), [12, .05, -30, 12, 4, -30], "A stem from the floor to each marker");
  assert.deepEqual(schematicObjectPick({ object: sprites[2] } as unknown as THREE.Intersection), { kind: "symbol", levelId: "L1", index: 2 });
  assert.equal(addSymbolMarkers(new THREE.Group(), "L1", []).length, 0);
});

test("a click on a marker in the viewer's mirrored model picks it, and its halo rings it", () => {
  // As the viewer: plan y runs to -z in a group mirrored back (schematic-model SchematicCanvas).
  const scene = new THREE.Scene(), group = new THREE.Group(), scope = new THREE.Group();
  group.scale.z = -1; group.add(scope); scene.add(group);
  const sprites = addSymbolMarkers(scope, "L1", symbolMarkers(level, types, 14), () => null);
  scene.updateMatrixWorld(true);
  const target = sprites[0].getWorldPosition(new THREE.Vector3());
  assert.deepEqual(target.toArray().map(n => Math.round(n * 100) / 100), [12, 4, 30], "Back where the plan has it");
  const camera = new THREE.PerspectiveCamera(42, 1, .1, 10000);
  camera.position.set(60, 90, 140); camera.lookAt(target); camera.updateMatrixWorld();
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = ray.intersectObjects(sprites, false)[0];
  assert.deepEqual(hit && schematicObjectPick(hit), { kind: "symbol", levelId: "L1", index: 0 });
  ray.setFromCamera(new THREE.Vector2(.5, .5), camera);
  assert.equal(ray.intersectObjects(sprites, false).length, 0, "Nothing picked away from the markers");
  const halo = symbolHalo(sprites[0]);
  assert.deepEqual(halo.position.toArray().map(n => Math.round(n * 100) / 100), [12, 4, 30]);
  assert.ok(halo.scale.x > MARKER_SIZE);
});

test("a pick finds its copy, level and type, and nothing once the model has changed under it", () => {
  const model = { levels: [{ ...level, name: "Level 01" }] as never, symbolTypes: types };
  assert.equal(pickedSymbol(model, { levelId: "L1", index: 1 })?.type.name, "FLOOR DRAIN");
  assert.equal(pickedSymbol(model, { levelId: "L1", index: 3 }), null, "Held off the floor");
  assert.equal(pickedSymbol(model, { levelId: "L1", index: 4 }), null, "Its type is gone");
  assert.equal(pickedSymbol(model, { levelId: "L2", index: 0 }), null);
  assert.equal(pickedSymbol({ ...model, symbolTypes: undefined }, { levelId: "L1", index: 0 }), null);
});
