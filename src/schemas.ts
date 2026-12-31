const object = (properties: Record<string, object>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const text = (description: string) => ({ type: "string", description });
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });

export type Triage = { outcome: "fix_now" | "needs_approval" | "needs_info" | "not_a_bug"; summary: string; cause: string; plan: string; files: string[]; questions: string[]; recordings: string[] };
export const TRIAGE = object({
	outcome: { type: "string", enum: ["fix_now", "needs_approval", "needs_info", "not_a_bug"] },
	summary: text("What you did and what happened, in plain English for someone who doesn't write code"),
	cause: text("The cause, naming the file and line. Empty if unknown"),
	plan: text("How to fix it and how to test the fix. Empty if there is nothing to fix"),
	files: list("Repo paths the fix will change"),
	questions: list("What a person needs to answer or decide. Empty if nothing"),
	recordings: list("Full paths of videos or screenshots you saved"),
});

export type Plan = { outcome: "ready" | "needs_info"; summary: string; plan: string; files: string[]; questions: string[] };
export const PLAN = object({
	outcome: { type: "string", enum: ["ready", "needs_info"] },
	summary: text("What will be different for the people using it, in two or three plain sentences"),
	plan: text("The full plan in Markdown. Empty if you need answers first"),
	files: list("Repo paths you expect to change"),
	questions: list("Decisions only a person can make, each with your recommendation. Empty if nothing"),
});

export type Build = { outcome: "done" | "stuck"; summary: string; testing: string; questions: string[]; recordings: string[] };
export const BUILD = object({
	outcome: { type: "string", enum: ["done", "stuck"] },
	summary: text("What was wrong and what you changed, in plain English"),
	testing: text("What you ran and what happened. Say plainly what you could not test"),
	questions: list("What you need from a person. Empty unless stuck"),
	recordings: list("Full paths of videos or screenshots you saved"),
});

export type Check = { outcome: "works" | "not_checked" | "broken"; summary: string; recordings: string[] };
export const CHECK = object({
	outcome: { type: "string", enum: ["works", "not_checked", "broken"] },
	summary: text("What you did in the app and what you saw, in plain English"),
	recordings: list("Full paths of videos or screenshots you saved"),
});

export type Response = { title: string; action: "fixed" | "disagreed" | "answered"; reply: string };
export type Address = { summary: string; responses: Response[] };
export const ADDRESS = object({
	summary: text("What you changed, in one or two sentences"),
	responses: {
		type: "array",
		description: "One entry for each comment or finding you were given",
		items: object({
			title: text("The finding's title, or a few words from the comment"),
			action: { type: "string", enum: ["fixed", "disagreed", "answered"] },
			reply: text("What you did, or why you disagree"),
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
