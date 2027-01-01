import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Check, Question, Response } from "./schemas.ts";

export type Stage =
	| "triage" // Claude reproduces the bug and proposes a fix
	| "plan" // Claude plans a feature
	| "review_plan" // Codex reviews the plan, then Claude improves it
	| "waiting" // a person needs to answer or approve
	| "build" // Claude writes the fix
	| "check" // Claude tries the fix in the running app
	| "review" // tests, then Codex, then Claude fixes what they found
	| "publish" // push and open or update the PR
	| "in_review" // the PR is waiting for a person
	| "address" // Claude handles comments on the PR
	| "done"
	| "stopped";

export type Job = {
	id: string;
	key: string;
	title: string;
	description: string;
	url: string;
	priority: number;
	createdAt: string;
	stage: Stage;
	/** Where to carry on after a person replies. */
	resumeAt: Stage;
	kind: "bug" | "feature";
	branch: string;
	/** The branch this one starts from and merges into: the main branch, or the PR below it in a stack. */
	base: string;
	/** Unfinished tickets that come first. */
	blockedBy: string[];
	started: boolean;
	approved: boolean;
	/** Files needing approval that the last question named, and the ones a person has approved. Approving a ticket covers no others. */
	asked: string[];
	cleared: string[];
	session?: string;
	/** Newest ticket comment Claude has been given. */
	seenComment: string;
	/** IDs of the comments the runner wrote on the ticket. Anyone can copy its first line, so only these count as its own words. */
	ownComments: string[];
	/** Newest PR comment Claude has been given. */
	seenPrComment: string;
	plan: string;
	/** Whether the plan is a business or a technical decision. */
	about?: Question["about"];
	/** Files the plan expects to change. */
	files?: string[];
	summary: string;
	/** What a plan still needs a person to decide. */
	questions?: Question[];
	/** What the plan, and later the PR, changes. */
	changes: string[];
	/** Whether the video of the bug is already on the ticket. */
	shown: boolean;
	fixRounds: number;
	/** What went wrong on the open PR and needs repairing. */
	trouble: { conflicts: boolean; checks: { name: string; jobId?: string }[] };
	/** The last trouble already dealt with, so the same failure isn't worked on twice. */
	lastTrouble: string;
	repairs: number;
	responses: Response[];
	unresolved: string[];
	reviewedSha?: string;
	/** What Claude saw in the running app, and the code it was looking at. */
	check?: Omit<Check, "video"> & { sha: string; video?: string };
	checkRounds: number;
	pr?: { number: number; url: string; summaryComment?: number };
	attempts: number;
	retryAt: number;
};

/** A PR that someone opened by hand. Codex reviews it, and nothing else touches it. */
export type HandPr = { sha: string; since: number; reviewedSha?: string; comment?: number; attempts: number; retryAt: number };

export type State = { startedAt: string; jobs: Record<string, Job>; handPrs: Record<string, HandPr>; blocked: { claude: number; codex: number } };

export class Store {
	#dir: string;
	state: State;

	constructor(home: string) {
		this.#dir = home;
		mkdirSync(join(home, "control"), { recursive: true, mode: 0o700 });
		const path = join(home, "state.json");
		this.state = existsSync(path)
			? JSON.parse(readFileSync(path, "utf8"))
			: { startedAt: new Date().toISOString(), jobs: {}, handPrs: {}, blocked: { claude: 0, codex: 0 } };
	}

	save() {
		const path = join(this.#dir, "state.json");
		writeFileSync(`${path}.tmp`, JSON.stringify(this.state, null, "\t"), { mode: 0o600 });
		renameSync(`${path}.tmp`, path);
	}

	/** Makes sure only one runner uses this folder. */
	lock(): () => void {
		const path = join(this.#dir, "runner.pid");
		if (existsSync(path)) {
			const pid = Number(readFileSync(path, "utf8"));
			if (pid && pid !== process.pid && alive(pid)) throw new Error(`Another runner is already using ${this.#dir} (process ${pid})`);
			rmSync(path);
		}
		const fd = openSync(path, "wx");
		writeFileSync(fd, String(process.pid));
		closeSync(fd);
		return () => rmSync(path, { force: true });
	}

	// The pause, resume and stop commands are small files, so they work from any terminal.
	#control = (name: string) => join(this.#dir, "control", name);
	paused = () => existsSync(this.#control("pause"));
	pause = () => writeFileSync(this.#control("pause"), "");
	resume = () => rmSync(this.#control("pause"), { force: true });
	requestStop = (key: string) => writeFileSync(this.#control(`stop-${key}`), "");
	stopRequests = () => readdirSync(this.#control("")).filter((f) => f.startsWith("stop-")).map((f) => f.slice(5));
	clearStop = (key: string) => rmSync(this.#control(`stop-${key}`), { force: true });
}

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
};
