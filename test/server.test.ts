import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { statusPage, webhooks } from "../src/server.ts";

const folder = () => mkdtempSync(join(tmpdir(), "server-"));
async function listening(server: Server, use: (url: string) => Promise<void>) {
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`).finally(() => server.close());
}
const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("hex");

test("only genuine, recent webhooks wake the runners", async () => {
	const dir = folder();
	await listening(webhooks({ linear: "l", github: "It's a Secret to Everybody" }, dir), async (url) => {
		const post = async (path: string, body: string, headers: Record<string, string>) => (await fetch(url + path, { method: "POST", body, headers })).status;
		const now = JSON.stringify({ webhookTimestamp: Date.now() });
		const old = JSON.stringify({ webhookTimestamp: Date.now() - 120_000 });
		assert.equal(await post("/linear", now, { "linear-signature": sign("wrong", now) }), 401);
		assert.equal(await post("/linear", now, {}), 401);
		assert.equal(await post("/linear", old, { "linear-signature": sign("l", old) }), 401);
		assert.equal(await post("/other", now, {}), 404);
		assert.equal(existsSync(join(dir, "wake")), false);
		assert.equal(await post("/linear", now, { "linear-signature": sign("l", now) }), 200);
		assert.equal(existsSync(join(dir, "wake")), true);
		// The example from GitHub's own documentation.
		assert.equal(await post("/github", "Hello, World!", { "x-hub-signature-256": "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17" }), 200);
	});
	await listening(webhooks({}, dir), async (url) => assert.equal((await fetch(`${url}/github`, { method: "POST", body: "x" })).status, 404));
});

test("the status page shows every project and never runs what's in a title", async () => {
	const dir = folder();
	const job = { key: "T-1", title: "<script>alert(1)</script>", url: "https://linear.test/1", stage: "waiting", priority: 1 };
	for (const [name, jobs] of [["a", [job]], ["b", []]] as const) {
		mkdirSync(join(dir, name));
		writeFileSync(join(dir, name, "status.json"), JSON.stringify({ project: `me/${name}`, updatedAt: new Date().toISOString(), paused: name === "b", blocked: { claude: Date.now() + 600_000, codex: 0 }, running: [], jobs }));
	}
	await listening(statusPage(dir), async (url) => {
		const html = await (await fetch(url)).text();
		assert.match(html, /me\/a[\s\S]*claude is unavailable for another 10 min[\s\S]*Needs you[\s\S]*me\/b[\s\S]*Paused/);
		assert.doesNotMatch(html, /<script>/);
	});
});
