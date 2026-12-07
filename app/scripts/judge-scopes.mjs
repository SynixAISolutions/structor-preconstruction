// The judged scope scoreboard (lib/scope-judge) on a real project: the AI's scope lines for some trades against the bid
// form the contractor wrote by hand, decided by meaning. A local tool like score-scopes, not part of `pnpm check`: it reads
// the contractor's own bid sheet, so what it writes goes outside the repository. The judge is an AI job on Structor's
// server (/api/ai "scope-judge", Claude with the server's own key), so its requests are sent from a signed-in page of the
// app: this script writes them, and reads the answers back.
//
//   node scripts/judge-scopes.mjs prepare --key "<bid sheet.xlsx | key.json>" --run "<run.json>" --out "<folder outside the repo>"
//        --trades drywall=GWB,demolition=Demo [--model claude-sonnet-5-5]
//     writes requests.json ([{ id, body }]: POST each body to /api/ai as it is) and trades.json (each trade's key and lines)
//
//   node scripts/judge-scopes.mjs report --out "<folder>" [--title "..."]
//     reads answers.json ([{ id, status, body }]: /api/ai's status and answer for each request), writes report.md and
//     judged.json, and again.json: the requests for lines no answer decided (send them, add their answers to
//     answers.json, report again)
//
// run.json is { "project", "lines": [{ "packageId", "id", "title", "detail", "source" }] } as exported from the app, or a
// plain array of lines for a single --trades pair. key.json is an array of { "tab", "key" } (lib/scope-score readTradeTab).

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire, register } from "node:module";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

register("./ts-resolver.mjs", import.meta.url);
const S = await import("../lib/scope-score.ts");
const J = await import("../lib/scope-judge.ts");

const [command, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((pairs, a, i, all) => (a.startsWith("--") ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []));
const usage = () => { console.error("Usage: node scripts/judge-scopes.mjs prepare --key <bid sheet.xlsx|key.json> --run <run.json> --trades drywall=GWB --out <folder> [--model <claude model>]\n       node scripts/judge-scopes.mjs report --out <folder> [--title <title>]"); process.exit(2); };
if (!["prepare", "report"].includes(command) || !args.out) usage();

const repo = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
mkdirSync(args.out, { recursive: true });
if (!relative(repo, realpathSync(resolve(args.out))).startsWith("..")) { console.error("Write outside the repository: the files hold the contractor's bid sheet."); process.exit(2); }
const out = name => resolve(args.out, name);
const readJson = file => JSON.parse(readFileSync(file, "utf8"));

if (command === "prepare") {
  if (!args.key || !existsSync(args.key) || !args.run || !existsSync(args.run) || !args.trades) usage();
  const keyOf = (() => {
    if (/\.json$/i.test(args.key)) {
      const keys = readJson(args.key);
      return tab => (keys.find(k => k.tab === tab)?.key ?? null);
    }
    const XLSX = createRequire(import.meta.url)("xlsx");
    const book = XLSX.readFile(args.key);
    return tab => book.Sheets[tab] ? S.readTradeTab(tab, XLSX.utils.sheet_to_json(book.Sheets[tab], { header: 1, defval: "" })) : null;
  })();
  const run = readJson(args.run);
  const all = Array.isArray(run) ? run : run.lines;
  const pairs = String(args.trades).split(",").map(p => p.split("=").map(s => s.trim())).filter(p => p.length === 2 && p[0] && p[1]);
  if (Array.isArray(run) && pairs.length !== 1) { console.error("A plain array of lines is one trade: give one --trades pair."); process.exit(2); }
  const trades = [], requests = [];
  for (const [packageId, tab] of pairs) {
    const key = keyOf(tab);
    if (!key) throw new Error(`The answer key has no tab named ${tab}.`);
    const ai = all.filter(l => Array.isArray(run) || l.packageId === packageId).map((l, i) => ({ id: String(l.id ?? i + 1), title: String(l.title ?? ""), detail: String(l.detail ?? ""), source: String(l.source ?? "") })).filter(l => l.title.trim());
    trades.push({ packageId, tab, key, ai });
    J.judgeRequests(key, ai).forEach((input, n) => requests.push({ id: `${packageId}#${n + 1}`, body: { job: "scope-judge", input, ...(args.model ? { model: args.model } : {}) } }));
    console.log(`${key.trade || tab} (${tab}): ${key.inclusions.length} of the contractor's lines, ${key.exclusions.length} exclusions, ${ai.length} AI lines`);
  }
  writeFileSync(out("trades.json"), JSON.stringify({ project: Array.isArray(run) ? "" : run.project ?? "", trades }, null, 2));
  writeFileSync(out("requests.json"), JSON.stringify(requests));
  console.log(`${requests.length} request(s) written to ${out("requests.json")}`);
} else {
  const { project, trades } = readJson(out("trades.json"));
  const requests = [...readJson(out("requests.json")), ...(existsSync(out("again.json")) ? readJson(out("again.json")) : [])];
  const answers = existsSync(out("answers.json")) ? readJson(out("answers.json")) : [];
  const byId = new Map(answers.map(a => [a.id, a]));
  const again = [], judged = [], words = {};
  let cost = 0, failed = 0;
  const models = new Set();
  for (const t of trades) {
    const mine = requests.filter(r => r.id.split("#")[0] === t.packageId);
    const screened = [];
    for (const r of mine) {
      const answer = byId.get(r.id);
      if (answer?.status === 200 && answer.body && !answer.body.error) {
        const result = J.screenJudge(answer.body, r.body.input);
        screened.push(result);
        cost += Number(answer.body.cost) || 0;
        if (answer.body.model) models.add(answer.body.model);
      } else if (answer) failed++;
    }
    const result = J.judgedTrade(t.key, t.ai, screened);
    judged.push(result);
    words[t.tab] = S.scoreTrade(t.key, t.ai).found.length;
    // Lines no answer decided, from requests that failed or left them out, are asked once more.
    const decided = new Set(screened.flatMap(s => s.keys.map(k => k.k)));
    for (const r of mine.filter(r => !r.id.includes("again"))) {
      const left = r.body.input.keys.map(k => k.k).filter(k => !decided.has(k));
      const job = left.length ? J.askAgain(r.body.input, left) : null;
      if (job) again.push({ id: `${r.id}-again`, body: { ...r.body, input: job } });
    }
  }
  const title = args.title ?? `Judged scope scoreboard${project ? ` · ${project}` : ""} · ${new Date().toISOString().slice(0, 10)}`;
  const report = J.judgeReport(judged, title, words);
  writeFileSync(out("report.md"), `${report}\n\nJudge: ${[...models].join(", ") || "no answers yet"}; ${answers.length} answer(s), ${failed} failed; about $${cost.toFixed(3)}.\n`);
  writeFileSync(out("judged.json"), JSON.stringify(judged, null, 2));
  writeFileSync(out("again.json"), JSON.stringify(again.filter(a => !byId.has(a.id) || byId.get(a.id)?.status !== 200)));
  console.log(report.split("\n").slice(0, 6 + judged.length + 1).join("\n"));
  console.log(`\nJudge: ${[...models].join(", ") || "none"}; about $${cost.toFixed(3)}; ${again.length ? `${again.length} request(s) to send again in again.json` : "every line decided"}.\nWritten to ${resolve(args.out)}`);
}
