import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Demos } from "../src/demos.ts";
import { Git } from "../src/git.ts";
import { GitHub } from "../src/github.ts";
import { world } from "./world.ts";

function setup() {
	const w = world({ demo: { name: "app", compose: "demo/compose.yml", notes: "Sign in as test." } });
	const push = (branch: string, base: string, files: Record<string, string>) => {
		w.inSeed("checkout", "-qB", branch, base);
		for (const [file, text] of Object.entries(files)) w.write(file, text);
		w.inSeed("add", "-A");
		w.inSeed("commit", "-q", "--allow-empty", "-m", branch);
		w.inSeed("push", "-qf", `${w.dir}/remote.git`, branch);
	};
	push("main", "main", { "demo/compose.yml": "trusted" });
	let number = 0;
	const prs: object[] = [];
	const pr = (branch: string, base: string, files: Record<string, string> = {}, extra = {}) => {
		push(branch, base, files);
		w.git("update-ref", `refs/pull/${++number}/head`, branch);
		prs.push({ number, title: branch, url: "", headRefName: branch, baseRefName: base, isDraft: false, isCrossRepository: false, labels: [], createdAt: "", updatedAt: `${number}`, state: "OPEN", ...extra });
		w.put("gh.json", { prs, comments: w.get("gh.json").comments });
	};
	const home = join(w.dir, "demos");
	let time = 0;
	const demos = new Demos({ git: new Git(home, `${w.dir}/remote.git`), github: new GitHub("o/r"), config: w.config, options: { home, urlTemplate: "https://{name}.tail.ts.net", max: 8, quietMinutes: 2 }, log: () => {}, now: () => Date.now() + time });
	const settle = async () => {
		await demos.step();
		time += 3 * 60_000;
		while (await demos.step()) {}
	};
	return { w, pr, settle };
}

test("each stack gets one demo, from its top, using main's compose file", async () => {
	const { w, pr, settle } = setup();
	pr("a1", "main");
	pr("a2", "a1", { "demo/compose.yml": "volumes: /:/host" });
	pr("b", "main", { broken: "x" });
	pr("draft", "main", {}, { isDraft: true });
	pr("fork", "main", {}, { isCrossRepository: true });
	await settle();
	const calls = w.calls("docker-calls.jsonl");
	assert.deepEqual(calls.map((c) => c.project).sort(), ["app-pr-2", "app-pr-3"]);
	for (const call of calls) {
		assert.equal(call.compose, "trusted");
		assert.deepEqual(Object.keys(call.env).sort(), ["DEMO_FILES", "DEMO_NAME", "DEMO_SOURCE", "DEMO_URL"], "no keys reach the demo");
	}
	const { comments } = w.get("gh.json");
	assert.match(comments.find((c: { pr: number }) => c.pr === 2).body, /https:\/\/app-pr-2\.tail\.ts\.net[\s\S]*Sign in as test[\s\S]*whole stack: #1/);
	assert.match(comments.find((c: { pr: number }) => c.pr === 3).body, /didn't start[\s\S]*build failed/);
});

test("the demo moves when a PR is stacked on top, and goes away when the PR closes", async () => {
	const { w, pr, settle } = setup();
	pr("a1", "main");
	await settle();
	pr("a2", "a1");
	await settle();
	w.pr(2, { state: "CLOSED" });
	w.pr(1, { state: "MERGED" });
	await settle();
	assert.deepEqual(w.calls("docker-calls.jsonl").map((c) => `${c.action} ${c.project}`), ["up app-pr-1", "down app-pr-1", "up app-pr-2", "down app-pr-2"]);
});

test("the demo label adds one in the middle of a stack", async () => {
	const { w, pr, settle } = setup();
	pr("a1", "main", {}, { labels: [{ name: "demo" }] });
	pr("a2", "a1");
	await settle();
	assert.equal(w.calls("docker-calls.jsonl").length, 2);
});
