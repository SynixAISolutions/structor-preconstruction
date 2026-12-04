import * as THREE from "three";
import { symbolLabel, symbolMount, type SchematicSymbol, type SymbolType } from "../../lib/plan-symbols";
import type { SchematicLevel, SchematicModel } from "../../lib/schematic-model";

// The legends' symbols on the 3D model (Danial, 27 Nov: "show these symbols on the 3D model too, add a check box for this as
// well"). Each copy found on a plan (lib/plan-symbols) is a marker at its place on its floor: a badge with its letters in its
// trade's colour, on a thin stem down to the floor, the same size on screen at any zoom so a small symbol isn't lost on a big
// building. Its name and trade show on hover; a click opens its card (schematic-symbol-card).

/** Feet above the floor: a floor drain just above it, a cabinet or device at hand height, an exit sign or detector up high. */
const MOUNT_FEET = { floor: 0.6, wall: 4, high: 8 };
/** A marker's colour says who installs it (lib/procurement trade ids); a trade the legend doesn't give is grey. */
const TRADE_COLORS: Record<string, string> = {
  plumbing: "#2563eb", electrical: "#c2410c", security: "#dc2626", "fire-protection": "#9f1239", mechanical: "#047857",
  "low-voltage": "#7c3aed", drywall: "#0f766e", specialties: "#0e7490", signage: "#a21caf", steel: "#475569", thermal: "#57534e",
};
export const symbolColor = (trade: string) => TRADE_COLORS[trade] ?? "#64748b";
/** A marker's height on screen, as a share of the view's height, and its badge picture's size in pixels. */
export const MARKER_SIZE = 0.034;
const BADGE_PX = 96;

/** A marker: the copy's index on its level, its type, where it stands in the level's group (x, height, -y as the plan runs), and what it shows. */
export type SymbolMarker = { index: number; type: SymbolType; at: [number, number, number]; color: string; badge: string; label: string };

/** The badge's letters: the symbol's own, or its name's initials ("ACCESS PANEL" is AP). */
export function symbolBadge(type: Pick<SymbolType, "letters" | "name">): string {
  if (type.letters) return type.letters.slice(0, 3);
  return type.name.split(/[^A-Za-z]+/).filter(word => word.length > 2).slice(0, 3).map(word => word[0].toUpperCase()).join("") || "?";
}

/**
 * A level's markers: every copy whose type the legend gave, except one held off the floor (lib/schematic-plan-review).
 * `height` is the level as drawn, so with cutaway walls nothing floats above the cut.
 */
export function symbolMarkers(level: { symbols?: SchematicSymbol[] }, types: SymbolType[], height: number): SymbolMarker[] {
  const byKey = new Map(types.map(type => [type.key, type]));
  return (level.symbols ?? []).flatMap((symbol, index) => {
    const type = byKey.get(symbol.type);
    if (!type || symbol.excluded) return [];
    const y = Math.max(0.3, Math.min(MOUNT_FEET[symbolMount(type)], height - 0.5));
    return [{ index, type, at: [symbol.at[0], y, -symbol.at[1]] as [number, number, number], color: symbolColor(type.trade), badge: symbolBadge(type), label: symbolLabel(type) }];
  });
}

/** The copy a pick points at, with its level and type, or null when the model has changed under it. */
export function pickedSymbol(model: Pick<SchematicModel, "levels" | "symbolTypes">, pick: { levelId: string; index: number }): { level: SchematicLevel; symbol: SchematicSymbol; type: SymbolType } | null {
  const level = model.levels.find(item => item.id === pick.levelId), symbol = level?.symbols?.[pick.index];
  const type = symbol && model.symbolTypes?.find(item => item.key === symbol.type);
  return level && symbol && type && !symbol.excluded ? { level, symbol, type } : null;
}

function canvasTexture(draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = BADGE_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
/** The badge: a disc in the trade's colour, ringed in white, with the letters in white. Null without a page to draw on (the checks). */
export const symbolBadgeTexture = (marker: Pick<SymbolMarker, "color" | "badge">) => canvasTexture(ctx => {
  const c = BADGE_PX / 2;
  ctx.beginPath(); ctx.arc(c, c, c - 5, 0, Math.PI * 2); ctx.fillStyle = marker.color; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = "#ffffff"; ctx.stroke();
  ctx.fillStyle = "#ffffff"; ctx.font = `700 ${marker.badge.length > 2 ? 28 : 36}px Arial`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(marker.badge, c, c + 2, BADGE_PX - 24);
});

/**
 * Adds a level's markers to its group: a sprite for each (picked by `userData.symbol`, the copy's index on its level) and one
 * set of stems to the floor. `badge` draws a marker's picture (none in the checks: the sprite is its trade's colour). Returns the sprites.
 */
export function addSymbolMarkers(scope: THREE.Group, levelId: string, markers: SymbolMarker[], badge: (marker: SymbolMarker) => THREE.Texture | null = symbolBadgeTexture): THREE.Sprite[] {
  if (!markers.length) return [];
  const pictures = new Map<string, THREE.Texture | null>();
  const sprites = markers.map(marker => {
    const key = marker.color + ":" + marker.badge;
    if (!pictures.has(key)) pictures.set(key, badge(marker));
    const map = pictures.get(key) ?? null;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: map ? "#ffffff" : marker.color, depthTest: false, sizeAttenuation: false, transparent: true }));
    sprite.position.set(...marker.at);
    sprite.scale.set(MARKER_SIZE, MARKER_SIZE, 1);
    sprite.renderOrder = 3;
    sprite.userData = { levelId, symbol: marker.index, label: marker.label };
    return sprite;
  });
  const stems = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(markers.flatMap(m => [m.at[0], 0.05, m.at[2], ...m.at]), 3)),
    new THREE.LineBasicMaterial({ color: "#475569", transparent: true, opacity: .7 }));
  scope.add(stems, ...sprites);
  return sprites;
}

/** A picked marker's halo: a blue ring round it, in world space (the highlight group isn't mirrored like the model's). */
export function symbolHalo(marker: THREE.Object3D): THREE.Sprite {
  marker.updateWorldMatrix(true, false);
  const map = canvasTexture(ctx => { ctx.beginPath(); ctx.arc(BADGE_PX / 2, BADGE_PX / 2, BADGE_PX / 2 - 6, 0, Math.PI * 2); ctx.lineWidth = 10; ctx.strokeStyle = "#608cff"; ctx.stroke(); });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: map ? "#ffffff" : "#608cff", depthTest: false, sizeAttenuation: false, transparent: true, opacity: map ? 1 : .45 }));
  halo.position.copy(marker.getWorldPosition(new THREE.Vector3()));
  halo.scale.set(MARKER_SIZE * 1.6, MARKER_SIZE * 1.6, 1);
  halo.renderOrder = 2;
  return halo;
}
