import { appendFileSync, existsSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const file = args[args.indexOf("--file") + 1];
const dir = process.env.FAKE_DIR;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("DEMO_") || /TOKEN|KEY/.test(k)));
const up = args.includes("up");
appendFileSync(`${dir}/docker-calls.jsonl`, `${JSON.stringify({ project: args[args.indexOf("--project-name") + 1], action: up ? "up" : "down", compose: up ? readFileSync(file, "utf8") : "", env })}\n`);
if (up && existsSync(`${env.DEMO_SOURCE}/broken`)) { console.error("build failed"); process.exit(1); }
