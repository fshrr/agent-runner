import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const dir = process.env.FAKE_DIR;
const args = process.argv.slice(2);
const db = JSON.parse(readFileSync(`${dir}/gh.json`, "utf8"));
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sha = (branch) => execFileSync("git", ["rev-parse", branch], { cwd: `${dir}/remote.git`, encoding: "utf8" }).trim();
const print = (data) => console.log(JSON.stringify(data));
const now = () => new Date(Date.now()).toISOString();
if (args[0] === "pr" && args[1] === "list") {
	const head = value("--head");
	print(db.prs.filter((pr) => pr.state === "OPEN" && (!head || pr.headRefName === head)).map((pr) => ({ ...pr, headRefOid: sha(pr.headRefName) })));
} else if (args[0] === "pr" && args[1] === "view") {
	const pr = db.prs.find((pr) => pr.number === Number(args[2]));
	print({ state: pr.state, mergeable: pr.mergeable ?? "MERGEABLE", headRefOid: pr.state === "OPEN" ? sha(pr.headRefName) : "", statusCheckRollup: pr.checks ?? [] });
}
else if (args[0] === "pr" && args[1] === "create") {
	const number = db.prs.length + 1;
	db.prs.push({ number, title: value("--title"), body: readFileSync(0, "utf8"), url: `https://github.test/pull/${number}`, headRefName: value("--head"), baseRefName: value("--base"), isDraft: false, isCrossRepository: false, createdAt: now(), state: "OPEN" });
} else if (args[0] === "api") {
	const path = args[1];
	const method = value("-X") ?? "GET";
	if (path.endsWith("/logs")) { console.log("2026-01-01T00:00:00Z expected 1 to be 2"); process.exit(); }
	const conversation = path.match(/issues\/(\d+)\/comments$/);
	if (method === "POST") {
		const comment = { id: db.comments.length + 1, pr: Number(conversation[1]), body: JSON.parse(readFileSync(0, "utf8")).body, created_at: now(), user: { login: "sam" } };
		db.comments.push(comment);
		print(comment);
	} else if (method === "PATCH" && path.includes("/pulls/")) {
		db.prs.find((pr) => pr.number === Number(path.split("/").at(-1))).baseRefName = JSON.parse(readFileSync(0, "utf8")).base;
		print({});
	} else if (method === "PATCH") {
		const comment = db.comments.find((c) => c.id === Number(path.split("/").at(-1)));
		comment.body = JSON.parse(readFileSync(0, "utf8")).body;
		print(comment);
	} else print([conversation ? db.comments.filter((c) => c.pr === Number(conversation[1])) : []]);
} else { console.error(`fake gh can't do: ${args.join(" ")}`); process.exit(1); }
// Only changes are written, because the runner makes several reading calls at once.
if (args.includes("create") || args.includes("-X")) writeFileSync(`${dir}/gh.json`, JSON.stringify(db));
