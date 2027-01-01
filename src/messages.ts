import type { RepoConfig } from "./config.ts";
import type { Finding, Question } from "./schemas.ts";
import type { Job } from "./store.ts";

// Everything people read is laid out here. Claude only fills in the parts, so every ticket looks the same.

/** First line of everything the runner writes on GitHub, where it uses a person's account. */
export const MARK = "**agent-runner**";

export const bullets = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
export const numbered = (items: string[]) => items.map((item, i) => `${i + 1}. ${item}`).join("\n");
export const code = (text: string) => `\`\`\`\n${text}\n\`\`\``;
const files = (paths: string[]) => paths.map((path) => `\`${path}\``).join(", ");

export const describe = (f: Finding) => `**${f.title}**${f.file ? ` (\`${f.file}${f.line ? `:${f.line}` : ""}\`)` : ""}\n${f.explanation}`;

/** Folded away in Linear, for whoever wants the full plan before approving. */
export const details = (text: string) => text && `+++ Details\n\n${text}\n\n+++`;

/** Who a decision is for. Linear turns a profile link into a mention. */
export type About = Question["about"];
export const ping = (config: RepoConfig, about: About[]) => config.ping[about.includes("business") ? "business" : "technical"].join(" ");

export const approve = (config: RepoConfig) => `Approve: move to **${config.statuses.ready}**.`;
export const needsApproval = (paths: string[]) => `**Needs approval:** changes ${files(paths)}`;

export const ask = (questions: Question[]) =>
	questions
		.map(({ question, options }, i) => {
			const title = `**Question${questions.length > 1 ? ` ${i + 1}` : ""}:** ${question}`;
			return [title, numbered(options), options.length > 1 ? "I'd pick 1." : ""].filter(Boolean).join("\n\n");
		})
		.join("\n\n");

/** A video and the steps it shows. */
export const shown = (title: string, { video, steps, note }: { video?: string; steps: string[]; note?: string }) =>
	[title && `**${title}**`, video, numbered(steps), note].filter(Boolean).join("\n\n");

export const notTested = (items: string[]) => (items.length > 1 ? `Not tested:\n\n${bullets(items)}` : items.length ? `Not tested: ${items[0]}` : "");

export const prBody = (job: Job) => [`Fixes ${job.key}`, bullets(job.changes)].filter(Boolean).join("\n\n");

/** Why a person is needed on the PR. Points Codex raised after the last round were never put to Claude, so that isn't a disagreement. */
export const decide = (job: Job) => {
	const left = job.unresolved.length;
	if (left === 0) return "Codex and Claude disagree. Please decide on the PR.";
	return `Codex still has ${left} open ${left === 1 ? "point" : "points"}. Please decide on the PR.`;
};

/** What Codex and Claude couldn't settle. Empty when a person has nothing to decide. */
export const unsettled = (job: Job) => {
	const disputed = job.responses.filter((r) => r.action !== "fixed").map((r) => `${r.title}: ${r.reply}`);
	return [
		disputed.length ? `**Codex raised these and Claude disagrees**\n\n${bullets(disputed)}` : "",
		job.unresolved.length ? `**Codex raised these and they aren't fixed**\n\n${job.unresolved.join("\n\n")}` : "",
	].filter(Boolean).join("\n\n");
};
