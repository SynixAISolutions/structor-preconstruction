/** Files pdf.js reads from disk on the server (lib/server-pdfjs): fonts a PDF doesn't carry, character maps, image decoders. */
const pdfjsFiles = ["./node_modules/pdfjs-dist/standard_fonts/**", "./node_modules/pdfjs-dist/cmaps/**", "./node_modules/pdfjs-dist/wasm/**"];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Local demos use next start; standalone packaging remains available for deployment.
  output: process.env.STRUCTOR_STANDALONE === "1" ? "standalone" : undefined,
  // Sheets drawn and read by OCR on the server (lib/server-pages, 6 Dec): the drawing library is native code, and Tesseract
  // starts its own worker thread that loads these libraries from node_modules (lib/ocr-worker-libraries), so they all load
  // from node_modules rather than the bundle.
  serverExternalPackages: ["@napi-rs/canvas", "tesseract.js", "tesseract.js-core", "bmp-js", "is-url", "node-fetch", "regenerator-runtime", "wasm-feature-detect"],
  outputFileTracingIncludes: {
    // The worker thread's own script and everything beside it in tesseract.js (on Vercel, 6 Dec: "Cannot find module '..'"
    // from worker-script/node/index.js), and the OCR engine's WebAssembly builds.
    "/api/project-files/page": [...pdfjsFiles, "./node_modules/tesseract.js/src/**", "./node_modules/.pnpm/tesseract.js-core@*/**"],
    "/api/project-files/read": pdfjsFiles,
  },
};

export default nextConfig;
