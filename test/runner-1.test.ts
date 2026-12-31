import assert from "node:assert/strict";
import { test } from "node:test";
import { address, build, finding, triage, world } from "./world.ts";

const branch = "agent/t-1";

test("a small bug goes from ticket to a reviewed PR to done", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [{ ...triage("fix_now", { recordings: ["$ARTIFACTS/a.webm", "/etc/hosts"] }), record: "a.webm" }, build()]);
	await w.settle();

	assert.equal(issue.status, "In Review");
	assert.equal(w.git("show", `${branch}:src/save.txt`), "fixed");
	const { prs, comments } = w.get("gh.json");
	assert.equal(prs.length, 1);
	assert.match(prs[0].body, /Fixes T-1/);
	assert.equal(comments.length, 1);
	assert.match(comments[0].body, /Codex review of/);
	assert.equal(w.calls("codex-calls.jsonl")[0].head, w.git("rev-parse", branch), "the pushed code is the reviewed code");
	assert.equal(w.linear.uploads.length, 1, "files outside the ticket's folder are not uploaded");
	assert.ok(w.linear.posted.get(issue.id)?.some((c) => c.body.includes("![Recording](https://linear.test/video)")));

	const [first, second] = w.calls("claude-calls.jsonl");
	assert.match(first.prompt, /Click save\. Nothing happens\./);
	assert.equal(second.resume, first.session, "the build carries on the same conversation");
	for (const name of ["LINEAR_API_KEY", "LINEAR_CLIENT_SECRET", "GH_TOKEN"]) assert.ok(!first.env.includes(name), `${name} must not reach Claude`);

	w.put("gh.json", { prs: [{ ...prs[0], state: "MERGED" }], comments });
	await w.settle();
	assert.equal(issue.status, "Done");
	assert.equal(w.stage("T-1"), "done");
});

test("saying something is fixed without changing it leaves the finding open", async () => {
	const w = world();
	w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), address("fixed")]);
	w.put("codex.json", [finding()]);
	await w.settle();
	assert.match(w.get("gh.json").comments[0].body, /Still raised by Codex on this version[\s\S]*It breaks when empty/);
});

test("a step that keeps failing asks for help, and a reply retries it", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [{ error: "boom" }, { error: "boom" }, { error: "boom" }]);
	for (let i = 0; i < 4; i++) {
		await w.settle();
		w.later(10);
	}
	assert.equal(issue.status, "Needs Input");
	assert.match(w.linear.last(issue), /boom/);
	w.put("claude.json", [triage(), build()]);
	w.linear.say(issue, "Again please");
	await w.settle();
	assert.equal(issue.status, "In Review");
});

test("a ticket someone takes back is left alone", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_approval")]);
	await w.settle();
	issue.status = "Canceled";
	await w.settle();
	assert.equal(w.stage("T-1"), "stopped");
	assert.equal(issue.status, "Canceled");
});
