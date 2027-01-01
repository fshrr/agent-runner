#!/usr/bin/env node
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { checkPostgres, usesDatabase } from "./app.ts";
import { Agents } from "./agents.ts";
import { machineFromEnv, parseRepoConfig } from "./config.ts";
import { Demos } from "./demos.ts";
import { exec } from "./exec.ts";
import { Git } from "./git.ts";
import { GitHub } from "./github.ts";
import { Linear, SETUP_SCOPES } from "./linear.ts";
import { Runner } from "./runner.ts";
import { modified, Shared } from "./shared.ts";
import { statusPage, webhooks } from "./server.ts";
import { Store } from "./store.ts";

const HELP = `agent-runner <command>

  run             Check Linear and GitHub, and work through the queue until stopped
  once            Check once, do one step, and exit
  status          Show every ticket and where it is
  pause | resume  Stop or start picking up new steps
  stop <ticket>   Stop one ticket now and put it in your inbox
  doctor          Check that everything the runner needs is in place
  setup-linear    Add any missing statuses to the Linear team

  demos           Keep one demo running per PR stack (for the demo machine)
  webhooks        Receive webhooks and tell the runners to check now
  status-page     Show every project's agents on one page`;

async function load({ linear = true, scopes }: { linear?: boolean; scopes?: string } = {}) {
	const machine = machineFromEnv({ linear });
	const git = new Git(machine.home, machine.gitUrl);
	await git.fetch();
	// Read from the default branch, so a ticket's own changes can't loosen the rules it runs under.
	const text = machine.configPath ? await readFile(machine.configPath, "utf8") : await git.show("origin/HEAD", "agent-runner.json");
	const config = parseRepoConfig(text);
	const tracker = new Linear(machine.linearUrl, machine.linear ?? { key: "" }, config.linearTeam, scopes);
	return { machine, git, config, tracker, github: new GitHub(config.github), agents: new Agents(machine, config) };
}

async function run(once: boolean) {
	const deps = await load();
	const store = new Store(deps.machine.home);
	const unlock = store.lock();
	const { machine } = deps;
	const shared = machine.sharedDir ? new Shared(machine.sharedDir, deps.config.github, machine.totalAgents) : undefined;
	const runner = new Runner({ ...deps, store, shared });
	const wake = machine.sharedDir ? join(machine.sharedDir, "wake") : "";
	mkdirSync(machine.statusDir, { recursive: true });
	const report = () => {
		const path = join(machine.statusDir, "status.json");
		writeFileSync(`${path}.tmp`, JSON.stringify(runner.status()));
		renameSync(`${path}.tmp`, path);
	};
	/** Waits for the next check: when it's due, when a step finishes, or when a webhook says something changed. */
	const rest = async () => {
		const before = modified(wake);
		const until = Date.now() + machine.pollSeconds * 1000;
		let finished = false;
		if (runner.busy) runner.anyDone().then(() => (finished = true));
		while (!stopping.signal.aborted && !finished && Date.now() < until && modified(wake) === before) await sleep(500);
	};
	const stopping = new AbortController();
	const stop = () => {
		stopping.abort();
		runner.interrupt();
	};
	process.on("SIGINT", stop).on("SIGTERM", stop);
	try {
		do {
			try {
				await runner.sync();
				if (once) await runner.step();
				else await runner.fill();
			} catch (error) {
				console.error(`${new Date().toISOString()} ${(error as Error).message}`);
			}
			report();
			if (!once) await rest();
		} while (!once && !stopping.signal.aborted);
		runner.interrupt();
		await runner.allDone();
		report();
	} finally {
		store.save();
		unlock();
	}
}

async function demos() {
	const { machine, git, github, config } = await load({ linear: false });
	const env = process.env;
	if (!env.DEMO_URL) throw new Error("DEMO_URL is not set, for example https://{name}.your-tailnet.ts.net");
	const options = { home: machine.home, urlTemplate: env.DEMO_URL, max: Number(env.DEMO_MAX ?? 8), quietMinutes: Number(env.DEMO_QUIET_MINUTES ?? 2) };
	const starter = new Demos({ git, github, config, options });
	for (;;) {
		const more = await starter.step().catch((error) => console.error(`${new Date().toISOString()} ${error.message}`));
		if (!more) await sleep(machine.pollSeconds * 1000);
	}
}

const port = (fallback: number) => Number(process.env.PORT ?? fallback);

async function doctor() {
	let ok = true;
	const check = async (name: string, test: () => Promise<string | undefined>) => {
		const problem = await test().catch((error: Error) => error.message);
		if (problem) ok = false;
		console.log(`${problem ? "✗" : "✓"} ${name}${problem ? `: ${problem}` : ""}`);
	};
	const command = (cmd: string, args: string[], fix: string) => async () => ((await exec(cmd, args, { timeoutMs: 30_000 })).code === 0 ? undefined : fix);
	await check("GitHub is signed in", command("gh", ["auth", "status"], "run gh auth login"));
	await check("Claude Code is signed in", command("claude", ["auth", "status"], "run claude setup-token and set CLAUDE_CODE_OAUTH_TOKEN"));
	await check("Codex is signed in", command("codex", ["login", "status"], "run codex login"));
	if (process.platform === "linux") await check("Codex can use its read-only sandbox", command("codex", ["sandbox", "--", "true"], "this machine blocks user namespaces: see docs/security.md"));
	await check("Claude can look up documentation", command("ctx7", ["--version"], "run npm install -g ctx7"));
	await check("Git knows who commits", command("git", ["config", "user.email"], "set git config user.name and user.email"));
	await check("The repo and its agent-runner.json can be read", async () => void (await load()));
	await check("Linear is signed in", async () => {
		console.log(`  Linear knows the runner as "${await (await load()).tracker.whoami()}"`);
		return undefined;
	});
	await check("Linear has the statuses", async () => {
		const { tracker, config } = await load();
		const missing = await tracker.missingStatuses(Object.values(config.statuses));
		return missing.length ? `missing ${missing.join(", ")}. Run agent-runner setup-linear` : undefined;
	});
	await check("The app's database can be created", async () => {
		const { machine, config } = await load();
		if (config.app && usesDatabase(config.app)) await checkPostgres(machine);
		return undefined;
	});
	process.exitCode = ok ? 0 : 1;
}

async function setupLinear() {
	const { tracker, config } = await load({ scopes: SETUP_SCOPES });
	const missing = await tracker.missingStatuses(Object.values(config.statuses));
	for (const name of missing) {
		await tracker.addStatus(name);
		console.log(`Added ${name}`);
	}
	if (!missing.length) console.log("Nothing to add");
}

function status(store: Store) {
	const { jobs, blocked } = store.state;
	if (store.paused()) console.log("Paused\n");
	for (const [tool, until] of Object.entries(blocked)) if (until > Date.now()) console.log(`${tool} is unavailable until ${new Date(until).toLocaleString()}\n`);
	const rows = Object.values(jobs).filter((job) => job.stage !== "done" && job.stage !== "stopped");
	if (!rows.length) console.log("Nothing in progress");
	for (const job of rows) console.log(`${job.key.padEnd(10)}${job.stage.padEnd(11)}${job.title}${job.pr ? `  ${job.pr.url}` : ""}`);
}

const [command, argument] = process.argv.slice(2);
const store = () => new Store(process.env.AGENT_RUNNER_HOME ?? join(process.env.HOME ?? "", ".agent-runner"));
try {
	if (command === "run" || command === "once") await run(command === "once");
	else if (command === "status") status(store());
	else if (command === "pause") store().pause();
	else if (command === "resume") store().resume();
	else if (command === "stop" && argument) store().requestStop(argument.toUpperCase());
	else if (command === "doctor") await doctor();
	else if (command === "setup-linear") await setupLinear();
	else if (command === "demos") await demos();
	else if (command === "webhooks") webhooks({ linear: process.env.LINEAR_WEBHOOK_SECRET, github: process.env.GITHUB_WEBHOOK_SECRET }, process.env.AGENT_RUNNER_SHARED ?? "/shared").listen(port(8080));
	else if (command === "status-page") statusPage(process.env.AGENT_RUNNER_STATUS ?? "/status").listen(port(8081));
	else {
		console.log(HELP);
		process.exitCode = command ? 1 : 0;
	}
} catch (error) {
	console.error((error as Error).message);
	process.exitCode = 1;
}
