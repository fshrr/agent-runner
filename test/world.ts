import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Agents } from "../src/agents.ts";
import { type Machine, parseRepoConfig, type RepoConfig } from "../src/config.ts";
import { Git } from "../src/git.ts";
import { GitHub } from "../src/github.ts";
import type { Comment, Issue, Tracker } from "../src/linear.ts";
import { Runner } from "../src/runner.ts";
import type { Shared } from "../src/shared.ts";
import { Store } from "../src/store.ts";

const originalPath = process.env.PATH;

class FakeLinear implements Tracker {
	all: Issue[] = [];
	posted = new Map<string, Comment[]>();
	uploads: string[] = [];
	#clock = Date.now();
	#tick = () => new Date((this.#clock += 1000)).toISOString();

	add(key: string, fields: Partial<Issue> = {}) {
		const issue = { id: `id-${key}`, key, title: `Bug ${key}`, description: "Click save. Nothing happens.", url: `https://linear.test/${key}`, priority: 3, createdAt: this.#tick(), status: "Needs Plan", labels: ["Bug"], blockedBy: [], ...fields };
		this.all.push(issue);
		return issue;
	}
	say = (issue: Issue, body: string, author: string | null = "Alex") => this.#post(issue.id, body, author);
	#post(id: string, body: string, author: string | null) {
		const comment = { id: `${Math.random()}`, body, createdAt: this.#tick(), author };
		this.posted.set(id, [...(this.posted.get(id) ?? []), comment]);
		return comment;
	}
	last = (issue: Issue) => this.posted.get(issue.id)?.at(-1)?.body ?? "";

	issues = async (statuses: string[]) => this.all.filter((i) => statuses.includes(i.status)).map((i) => ({ ...i }));
	status = async (id: string) => this.#find(id).status;
	comments = async (id: string) => this.posted.get(id) ?? [];
	/** Whose name the runner's comments carry: a person's with their API key, or nobody's with an app. */
	runnerName: string | null = "Sam";
	comment = async (id: string, body: string) => this.#post(id, body, this.runnerName);
	move = async (id: string, status: string) => void (this.#find(id).status = status);
	upload = async (path: string) => {
		this.uploads.push(path);
		return "https://linear.test/video";
	};
	#find = (id: string) => this.all.find((i) => i.id === id) as Issue;
}

export function world(overrides: Partial<RepoConfig> = {}, machineOverrides: Partial<Machine> = {}, shared?: Shared) {
	const dir = mkdtempSync(join(tmpdir(), "agent-runner-"));
	const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	const bin = join(dir, "bin");
	mkdirSync(bin);
	for (const name of ["claude", "codex", "gh", "psql", "docker"]) {
		// The runner strips the environment, so each stand-in is told where its files are here.
		writeFileSync(join(bin, name), `#!/bin/sh\nFAKE_DIR='${dir}' exec '${process.execPath}' '${join(import.meta.dirname, "fakes", `${name}.mjs`)}' "$@"\n`);
		chmodSync(join(bin, name), 0o755);
	}
	process.env.PATH = `${bin}:${originalPath}`;
	Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t.test", LINEAR_API_KEY: "secret", LINEAR_CLIENT_SECRET: "secret", GH_TOKEN: "secret" });

	const seed = join(dir, "seed");
	mkdirSync(join(seed, "src"), { recursive: true });
	git(seed, "init", "-q", "-b", "main");
	writeFileSync(join(seed, "src/save.txt"), "broken\n");
	git(seed, "add", "-A");
	git(seed, "commit", "-qm", "start");
	git(dir, "clone", "-q", "--bare", seed, "remote.git");
	git(join(dir, "remote.git"), "config", "user.name", "t");

	const put = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data));
	const get = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
	const calls = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
	put("claude.json", []);
	put("codex.json", []);
	put("gh.json", { prs: [], comments: [] });

	const home = join(dir, "home");
	const machine: Machine = { home, gitUrl: join(dir, "remote.git"), linear: { key: "secret" }, linearUrl: "", postgresUrl: "postgresql://agent@localhost:5432/postgres", pollSeconds: 1, stepMinutes: 1, agents: 1, totalAgents: 1, statusDir: home, ...machineOverrides };
	const config = { ...parseRepoConfig(JSON.stringify({ github: "o/r", linearTeam: "T", people: ["sam", "alex"] })), risky: ["src/auth/**"], ping: { business: ["@sam", "@alex"], technical: ["@sam"] }, agentEnv: ["PATH"], ...overrides };
	const linear = new FakeLinear();
	let time = 0;
	const lines: string[] = [];
	const start = () => new Runner({ store: new Store(home), tracker: linear, github: new GitHub("o/r"), git: new Git(home, machine.gitUrl), agents: new Agents(machine, config), machine, config, shared, log: (l) => lines.push(l), now: () => Date.now() + time });
	const w = {
		dir, linear, config, lines, put, get, calls, seed,
		runner: start(),
		store: () => new Store(home),
		restart: () => void (w.runner = start()),
		later: (minutes: number) => void (time += minutes * 60_000),
		git: (...args: string[]) => git(join(dir, "remote.git"), ...args),
		inSeed: (...args: string[]) => git(seed, ...args),
		/** Checks and works until there's nothing left to do. */
		async settle(max = 20) {
			for (let i = 0; i < max; i++) {
				await w.runner.sync();
				if (!(await w.runner.step())) return;
			}
			throw new Error(`Never settled:\n${lines.join("\n")}`);
		},
		write(file: string, text: string) {
			mkdirSync(dirname(join(seed, file)), { recursive: true });
			writeFileSync(join(seed, file), text);
		},
		pr: (number: number, changes: object) => {
			const db = get("gh.json");
			put("gh.json", { ...db, prs: db.prs.map((pr: { number: number }) => (pr.number === number ? { ...pr, ...changes } : pr)) });
		},
		stage: (key: string) => Object.values(new Store(home).state.jobs).find((j) => j.key === key)?.stage,
	};
	return w;
}

/** An app that serves the ticket's copy of src/save.txt, or refuses to start when a file called crash exists. */
export const app = {
	prepare: ['test -n "$DATABASE_URL"'],
	start: `test ! -e crash && exec node -e 'require("http").createServer((q,r)=>r.end(process.env.DATABASE_URL+" "+require("fs").readFileSync("src/save.txt","utf8"))).listen({port})'`,
	url: "http://127.0.0.1:{port}",
	env: { DATABASE_URL: "{database}" },
	notes: "Sign in as test@local.",
};
export const check = (outcome = "works", files?: Record<string, string>, extra = {}) => ({ visit: true, files, commit: files && "fix again", output: { outcome, steps: ["Click save. It saves."], video: "", untested: [], problem: "", ...extra } });
export const triage = (outcome = "fix_now", extra = {}) => ({ output: { outcome, steps: ["Click save. Nothing happens."], video: "", note: "", cause: "src/save.txt:1", plan: "Change one word.", approach: ["Save works again."], risk: "", about: "technical", files: ["src/save.txt"], questions: [], ...extra } });
export const question = (text: string, about = "business") => ({ question: text, options: ["The first.", "The second."], about });
export const plan = (text = "Do it.", outcome = "ready", extra = {}) => ({ output: { outcome, changes: ["Settings get a name."], plan: text, about: "business", files: [], questions: outcome === "ready" ? [] : [question("Which page?")], ...extra } });
export const build = (files: Record<string, string> = { "src/save.txt": "fixed\n" }, extra = {}) => ({ files, commit: "fix it", output: { outcome: "done", summary: "One word was wrong.", changes: ["Save works."], problem: "", questions: [], ...extra } });
export const address = (action: string, files?: Record<string, string>, reply = "because") => ({ files, commit: files && "address it", output: { responses: [{ title: "Missing check", action, reply }] } });
export const finding = (title = "Missing check") => ({ summary: "One problem.", findings: [{ title, file: "src/save.txt", line: 1, explanation: "It breaks when empty." }] });
