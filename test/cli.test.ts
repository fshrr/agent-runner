import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { world } from "./world.ts";

test("the commands work from a terminal", async () => {
	const w = world();
	writeFileSync(join(w.seed, "agent-runner.json"), JSON.stringify({ github: "o/r", linearTeam: "T", people: ["sam"] }));
	w.inSeed("add", "-A");
	w.inSeed("commit", "-qm", "config");
	w.inSeed("push", "-q", `${w.dir}/remote.git`, "main");
	const server = createServer((_, response) => response.end(JSON.stringify({ data: { issues: { nodes: [], pageInfo: { hasNextPage: false } } } })));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const home = join(w.dir, "cli-home");
	const env = { ...process.env, LINEAR_CLIENT_SECRET: "", AGENT_RUNNER_HOME: home, AGENT_RUNNER_GIT_URL: `${w.dir}/remote.git`, LINEAR_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
	const cli = (...args: string[]) =>
		new Promise<{ code: number; out: string }>((resolve) =>
			execFile(process.execPath, [join(import.meta.dirname, "../src/main.ts"), ...args], { env }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })),
		);
	try {
		assert.deepEqual(await cli("once"), { code: 0, out: "" });
		assert.match((await cli("status")).out, /Nothing in progress/);
		await cli("pause");
		assert.match((await cli("status")).out, /Paused/);
		mkdirSync(home, { recursive: true });
		writeFileSync(join(home, "runner.pid"), String(process.pid));
		const second = await cli("once");
		assert.equal(second.code, 1);
		assert.match(second.out, /Another runner/);
		assert.equal((await cli("nonsense")).code, 1);
	} finally {
		server.close();
	}
});
