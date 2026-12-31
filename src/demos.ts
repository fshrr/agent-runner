import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentEnv, type RepoConfig } from "./config.ts";
import { exec, tail } from "./exec.ts";
import type { Git } from "./git.ts";
import type { GitHub, Pr } from "./github.ts";
import { MARK } from "./runner.ts";

type Demo = { sha: string; since: number; triedSha?: string; comment?: number };
type Options = { home: string; urlTemplate: string; max: number; quietMinutes: number };
type Deps = { git: Git; github: GitHub; config: RepoConfig; options: Options; log?: (line: string) => void; now?: () => number };

/** PRs that get a demo: the top of each stack, which includes everything below it, plus any PR labelled "demo". */
export function wanted(prs: Pr[]): Pr[] {
	const open = prs.filter((pr) => !pr.isCrossRepository && !pr.isDraft);
	const bases = new Set(open.map((pr) => pr.baseRefName));
	return open.filter((pr) => !bases.has(pr.headRefName) || pr.labels.some((label) => label.name === "demo"));
}

/** A PR and the ones it's built on, from the top down. */
export function stack(pr: Pr, prs: Pr[]): Pr[] {
	const below = prs.find((other) => other.headRefName === pr.baseRefName && other !== pr);
	return below ? [pr, ...stack(below, prs.filter((other) => other !== pr))] : [pr];
}

/** Starts, updates and removes demos so that they match the open PRs. */
export class Demos {
	#d: Deps;
	#demos: Record<string, Demo>;
	#path: string;

	constructor(deps: Deps) {
		this.#d = deps;
		mkdirSync(deps.options.home, { recursive: true });
		this.#path = join(deps.options.home, "demos.json");
		this.#demos = existsSync(this.#path) ? JSON.parse(readFileSync(this.#path, "utf8")) : {};
	}

	#log = (line: string) => (this.#d.log ?? console.log)(`${new Date().toISOString()} ${line}`);
	#now = () => this.#d.now?.() ?? Date.now();
	#save() {
		writeFileSync(`${this.#path}.tmp`, JSON.stringify(this.#demos, null, "\t"));
		renameSync(`${this.#path}.tmp`, this.#path);
	}

	/** One round: removes demos nobody needs, then starts or updates one. Returns true if there may be more to do. */
	async step(): Promise<boolean> {
		const { git, github, options } = this.#d;
		await git.fetch();
		const prs = await github.openPrs();
		const keep = wanted(prs).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, options.max);

		for (const [number, demo] of Object.entries(this.#demos)) {
			if (keep.some((pr) => String(pr.number) === number)) continue;
			await this.#compose(number, ["down", "--volumes", "--rmi", "local"]);
			await git.remove(`demo-${number}`);
			if (demo.comment && prs.some((pr) => String(pr.number) === number)) {
				await github.editComment(demo.comment, `${MARK}\n\nThis demo was removed, because a newer PR is stacked on this one or too many demos were running. Add the \`demo\` label to get one here.`);
			}
			delete this.#demos[number];
			this.#log(`demo ${number}: removed`);
			this.#save();
		}

		for (const pr of keep) {
			const demo = (this.#demos[pr.number] ??= { sha: pr.headRefOid, since: this.#now() });
			if (demo.sha !== pr.headRefOid) Object.assign(demo, { sha: pr.headRefOid, since: this.#now() });
		}
		this.#save();
		const due = keep.find((pr) => {
			const demo = this.#demos[pr.number] as Demo;
			return demo.triedSha !== demo.sha && this.#now() - demo.since >= options.quietMinutes * 60_000;
		});
		if (!due) return false;
		await this.#start(due, prs);
		return true;
	}

	async #start(pr: Pr, prs: Pr[]) {
		const { git, github, config } = this.#d;
		const demo = this.#demos[pr.number] as Demo;
		const { sha } = demo;
		this.#log(`demo ${pr.number}: starting ${sha.slice(0, 7)}`);
		await git.createForPr(`demo-${pr.number}`, pr.number, sha);
		await git.createAt("demo-files", `origin/${config.baseBranch}`);
		const result = await this.#compose(String(pr.number), ["up", "--detach", "--build", "--wait", "--remove-orphans"]);
		const below = stack(pr, prs).slice(1);
		const body =
			result.code === 0
				? [`**Demo of \`${sha.slice(0, 7)}\`:** ${this.#url(pr.number)}`, config.demo?.notes, below.length ? `It includes the whole stack: ${below.map((p) => `#${p.number}`).join(", ")}.` : ""]
				: [`**The demo of \`${sha.slice(0, 7)}\` didn't start.** I'll try again after the next push.`, `\`\`\`\n${tail(`${result.stdout}\n${result.stderr}`.trim(), 2500)}\n\`\`\``];
		const text = [MARK, ...body].filter(Boolean).join("\n\n");
		if (demo.comment) await github.editComment(demo.comment, text);
		else demo.comment = await github.comment(pr.number, text);
		demo.triedSha = sha;
		this.#save();
		this.#log(`demo ${pr.number}: ${result.code === 0 ? "ready" : "failed"}`);
	}

	#name = (number: string | number) => `${this.#d.config.demo?.name}-pr-${number}`;
	#url = (number: string | number) => this.#d.options.urlTemplate.replaceAll("{name}", this.#name(number));

	/**
	 * The compose file and Dockerfile always come from the main branch. A PR only supplies the code that goes inside,
	 * so it can't ask for access to the rest of the machine.
	 */
	#compose(number: string, args: string[]) {
		const { git, config, options } = this.#d;
		if (!config.demo) throw new Error('agent-runner.json has no "demo" settings');
		const files = git.path("demo-files");
		const env = agentEnv(options.home, ["DOCKER_HOST", "XDG_RUNTIME_DIR"], {
			DEMO_NAME: this.#name(number),
			DEMO_URL: this.#url(number),
			DEMO_SOURCE: git.path(`demo-${number}`),
			DEMO_FILES: files,
		});
		return exec("docker", ["compose", "--project-name", this.#name(number), "--file", join(files, config.demo.compose), ...args], { env, timeoutMs: 20 * 60_000 });
	}
}
