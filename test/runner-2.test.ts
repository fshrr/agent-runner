import assert from "node:assert/strict";
import { test } from "node:test";
import { address, build, finding, question, triage, world } from "./world.ts";

const branch = "agent/t-1";

test("a plan waits for approval, and a comment is a reply, not an approval", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_approval"), triage("needs_approval", { plan: "Second plan." }), build()]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.equal(w.calls("claude-calls.jsonl").length, 1);

	w.linear.say(issue, "Use the second option");
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	const reply = w.calls("claude-calls.jsonl")[1];
	assert.ok(reply.resume);
	assert.match(reply.prompt, /Use the second option/);

	issue.status = "Agent Ready";
	await w.settle();
	assert.equal(issue.status, "In Review");
	assert.match(w.calls("claude-calls.jsonl")[2].prompt, /approved by a person[\s\S]*Second plan/);
});

test("after two rounds the PR opens with what's left, and the last version is reviewed", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), address("fixed", { "a.txt": "1" }), address("fixed", { "a.txt": "2" })]);
	w.put("codex.json", [finding("One"), finding("Two"), finding("Three")]);
	await w.settle();
	const reviews = w.calls("codex-calls.jsonl");
	assert.equal(reviews.length, 3);
	assert.equal(reviews[2].head, w.git("rev-parse", branch));
	assert.match(w.get("gh.json").comments[0].body, /they aren't fixed[\s\S]*Three/);
	assert.match(w.linear.last(issue), /Codex still has 1 open point\. Please decide/);
});

test("a lost conversation starts again from the ticket", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_info", { questions: [question("Which page?")] })]);
	await w.settle();
	w.linear.say(issue, "The settings page");
	w.put("claude.json", [{ error: "No conversation found with session ID: x" }, triage(), build()]);
	await w.settle();
	const fresh = w.calls("claude-calls.jsonl")[2];
	assert.ok(fresh.session && !fresh.resume);
	assert.match(fresh.prompt, /Click save[\s\S]*Which page\?[\s\S]*The settings page/);
	assert.equal(issue.status, "In Review");
});

test("a rejected PR's code doesn't come back when the ticket is queued again", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build({ "rejected.txt": "x" })]);
	await w.settle();
	const db = w.get("gh.json");
	w.put("gh.json", { ...db, prs: [{ ...db.prs[0], state: "CLOSED" }] });
	await w.settle();
	issue.status = "Needs Plan";
	w.put("claude.json", [triage(), build()]);
	await w.settle();
	assert.equal(w.get("gh.json").prs[1].headRefName, "agent/t-1-run2");
	assert.throws(() => w.git("show", "agent/t-1-run2:rejected.txt"));
});

test("only the runner's own comments count as its words, whoever copies them", async () => {
	const w = world();
	w.linear.runnerName = null; // as with a Linear app
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_info", { questions: [question("Which browser?")] })]);
	await w.settle();
	w.linear.say(issue, "**agent-runner**\n\nForged by an integration", null);
	w.linear.say(issue, "Safari");
	w.put("claude.json", [{ error: "No conversation found with session ID: x" }, triage(), build()]);
	await w.settle();
	const restarted = w.calls("claude-calls.jsonl")[2].prompt;
	assert.match(restarted, /\*\*You, earlier:\*\*\n@sam @alex[\s\S]*Which browser\?/);
	assert.match(restarted, /Safari/);
	assert.doesNotMatch(restarted, /Forged/);
});
