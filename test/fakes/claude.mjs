// Stands in for Claude Code. Takes its next answer from claude.json and records how it was called.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const dir = process.env.FAKE_DIR;
const args = process.argv.slice(2);
const prompt = readFileSync(0, "utf8");
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const queue = JSON.parse(readFileSync(`${dir}/claude.json`, "utf8"));
const step = queue.shift();
const url = prompt.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
const page = step?.visit ? await fetch(url).then((r) => r.text()) : undefined;
appendFileSync(`${dir}/claude-calls.jsonl`, `${JSON.stringify({ prompt, url, page, cwd: process.cwd(), resume: flag("resume"), session: flag("session-id"), env: Object.keys(process.env), args })}\n`);
writeFileSync(`${dir}/claude.json`, JSON.stringify(queue));
const emit = (event) => console.log(JSON.stringify(event));
if (!step) { console.error("no answer left"); process.exit(1); }
if (step.wait) await new Promise((resolve) => setTimeout(resolve, step.wait));
if (step.hang) await new Promise((resolve) => setTimeout(resolve, 60_000));
if (step.limit) {
	emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: step.limit } });
	emit({ type: "result", subtype: "success", is_error: true, result: "You've hit your limit" });
	process.exit(1);
}
if (step.error) { emit({ type: "result", subtype: "success", is_error: true, result: step.error }); process.exit(1); }
for (const [path, text] of Object.entries(step.files ?? {})) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
if (step.commit) { execFileSync("git", ["add", "-A"]); execFileSync("git", ["commit", "-qm", step.commit]); }
if (step.record) writeFileSync(`${flag("add-dir")}/${step.record}`, "video");
const text = JSON.stringify(step.output).replaceAll("$ARTIFACTS", flag("add-dir"));
emit({ type: "result", subtype: "success", is_error: false, structured_output: JSON.parse(text) });
