// Runs every check listed in package.json "checks", one after another, stopping at the first that fails (pnpm check).
// The list used to be one "a && b && ..." script; at 105 checks it passed the 8,191 characters Windows allows on a
// command line (30 Nov), and one entry a line also merges more easily when branches add checks.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const app = new URL("..", import.meta.url);
const { checks } = JSON.parse(readFileSync(new URL("package.json", app), "utf8"));
const started = Date.now();
for (const [i, command] of checks.entries()) {
  const ran = spawnSync(command, { cwd: app, shell: true, stdio: "inherit" });
  if (ran.status !== 0) {
    console.error(`\nCheck ${i + 1} of ${checks.length} failed: ${command}`);
    process.exit(ran.status ?? 1);
  }
}
console.log(`\nAll ${checks.length} checks passed in ${Math.round((Date.now() - started) / 1000)} s.`);
