import { must } from "./exec.ts";

export type Pr = {
	number: number;
	title: string;
	url: string;
	headRefName: string;
	headRefOid: string;
	baseRefName: string;
	isDraft: boolean;
	isCrossRepository: boolean;
	labels: { name: string }[];
	updatedAt: string;
	createdAt: string;
};
export type Health = { state: "OPEN" | "CLOSED" | "MERGED"; conflicts: boolean; sha: string; failed: { name: string; jobId?: string }[]; running: boolean };
export type PrComment = { body: string; createdAt: string; author: string; where?: string };

const FIELDS = "number,title,url,headRefName,headRefOid,baseRefName,isDraft,isCrossRepository,labels,createdAt,updatedAt";

export class GitHub {
	#repo: string;
	constructor(repo: string) {
		this.#repo = repo;
	}

	#api = async <T>(path: string, args: string[] = [], body?: object): Promise<T> =>
		JSON.parse(await must("gh", ["api", `repos/${this.#repo}/${path}`, ...args, ...(body ? ["--input", "-"] : [])], { input: body && JSON.stringify(body), timeoutMs: 60_000 })) as T;

	async openPrs(): Promise<Pr[]> {
		return JSON.parse(await must("gh", ["pr", "list", "-R", this.#repo, "--state", "open", "--limit", "200", "--json", FIELDS], { timeoutMs: 60_000 }));
	}

	async prForBranch(branch: string): Promise<Pr | undefined> {
		const prs: Pr[] = JSON.parse(await must("gh", ["pr", "list", "-R", this.#repo, "--state", "open", "--head", branch, "--json", FIELDS], { timeoutMs: 60_000 }));
		return prs[0];
	}

	/** Whether a PR is open, conflicts with its base, and passes its checks. */
	async health(number: number): Promise<Health> {
		type Check = { name?: string; context?: string; status?: string; conclusion?: string; state?: string; detailsUrl?: string };
		const pr = JSON.parse(await must("gh", ["pr", "view", String(number), "-R", this.#repo, "--json", "state,mergeable,headRefOid,statusCheckRollup"], { timeoutMs: 60_000 }));
		const checks: Check[] = pr.statusCheckRollup ?? [];
		return {
			state: pr.state,
			conflicts: pr.mergeable === "CONFLICTING",
			sha: pr.headRefOid,
			failed: checks
				.filter((c) => ["FAILURE", "TIMED_OUT", "ERROR"].includes(c.conclusion || c.state || ""))
				.map((c) => ({ name: c.name ?? c.context ?? "check", jobId: c.detailsUrl?.match(/\/job\/(\d+)/)?.[1] })),
			running: checks.some((c) => (c.status && c.status !== "COMPLETED") || c.state === "PENDING"),
		};
	}

	/** The end of a failed GitHub Actions job's log. */
	jobLog = async (jobId: string) => (await must("gh", ["api", `repos/${this.#repo}/actions/jobs/${jobId}/logs`], { timeoutMs: 60_000 })).replaceAll(/^\S+Z /gm, "").slice(-5000);

	async setBase(number: number, base: string) {
		await this.#api(`pulls/${number}`, ["-X", "PATCH"], { base });
	}

	async create(branch: string, base: string, title: string, body: string): Promise<Pr> {
		await must("gh", ["pr", "create", "-R", this.#repo, "--head", branch, "--base", base, "--title", title, "--body-file", "-"], { input: body, timeoutMs: 60_000 });
		const pr = await this.prForBranch(branch);
		if (!pr) throw new Error(`Created a PR for ${branch}, but GitHub doesn't list it yet`);
		return pr;
	}

	/** Everything people wrote on a PR: the conversation, comments on lines, and review summaries. */
	async comments(number: number): Promise<PrComment[]> {
		type Raw = { body: string | null; created_at?: string; submitted_at?: string; user: { login: string } | null; path?: string; line?: number | null };
		const list = async (path: string) => (await this.#api<Raw[][]>(path, ["--paginate", "--slurp"])).flat();
		const pages = await Promise.all([list(`issues/${number}/comments`), list(`pulls/${number}/comments`), list(`pulls/${number}/reviews`)]);
		return pages
			.flat()
			.filter((c) => c.body?.trim() && (c.created_at || c.submitted_at))
			.map((c) => ({
				body: c.body as string,
				createdAt: (c.created_at ?? c.submitted_at) as string,
				author: c.user?.login ?? "",
				where: c.path ? `${c.path}${c.line ? `:${c.line}` : ""}` : undefined,
			}))
			.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	}

	async comment(number: number, body: string): Promise<number> {
		return (await this.#api<{ id: number }>(`issues/${number}/comments`, ["-X", "POST"], { body })).id;
	}

	async editComment(id: number, body: string) {
		await this.#api(`issues/comments/${id}`, ["-X", "PATCH"], { body });
	}
}
