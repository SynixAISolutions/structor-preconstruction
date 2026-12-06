/** Files pdf.js reads from disk on the server (lib/server-pdfjs): fonts a PDF doesn't carry, character maps, image decoders. */
const pdfjsFiles = ["./node_modules/pdfjs-dist/standard_fonts/**", "./node_modules/pdfjs-dist/cmaps/**", "./node_modules/pdfjs-dist/wasm/**"];

/** Tesseract and the libraries its OCR worker thread loads (lib/ocr-worker-libraries). */
const ocrPackages = ["tesseract.js", "tesseract.js-core", "bmp-js", "is-url", "node-fetch", "regenerator-runtime", "wasm-feature-detect"];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Local demos use next start; standalone packaging remains available for deployment.
  output: process.env.STRUCTOR_STANDALONE === "1" ? "standalone" : undefined,
  // Sheets drawn and read by OCR on the server (lib/server-pages, 6 Dec): the drawing library is native code, and Tesseract
  // starts its own worker thread that loads these libraries from node_modules (lib/ocr-worker-libraries), so they all load
  // from node_modules rather than the bundle.
  serverExternalPackages: ["@napi-rs/canvas", ...ocrPackages],
  outputFileTracingIncludes: {
    // The worker thread's own script and everything beside it in tesseract.js (on Vercel, 6 Dec: "Cannot find module '..'"
    // from worker-script/node/index.js), and the OCR engine's WebAssembly builds.
    // Each library whole: the thread loads their CommonJS builds, which tracing the libraries' names alone left out
    // (6 Dec: "Cannot find module .../wasm-feature-detect/dist/cjs/index.cjs").
    // The drawing library's platform build whole, with its text data (icudtl.dat), which tracing leaves out.
    "/api/project-files/page": [...pdfjsFiles, ...ocrPackages.map(name => `./node_modules/${name}/**`), "./node_modules/.pnpm/tesseract.js-core@*/**", "./node_modules/.pnpm/@napi-rs+canvas-*/**"],
    "/api/project-files/read": pdfjsFiles,
  },
};

export default nextConfig;
