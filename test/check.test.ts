import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { address, app, build, check, finding, triage, world } from "./world.ts";

const skills = (w: ReturnType<typeof world>) =>
	w.calls("claude-calls.jsonl").map(({ prompt }) => (/Check your fix in the running app/.test(prompt) ? "check" : /comments on your work/.test(prompt) ? "address" : /Fix the bug in this ticket/.test(prompt) ? "build" : "triage"));

test("a screenshot can stand in for a video", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [{ ...triage("fix_now", { video: "$ARTIFACTS/a.png" }), record: "a.png" }, build()]);
	await w.settle();
	assert.equal(w.linear.uploads.length, 1);
	assert.match(w.linear.posted.get(issue.id)?.[0]?.body ?? "", /^\*\*Before\*\*\n\n!\[Recording\]/);
});

test("Claude tries the fix in the ticket's own copy of the app before review, and the app is stopped after", async () => {
	const w = world({ app });
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build({ "src/save.txt": "fixed\n", ".playwright-cli/page.yml": "x" }), { ...check("works", undefined, { video: "$ARTIFACTS/after.webm", untested: ["A real save."] }), record: "after.webm" }]);
	await w.settle();
	assert.equal(issue.status, "In Review");
	assert.deepEqual(skills(w), ["triage", "build", "check"]);
	assert.throws(() => w.git("show", "agent/t-1:.playwright-cli/page.yml"), "browser working files stay out of the PR");
	const call = w.calls("claude-calls.jsonl")[2];
	assert.equal(call.page, "postgresql://agent@localhost:5432/agent_t_1 fixed\n", "the fixed code, on its own database");
	assert.match(call.prompt, /Sign in as test@local/);
	await assert.rejects(fetch(call.url), "the app is stopped");
	assert.deepEqual(
		w.linear.posted.get(issue.id)?.map((c) => c.body),
		["**Before**\n\n1. Click save. Nothing happens.", "**After**\n\n![Recording](https://linear.test/video)\n\n1. Click save. It saves.\n\nPR: https://github.test/pull/1\n\nNot tested: A real save."],
		"two short comments, and nobody is pinged",
	);
	assert.equal(w.get("gh.json").prs[0].body, "Fixes T-1\n\n- Save works.");
	assert.match(call.prompt, /video-show-actions/, "the recording rules are always there");

	const { prs, comments } = w.get("gh.json");
	w.put("gh.json", { prs: [{ ...prs[0], state: "MERGED" }], comments });
	await w.settle();
	assert.equal(readFileSync(join(w.dir, "psql.txt"), "utf8").match(/DROP DATABASE IF EXISTS agent_t_1/g)?.length, 3, "dropped before each use and after merge");
});

test("code changed by review is checked in the app again, and code changed by the check is reviewed again", async () => {
	const w = world({ app });
	w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), check(), address("fixed", { "src/save.txt": "after review\n" }), check("works", { "src/save.txt": "after check\n" }), check()]);
	w.put("codex.json", [finding()]);
	await w.settle();
	assert.deepEqual(skills(w), ["triage", "build", "check", "address", "check"]);
	const reviews = w.calls("codex-calls.jsonl");
	assert.equal(reviews.length, 3);
	assert.equal(reviews[2].head, w.git("rev-parse", "agent/t-1"));
	assert.equal(w.git("show", "agent/t-1:src/save.txt"), "after check");
});

test("a fix that doesn't work goes to a person, not to a PR", async () => {
	const w = world({ app });
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), check("broken")]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.equal(w.get("gh.json").prs.length, 0);
	assert.equal(w.calls("codex-calls.jsonl").length, 0);
});

test("the PR says plainly when the fix couldn't be checked", async () => {
	const w = world({ app });
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), check("not_checked", undefined, { steps: [], untested: ["Paying with a real card."] })]);
	await w.settle();
	assert.match(w.linear.last(issue), /Not tested: Paying with a real card/);
});

test("Claude fixes an app that won't start, and asks for help if it can't", async () => {
	const w = world({ app });
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build({ crash: "x" }), address("answered")]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.match(w.calls("claude-calls.jsonl")[2].prompt, /The app won't start[\s\S]*test ! -e crash/);
	assert.match(w.linear.last(issue), /The app won't start/);
});

test("stopping a ticket during the check also stops its app", async () => {
	const w = world({ app });
	w.linear.add("T-1");
	w.put("claude.json", [triage(), build(), { ...check(), hang: true }]);
	for (let i = 0; i < 2; i++) {
		await w.runner.sync();
		await w.runner.step();
	}
	const running = w.runner.step();
	while (w.calls("claude-calls.jsonl").length < 3) await new Promise((resolve) => setTimeout(resolve, 50));
	w.store().requestStop("T-1");
	await running;
	assert.equal(w.stage("T-1"), "waiting");
	await assert.rejects(fetch(w.calls("claude-calls.jsonl")[2].url));
});

test("Claude looks for the bug in the ticket's own copy of the app", async () => {
	const w = world({ app });
	w.linear.add("T-1");
	w.put("claude.json", [{ ...triage("needs_info"), visit: true }]);
	await w.settle();
	const [call] = w.calls("claude-calls.jsonl");
	assert.match(call.page, /broken/);
	assert.match(call.prompt, /Sign in as test@local/);
	assert.match(call.prompt, /- Bash\(git status \*\)/, "it knows which commands it can run");
	assert.match(call.prompt, /- WebSearch\n- Bash\(ctx7 library \*\)/);
	assert.match(call.args.join(" "), /--allowedTools=\S[^-]*WebSearch,Bash\(ctx7 library \*\),Bash\(ctx7 docs \*\)/);
	await assert.rejects(fetch(call.url), "the app is stopped");
});

test("Claude still investigates when the app won't start", async () => {
	const w = world({ app: { ...app, start: "echo no luck; exit 1" } });
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_info")]);
	await w.settle();
	assert.match(w.calls("claude-calls.jsonl")[0].prompt, /The app won't start[\s\S]*no luck/);
	assert.equal(issue.status, "Needs Input");
});
