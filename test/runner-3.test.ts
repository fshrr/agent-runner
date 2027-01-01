import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { MARK } from "../src/messages.ts";
import { address, build, finding, triage, world } from "./world.ts";

const branch = "agent/t-1";

test("risky files need approval, whether planned or only touched by the finished fix", async () => {
	const planned = world();
	const a = planned.linear.add("T-1");
	planned.put("claude.json", [triage("fix_now", { files: ["src/auth/login.ts"] })]);
	await planned.settle();
	assert.equal(a.status, "Needs Input");
	assert.match(planned.linear.last(a), /src\/auth\/login\.ts/);

	const surprise = world();
	const b = surprise.linear.add("T-1");
	surprise.put("claude.json", [triage(), build({ "src/auth/login.ts": "x" })]);
	await surprise.settle();
	assert.equal(b.status, "Needs Input");
	assert.equal(surprise.get("gh.json").prs.length, 0);
	assert.throws(() => surprise.git("rev-parse", "--verify", branch), "nothing was pushed");
	b.status = "Agent Ready";
	await surprise.settle();
	assert.equal(b.status, "In Review");
});

test("approving a ticket covers only the sensitive files it named", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_approval", { files: ["src/auth/login.ts"] }), build({ "src/auth/login.ts": "x", "src/auth/roles.ts": "x" })]);
	await w.settle();
	assert.match(w.linear.last(issue), /changes `src\/auth\/login\.ts`/);
	issue.status = "Agent Ready";
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.match(w.linear.last(issue), /changes `src\/auth\/roles\.ts`\n/);
	assert.equal(w.get("gh.json").prs.length, 0);
	w.linear.say(issue, "Why roles?");
	w.put("claude.json", [address("answered", undefined, "Admins sign in there too.")]);
	await w.settle();
	assert.equal(issue.status, "Needs Input", "a comment isn't approval");
	assert.match(w.calls("claude-calls.jsonl").at(-1).prompt, /Why roles\?/);
	assert.ok(w.linear.posted.get(issue.id)?.some((c) => c.body === "Admins sign in there too."));
	issue.status = "Agent Ready";
	await w.settle();
	assert.equal(issue.status, "In Review");
});

test("an approval given before the question was asked doesn't count", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_approval", { files: ["src/auth/login.ts"] })]);
	await w.settle();
	const { issues } = w.linear;
	w.linear.issues = async (statuses) => (await issues(statuses)).map((i) => ({ ...i, status: "Agent Ready" }));
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.equal(w.stage("T-1"), "waiting");
});

test("failing checks go back to Claude, and never reach a PR", async () => {
	const w = world({ checks: ["grep -q good src/save.txt"] });
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), address("fixed", { "src/save.txt": "worse" }), address("fixed", { "src/save.txt": "bad" })]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.equal(w.get("gh.json").prs.length, 0);
	assert.equal(w.calls("codex-calls.jsonl").length, 0);
	w.put("claude.json", [address("fixed", { "src/save.txt": "good" })]);
	w.linear.say(issue, "Try once more");
	await w.settle();
	assert.equal(issue.status, "In Review");
});

test("a restart carries on where it left off", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), { hang: true }, build()]);
	await w.runner.sync();
	await w.runner.step();
	const running = w.runner.step();
	while (w.calls("claude-calls.jsonl").length < 2) await sleep(50);
	w.runner.interrupt();
	await running;
	assert.equal(w.stage("T-1"), "build");
	w.restart();
	await w.settle();
	assert.equal(issue.status, "In Review");
});

test("hand-opened PRs get one review comment per PR, once pushes stop, and drafts are skipped", async () => {
	const w = world();
	const push = (name: string, text: string) => {
		w.inSeed("checkout", "-qB", name, "main");
		w.inSeed("commit", "-q", "--allow-empty", "-m", text);
		w.inSeed("push", "-qf", `${w.dir}/remote.git`, name);
	};
	const pr = (number: number, headRefName: string, isDraft: boolean) => {
		w.git("update-ref", `refs/pull/${number}/head`, headRefName);
		return { number, title: "By hand", url: "u", headRefName, baseRefName: "main", isDraft, createdAt: new Date(Date.now() + 5000).toISOString(), state: "OPEN" };
	};
	push("alex/one", "one");
	push("alex/two", "two");
	w.put("gh.json", { prs: [pr(1, "alex/one", false), pr(2, "alex/two", true)], comments: [] });
	w.put("codex.json", [finding()]);
	await w.settle();
	assert.equal(w.calls("codex-calls.jsonl").length, 0, "waits for pushes to stop");
	w.later(6);
	await w.settle();
	assert.equal(w.calls("codex-calls.jsonl").length, 1);

	push("alex/one", "one again");
	w.git("update-ref", "refs/pull/1/head", "alex/one");
	await w.settle();
	w.later(6);
	await w.settle();
	const { comments } = w.get("gh.json");
	assert.equal(comments.length, 1);
	assert.ok(comments[0].body.startsWith(MARK));
	assert.equal(w.calls("codex-calls.jsonl")[1].head, w.git("rev-parse", "alex/one"));
	assert.equal(w.calls("claude-calls.jsonl").length, 0, "Claude never touches them");
});
