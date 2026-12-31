import { appendFileSync } from "node:fs";
appendFileSync(`${process.env.FAKE_DIR}/psql.txt`, `${process.argv.slice(2).filter((a) => /DATABASE|SELECT/.test(a)).join("\n")}\n`);
