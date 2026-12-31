import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { parseRepoConfig, riskyFiles } from "../src/config.ts";
import { Linear } from "../src/linear.ts";

const seen: { url?: string; auth?: string; body: string; type?: string }[] = [];
let base = "";
const issue = (n: number) => ({ id: `i${n}`, identifier: `T-${n}`, title: "x", description: null, url: "u", priority: 0, createdAt: "2026-01-01", state: { name: "Needs Plan" }, labels: { nodes: [{ name: "Bug" }] }, inverseRelations: { nodes: [{ type: "blocks", issue: { id: "open", state: { type: "started" } } }, { type: "blocks", issue: { id: "finished", state: { type: "completed" } } }, { type: "related", issue: { id: "other", state: { type: "started" } } }] } });
const server = createServer(async (request, response) => {
	let body = "";
	for await (const chunk of request) body += chunk;
	seen.push({ url: request.url, auth: request.headers.authorization, body, type: request.headers["content-type"] });
	if (request.method === "PUT") return void response.end();
	const { query, variables } = JSON.parse(body);
	const data = query.includes("query Issues")
		? { issues: { nodes: [issue(variables.after ? 2 : 1)], pageInfo: { hasNextPage: !variables.after, endCursor: "next" } } }
		: query.includes("query Team")
			? { teams: { nodes: [{ id: "team", states: { nodes: [{ id: "s1", name: "In Progress" }] } }] } }
			: query.includes("fileUpload")
				? { fileUpload: { uploadFile: { uploadUrl: `${base}/put`, assetUrl: "https://asset", headers: [{ key: "x-extra", value: "1" }] } } }
				: { issueUpdate: { success: true } };
	response.end(JSON.stringify(query.includes("query Status") ? { errors: [{ message: "nope" }] } : { data }));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());
const linear = new Linear(base, "key", "T");

test("reads every page of tickets", async () => {
	const issues = await linear.issues(["Needs Plan"], ["Bug"]);
	assert.deepEqual(issues.map((i) => [i.key, i.status, i.description]), [["T-1", "Needs Plan", ""], ["T-2", "Needs Plan", ""]]);
	assert.deepEqual([issues[0]?.labels, issues[0]?.blockedBy], [["Bug"], ["open"]]);
	assert.equal(seen[0]?.auth, "key");
});

test("moves tickets by status name and explains a missing status", async () => {
	await linear.move("i1", "In Progress");
	assert.deepEqual(JSON.parse(seen.at(-1)?.body ?? "").variables, { id: "i1", input: { stateId: "s1" } });
	await assert.rejects(linear.move("i1", "Agent Ready"), /setup-linear/);
	await assert.rejects(linear.status("i1"), /nope/);
});

test("uploads a recording without sending the Linear key to the file store", async () => {
	const file = join(mkdtempSync(join(tmpdir(), "up-")), "a.webm");
	writeFileSync(file, "video");
	assert.equal(await linear.upload(file), "https://asset");
	assert.deepEqual([seen.at(-1)?.url, seen.at(-1)?.type, seen.at(-1)?.body, seen.at(-1)?.auth], ["/put", "video/webm", "video", undefined]);
});

test("rejects a config with a typo, and matches risky files", () => {
	assert.throws(() => parseRepoConfig('{"github":"a/b","linearTeam":"T","people":["x"],"cheks":[]}'), /cheks/);
	assert.deepEqual(riskyFiles(["infra/a/b.tf", "src/x.ts", ".github/workflows/ci.yml"], ["infra/**", ".github/**"]), ["infra/a/b.tf", ".github/workflows/ci.yml"]);
});
