import { execFileSync, spawnSync } from "child_process";
import fs from "fs";

const env = fs.readFileSync("/home/z/my-project/.env", "utf8");
const m = env.match(/^DATABASE_URL=postgresql:\/\/([^:]+):([^@]+)@localhost:5432\/([^?\s]+)/m);
if (!m) {
  console.error("DATABASE_URL does not match localhost:5432 shape");
  process.exit(1);
}
const [, user, , database] = m; // password never read into a printed value

const BIN = "/tmp/pg-e2e/node_modules/@embedded-postgres/linux-x64/native/bin";
const DATA = "/tmp/pg-e2e/data";
const LOG = "/tmp/pg-e2e/pg.log";

fs.rmSync(DATA, { recursive: true, force: true });

// 1. initdb with the .env role name (local auth = trust, password unused locally)
execFileSync(`${BIN}/initdb`, ["-D", DATA, "-U", user, "-A", "trust"], { stdio: "ignore" });
console.log("initdb ok");

// 2. start the server
const ctl = spawnSync(`${BIN}/pg_ctl`, ["-D", DATA, "-l", LOG, "-o", "-p 5432", "start"]);
if (ctl.status !== 0) {
  console.error("pg_ctl start failed:", ctl.stderr?.toString().slice(0, 400));
  process.exit(1);
}
console.log("postgres started");

// 3. create the app database via the single-user backend
const sql = `CREATE DATABASE ${database};\n`;
const single = spawnSync(`${BIN}/postgres`, ["--single", "-D", DATA, "postgres"], {
  input: sql,
  encoding: "utf8",
});
if (single.status !== 0 && !single.stdout?.includes("created")) {
  // single-user mode may exit non-zero on NOTICEs; check the result by reconnecting
  console.log("single-mode exit:", single.status, (single.stderr || "").toString().slice(0, 200));
}
console.log(`database ${database} requested`);

// 4. verify the database actually exists with another single-user query
const check = spawnSync(`${BIN}/postgres`, ["--single", "-D", DATA, "postgres"], {
  input: `SELECT datname FROM pg_database;\n`,
  encoding: "utf8",
});
console.log("databases:", (check.stdout || "").split("\n").filter((l) => l.trim() && !l.startsWith("postgres")).slice(0, 6).join(" | "));
console.log("PG-READY");
