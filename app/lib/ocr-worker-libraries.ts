// The libraries Tesseract's OCR worker thread loads (6 Dec). The thread starts from a script in tesseract.js's package that
// the build only sees as a file name, so the build didn't package what it requires: on Vercel the thread failed with
// "Cannot find module 'bmp-js'" and the OCR request waited until it timed out. They are the app's own dependencies (the
// thread finds them in the app's node_modules) and are named here, never run, so the build packages them with the page
// route like any other library the route loads. Keep them to tesseract.js's own versions (its package.json).
//
// Server only.

/** Never called: lib/server-pages names it where the bundler can't drop it. */
export const ocrWorkerLibraries = () => Promise.all([
  // @ts-ignore no types
  import("bmp-js"),
  // @ts-ignore no types
  import("is-url"),
  // @ts-ignore no types
  import("node-fetch"),
  // @ts-ignore no types
  import("regenerator-runtime"),
  // @ts-ignore types or not
  import("wasm-feature-detect"),
  // @ts-ignore no types
  import("tesseract.js-core/tesseract-core-relaxedsimd-lstm.js"),
  // @ts-ignore no types
  import("tesseract.js-core/tesseract-core-simd-lstm.js"),
  // @ts-ignore no types
  import("tesseract.js-core/tesseract-core-lstm.js"),
]);
