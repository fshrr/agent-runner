import { spawn } from "node:child_process";

export type ExecOptions = {
	cwd?: string;
	env?: NodeJS.ProcessEnv;
	input?: string;
	timeoutMs?: number;
	signal?: AbortSignal;
	onLine?: (line: string) => void;
};
export type ExecResult = { code: number; stdout: string; stderr: string; timedOut: boolean };

const KILL_GRACE_MS = 5_000;

/** Runs a command in its own process group, so stopping it also stops everything it started. */
export function exec(cmd: string, args: string[], opts: ExecOptions = {}): Promise<ExecResult> {
	return new Promise((resolve, reject) => {
		if (opts.signal?.aborted) return reject(new AbortedError());
		const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, detached: true });
		let stdout = "";
		let stderr = "";
		let buffer = "";
		let timedOut = false;

		const kill = () => {
			const send = (sig: NodeJS.Signals) => {
				try {
					if (child.pid) process.kill(-child.pid, sig);
				} catch {}
			};
			send("SIGTERM");
			setTimeout(() => send("SIGKILL"), KILL_GRACE_MS).unref();
		};
		const timer = opts.timeoutMs
			? setTimeout(() => {
					timedOut = true;
					kill();
				}, opts.timeoutMs)
			: undefined;
		opts.signal?.addEventListener("abort", kill, { once: true });

		child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
			stdout += chunk;
			if (!opts.onLine) return;
			buffer += chunk;
			const lines = buffer.split("\n");
			buffer = lines.pop() ?? "";
			for (const line of lines) opts.onLine(line);
		});
		child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
			stderr += chunk;
		});
		const cleanup = () => {
			clearTimeout(timer);
			opts.signal?.removeEventListener("abort", kill);
		};
		child.on("error", (error) => {
			cleanup();
			reject(error);
		});
		child.on("close", (code) => {
			cleanup();
			if (buffer) opts.onLine?.(buffer);
			if (opts.signal?.aborted) return reject(new AbortedError());
			resolve({ code: code ?? 1, stdout, stderr, timedOut });
		});
		// A child that exits without reading its input is reported by its exit code, not as a pipe error.
		child.stdin.on("error", () => {});
		child.stdin.end(opts.input ?? "");
	});
}

/** Like exec, but throws when the command fails and returns its trimmed output. */
export async function must(cmd: string, args: string[], opts: ExecOptions = {}): Promise<string> {
	const result = await exec(cmd, args, opts);
	if (result.code !== 0) {
		const reason = result.timedOut ? "timed out" : `failed (${result.code})`;
		throw new Error(`${cmd} ${args.slice(0, 3).join(" ")} ${reason}: ${tail(result.stderr || result.stdout, 1500)}`);
	}
	return result.stdout.trim();
}

export const tail = (text: string, max: number) => (text.length > max ? `…${text.slice(-max)}` : text);

export class AbortedError extends Error {
	constructor() {
		super("Stopped");
	}
}

/** Claude or Codex can't work at all right now: out of usage, or signed out. The ticket isn't at fault. */
export class UnavailableError extends Error {
	tool: "claude" | "codex";
	/** When the tool said it will work again, if it said. */
	retryAt?: number;
	signedOut: boolean;
	constructor(tool: "claude" | "codex", retryAt?: number, signedOut = false) {
		super(`${tool} is ${signedOut ? "signed out" : "out of usage"}`);
		this.signedOut = signedOut;
		this.tool = tool;
		this.retryAt = retryAt;
	}
}
