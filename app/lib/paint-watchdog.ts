// A watchdog for drawing on the server (8 Dec): Whittier Vol 1 sheets froze Vercel servers while painting their title
// blocks' 4,500 small images, for the function's whole 290 s, while a PC painted them in 3 s. Nothing in the frozen thread
// can say where it is, so every canvas call notes its name and size in shared memory, and a second thread reads it every
// 2 s and, while a page is being painted and no call has been made for 6 s, writes straight to the log: the call the
// drawing is stuck in, or that it is stuck between calls (in pdf.js's own code). Server only.

import { writeSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { createCanvas } from "@napi-rs/canvas";
import { afterCanvasCalls } from "./server-gc";

/** Slots: 0 the canvas method being called (1-based, 0 none), 1 calls made, 2-3 its first two numbers, 4 painting (1). */
let state: Int32Array | null = null;

/** Every canvas method of @napi-rs/canvas notes itself, and the watching thread starts. Once per server. */
export function watchCanvasCalls(): void {
  if (state || process.env.STRUCTOR_PAINT_WATCHDOG === "0") return;
  try {
    const s = new Int32Array(new SharedArrayBuffer(20)), names: string[] = [];
    const proto = Object.getPrototypeOf(createCanvas(1, 1).getContext("2d")) as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (!d || typeof d.value !== "function" || name === "constructor") continue;
      const id = names.push(name), original = d.value as (...args: unknown[]) => unknown;
      proto[name] = function (this: unknown, ...args: unknown[]) {
        const sized = args.find((a): a is { width: number; height: number } => !!a && typeof a === "object" && "width" in a && "height" in a);
        s[0] = id; s[1]++;
        afterCanvasCalls(s[1]);
        s[2] = sized ? sized.width : typeof args[0] === "number" ? args[0] : 0;
        s[3] = sized ? sized.height : typeof args[1] === "number" ? args[1] : 0;
        try { return original.apply(this, args); } finally { s[0] = 0; }
      };
    }
    state = s;
    const watcher = new Worker(`
      const { workerData } = require("node:worker_threads");
      const { writeSync } = require("node:fs");
      const s = new Int32Array(workerData.shared), names = workerData.names;
      let calls = -1, since = Date.now(), told = 0;
      setInterval(() => {
        if (s[1] !== calls || s[4] !== 1) { calls = s[1]; since = Date.now(); told = 0; return; }
        const still = Date.now() - since;
        if (still < 6000 || (told && still - told < 10000)) return;
        told = still;
        const where = s[0] ? "inside ctx." + names[s[0] - 1] + "(" + s[2] + ", " + s[3] + ")" : "between canvas calls, in pdf.js's own code";
        writeSync(1, "paint watchdog: no canvas call for " + Math.round(still / 1000) + " s after " + calls + " calls; the drawing is " + where + "\\n");
      }, 2000);
    `, { eval: true, workerData: { shared: s.buffer, names } });
    watcher.unref();
    watcher.on("error", error => writeSync(2, `paint watchdog failed: ${error}\n`));
  } catch (error) {
    writeSync(2, `paint watchdog not started: ${error}\n`);
  }
}

/** Marks a page's painting as started or finished: the watchdog speaks only during one. */
export function painting(on: boolean): void {
  if (state) state[4] = on ? 1 : 0;
}
