import { lstatSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const require = createRequire(import.meta.url);

/** Files pdf.js reads from disk on the server (lib/server-pdfjs): fonts a PDF doesn't carry, character maps, image decoders. */
const pdfjsFiles = ["./node_modules/pdfjs-dist/standard_fonts/**", "./node_modules/pdfjs-dist/cmaps/**", "./node_modules/pdfjs-dist/wasm/**"];

/**
 * Every file Tesseract's OCR worker thread loads, with pnpm's package links. The build sees the worker's script only as a
 * file it names, not as code to follow, so the libraries it requires were left out: on Vercel (6 Dec) the worker failed
 * with "Cannot find module 'bmp-js'" and the OCR request waited until it timed out. Traced here the way the build traces
 * a route.
 */
async function ocrWorkerFiles() {
  try {
    const { nodeFileTrace } = require("next/dist/compiled/@vercel/nft");
    const entry = realpathSync(require.resolve("tesseract.js/src/worker-script/node/index.js"));
    const { fileList } = await nodeFileTrace([entry], { base: here });
    // pnpm's package links are given as a path through the link to its files, as the pdf.js folders are above: naming a
    // link itself stopped Vercel's upload ("vhs task failed: no such file or directory").
    return [...fileList].map(file => {
      const path = `./${relative(here, `${here}${file}`).split(sep).join("/")}`;
      return lstatSync(path).isSymbolicLink() ? `${path}/**` : path;
    });
  } catch (error) {
    console.warn("OCR worker files not traced; server OCR will fail:", error);
    return [];
  }
}

/** @type {() => Promise<import('next').NextConfig>} */
export default async function config() {
  return {
    // Local demos use next start; standalone packaging remains available for deployment.
    output: process.env.STRUCTOR_STANDALONE === "1" ? "standalone" : undefined,
    // Sheets drawn and read by OCR on the server (lib/server-pages, 6 Dec): the drawing library is native code and Tesseract
    // starts its own worker thread from its package's files, so both load from node_modules rather than the bundle.
    serverExternalPackages: ["@napi-rs/canvas", "tesseract.js", "tesseract.js-core"],
    outputFileTracingIncludes: {
      "/api/project-files/page": [...pdfjsFiles, ...await ocrWorkerFiles(), "./node_modules/.pnpm/tesseract.js-core@*/**"],
      "/api/project-files/read": pdfjsFiles,
    },
  };
}
