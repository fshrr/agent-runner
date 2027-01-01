import { homedir } from "node:os";
import { join, matchesGlob } from "node:path";
import type { LinearAuth } from "./linear.ts";

/**
 * How to run a ticket's own copy of the app. In every setting, {port} becomes a free port and {database} the address
 * of an empty Postgres database made for the ticket.
 */
export type AppConfig = {
	/** Shell commands that fill the database, run each time before the app starts. */
	prepare: string[];
	start: string;
	url: string;
	env: Record<string, string>;
	/** What Claude should know, such as which account to sign in with. */
	notes: string;
};

/** Per-project settings. Lives in the project's repo as agent-runner.json and is read from its base branch. */
export type RepoConfig = {
	github: string;
	baseBranch: string;
	linearTeam: string;
	bugLabel: string;
	featureLabel: string;
	statuses: { queue: string; input: string; ready: string; working: string; review: string; done: string };
	/** GitHub logins whose PR comments can start work. */
	people: string[];
	/** Linear profile links of who to mention when a decision is needed. Technical ones are about code, security or infrastructure. */
	ping: { business: string[]; technical: string[] };
	/** Shell commands run once in each new copy of the code. */
	setup: string[];
	/** Shell commands that must pass before Codex reviews. */
	checks: string[];
	/** Non-secret variables for setup and checks. */
	checkEnv: Record<string, string>;
	/** Leave out if the project has nothing to open in a browser. */
	app?: AppConfig;
	/** Leave out if PRs don't get demos. See src/demos.ts. */
	demo?: { name: string; compose: string; notes?: string };
	/** Files that always need a person's approval. */
	risky: string[];
	/** Names of variables passed from the runner's environment to Claude, such as staging test accounts. */
	agentEnv: string[];
	/**
	 * Commands Claude may run, as Claude Code permission rules. Anything else is refused. It can already read and
	 * edit files in the ticket's copy of the code. Adding a bare "Read" or "Edit" would open up the whole machine.
	 */
	allowedTools: string[];
	maxFixRounds: number;
	/** Most times to repair failed checks or conflicts on one PR before asking a person. */
	maxRepairs: number;
	maxWaitingPrs: number;
	reviewHandOpenedPrs: boolean;
	/** Wait this long after the last push before reviewing a PR someone opened by hand. */
	quietMinutes: number;
};

const DEFAULTS: Omit<RepoConfig, "github" | "linearTeam" | "people"> = {
	baseBranch: "main",
	bugLabel: "Bug",
	featureLabel: "Feature",
	statuses: {
		queue: "Needs Plan",
		input: "Needs Input",
		ready: "Agent Ready",
		working: "In Progress",
		review: "In Review",
		done: "Done",
	},
	ping: { business: [], technical: [] },
	setup: [],
	checks: [],
	checkEnv: {},
	risky: [],
	agentEnv: [],
	allowedTools: ["Bash(git status *)", "Bash(git diff *)", "Bash(git log *)", "Bash(git add *)", "Bash(git commit *)"],
	maxFixRounds: 2,
	maxRepairs: 3,
	maxWaitingPrs: 5,
	reviewHandOpenedPrs: true,
	quietMinutes: 5,
};

export function parseRepoConfig(text: string): RepoConfig {
	const raw = JSON.parse(text) as Partial<Omit<RepoConfig, "app"> & { app: Partial<AppConfig> }>;
	for (const key of ["github", "linearTeam"] as const) {
		if (typeof raw[key] !== "string" || !raw[key]) throw new Error(`agent-runner.json: "${key}" is required`);
	}
	if (!Array.isArray(raw.people) || raw.people.length === 0) throw new Error('agent-runner.json: "people" must list at least one GitHub login');
	const unknown = Object.keys(raw).filter((k) => !(k in DEFAULTS) && !["github", "linearTeam", "people", "app", "demo", "$schema"].includes(k));
	if (unknown.length) throw new Error(`agent-runner.json: unknown setting ${unknown.join(", ")}`);
	if (raw.app && (!raw.app.start || !raw.app.url)) throw new Error('agent-runner.json: "app" needs "start" and "url"');
	const app = raw.app && { prepare: [], env: {}, notes: "", ...raw.app };
	return { ...DEFAULTS, ...raw, app, statuses: { ...DEFAULTS.statuses, ...raw.statuses }, ping: { ...DEFAULTS.ping, ...raw.ping } } as RepoConfig;
}

export const riskyFiles = (files: string[], globs: string[]) => files.filter((f) => globs.some((g) => matchesGlob(f, g)));

/** Settings for the machine the runner is on. Secrets stay here and never reach the agents. */
export type Machine = {
	home: string;
	gitUrl: string;
	/** Missing on the demo machine, which has no business with Linear. */
	linear?: LinearAuth;
	linearUrl: string;
	configPath?: string;
	/** A Postgres on this machine where the runner may create and drop databases. Never a shared one. */
	postgresUrl?: string;
	alertUrl?: string;
	claudeModel?: string;
	codexModel?: string;
	/** How many agents this runner may run at once. */
	agents: number;
	/** A folder shared by every project's runner, so together they stay within `totalAgents` and the usage limits. */
	sharedDir?: string;
	totalAgents: number;
	/** Where to write status.json for the status page. */
	statusDir: string;
	pollSeconds: number;
	stepMinutes: number;
};

/** `linear` is false for the demo starter, which has no business with Linear and doesn't get a key. */
export function machineFromEnv({ linear = true } = {}, env = process.env): Machine {
	const need = (name: string) => {
		const value = env[name];
		if (!value) throw new Error(`${name} is not set. See runner.env.example`);
		return value;
	};
	const linearAuth = (): LinearAuth => {
		if (env.LINEAR_CLIENT_ID || env.LINEAR_CLIENT_SECRET) return { clientId: need("LINEAR_CLIENT_ID"), clientSecret: need("LINEAR_CLIENT_SECRET") };
		if (env.LINEAR_API_KEY) return { key: env.LINEAR_API_KEY };
		throw new Error("Set LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET, or LINEAR_API_KEY. See runner.env.example");
	};
	const home = env.AGENT_RUNNER_HOME ?? join(homedir(), ".agent-runner");
	const agents = Number(env.AGENT_RUNNER_AGENTS ?? 1);
	return {
		home,
		agents,
		sharedDir: env.AGENT_RUNNER_SHARED,
		totalAgents: Number(env.AGENT_RUNNER_TOTAL_AGENTS ?? agents),
		statusDir: env.AGENT_RUNNER_STATUS ?? home,
		gitUrl: need("AGENT_RUNNER_GIT_URL"),
		linear: linear ? linearAuth() : undefined,
		linearUrl: env.LINEAR_API_URL ?? "https://api.linear.app/graphql",
		configPath: env.AGENT_RUNNER_CONFIG,
		postgresUrl: env.AGENT_RUNNER_POSTGRES_URL,
		alertUrl: env.ALERT_URL,
		claudeModel: env.CLAUDE_MODEL,
		codexModel: env.CODEX_MODEL,
		pollSeconds: Number(env.POLL_SECONDS ?? 60),
		stepMinutes: Number(env.STEP_MINUTES ?? 90),
	};
}

const SAFE_ENV = ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "PLAYWRIGHT_BROWSERS_PATH", "PLAYWRIGHT_MCP_BROWSER", "PLAYWRIGHT_MCP_SANDBOX", "COREPACK_ENABLE_DOWNLOAD_PROMPT", "DISABLE_AUTOUPDATER"];

/**
 * The environment for agents and checks: only named variables get through, and git and gh are cut off
 * from the runner's own sign-ins. This stops accidents. It is not a sandbox: see docs/security.md.
 */
export function agentEnv(home: string, names: string[] = [], extra: Record<string, string> = {}): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const name of [...SAFE_ENV, ...names]) if (process.env[name] !== undefined) env[name] = process.env[name];
	return {
		...env,
		GH_CONFIG_DIR: join(home, "no-gh"),
		GIT_TERMINAL_PROMPT: "0",
		GIT_SSH_COMMAND: "false",
		...extra,
	};
}
