import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { agentEnv, type AppConfig, type Machine } from "./config.ts";
import { AbortedError, exec, must, tail } from "./exec.ts";

const PREPARE_TIMEOUT_MS = 15 * 60_000;
const START_TIMEOUT_MS = 3 * 60_000;

/** The project's own code stopped the app from starting, so it's something Claude can fix. */
export class AppError extends Error {}

type Call = { app: AppConfig; machine: Machine; name: string; cwd: string; signal: AbortSignal };

/** Starts a ticket's copy of the app with its own port and a fresh database, and stops it afterwards. */
export async function withApp<T>({ app, machine, name, cwd, signal }: Call, use: (url: string) => Promise<T>): Promise<T> {
	const port = await freePort();
	const database = usesDatabase(app) ? await freshDatabase(machine, name) : "";
	const fill = (text: string) => text.replaceAll("{port}", String(port)).replaceAll("{database}", database);
	const env = agentEnv(machine.home, [], Object.fromEntries(Object.entries(app.env).map(([key, value]) => [key, fill(value)])));

	for (const command of app.prepare.map(fill)) {
		const result = await exec("sh", ["-c", command], { cwd, env, signal, timeoutMs: PREPARE_TIMEOUT_MS });
		if (result.code !== 0) throw new AppError(`$ ${command}\n${tail(`${result.stdout}\n${result.stderr}`.trim(), 5000)}`);
	}

	const stop = new AbortController();
	const command = fill(app.start);
	const url = fill(app.url);
	let output = "";
	let exited = false;
	const running = exec("sh", ["-c", `${command} 2>&1`], {
		cwd,
		env,
		signal: AbortSignal.any([signal, stop.signal]),
		onLine: (line) => {
			output = tail(`${output}${line}\n`, 5000);
		},
	})
		.catch((error) => {
			if (!(error instanceof AbortedError)) throw error;
		})
		.finally(() => {
			exited = true;
		});
	// Handled below, but it can fail while we're still waiting for the app to answer.
	running.catch(() => {});

	try {
		const deadline = Date.now() + START_TIMEOUT_MS;
		while (!(await answers(url))) {
			if (signal.aborted) throw new AbortedError();
			if (exited || Date.now() > deadline) throw new AppError(`$ ${command}\nThe app ${exited ? "stopped" : "didn't answer"} at ${url}\n${output}`);
			await sleep(500);
		}
		return await use(url);
	} finally {
		stop.abort();
		await running.catch(() => {});
	}
}

export const usesDatabase = (app: AppConfig) => JSON.stringify(app).includes("{database}");

const answers = (url: string) =>
	fetch(url, { signal: AbortSignal.timeout(30_000), redirect: "manual" }).then(
		async (response) => {
			await response.body?.cancel();
			return true;
		},
		() => false,
	);

const freePort = () =>
	new Promise<number>((resolve, reject) => {
		const server = createServer();
		server.on("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address() as AddressInfo;
			server.close(() => resolve(port));
		});
	});

const databaseName = (name: string) => `agent_${name.toLowerCase().replaceAll(/[^a-z0-9]/g, "_")}`;

const psql = (machine: Machine, ...commands: string[]) => {
	if (!machine.postgresUrl) throw new Error("This project needs a database. Set AGENT_RUNNER_POSTGRES_URL");
	return must("psql", [machine.postgresUrl, "-v", "ON_ERROR_STOP=1", ...commands.flatMap((c) => ["-c", c])], { timeoutMs: 60_000 });
};

async function freshDatabase(machine: Machine, name: string) {
	const database = databaseName(name);
	await psql(machine, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`, `CREATE DATABASE ${database}`);
	const url = new URL(machine.postgresUrl as string);
	url.pathname = `/${database}`;
	return url.href;
}

export const dropDatabase = (machine: Machine, name: string) => psql(machine, `DROP DATABASE IF EXISTS ${databaseName(name)} WITH (FORCE)`);
export const checkPostgres = (machine: Machine) => psql(machine, "SELECT 1");
