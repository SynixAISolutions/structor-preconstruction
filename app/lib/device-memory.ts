// How much memory the computer has, as the browser reports it, so the readings that work the tab hardest go easier on a
// smaller one (Rawad, 4 Dec: the tab ran out of memory while extracting scopes from his drawings and RFPs; Marcel's 32 GB
// PC stopped running out after the November fixes). Measured 4 Dec on Whittier Vol 1 (227 MB), today's scope run peaks the
// tab at about 1.8 GB drawing sheets and up to about 2.6 GB while OCR checks the AI's quotes (13 Nov): fine on 32 GB,
// close to the edge on 8 GB with Windows and the browser's other tabs.
// Chrome and Edge report navigator.deviceMemory in GB, rounded to the nearest power of two (Chrome 156 reports up to 32;
// older versions stop at 8, so a big computer on an old browser counts as small: slower, never riskier). Firefox and
// Safari report nothing, and count as medium.

export type MemoryTier = "small" | "medium" | "large";

/** Saved in a browser to force a tier, to try the small-computer readings on a big one: set it to "small" and reload. */
export const MEMORY_TIER_KEY = "structor-memory-tier";

/** The tier for `gb` of memory as the browser reports it: 8 GB or less is small, 16 GB medium, more is large. */
export function tierFor(gb: number | null | undefined): MemoryTier {
  if (typeof gb !== "number" || !Number.isFinite(gb) || gb <= 0) return "medium";
  return gb <= 8 ? "small" : gb <= 16 ? "medium" : "large";
}

/** This browser's tier: the one forced in it (MEMORY_TIER_KEY), else the one its memory gives. */
export function memoryTier(): MemoryTier {
  if (typeof navigator === "undefined") return "medium";
  try {
    const forced = globalThis.localStorage?.getItem(MEMORY_TIER_KEY);
    if (forced === "small" || forced === "medium" || forced === "large") return forced;
  } catch { /* storage blocked: the memory decides */ }
  return tierFor((navigator as Navigator & { deviceMemory?: number }).deviceMemory);
}

/** The memory the browser reports, in GB, for the run's record; null when it reports none. */
export function deviceMemoryGb(): number | null {
  if (typeof navigator === "undefined") return null;
  const gb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return typeof gb === "number" && Number.isFinite(gb) ? gb : null;
}
