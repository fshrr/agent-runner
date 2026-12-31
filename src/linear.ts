import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";

export type Issue = {
	id: string;
	key: string;
	title: string;
	description: string;
	url: string;
	priority: number;
	createdAt: string;
	status: string;
	labels: string[];
	/** Tickets that have to be finished before this one. Finished ones are left out. */
	blockedBy: string[];
};
export type Comment = { id: string; body: string; createdAt: string; author: string | null };

export interface Tracker {
	issues(statuses: string[], labels: string[]): Promise<Issue[]>;
	status(id: string): Promise<string>;
	comments(id: string): Promise<Comment[]>;
	/** Returns the comment's ID, and the time Linear recorded for it. */
	comment(id: string, body: string): Promise<Pick<Comment, "id" | "createdAt">>;
	move(id: string, status: string): Promise<void>;
	upload(path: string): Promise<string>;
}

export const QUERIES = {
	issues: `query Issues($filter: IssueFilter!, $after: String) {
		issues(filter: $filter, first: 50, after: $after) {
			nodes {
				id identifier title description url priority createdAt
				state { name }
				labels(first: 10) { nodes { name } }
				inverseRelations(first: 10) { nodes { type issue { id state { type } } } }
			}
			pageInfo { hasNextPage endCursor }
		}
	}`,
	status: `query Status($id: String!) { issue(id: $id) { state { name } } }`,
	comments: `query Comments($id: String!, $after: String) {
		issue(id: $id) {
			comments(first: 100, after: $after) {
				nodes { id body createdAt user { name } }
				pageInfo { hasNextPage endCursor }
			}
		}
	}`,
	comment: `mutation Comment($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { id createdAt } } }`,
	move: `mutation Move($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`,
	team: `query Team($filter: TeamFilter!) { teams(filter: $filter) { nodes { id states { nodes { id name } } } } }`,
	addStatus: `mutation AddStatus($input: WorkflowStateCreateInput!) { workflowStateCreate(input: $input) { success } }`,
	upload: `mutation Upload($contentType: String!, $filename: String!, $size: Int!) {
		fileUpload(contentType: $contentType, filename: $filename, size: $size) {
			uploadFile { uploadUrl assetUrl headers { key value } }
		}
	}`,
};

/** A person's API key, or a Linear app that acts as itself. */
export type LinearAuth = { key: string } | { clientId: string; clientSecret: string };

/** What the runner needs day to day. Adding statuses needs more, so only setup-linear asks for that. */
const SCOPES = "read,issues:create,comments:create";
export const SETUP_SCOPES = "read,write";

const TYPES: Record<string, string> = { ".webm": "video/webm", ".mp4": "video/mp4", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif" };

type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };

export class Linear implements Tracker {
	#url: string;
	#auth: LinearAuth;
	#scopes: string;
	#token?: Promise<{ value: string; renewAt: number }>;
	#team: string;
	#teamInfo?: Promise<{ id: string; states: Map<string, string> }>;

	constructor(url: string, auth: LinearAuth, team: string, scopes = SCOPES) {
		this.#url = url;
		this.#auth = auth;
		this.#scopes = scopes;
		this.#team = team;
	}

	/** App tokens last 30 days. They are renewed when 90% of that has passed. */
	async #authorization() {
		const auth = this.#auth;
		if ("key" in auth) return auth.key;
		if (this.#token && (await this.#token).renewAt <= Date.now()) this.#token = undefined;
		this.#token ??= this.#signIn(auth.clientId, auth.clientSecret).catch((error) => {
			this.#token = undefined;
			throw error;
		});
		return `Bearer ${(await this.#token).value}`;
	}

	async #signIn(clientId: string, clientSecret: string) {
		const response = await fetch(new URL("/oauth/token", this.#url), {
			method: "POST",
			headers: { authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}` },
			body: new URLSearchParams({ grant_type: "client_credentials", scope: this.#scopes }),
			signal: AbortSignal.timeout(30_000),
		});
		const text = await response.text();
		if (!response.ok) throw new Error(`Linear refused the app's sign-in (${response.status}): ${text.slice(0, 300)}`);
		const { access_token, expires_in } = JSON.parse(text) as { access_token: string; expires_in: number };
		return { value: access_token, renewAt: Date.now() + expires_in * 900 };
	}

	async #query<T>(query: string, variables: object): Promise<T> {
		const send = async () =>
			fetch(this.#url, {
				method: "POST",
				headers: { "content-type": "application/json", authorization: await this.#authorization() },
				body: JSON.stringify({ query, variables }),
				signal: AbortSignal.timeout(30_000),
			});
		let response = await send();
		// Linear can end an app's token early, so get a new one and try once more.
		if (response.status === 401 && this.#token) {
			this.#token = undefined;
			response = await send();
		}
		const text = await response.text();
		if (!response.ok) throw new Error(`Linear answered ${response.status}: ${text.slice(0, 300)}`);
		const body = JSON.parse(text) as { data?: T; errors?: { message: string }[] };
		if (body.errors?.length || !body.data) throw new Error(`Linear: ${body.errors?.map((e) => e.message).join("; ") ?? "empty answer"}`);
		return body.data;
	}

	async #pages<T>(load: (after: string | null) => Promise<Page<T>>): Promise<T[]> {
		const all: T[] = [];
		let after: string | null = null;
		do {
			const page: Page<T> = await load(after);
			all.push(...page.nodes);
			after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
		} while (after);
		return all;
	}

	async issues(statuses: string[], labels: string[]): Promise<Issue[]> {
		type Node = Omit<Issue, "key" | "status" | "description" | "labels" | "blockedBy"> & {
			identifier: string;
			description: string | null;
			state: { name: string };
			labels: { nodes: { name: string }[] };
			inverseRelations: { nodes: { type: string; issue: { id: string; state: { type: string } } }[] };
		};
		const filter = { team: { key: { eq: this.#team } }, state: { name: { in: statuses } }, labels: { some: { name: { in: labels } } } };
		const nodes = await this.#pages<Node>(async (after) => (await this.#query<{ issues: Page<Node> }>(QUERIES.issues, { filter, after })).issues);
		return nodes.map(({ identifier, state, description, labels, inverseRelations, ...rest }) => ({
			...rest,
			key: identifier,
			status: state.name,
			description: description ?? "",
			labels: labels.nodes.map((label) => label.name),
			blockedBy: inverseRelations.nodes.filter((r) => r.type === "blocks" && !["completed", "canceled"].includes(r.issue.state.type)).map((r) => r.issue.id),
		}));
	}

	async status(id: string) {
		return (await this.#query<{ issue: { state: { name: string } } }>(QUERIES.status, { id })).issue.state.name;
	}

	async comments(id: string): Promise<Comment[]> {
		type Node = { id: string; body: string; createdAt: string; user: { name: string } | null };
		const nodes = await this.#pages<Node>(
			async (after) => (await this.#query<{ issue: { comments: Page<Node> } }>(QUERIES.comments, { id, after })).issue.comments,
		);
		return nodes
			.map(({ user, ...rest }) => ({ ...rest, author: user?.name ?? null }))
			.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	}

	async comment(issueId: string, body: string) {
		const data = await this.#query<{ commentCreate: { comment: Pick<Comment, "id" | "createdAt"> } }>(QUERIES.comment, { input: { issueId, body } });
		return data.commentCreate.comment;
	}

	async move(id: string, status: string) {
		const stateId = (await this.#info()).states.get(status);
		if (!stateId) throw new Error(`Linear has no status called "${status}". Run: agent-runner setup-linear`);
		await this.#query(QUERIES.move, { id, input: { stateId } });
	}

	async upload(path: string) {
		const file = await readFile(path);
		const contentType = TYPES[extname(path).toLowerCase()];
		if (!contentType) throw new Error(`Can't upload ${basename(path)}: unsupported file type`);
		const { fileUpload } = await this.#query<{
			fileUpload: { uploadFile: { uploadUrl: string; assetUrl: string; headers: { key: string; value: string }[] } };
		}>(QUERIES.upload, { contentType, filename: basename(path), size: file.length });
		const { uploadUrl, assetUrl, headers } = fileUpload.uploadFile;
		const response = await fetch(uploadUrl, {
			method: "PUT",
			headers: { "content-type": contentType, "cache-control": "public, max-age=31536000", ...Object.fromEntries(headers.map((h) => [h.key, h.value])) },
			body: file,
			signal: AbortSignal.timeout(120_000),
		});
		if (!response.ok) throw new Error(`Uploading ${basename(path)} failed: ${response.status}`);
		return assetUrl;
	}

	#info() {
		this.#teamInfo ??= this.#query<{ teams: { nodes: { id: string; states: { nodes: { id: string; name: string }[] } }[] } }>(QUERIES.team, {
			filter: { key: { eq: this.#team } },
		})
			.then(({ teams }) => {
				const team = teams.nodes[0];
				if (!team) throw new Error(`Linear has no team with the key ${this.#team}`);
				return { id: team.id, states: new Map(team.states.nodes.map((s) => [s.name, s.id])) };
			})
			.catch((error) => {
				this.#teamInfo = undefined;
				throw error;
			});
		return this.#teamInfo;
	}

	/** Who Linear thinks this is. */
	async whoami() {
		return (await this.#query<{ viewer: { name: string } }>("query Viewer { viewer { name } }", {})).viewer.name;
	}

	async missingStatuses(names: string[]) {
		const { states } = await this.#info();
		return names.filter((name) => !states.has(name));
	}

	async addStatus(name: string) {
		const { id: teamId } = await this.#info();
		await this.#query(QUERIES.addStatus, { input: { teamId, name, type: "unstarted", color: "#5E6AD2" } });
		this.#teamInfo = undefined;
	}
}
