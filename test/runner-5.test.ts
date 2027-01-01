import assert from "node:assert/strict";
import { test } from "node:test";
import { address, build, finding, triage, world } from "./world.ts";

test("a disagreement is shown once for a person to decide", async () => {
	const w = world();
	w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), address("disagreed", undefined, "It can never be empty")]);
	w.put("codex.json", [finding()]);
	await w.settle();
	const { body } = w.get("gh.json").comments[0];
	assert.match(body, /Codex raised these and Claude disagrees[\s\S]*It can never be empty/);
	assert.doesNotMatch(body, /aren't fixed/);
});

test("usage limits wait for the reset and don't count against the ticket", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [{ limit: Math.floor(Date.now() / 1000) + 3600 }, triage(), build()]);
	w.put("codex.json", [{ error: "You've hit your usage limit" }]);
	await w.settle();
	assert.equal(w.calls("claude-calls.jsonl").length, 1);
	w.later(62);
	await w.settle();
	assert.equal(w.get("gh.json").prs.length, 0, "no PR while Codex can't review");
	assert.equal(w.stage("T-1"), "review");
	w.later(31);
	await w.settle();
	assert.equal(issue.status, "In Review");
});

test("urgent bugs go first, pausing holds everything, and builds wait when PRs pile up", async () => {
	const w = world({ maxWaitingPrs: 1 });
	w.linear.add("T-1", { priority: 2 });
	w.linear.add("T-2", { priority: 1 });
	w.store().pause();
	await w.settle();
	assert.equal(w.calls("claude-calls.jsonl").length, 0);
	w.store().resume();
	w.put("claude.json", [triage(), build(), triage()]);
	await w.settle();
	assert.match(w.calls("claude-calls.jsonl")[0].prompt, /T-2/);
	assert.equal(w.stage("T-2"), "in_review");
	assert.equal(w.stage("T-1"), "build", "planned, but not built until a PR clears");
});
