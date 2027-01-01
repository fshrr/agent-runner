import assert from "node:assert/strict";
import { test } from "node:test";
import { build, finding, plan, question, triage, world } from "./world.ts";

const feature = { labels: ["Feature"] };

test("a feature is planned, reviewed by Codex, approved, then built from the plan", async () => {
	const w = world();
	const issue = w.linear.add("T-1", feature);
	w.put("claude.json", [plan("First plan."), plan("Better plan.")]);
	w.put("codex.json", [finding("Misses a case")]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.match(w.linear.last(issue), /\*\*Plan\*\*\n\n- Settings get a name\.\n\n\+\+\+ Details\n\nBetter plan\.\n\n\+\+\+\n\nApprove/);
	assert.match(w.calls("codex-calls.jsonl")[0].prompt, /reviewing the plan for a feature[\s\S]*First plan/);
	assert.match(w.calls("claude-calls.jsonl")[1].prompt, /Misses a case/);

	w.linear.say(issue, "Put it in settings");
	w.put("claude.json", [plan("Third plan.")]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.match(w.calls("claude-calls.jsonl")[2].prompt, /Put it in settings/);

	issue.status = "Agent Ready";
	w.put("claude.json", [build()]);
	await w.settle();
	assert.match(w.calls("claude-calls.jsonl")[3].prompt, /Build the feature[\s\S]*Third plan/);
	assert.match(w.get("gh.json").prs[0].title, /^feat: /);
	assert.equal(issue.status, "In Review");
});

test("a plan's questions are asked even when Codex has nothing to add", async () => {
	const w = world();
	const issue = w.linear.add("T-1", feature);
	w.put("claude.json", [plan("The plan.", "ready", { questions: [question("Which colour?")] })]);
	await w.settle();
	assert.match(w.linear.last(issue), /Which colour\?[\s\S]*Details[\s\S]*The plan\./);
});

test("a feature with open questions asks before planning", async () => {
	const w = world();
	const issue = w.linear.add("T-1", feature);
	w.put("claude.json", [plan("", "needs_info")]);
	await w.settle();
	assert.match(w.linear.last(issue), /Which page\?/);
	assert.equal(w.calls("codex-calls.jsonl").length, 0);
});

test("a ticket builds on the PR it depends on, and moves to main when that merges", async () => {
	const w = world();
	const first = w.linear.add("T-1");
	const second = w.linear.add("T-2", { blockedBy: ["id-T-1"] });
	w.put("claude.json", [triage(), build({ "one.txt": "1" }), triage(), build({ "two.txt": "2" })]);
	await w.settle();
	assert.deepEqual([first.status, second.status], ["In Review", "In Review"]);
	const pr = w.get("gh.json").prs[1];
	assert.equal(pr.baseRefName, "agent/t-1");
	assert.equal(w.git("show", "agent/t-2:one.txt"), "1", "it has the code below it");

	w.git("update-ref", "refs/heads/main", "agent/t-1");
	w.pr(1, { state: "MERGED" });
	await w.settle();
	assert.equal(w.get("gh.json").prs[1].baseRefName, "main");
	assert.equal(second.status, "In Review");
});

test("a ticket waits while what it depends on has no PR yet", async () => {
	const w = world();
	w.linear.add("T-1");
	w.linear.add("T-2", { blockedBy: ["id-T-1"] });
	w.put("claude.json", [triage("needs_approval"), triage()]);
	await w.settle();
	assert.equal(w.stage("T-2"), "build");
	assert.equal(w.get("gh.json").prs.length, 0);
});

test("closing the PR below without merging asks about the one built on it", async () => {
	const w = world();
	w.linear.add("T-1");
	const second = w.linear.add("T-2", { blockedBy: ["id-T-1"] });
	w.put("claude.json", [triage(), build({ "one.txt": "1" }), triage(), build({ "two.txt": "2" })]);
	await w.settle();
	w.pr(1, { state: "CLOSED" });
	await w.settle();
	assert.equal(second.status, "Needs Input");
	assert.match(w.linear.last(second), /built on T-1/);
});
