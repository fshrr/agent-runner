import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { exec, must } from "./exec.ts";

/** The runner's own clone, plus one separate copy of the code (a git worktree) per ticket. */
export class Git {
	#clone: string;
	#home: string;
	#url: string;
	constructor(home: string, url: string) {
		this.#home = home;
		this.#clone = join(home, "repo");
		this.#url = url;
	}

	// Hooks are off: the code in a copy is written by an agent, and hooks would run with the runner's access.
	#git = (cwd: string, ...args: string[]) => must("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd, timeoutMs: 300_000 });

	// Several agents share one clone, and git can't change it from two places at once.
	#queue: Promise<unknown> = Promise.resolve();
	#alone<T>(work: () => Promise<T>): Promise<T> {
		const result = this.#queue.then(work, work);
		this.#queue = result.catch(() => {});
		return result;
	}

	fetch = () => this.#alone(() => this.#fetch());
	async #fetch() {
		if (!existsSync(this.#clone)) {
			await mkdir(dirname(this.#clone), { recursive: true });
			await must("git", ["clone", "--no-checkout", this.#url, this.#clone], { timeoutMs: 900_000 });
		}
		// The browser tool leaves its working files in the repo. Keep them out of every commit.
		await writeFile(join(this.#clone, ".git", "info", "exclude"), ".playwright-cli/\n");
		await this.#git(this.#clone, "fetch", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*");
	}

	show = (ref: string, path: string) => this.#git(this.#clone, "show", `${ref}:${path}`);

	path = (name: string) => join(this.#home, "worktrees", name);

	/** Returns true when the copy is new and still needs its setup commands. */
	create = (name: string, branch: string, base: string) => this.#alone(() => this.#create(name, branch, base));
	async #create(name: string, branch: string, base: string): Promise<boolean> {
		const path = this.path(name);
		if (existsSync(path)) return false;
		await this.#git(this.#clone, "worktree", "prune");
		const known = (await exec("git", ["rev-parse", "--verify", "-q", `refs/heads/${branch}`], { cwd: this.#clone })).code === 0;
		await this.#git(this.#clone, "worktree", "add", ...(known ? [path, branch] : ["--no-track", "-b", branch, path, `origin/${base}`]));
		return true;
	}

	/** A throwaway copy of a PR that someone else opened. */
	createForPr = (name: string, number: number, sha: string) => this.#alone(() => this.#createForPr(name, number, sha));
	async #createForPr(name: string, number: number, sha: string) {
		await this.#remove(name);
		await this.#git(this.#clone, "fetch", "origin", `+refs/pull/${number}/head:refs/pull/${number}`);
		await this.#git(this.#clone, "worktree", "add", "--detach", this.path(name), sha);
	}

	/** A throwaway copy of one version of the code, replacing any earlier one. */
	createAt = (name: string, ref: string) =>
		this.#alone(async () => {
			await this.#remove(name);
			await this.#git(this.#clone, "worktree", "add", "--detach", this.path(name), ref);
		});

	remove = (name: string, branch?: string) => this.#alone(() => this.#remove(name, branch));
	async #remove(name: string, branch?: string) {
		await exec("git", ["worktree", "remove", "--force", this.path(name)], { cwd: this.#clone });
		await rm(this.path(name), { recursive: true, force: true });
		await exec("git", ["worktree", "prune"], { cwd: this.#clone });
		if (branch) await exec("git", ["branch", "-D", branch], { cwd: this.#clone });
	}

	sha = (ref: string) => this.#git(this.#clone, "rev-parse", ref);

	/** Moves a branch with no work on it yet to the newest version of its base. Returns true if that changed anything. */
	async catchUp(cwd: string, base: string): Promise<boolean> {
		const target = await this.#git(cwd, "rev-parse", `origin/${base}`);
		const before = await this.head(cwd);
		if (before === target || (await exec("git", ["merge-base", "--is-ancestor", "HEAD", target], { cwd })).code !== 0) return false;
		await this.#git(cwd, "reset", "--hard", target);
		return true;
	}

	/** Merges the base into a branch. Returns the files that conflict, which are left for Claude to sort out. */
	async mergeBase(cwd: string, base: string): Promise<string[]> {
		await exec("git", ["merge", "--abort"], { cwd });
		const result = await exec("git", ["-c", "core.hooksPath=/dev/null", "merge", "--no-edit", `origin/${base}`], { cwd, timeoutMs: 300_000 });
		if (result.code === 0) return [];
		const files = await this.#git(cwd, "-c", "core.quotepath=off", "diff", "--name-only", "--diff-filter=U");
		if (!files) throw new Error(`git merge failed: ${result.stderr || result.stdout}`);
		return files.split("\n");
	}

	/** Which of these files still have conflict markers in them. */
	async unsolved(cwd: string, files: string[]) {
		const marked = await Promise.all(files.map(async (file) => /^(<{7}|>{7}) /m.test(await readFile(join(cwd, file), "utf8").catch(() => ""))));
		return files.filter((_, i) => marked[i]);
	}

	head = (cwd: string) => this.#git(cwd, "rev-parse", "HEAD");

	/** Commits anything left uncommitted, so the review covers exactly what gets pushed. */
	async commitAll(cwd: string, message: string) {
		if (!(await this.#git(cwd, "status", "--porcelain"))) return;
		await this.#git(cwd, "add", "-A");
		await this.#git(cwd, "commit", "-m", message);
	}

	async changedFiles(cwd: string, base: string) {
		const out = await this.#git(cwd, "-c", "core.quotepath=off", "diff", "--no-renames", "--name-only", `origin/${base}...HEAD`);
		return out ? out.split("\n") : [];
	}

	/** Brings in commits someone else pushed to the branch. Returns true if there were any. */
	async mergeRemote(cwd: string, branch: string): Promise<boolean> {
		const remote = `origin/${branch}`;
		if ((await exec("git", ["rev-parse", "--verify", "-q", remote], { cwd })).code !== 0) return false;
		if ((await exec("git", ["merge-base", "--is-ancestor", remote, "HEAD"], { cwd })).code === 0) return false;
		try {
			await this.#git(cwd, "merge", "--no-edit", remote);
		} catch (error) {
			await exec("git", ["merge", "--abort"], { cwd });
			throw error;
		}
		return true;
	}

	push = (cwd: string, branch: string) => this.#git(cwd, "push", "origin", `HEAD:refs/heads/${branch}`);
}
