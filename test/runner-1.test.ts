import assert from "node:assert/strict";
import { test } from "node:test";
import { address, build, finding, question, triage, world } from "./world.ts";

const branch = "agent/t-1";

test("a small bug goes from ticket to a reviewed PR to done", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [{ ...triage("fix_now", { video: "$ARTIFACTS/a.webm" }), record: "a.webm" }, build()]);
	await w.settle();

	assert.equal(issue.status, "In Review");
	assert.equal(w.git("show", `${branch}:src/save.txt`), "fixed");
	const { prs, comments } = w.get("gh.json");
	assert.equal(prs.length, 1);
	assert.match(prs[0].body, /Fixes T-1/);
	assert.equal(comments.length, 0, "nothing to say when Codex found nothing");
	assert.equal(w.calls("codex-calls.jsonl")[0].head, w.git("rev-parse", branch), "the pushed code is the reviewed code");
	assert.equal(w.linear.uploads.length, 1, "one video");
	assert.ok(w.linear.posted.get(issue.id)?.some((c) => c.body.includes("![Recording](https://linear.test/video)")));

	const [first, second] = w.calls("claude-calls.jsonl");
	assert.match(first.prompt, /Click save\. Nothing happens\./);
	assert.equal(second.resume, first.session, "the build carries on the same conversation");
	assert.match(second.prompt, /The smallest change that fully works/);
	assert.doesNotMatch(first.prompt, /The smallest change that fully works/, "only steps that write code need it");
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
	assert.match(w.get("gh.json").comments[0].body, /Codex raised these and they aren't fixed[\s\S]*It breaks when empty/);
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

test("a bug found only by reading the code gets no Before comment", async () => {
	const w = world();
	const issue = w.linear.add("T-1");
	w.put("claude.json", [triage("needs_approval", { steps: [], note: "The ticket names the wrong file." })]);
	await w.settle();
	const posted = w.linear.posted.get(issue.id) ?? [];
	assert.equal(posted.length, 1);
	assert.match(posted[0]?.body ?? "", /\*\*Fix\*\*[\s\S]*The ticket names the wrong file\./);
});

test("a video from outside the ticket's folder is not uploaded", async () => {
	const w = world();
	w.linear.add("T-1");
	w.put("claude.json", [triage("fix_now", { video: "/etc/hosts" }), build()]);
	await w.settle();
	assert.equal(w.linear.uploads.length, 0);
});

test("business decisions go to everyone, technical ones only to the technical person", async () => {
	const ask = async (...args: Parameters<typeof triage>) => {
		const w = world();
		const issue = w.linear.add("T-1");
		w.put("claude.json", [triage(...args)]);
		await w.settle();
		assert.equal(issue.status, "Needs Input");
		return w.linear.last(issue);
	};
	assert.equal(
		await ask("needs_info", { questions: [question("Keep the name?")] }),
		"@sam @alex\n\n**What I tried**\n\n1. Click save. Nothing happens.\n\n**Question:** Keep the name?\n\n1. The first.\n2. The second.\n\nI'd pick 1.",
	);
	assert.match(await ask("needs_approval", { risk: "It changes who can sign in." }), /^@sam\n\n\*\*Fix\*\*\n\n- Save works again\.\n\nIt changes who can sign in\.\n\n\+\+\+ Details\n\n[\s\S]*Change one word\.\n\n\+\+\+\n\nApprove: move to \*\*Agent Ready\*\*\.$/);
	assert.match(await ask("needs_approval", { about: "business" }), /^@sam @alex\n/);
	assert.match(await ask("fix_now", { about: "business", files: ["src/auth/login.ts"] }), /^@sam\n[\s\S]*changes `src\/auth\/login\.ts`/);
});
