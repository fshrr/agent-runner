import assert from "node:assert/strict";
import { test } from "node:test";
import { address, build, triage, world } from "./world.ts";

const failed = [{ name: "Tests", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.test/actions/runs/1/job/22" }];
const ready = async (w: ReturnType<typeof world>) => {
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage(), build()]);
	await w.settle();
	return issue;
};

test("a failed check on GitHub is fixed once, using its log, and reviewed again", async () => {
	const w = world();
	const issue = await ready(w);
	w.pr(1, { checks: failed });
	w.put("claude.json", [address("fixed", { "src/save.txt": "2\n" })]);
	await w.runner.sync();
	await w.runner.step();
	w.pr(1, { checks: [] });
	await w.settle();
	assert.match(w.calls("claude-calls.jsonl")[2].prompt, /Checks that failed on GitHub[\s\S]*expected 1 to be 2/);
	assert.equal(w.calls("codex-calls.jsonl").at(-1).head, w.git("rev-parse", "agent/t-1"));
	assert.equal(issue.status, "In Review");
});

test("a failure Claude can't fix isn't worked on over and over", async () => {
	const w = world();
	const issue = await ready(w);
	w.pr(1, { checks: failed });
	w.put("claude.json", [address("answered", undefined, "GitHub was down")]);
	await w.settle();
	await w.settle();
	assert.equal(w.calls("claude-calls.jsonl").length, 3);
	assert.match(w.get("gh.json").comments.at(-1).body, /GitHub was down/);
	assert.equal(issue.status, "In Review");
});

test("after too many repairs it asks, and a reply starts it again", async () => {
	const w = world({ maxRepairs: 1 });
	const issue = await ready(w);
	w.pr(1, { checks: failed });
	w.put("claude.json", [address("fixed", { "src/save.txt": "2\n" })]);
	await w.settle();
	assert.equal(issue.status, "Needs Input");
	assert.match(w.linear.last(issue), /still has failing checks\*\* after 1 repairs/);
	w.pr(1, { checks: [] });
	w.linear.say(issue, "Check the timezone");
	w.put("claude.json", [address("fixed", { "src/save.txt": "3\n" })]);
	await w.settle();
	assert.match(w.calls("claude-calls.jsonl").at(-1).prompt, /Check the timezone/);
	assert.equal(issue.status, "In Review");
});

const mainMoves = (w: ReturnType<typeof world>, file: string, text: string) => {
	w.inSeed("checkout", "-q", "main");
	w.write(file, text);
	w.inSeed("add", "-A");
	w.inSeed("commit", "-qm", "main moves");
	w.inSeed("push", "-q", `${w.dir}/remote.git`, "main");
};

test("a conflict with main is merged, solved by Claude and reviewed again", async () => {
	const w = world();
	await ready(w);
	mainMoves(w, "src/save.txt", "changed on main\n");
	w.pr(1, { mergeable: "CONFLICTING" });
	w.put("claude.json", [{ ...address("fixed"), files: { "src/save.txt": "both\n" } }]);
	await w.runner.sync();
	await w.runner.step();
	w.pr(1, { mergeable: "MERGEABLE" });
	await w.settle();
	assert.match(w.calls("claude-calls.jsonl")[2].prompt, /left conflicts[\s\S]*src\/save\.txt/);
	assert.equal(w.git("show", "agent/t-1:src/save.txt"), "both");
	assert.doesNotThrow(() => w.git("merge-base", "--is-ancestor", "main", "agent/t-1"));
});

test("leftover conflict markers never get pushed", async () => {
	const w = world();
	await ready(w);
	const before = w.git("rev-parse", "agent/t-1");
	mainMoves(w, "src/save.txt", "changed on main\n");
	w.pr(1, { mergeable: "CONFLICTING" });
	w.put("claude.json", [address("answered")]);
	await w.runner.sync();
	await w.runner.step();
	assert.equal(w.git("rev-parse", "agent/t-1"), before);
	assert.ok(w.lines.some((l) => /Conflict markers are still in src\/save\.txt/.test(l)));
});
