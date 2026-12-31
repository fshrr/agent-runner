import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Tool = "claude" | "codex";
const STALE_MS = 3 * 60_000;

/**
 * Lets runners for different projects share one set of subscriptions, through a folder they can all write to.
 * It holds one file per agent that may run at once, when each tool's usage limit resets, and who is waiting.
 */
export class Shared {
	#dir: string;
	#project: string;
	#total: number;
	#held = new Map<string, string>();

	constructor(dir: string, project: string, total: number) {
		this.#dir = dir;
		this.#project = project.replaceAll(/[^\w.-]/g, "_");
		this.#total = total;
		for (const name of ["slots", "waiting"]) mkdirSync(join(dir, name), { recursive: true });
	}

	/** Claims a place for one agent. Says no when all are taken, or when another project is due a turn. */
	take(key: string): boolean {
		const slots = Array.from({ length: this.#total }, (_, i) => join(this.#dir, "slots", String(i)));
		const mine = slots.filter((slot) => fresh(slot) && read(slot) === this.#project).length;
		const others = readdirSync(join(this.#dir, "waiting")).filter((name) => name !== this.#project && fresh(join(this.#dir, "waiting", name))).length;
		const fairShare = Math.max(1, Math.floor(this.#total / (others + 1)));
		if (others === 0 || mine < fairShare) {
			for (const slot of slots) {
				if (!claim(slot, this.#project)) continue;
				this.#held.set(key, slot);
				rmSync(this.#waiting, { force: true });
				return true;
			}
		}
		writeFileSync(this.#waiting, "");
		return false;
	}

	release(key: string) {
		const slot = this.#held.get(key);
		if (slot) rmSync(slot, { force: true });
		this.#held.delete(key);
	}

	/** Shows this runner is still alive. Places held by a runner that died are freed after a few minutes. */
	beat() {
		const now = new Date();
		for (const slot of this.#held.values()) {
			try {
				utimesSync(slot, now, now);
			} catch {}
		}
	}

	noLongerWaiting = () => rmSync(this.#waiting, { force: true });
	get #waiting() {
		return join(this.#dir, "waiting", this.#project);
	}

	blockedUntil = (tool: Tool) => Number(read(join(this.#dir, `${tool}-blocked`)) || 0);
	block = (tool: Tool, until: number) => writeFileSync(join(this.#dir, `${tool}-blocked`), String(until));
}

const read = (path: string) => {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return "";
	}
};
export const modified = (path: string) => {
	try {
		return statSync(path).mtimeMs;
	} catch {
		return 0;
	}
};
const fresh = (path: string) => Date.now() - modified(path) < STALE_MS;

function claim(slot: string, owner: string): boolean {
	if (modified(slot) && !fresh(slot)) {
		try {
			renameSync(slot, `${slot}.${process.pid}.old`);
			rmSync(`${slot}.${process.pid}.old`);
		} catch {}
	}
	try {
		const fd = openSync(slot, "wx");
		writeFileSync(fd, owner);
		closeSync(fd);
		return true;
	} catch {
		return false;
	}
}
