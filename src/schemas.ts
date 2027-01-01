const object = (properties: Record<string, object>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const text = (description: string) => ({ type: "string", description });
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });

const about = {
	type: "string",
	enum: ["business", "technical"],
	description: "business: what the product does, its wording, prices or rules, or who can do what. technical: code, security, infrastructure or how it's built. If it's both, business",
};
const video = text("Full path of the one video you recorded, or of a screenshot if a video can't show it. Empty if none");

/** A decision for a person. */
export type Question = { question: string; options: string[]; about: "business" | "technical" };
const questions = (description: string) => ({
	type: "array",
	description,
	items: object({
		question: text("The decision, in one sentence"),
		options: list("Two or three answers they can pick from, the one you'd pick first with a short reason. Empty if it can't be put as options, or if you are asking for a fact only they know, such as what they saw or which page they were on"),
		about,
	}),
});

export type Triage = { outcome: "fix_now" | "needs_approval" | "needs_info" | "not_a_bug"; steps: string[]; video: string; note: string; cause: string; plan: string; approach: string[]; risk: string; about: Question["about"]; files: string[]; questions: Question[] };
export const TRIAGE = object({
	outcome: { type: "string", enum: ["fix_now", "needs_approval", "needs_info", "not_a_bug"] },
	steps: list("The steps the video shows, each with what happened. If you couldn't reproduce it, the steps you tried in the app. Empty if you only read the code. They are numbered for you"),
	video,
	note: text("One sentence, only if the ticket got something wrong, or you faked part of this. For not_a_bug, why it isn't one. Otherwise empty"),
	cause: text("The cause, naming the file and line. For your own use later. Empty if unknown"),
	plan: text("How to fix it and how to test the fix. For your own use later. Empty if there is nothing to fix"),
	approach: list("The fix for someone deciding whether to approve it: what will be different, in up to four points"),
	risk: text("For needs_approval, one sentence on why a person should decide, if the questions don't already show it. Otherwise empty"),
	about,
	files: list("Repo paths the fix will change"),
	questions: questions("What a person needs to decide. Empty if nothing"),
});

export type Plan = { outcome: "ready" | "needs_info"; changes: string[]; plan: string; about: Question["about"]; files: string[]; questions: Question[] };
export const PLAN = object({
	outcome: { type: "string", enum: ["ready", "needs_info"] },
	changes: list("What will be different for the people using it, and any decision they might not expect, in up to six short points. This is all most people read before they approve"),
	plan: text("The full plan in Markdown, folded away under those points. Empty if you need answers first"),
	about,
	files: list("Repo paths you expect to change"),
	questions: questions("Decisions only a person can make. Empty if nothing"),
});

export type Build = { outcome: "done" | "stuck"; summary: string; changes: string[]; problem: string; questions: Question[] };
export const BUILD = object({
	outcome: { type: "string", enum: ["done", "stuck"] },
	summary: text("For the reviewer, not for people: what was wrong, what you changed and why, and what you tested"),
	changes: list("The pull request's description: what is different now, one change per point"),
	problem: text("If stuck, what is in the way, in one or two sentences. Otherwise empty"),
	questions: questions("What you need from a person. Empty unless stuck"),
});

export type Check = { outcome: "works" | "not_checked" | "broken"; steps: string[]; video: string; untested: string[]; problem: string };
export const CHECK = object({
	outcome: { type: "string", enum: ["works", "not_checked", "broken"] },
	steps: list("The steps the video or screenshot shows, each with what happened. They are numbered for you"),
	video,
	untested: list("What you couldn't test, or faked. Empty if nothing"),
	problem: text("If broken, what goes wrong, in one sentence. Otherwise empty"),
});

export type Response = { title: string; action: "fixed" | "disagreed" | "answered"; reply: string };
export type Address = { responses: Response[] };
export const ADDRESS = object({
	responses: {
		type: "array",
		description: "One entry for each comment or finding you were given",
		items: object({
			title: text("The finding's title, or a few words from the comment"),
			action: { type: "string", enum: ["fixed", "disagreed", "answered"] },
			reply: text("What changed, or why you disagree, in one or two sentences"),
		}),
	},
});

export type Finding = { title: string; file: string; line: number | null; explanation: string };
export type Review = { summary: string; findings: Finding[] };
export const REVIEW = object({
	summary: text("Your overall verdict in one or two sentences"),
	findings: {
		type: "array",
		items: object({
			title: text("The problem in under ten words"),
			file: text("Repo path"),
			line: { type: ["integer", "null"] },
			explanation: text("What goes wrong, when, and why"),
		}),
	},
});
