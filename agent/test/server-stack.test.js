// server-stack.test.js: the memory settings of Postgres that the site's configuration can set (unit 0027, requirement
// 12), and the size of its shared memory (unit 0033).

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "server");
const read = (file) => readFileSync(join(SERVER, file), "utf8");

// The lines of the service `postgres` in the compose file.
function postgresService() {
  return read("docker-compose.yml").match(/\n  postgres:\n((?: {4}.*\n|\n)+)/)?.[1];
}

// The folded `command` of the service `postgres`, as one line.
function postgresCommand() {
  const service = postgresService();
  const folded = service?.match(/\n {4}command: >-\n((?: {6}.*\n)+)/)?.[1];
  assert.ok(folded, "the service postgres has no folded command");
  return folded.trim().split(/\s*\n\s*/).join(" ");
}

// The words that `sh` makes of a text of the compose file with these variables, one for each line. Its `${NAME:+...}`
// and `${NAME:-...}` are those of Compose.
function expandedWith(text, variables) {
  const printed = execFileSync("sh", ["-c", `printf '%s\\n' ${text}`],
    { env: { PATH: process.env.PATH, ...variables }, encoding: "utf8" });
  return printed.trimEnd().split("\n");
}

// The arguments of the command with these variables.
function argumentsWith(variables) {
  return expandedWith(postgresCommand(), variables);
}

// The `shm_size` of the service `postgres` with these variables.
function shmSizeWith(variables) {
  const size = postgresService()?.match(/\n {4}shm_size: (.+)\n/)?.[1];
  assert.ok(size, "the service postgres has no shm_size");
  return expandedWith(size, variables).join(" ");
}

const SHARED = ["-c", "shared_buffers=256MB"];
const WORK = ["-c", "work_mem=16MB"];

test("a site that sets no memory setting runs Postgres with its own defaults", () => {
  assert.deepEqual(argumentsWith({}), ["postgres"]);
  assert.deepEqual(argumentsWith({ POSTGRES_SHARED_BUFFERS: "", POSTGRES_WORK_MEM: "" }), ["postgres"]);
});

test("each memory setting that the site sets is given to Postgres", () => {
  assert.deepEqual(argumentsWith({ POSTGRES_SHARED_BUFFERS: "256MB" }), ["postgres", ...SHARED]);
  assert.deepEqual(argumentsWith({ POSTGRES_WORK_MEM: "16MB" }), ["postgres", ...WORK]);
  assert.deepEqual(argumentsWith({ POSTGRES_SHARED_BUFFERS: "256MB", POSTGRES_WORK_MEM: "16MB" }),
    ["postgres", ...SHARED, ...WORK]);
});

test("the example of the site's configuration holds both settings, and says that they are an example", () => {
  const example = read(".env.example");
  assert.match(example, /^POSTGRES_SHARED_BUFFERS=256MB$/m);
  assert.match(example, /^POSTGRES_WORK_MEM=16MB$/m);
  assert.match(example, /example/);
});

test("the shared memory of Postgres is 512 MB, unless the site sets another size", () => {
  assert.equal(shmSizeWith({}), "512mb");
  assert.equal(shmSizeWith({ POSTGRES_SHM_SIZE: "" }), "512mb");
  assert.equal(shmSizeWith({ POSTGRES_SHM_SIZE: "1gb" }), "1gb");
});

test("the example of the site's configuration holds the size of the shared memory", () => {
  assert.match(read(".env.example"), /^POSTGRES_SHM_SIZE=512mb$/m);
});
