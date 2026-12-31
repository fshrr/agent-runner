import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const dir = process.env.FAKE_DIR;
const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: value("-C"), encoding: "utf8" }).trim();
appendFileSync(`${dir}/codex-calls.jsonl`, `${JSON.stringify({ prompt: readFileSync(0, "utf8"), head, args })}\n`);
const queue = JSON.parse(readFileSync(`${dir}/codex.json`, "utf8"));
const step = queue.shift() ?? { summary: "Looks right.", findings: [] };
writeFileSync(`${dir}/codex.json`, JSON.stringify(queue));
if (step.error) { console.error(step.error); process.exit(1); }
writeFileSync(value("--output-last-message"), JSON.stringify(step));
