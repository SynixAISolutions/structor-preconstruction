const GLB_TYPE = "model/gltf-binary";
const JSON_OFFSET = 20;

type GlbMaterial = {
  pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number };
  emissiveFactor?: number[];
};

/** Recolor the GLB's material metadata while retaining the exported geometry and its opacity. */
export function highlightSiteGlb(binary: ArrayBuffer): Blob {
  if (binary.byteLength < JSON_OFFSET) throw new Error("The drawing model couldn't be highlighted.");
  const input = new DataView(binary);
  const jsonLength = input.getUint32(12, true);
  if (input.getUint32(0, true) !== 0x46546c67 || input.getUint32(4, true) !== 2 ||
      input.getUint32(16, true) !== 0x4e4f534a || JSON_OFFSET + jsonLength > binary.byteLength) {
    throw new Error("The drawing model couldn't be highlighted.");
  }

  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(binary, JSON_OFFSET, jsonLength))) as { materials: GlbMaterial[] };
  for (const material of gltf.materials) {
    const pbr = material.pbrMetallicRoughness ??= {};
    pbr.baseColorFactor = [.92, .015, .025, pbr.baseColorFactor?.[3] ?? 1];
    pbr.metallicFactor = 0;
    pbr.roughnessFactor = .72;
    material.emissiveFactor = [.15, .002, .003];
  }

  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const padding = " ".repeat((4 - json.byteLength % 4) % 4);
  const data = new Uint8Array(binary, JSON_OFFSET + jsonLength);
  const header = binary.slice(0, JSON_OFFSET);
  const output = new DataView(header);
  output.setUint32(8, JSON_OFFSET + json.byteLength + padding.length + data.byteLength, true);
  output.setUint32(12, json.byteLength + padding.length, true);
  return new Blob([header, json, padding, data], { type: GLB_TYPE });
}

function modelDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("The drawing model couldn't be read."));
    reader.onerror = () => reject(new Error("The drawing model couldn't be read."));
    reader.readAsDataURL(blob);
  });
}

export type SiteModelAsset = { url: string; highlightUrl: () => Promise<string> };

export async function prepareSiteModel(binary: ArrayBuffer): Promise<SiteModelAsset> {
  let highlightUrl: Promise<string> | undefined;
  return {
    url: await modelDataUrl(new Blob([binary], { type: GLB_TYPE })),
    // Prepare the alternate colors on first use and reuse them for the same building.
    highlightUrl: async () => highlightUrl ??= modelDataUrl(highlightSiteGlb(binary)).catch(error => {
      highlightUrl = undefined;
      throw error;
    }),
  };
}
