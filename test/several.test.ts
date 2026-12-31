import assert from "node:assert/strict";
import { mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Shared } from "../src/shared.ts";
import { triage, world } from "./world.ts";

const folder = () => mkdtempSync(join(tmpdir(), "shared-"));

test("agents work side by side in their own copies, and stop cleanly", async () => {
	const w = world({}, { agents: 2 });
	for (const key of ["T-1", "T-2", "T-3"]) w.linear.add(key);
	const slow = { ...triage("needs_approval"), wait: 1500 };
	w.put("claude.json", [slow, slow, slow]);
	await w.runner.sync();
	await w.runner.fill();
	assert.equal(w.runner.busy, 2);
	while (w.calls("claude-calls.jsonl").length < 2) await sleep(50);
	const calls = w.calls("claude-calls.jsonl");
	assert.notEqual(calls[0].cwd, calls[1].cwd);
	assert.equal(w.runner.status().running.length, 2);
	w.runner.interrupt();
	await w.runner.allDone();
	assert.equal(w.runner.busy, 0);
	assert.deepEqual(["T-1", "T-2", "T-3"].map(w.stage), ["triage", "triage", "triage"]);
});

test("projects share the agents fairly", () => {
	const dir = folder();
	const [a, b] = [new Shared(dir, "me/a", 3), new Shared(dir, "me/b", 3)];
	assert.deepEqual([a.take("1"), a.take("2"), a.take("3")], [true, true, true], "one project alone may use them all");
	assert.equal(b.take("1"), false);
	a.release("1");
	assert.equal(a.take("4"), false, "the project that's waiting goes first");
	assert.equal(b.take("1"), true);
	assert.equal(b.take("2"), false);
	a.block("claude", 123);
	assert.equal(b.blockedUntil("claude"), 123);
});

test("a place held by a runner that died is freed", () => {
	const dir = folder();
	new Shared(dir, "dead", 1).take("1");
	const other = new Shared(dir, "alive", 1);
	assert.equal(other.take("1"), false);
	const old = new Date(Date.now() - 10 * 60_000);
	utimesSync(join(dir, "slots", "0"), old, old);
	assert.equal(other.take("1"), true);
});

test("a usage limit hit by one project holds back the others", async () => {
	const dir = folder();
	const w = world({}, {}, new Shared(dir, "one", 2));
	w.linear.add("T-1");
	new Shared(dir, "two", 2).block("claude", Date.now() + 60 * 60_000);
	await w.settle();
	assert.equal(w.calls("claude-calls.jsonl").length, 0);
});
