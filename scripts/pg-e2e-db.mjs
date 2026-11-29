import { spawnSync } from "child_process";
import fs from "fs";

const env = fs.readFileSync("/home/z/my-project/.env", "utf8");
const m = env.match(/^DATABASE_URL=postgresql:\/\/([^:]+):([^@]+)@localhost:5432\/([^?\s]+)/m);
if (!m) {
  console.error("DATABASE_URL does not match localhost:5432 shape");
  process.exit(1);
}
const [, user, , database] = m;

const BIN = "/tmp/pg-e2e/node_modules/@embedded-postgres/linux-x64/native/bin";
const DATA = "/tmp/pg-e2e/data";
const LOG = "/tmp/pg-e2e/pg.log";

const stop = spawnSync(`${BIN}/pg_ctl`, ["-D", DATA, "-m", "fast", "stop"]);
console.log("stopped:", stop.status === 0);

const single = spawnSync(`${BIN}/postgres`, ["--single", "-D", DATA, "postgres"], {
  input: `CREATE DATABASE ${database};\n`,
  encoding: "utf8",
});
const out = (single.stdout || "") + (single.stderr || "");
console.log("create:", out.includes("already exists") ? "already exists" : single.status === 0 ? "ok" : out.slice(0, 200));

const start = spawnSync(`${BIN}/pg_ctl`, ["-D", DATA, "-l", LOG, "-o", "-p 5432", "start"]);
console.log("started:", start.status === 0);
if (start.status !== 0) console.error(start.stderr?.toString().slice(0, 300));
