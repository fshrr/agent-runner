import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { agentEnv, type Machine, type RepoConfig } from "./config.ts";
import { exec, tail, UnavailableError } from "./exec.ts";
import { REVIEW, type Review } from "./schemas.ts";
import { skill } from "./skills.ts";

const SIGNED_OUT = /failed to authenticate|not logged in|please run \/login|invalid api key|401 unauthorized/i;

/** The saved conversation is gone, so the work has to start again from the ticket. */
export class LostSessionError extends Error {}

export type ClaudeCall = { name: string; cwd: string; artifacts: string; prompt: string; schema: object; session?: string; onSession: (id: string) => void; signal?: AbortSignal };

/** Looking things up, allowed in every project. Only ctx7's read commands: others change Claude's own setup. */
export const LOOKUP_TOOLS = ["WebSearch", "Bash(ctx7 library *)", "Bash(ctx7 docs *)"];

export class Agents {
	#machine: Machine;
	#config: RepoConfig;
	constructor(machine: Machine, config: RepoConfig) {
		this.#machine = machine;
		this.#config = config;
	}

	async claude<T>(call: ClaudeCall): Promise<T> {
		const session = call.session ?? randomUUID();
		const args = [
			"-p",
			"--output-format=stream-json",
			"--verbose",
			`--json-schema=${JSON.stringify(call.schema)}`,
			`--add-dir=${call.artifacts}`,
			"--setting-sources=project",
			"--strict-mcp-config",
			"--permission-mode=acceptEdits",
			"--permission-prompts=none",
			`--allowedTools=${[...this.#config.allowedTools, ...LOOKUP_TOOLS].join(",")}`,
			"--disallowedTools=Bash(git push *),Bash(gh *)",
			...(this.#machine.claudeModel ? [`--model=${this.#machine.claudeModel}`] : []),
			call.session ? `--resume=${session}` : `--session-id=${session}`,
		];
		const env = agentEnv(this.#machine.home, ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "CONTEXT7_API_KEY", ...this.#config.agentEnv]);

		type Event = {
			type: string;
			is_error?: boolean;
			result?: string;
			errors?: string[];
			structured_output?: T;
			rate_limit_info?: { status: string; resetsAt?: number };
		};
		let final: Event | undefined;
		let resetsAt: number | undefined;
		const { path, write, close } = await this.#log(call.name);
		// Saved before the work starts, so an interrupted step can carry on in the same conversation.
		call.onSession(session);
		const result = await exec("claude", args, {
			cwd: call.cwd,
			env,
			input: call.prompt,
			signal: call.signal,
			timeoutMs: this.#machine.stepMinutes * 60_000,
			onLine: (line) => {
				write(line);
				let event: Event;
				try {
					event = JSON.parse(line);
				} catch {
					return;
				}
				if (event.type === "result") final = event;
				if (event.type === "rate_limit_event") resetsAt = event.rate_limit_info?.status === "rejected" ? (event.rate_limit_info.resetsAt ?? 0) : undefined;
			},
		}).finally(close);

		// Claude can report an error in its result while still saying "success", so is_error is what counts.
		if (final && !final.is_error && final.structured_output) return final.structured_output;
		const reason = [final?.result, ...(final?.errors ?? []), result.stderr].filter(Boolean).join("\n") || (result.timedOut ? "It took too long" : "It ended without an answer");
		if (resetsAt !== undefined || /hit your .*limit|usage limit reached/i.test(reason)) throw new UnavailableError("claude", resetsAt ? resetsAt * 1000 + 60_000 : undefined);
		if (SIGNED_OUT.test(reason)) throw new UnavailableError("claude", undefined, true);
		if (call.session && /no conversation found/i.test(reason)) throw new LostSessionError(reason);
		throw new Error(`Claude: ${tail(reason, 800)} (log: ${path})`);
	}

	/** Codex reads the code, or a plan when there is no `base`, and reports problems. Its sandbox can't change files. */
	async review(call: { name: string; cwd: string; base?: string; context: string; signal?: AbortSignal }): Promise<Review> {
		const dir = join(this.#machine.home, "tmp", call.name);
		await mkdir(dir, { recursive: true });
		const schema = join(dir, "schema.json");
		const out = join(dir, "review.json");
		await writeFile(schema, JSON.stringify(REVIEW));
		await rm(out, { force: true });
		const instructions = await readFile(join(import.meta.dirname, "..", "prompts", call.base ? "codex-review.md" : "review-plan.md"), "utf8");
		const writing = await skill("unslop");
		const args = ["exec", "--sandbox=read-only", "--ephemeral", "--color=never", "--output-schema", schema, "--output-last-message", out, "-C", call.cwd];
		if (this.#machine.codexModel) args.push("--model", this.#machine.codexModel);

		const { path, write, close } = await this.#log(`${call.name}-codex`);
		const result = await exec("codex", [...args, "-"], {
			cwd: call.cwd,
			env: agentEnv(this.#machine.home, ["CODEX_HOME"]),
			input: [instructions, call.base && `Review the output of: git diff ${call.base}...HEAD`, call.context, writing].filter(Boolean).join("\n\n"),
			signal: call.signal,
			timeoutMs: this.#machine.stepMinutes * 60_000,
			onLine: write,
		}).finally(close);

		if (result.code === 0) {
			const review = JSON.parse(await readFile(out, "utf8")) as Review;
			if (!Array.isArray(review.findings)) throw new Error(`Codex gave an answer without findings (log: ${path})`);
			return review;
		}
		const reason = result.timedOut ? "It took too long" : tail(result.stderr || result.stdout, 800);
		if (/usage limit|rate limit|too many requests/i.test(reason)) throw new UnavailableError("codex");
		if (SIGNED_OUT.test(reason)) throw new UnavailableError("codex", undefined, true);
		throw new Error(`Codex: ${reason} (log: ${path})`);
	}

	async #log(name: string) {
		const dir = join(this.#machine.home, "logs");
		await mkdir(dir, { recursive: true });
		const path = join(dir, `${new Date().toISOString().replaceAll(":", "-")}-${name}.jsonl`);
		const stream = createWriteStream(path, { mode: 0o600 });
		return { path, write: (line: string) => void stream.write(`${line}\n`), close: () => void stream.end() };
	}
}
