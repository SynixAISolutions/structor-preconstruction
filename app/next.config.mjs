// Every path below names a package's real folder in pnpm's store (node_modules/.pnpm/<name>@<version>/node_modules/<name>),
// never a path through pnpm's links (node_modules/<name>): files given through a link failed Vercel's production upload on
// 6 Dec ("The framework produced an invalid deployment package ... files in symlinked directories"), and earlier previews
// failed on and off ("vhs task failed: no such file or directory").
const real = (name, inner) => `./node_modules/.pnpm/${name}@*/node_modules/${name}/${inner}`;

/** Files pdf.js reads from disk on the server (lib/server-pdfjs): fonts a PDF doesn't carry, character maps, image decoders. */
const pdfjsFiles = [real("pdfjs-dist", "standard_fonts/**"), real("pdfjs-dist", "cmaps/**"), real("pdfjs-dist", "wasm/**")];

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
    // wasm-feature-detect's CommonJS build, which the thread loads; tracing the library from an import found only its ES
    // module build (6 Dec on Vercel: "Cannot find module .../wasm-feature-detect/dist/cjs/index.cjs"). Given by its real
    // folder: three builds that named more of these libraries through pnpm's links failed Vercel's upload ("vhs task
    // failed: no such file or directory").
    "/api/project-files/page": [...pdfjsFiles, real("tesseract.js", "src/**"), real("tesseract.js-core", "**"), real("wasm-feature-detect", "dist/cjs/**")],
    "/api/project-files/read": pdfjsFiles,
  },
};

export default nextConfig;
