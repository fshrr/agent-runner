import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** The text of one of our skills. The runner adds these to every step that needs them, so Claude can't forget to use one. */
export const skill = async (name: string) => (await readFile(join(import.meta.dirname, "..", "plugin", "skills", name, "SKILL.md"), "utf8")).replace(/^---\n[\s\S]*?\n---\n/, "").trim();
