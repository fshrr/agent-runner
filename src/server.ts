import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import type { Runner } from "./runner.ts";

const MAX_BODY = 5 * 1024 * 1024;

/**
 * The only part that faces the internet. It checks that a message really came from Linear or GitHub, then tells every
 * runner to look now. It passes nothing on, so a message can never do more than cause an early check.
 */
export const webhooks = (secrets: { linear?: string; github?: string }, sharedDir: string) =>
	createServer(async (request, response) => {
		const answer = (code: number) => response.writeHead(code).end();
		try {
			const source = request.url === "/linear" ? "linear" : request.url === "/github" ? "github" : undefined;
			const secret = source && secrets[source];
			if (request.method !== "POST" || !secret) return answer(404);
			const body = await read(request);
			if (!body) return answer(413);
			const sent = String(request.headers[source === "linear" ? "linear-signature" : "x-hub-signature-256"] ?? "").replace(/^sha256=/, "");
			const expected = createHmac("sha256", secret).update(body).digest();
			const given = Buffer.from(sent, "hex");
			if (given.length !== expected.length || !timingSafeEqual(given, expected)) return answer(401);
			if (source === "linear" && Math.abs(Date.now() - JSON.parse(body.toString()).webhookTimestamp) > 60_000) return answer(401);
			writeFileSync(join(sharedDir, "wake"), String(Date.now()));
			answer(200);
		} catch {
			if (!response.headersSent) answer(400);
		}
	});

async function read(request: IncomingMessage) {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > MAX_BODY) return;
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

type Status = ReturnType<Runner["status"]>;

/** One read-only page for every project. Keep it on Tailscale: it shows ticket titles. */
export const statusPage = (dir: string) =>
	createServer((_, response) => {
		const projects = readdirSync(dir)
			.map((name) => join(dir, name, "status.json"))
			.filter((path) => existsSync(path))
			.map((path) => JSON.parse(readFileSync(path, "utf8")) as Status);
		response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" }).end(page(projects));
	});

const escape = (text: string) => text.replaceAll(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (url: string, text: string) => (/^https:\/\//.test(url) ? `<a href="${escape(url)}">${escape(text)}</a>` : escape(text));
const minutes = (since: number) => `${Math.max(0, Math.round((Date.now() - since) / 60_000))} min`;

const GROUPS: [string, (job: Status["jobs"][number], running: Set<string>) => boolean][] = [
	["Working now", (job, running) => running.has(job.key)],
	["Needs you", (job) => job.stage === "waiting"],
	["Ready to test", (job) => job.stage === "in_review"],
	["Up next", () => true],
];

const page = (projects: Status[]) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="15"><title>Agents</title>
<style>
:root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif }
body { max-width: 44rem; margin: 2rem auto; padding: 0 1rem }
h1 { font-size: 1.25rem; margin: 2.5rem 0 .25rem }
h2 { font-size: 1rem; margin: 1.25rem 0 .25rem }
ul { list-style: none; margin: 0; padding: 0 }
li { padding: .5rem 0; border-top: 1px solid color-mix(in srgb, currentColor 15%, transparent) }
p, small { opacity: .75; margin: 0 }
.warn { opacity: 1; font-weight: 600 }
</style></head><body>
${projects.map(project).join("") || "<p>No runner has reported yet.</p>"}
</body></html>`;

function project(status: Status) {
	const running = new Map(status.running.map((r) => [r.name, r.since]));
	const left = new Set(status.jobs);
	const old = Date.now() - Date.parse(status.updatedAt) > 15 * 60_000;
	const warnings = [
		old && `No news from this runner since ${status.updatedAt.slice(0, 16).replace("T", " ")} UTC. It may have stopped.`,
		status.paused && "Paused",
		...Object.entries(status.blocked).map(([tool, until]) => until > Date.now() && `${tool} is unavailable for another ${minutes(2 * Date.now() - until)}`),
	].filter((w) => typeof w === "string");
	const groups = GROUPS.map(([title, belongs]) => {
		const jobs = [...left].filter((job) => belongs(job, new Set(running.keys())));
		for (const job of jobs) left.delete(job);
		const reviews = title === "Working now" ? [...running].filter(([name]) => name.startsWith("pr-")).map(([name, since]) => `<li>Reviewing PR ${escape(name.slice(3))} <small>${minutes(since)}</small></li>`) : [];
		const rows = jobs.map((job) => `<li>${link(job.url, job.key)} ${escape(job.title)} <small>${escape(job.stage.replace("_", " "))}${running.has(job.key) ? `, ${minutes(running.get(job.key) as number)}` : ""}</small>${job.pr ? ` ${link(job.pr, "PR")}` : ""}</li>`);
		return rows.length + reviews.length ? `<h2>${title}</h2><ul>${[...reviews, ...rows].join("")}</ul>` : "";
	}).join("");
	return `<h1>${escape(status.project)}</h1>${warnings.map((w) => `<p class="warn">${escape(w)}</p>`).join("")}${groups || "<p>Nothing to do.</p>"}`;
}
