"use client";

// The Exterior model's building (Marcel, 4 Dec 2026, item 4): each level's footprint walled in from its floor to the next,
// and every outside face painted with the materials of the elevation that shows it (lib/facade-materials). Each texel
// takes the material drawn at its own place on that elevation, so nothing is copied as a picture and nothing is mirrored.
// Plan feet map to the world as (x, height, plan y), as the drawing model shows them after its flip: south toward the viewer,
// east to the right.

import * as THREE from "three";
import { assignFaces, elevationX, facadeFaces, facingNormal, materialAt, materialColor, type FacadeFace, type FacadeKind, type FacadeMaterial, type FacadeReading, type FaceView } from "../../lib/facade-materials";
import { pieceKind, type PlacedPiece } from "../../lib/facade-pieces";
import { levelFootprints, type Point, type SchematicLevel, type SchematicModel } from "../../lib/schematic-model";

/** Texels per foot on the faces: 2 inches each. */
export const PX_PER_FT = 6;
const MAX_TEXELS = 4096;
/** The plain wall colour where no material is named. */
export const UNNAMED_COLOR = "#cfcac0";
/** Window and door frames: the face is painted this round each opening, and the glass stands inside it. */
const FRAME_COLOR = "#3e444a";
/** How far inside its opening the glass stands, and how far the pieces stand off the wall (feet). */
const FRAME_FT = .17, GLASS_OUT = .06, RAIL_OUT = .3, SCREEN_OUT = .12;
/** How far above its level a roof-edge face may rise to the parapet the elevation draws. */
const PARAPET_FT = 15;

export type ExteriorFace = FacadeFace & { index: number; view: FaceView | null; levelName: string };

/** Levels whose plan was lined up with the others (an unverified one would float in the wrong place). */
export const stackedLevels = (model: SchematicModel) => model.levels.filter(level => !level.alignmentUnverified);

const insideOutline = ([x, y]: Point, outline: Point[]) => {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i], [xj, yj] = outline[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/**
 * The model's outside faces with the elevation each shows on. A face at a roof edge (no level above covers the floor just
 * inside it) rises to the top of the facade its elevation draws there, up to PARAPET_FT: the parapet.
 */
export function exteriorFaces(model: SchematicModel): ExteriorFace[] {
  const levels = stackedLevels(model);
  const faces = facadeFaces(levels.map(level => ({ id: level.id, elevation: level.elevation, height: level.height, outlines: levelFootprints(level) })));
  const views = assignFaces(faces, model.facade?.elevations ?? []);
  return faces.map((face, index) => {
    const view = views[index], level = levels.find(l => l.id === face.level) as SchematicLevel;
    let top = face.top;
    const elevation = view && model.facade?.elevations[view.elevation];
    if (elevation) {
      const [nx, ny] = facingNormal(face.facing), mid: Point = [(face.a[0] + face.b[0]) / 2 - nx, (face.a[1] + face.b[1]) / 2 - ny];
      const covered = levels.some(other => other.elevation >= face.top - .5 && levelFootprints(other).some(outline => insideOutline(mid, outline)));
      if (!covered) {
        for (let z = face.top + .25; z <= face.top + PARAPET_FT; z += .5) {
          const found = [.1, .3, .5, .7, .9].some(t => {
            const p: Point = [face.a[0] + (face.b[0] - face.a[0]) * t, face.a[1] + (face.b[1] - face.a[1]) * t];
            return materialAt(elevation, elevationX(p, view.facing, view.span, elevation.building), z) >= 0;
          });
          if (found) top = z + .25;
        }
      }
    }
    return { ...face, top, index, view, levelName: level?.name ?? face.level };
  });
}

const hexRgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };

/** A small, even texture per kind so brick reads as brick at a glance: coursing, seams, siding. Colour scale per texel. */
function shade(kind: FacadeKind | null, x: number, z: number): number {
  switch (kind) {
    case "brick": case "cmu": return ((z * 12) % (kind === "cmu" ? 8 : 8 / 3)) < .9 ? .86 : 1;
    case "wood": case "fiber-cement": return ((z * 12) % 6) < 1 ? .85 : 1;
    case "metal": case "copper": case "screen": return ((x * 12) % 16) < 1.2 ? .82 : 1;
    case "glass": case "spandrel": return .9 + .1 * Math.min(1, Math.max(0, (z % 10) / 10));
    case "railing": return ((x * 12) % 4) < 1.5 ? .7 : 1.15;
    default: return 1;
  }
}

/**
 * Paints one face: every texel the material its elevation draws there, `highlight` (a material id) bright and the others
 * faded when set. Returns the canvas and the texels of each material (index into the facade's materials; -1 unnamed).
 */
export function paintFace(face: ExteriorFace, facade: FacadeReading | undefined, highlight: string | null): { canvas: HTMLCanvasElement; counts: Map<number, number> } {
  const length = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]), tall = face.top - face.base;
  const width = Math.max(2, Math.min(MAX_TEXELS, Math.round(length * PX_PER_FT))), height = Math.max(2, Math.min(MAX_TEXELS, Math.round(tall * PX_PER_FT)));
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d")!, image = context.createImageData(width, height), data = image.data;
  const elevation = face.view && facade ? facade.elevations[face.view.elevation] : null;
  const materials = facade?.materials ?? [];
  const colors = materials.map(m => hexRgb(materialColor(m, materials))), plain = hexRgb(UNNAMED_COLOR), frame = hexRgb(FRAME_COLOR);
  const counts = new Map<number, number>();
  for (let c = 0; c < width; c++) {
    const t = (c + .5) / width, point: Point = [face.a[0] + (face.b[0] - face.a[0]) * t, face.a[1] + (face.b[1] - face.a[1]) * t];
    const x = elevation && face.view ? elevationX(point, face.view.facing, face.view.span, elevation.building) : 0, along = t * length;
    for (let r = 0; r < height; r++) {
      const z = face.top - (r + .5) * tall / height;
      const index = elevation ? materialAt(elevation, x, z) : -1;
      counts.set(index, (counts.get(index) ?? 0) + 1);
      const material = index >= 0 ? materials[index] : undefined, piece = pieceKind(material);
      const o = (r * width + c) * 4;
      // Pieces are drawn as their own objects (pieceMeshes): an opening's frame shows round its glass, a railing stands
      // in front of plain wall, and a screen wall stands alone above the roof, so the face is clear behind it.
      if (piece === "screen") { data[o + 3] = 0; continue; }
      const rgb = piece === "opening" ? frame : piece === "railing" || !material ? plain : colors[index];
      const k = piece ? 1 : shade(material?.kind ?? null, along, z);
      const faded = highlight !== null && (piece === "railing" || material?.id !== highlight);
      for (let ch = 0; ch < 3; ch++) {
        const v = Math.min(255, rgb[ch] * k);
        data[o + ch] = faded ? v * .35 + 235 * .65 : v;
      }
      data[o + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return { canvas, counts };
}

/** One face as a mesh: a quad from its floor to its top, the texture running from a to b. */
function faceMesh(face: ExteriorFace, texture: THREE.Texture): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const [ax, ay] = face.a, [bx, by] = face.b;
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([ax, face.base, ay, bx, face.base, by, bx, face.top, by, ax, face.top, ay], 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: .86, metalness: 0, alphaTest: .5 }));
  mesh.userData.face = face.index;
  return mesh;
}

/** A rectangle on a face from t0 to t1 along it and z0 to z1 up, stood `out` feet off it; u and v run in feet. */
function partQuad(face: ExteriorFace, t: [number, number], z: [number, number], out: number): THREE.BufferGeometry {
  const [nx, ny] = facingNormal(face.facing), length = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
  const at = (u: number): [number, number] => [face.a[0] + (face.b[0] - face.a[0]) * u + nx * out, face.a[1] + (face.b[1] - face.a[1]) * u + ny * out];
  const [p0, p1] = [at(t[0]), at(t[1])], wide = (t[1] - t[0]) * length, tall = z[1] - z[0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([p0[0], z[0], p0[1], p1[0], z[0], p1[1], p1[0], z[1], p1[1], p0[0], z[1], p0[1]], 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, wide, 0, wide, tall, 0, tall], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

/** Vertical bars, repeating every 4 inches across (u in feet): a picket railing's or a screen's slats. */
function slatTexture(open: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 4;
  const g = canvas.getContext("2d")!;
  g.fillStyle = open ? "rgba(0,0,0,0)" : "#d9dcdf"; g.fillRect(0, 0, 16, 4);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, open ? 6 : 15, 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(3, 1); texture.magFilter = THREE.NearestFilter;
  return texture;
}

const fadedColor = (hex: string) => new THREE.Color(hex).lerp(new THREE.Color("#ebebeb"), .65);

/**
 * The facade's pieces on the model: glass inside each opening's frame, railings standing in front of the wall (slats, or
 * glass with a top rail when the drawings call it glass), screen walls as panels. Each part's mesh carries its piece's id
 * for picking. `highlight` (a material id) fades the others, as on the faces.
 */
export function pieceMeshes(faces: ExteriorFace[], pieces: PlacedPiece[], materials: FacadeMaterial[], highlight: string | null): { meshes: THREE.Object3D[]; textures: THREE.Texture[] } {
  const slats = slatTexture(true), panels = slatTexture(false), meshes: THREE.Object3D[] = [];
  const cache = new Map<string, THREE.Material>();
  const look = (key: string, make: () => THREE.Material) => { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; };
  for (const piece of pieces) {
    const material = materials[piece.material], faded = highlight !== null && material.id !== highlight;
    const base = materialColor(material, materials), color = faded ? fadedColor(base) : new THREE.Color(base);
    const glassRail = piece.kind === "railing" && /GLASS|GLAZ/i.test(`${material.name} ${material.note ?? ""}`);
    for (const part of piece.parts) {
      const face = faces[part.face];
      if (!face) continue;
      const length = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
      let mesh: THREE.Mesh;
      if (piece.kind === "opening") {
        // The glass stands a frame's width inside the opening; the face paints the frame round it.
        const inset = Math.min(FRAME_FT, (part.t[1] - part.t[0]) * length / 4, (part.z[1] - part.z[0]) / 4) / Math.max(length, .01);
        const zInset = inset * length;
        const glass = material.kind === "glass";
        mesh = new THREE.Mesh(partQuad(face, [part.t[0] + inset, part.t[1] - inset], [part.z[0] + zInset, part.z[1] - zInset], GLASS_OUT),
          look(`o${piece.material}${faded}`, () => new THREE.MeshStandardMaterial({ color, roughness: glass ? .12 : .6, metalness: glass ? .35 : .1, side: THREE.DoubleSide })));
      } else if (piece.kind === "railing") {
        const rail = new THREE.Group();
        rail.add(new THREE.Mesh(partQuad(face, part.t, part.z, RAIL_OUT), look(`r${piece.material}${faded}`, () => glassRail
          ? new THREE.MeshStandardMaterial({ color: faded ? fadedColor("#b8d3df") : new THREE.Color("#b8d3df"), transparent: true, opacity: .38, roughness: .1, metalness: .2, side: THREE.DoubleSide, depthWrite: false })
          : new THREE.MeshStandardMaterial({ color, alphaMap: slats, transparent: true, alphaTest: .5, roughness: .7, side: THREE.DoubleSide }))));
        // The top rail, a two-inch bar along the railing's top.
        rail.add(new THREE.Mesh(partQuad(face, part.t, [part.z[1] - .17, part.z[1]], RAIL_OUT + .01), look(`t${piece.material}${faded}`, () => new THREE.MeshStandardMaterial({ color, roughness: .5, side: THREE.DoubleSide }))));
        rail.children.forEach(child => { child.userData.piece = piece.id; });
        rail.userData.piece = piece.id;
        meshes.push(rail);
        continue;
      } else {
        mesh = new THREE.Mesh(partQuad(face, part.t, part.z, SCREEN_OUT), look(`s${piece.material}${faded}`, () => new THREE.MeshStandardMaterial({ color, map: panels, roughness: .75, metalness: .25, side: THREE.DoubleSide })));
      }
      mesh.userData.piece = piece.id;
      meshes.push(mesh);
    }
  }
  return { meshes, textures: [slats, panels] };
}

/** A level's roof: its footprints as flat slabs at its top, a little below the faces' top edge so parapets show. */
function roofMesh(level: SchematicLevel): THREE.Mesh[] {
  return levelFootprints(level).filter(outline => outline.length >= 3).map(outline => {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, -y)));
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#bfc2c4", roughness: .95, side: THREE.DoubleSide }));
    mesh.position.y = level.elevation + level.height - .05;
    return mesh;
  });
}

/** The map's facade is sampled a foot at a time: windows and bands still show, and the model stays small enough to send. */
const SITE_PX_PER_FT = 1;

/**
 * The exterior for Site render (Marcel, 4 Dec 2026, item 4: the facade on the map): every face in blocks of one colour, the
 * material its elevation draws there (windows and railings in their own colours, plain wall where nothing is named), and
 * the roofs. One mesh per colour and no textures, as the map's model needs. World as buildExterior: (x, height, plan y).
 */
export function exteriorSiteGroup(model: SchematicModel): THREE.Group {
  const group = new THREE.Group(), facade = model.facade, materials = facade?.materials ?? [];
  const colors = materials.map(m => materialColor(m, materials));
  const byColor = new Map<string, { positions: number[]; glass: boolean }>();
  for (const face of exteriorFaces(model)) {
    const length = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]), tall = face.top - face.base;
    if (length < .01 || tall < .01) continue;
    const cols = Math.max(1, Math.round(length * SITE_PX_PER_FT)), rows = Math.max(1, Math.round(tall * SITE_PX_PER_FT));
    const elevation = face.view && facade ? facade.elevations[face.view.elevation] : null;
    const cells = new Int16Array(cols * rows).fill(-1);
    if (elevation && face.view) for (let c = 0; c < cols; c++) {
      const t = (c + .5) / cols, x = elevationX([face.a[0] + (face.b[0] - face.a[0]) * t, face.a[1] + (face.b[1] - face.a[1]) * t], face.view.facing, face.view.span, elevation.building);
      for (let r = 0; r < rows; r++) cells[r * cols + c] = materialAt(elevation, x, face.top - (r + .5) * tall / rows);
    }
    // Blocks: each row's runs of one material, carried down while the rows below repeat them exactly.
    let open = new Map<string, number>();
    const close = (key: string, from: number, to: number) => {
      const [c0, c1, value] = key.split(",").map(Number), color = value >= 0 ? colors[value] : UNNAMED_COLOR;
      const bucket = byColor.get(color) ?? { positions: [], glass: value >= 0 && pieceKind(materials[value]) === "opening" };
      byColor.set(color, bucket);
      const at = (u: number) => [face.a[0] + (face.b[0] - face.a[0]) * u, face.a[1] + (face.b[1] - face.a[1]) * u];
      const [p0, p1] = [at(c0 / cols), at((c1 + 1) / cols)], z0 = face.top - to * tall / rows, z1 = face.top - from * tall / rows;
      bucket.positions.push(p0[0], z0, p0[1], p1[0], z0, p1[1], p1[0], z1, p1[1], p0[0], z0, p0[1], p1[0], z1, p1[1], p0[0], z1, p0[1]);
    };
    for (let r = 0; r <= rows; r++) {
      const next = new Map<string, number>();
      for (let c = 0; r < rows && c < cols; c++) {
        const value = cells[r * cols + c];
        let e = c;
        while (e + 1 < cols && cells[r * cols + e + 1] === value) e++;
        const key = `${c},${e},${value}`;
        next.set(key, open.get(key) ?? r);
        open.delete(key);
        c = e;
      }
      for (const [key, from] of open) close(key, from, r);
      open = next;
    }
  }
  for (const [color, { positions, glass }] of byColor) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: glass ? .2 : .85, metalness: glass ? .3 : 0, side: THREE.DoubleSide })));
  }
  for (const level of stackedLevels(model)) group.add(...roofMesh(level));
  return group;
}

/**
 * The whole exterior: faces, the facade's pieces (pieceMeshes), roofs and ground, with `highlight` as in paintFace. `counts[i]` are face i's texels per
 * material, for its square feet (texels / PX_PER_FT²). dispose() frees the geometry and textures.
 */
export function buildExterior(model: SchematicModel, faces: ExteriorFace[], highlight: string | null, pieces: PlacedPiece[] = []): { group: THREE.Group; counts: Map<number, number>[]; dispose: () => void } {
  const group = new THREE.Group(), textures: THREE.Texture[] = [], counts: Map<number, number>[] = [];
  for (const face of faces) {
    const painted = paintFace(face, model.facade, highlight);
    const texture = new THREE.CanvasTexture(painted.canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    textures.push(texture); counts.push(painted.counts);
    group.add(faceMesh(face, texture));
  }
  if (model.facade && pieces.length) {
    const built = pieceMeshes(faces, pieces, model.facade.materials, highlight);
    if (built.meshes.length) group.add(...built.meshes);
    textures.push(...built.textures);
  }
  for (const level of stackedLevels(model)) group.add(...roofMesh(level));
  const bounds = new THREE.Box3().setFromObject(group);
  if (!bounds.isEmpty()) {
    const size = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
    const ground = new THREE.Mesh(new THREE.CircleGeometry(Math.max(size.x, size.z) * 1.6, 48), new THREE.MeshStandardMaterial({ color: "#e3e5dc", roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(centre.x, bounds.min.y - .02, centre.z); ground.userData.ground = true;
    group.add(ground);
  }
  return {
    group, counts,
    dispose: () => {
      group.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => material.dispose());
      });
      textures.forEach(texture => texture.dispose());
    },
  };
}
