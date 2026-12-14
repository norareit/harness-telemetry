// postgres-password.test.js: the password of the database from its own file (unit 0025, requirements 1 to 5, 7 and
// 9), with made-up passwords and files in temporary directories, and no database.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PostgresSink } from "../src/sink-postgres.js";

const dir = mkdtempSync(join(tmpdir(), "harness-password-"));
after(() => rmSync(dir, { recursive: true, force: true }));

// Imported in the tests that need it, so that those which pin the connection without a file run without the module.
const passwordModule = () => import("../src/postgres-password.js");

const AWKWARD = "p@ss:w/o?r#d%41&x=1+ 2'\"\\é";
let files = 0;

function passwordFile(content, mode = 0o600, name = `password-${files++}`) {
  const path = join(dir, name);
  writeFileSync(path, content);
  chmodSync(path, mode);
  return path;
}

async function errorOf(path) {
  const { readPasswordFile } = await passwordModule();
  try {
    readPasswordFile(path);
  } catch (err) {
    return err.message;
  }
  assert.fail(`${path} was accepted`);
}

test("the password is the content without one line ending at its end", async () => {
  const { readPasswordFile } = await passwordModule();
  for (const [content, password] of [
    ["secret", "secret"],
    ["secret\n", "secret"],
    ["secret\r\n", "secret"],
    ["secret\n\n", "secret\n"],
    [" secret ", " secret "],
    ["secret\r", "secret\r"],
    [`${AWKWARD}\n`, AWKWARD],
  ]) {
    assert.equal(readPasswordFile(passwordFile(content)), password, JSON.stringify(content));
  }
});

test("a leading ~/ is the user's home directory", async (context) => {
  const { readPasswordFile } = await passwordModule();
  const home = process.env.HOME;
  context.after(() => { process.env.HOME = home; });
  process.env.HOME = dir;
  passwordFile("from-home\n", 0o600, "at-home");
  assert.equal(readPasswordFile("~/at-home"), "from-home");
});

test("a missing file and a directory are refused, with the path and the reason", async () => {
  const missing = join(dir, "no-such-file");
  assert.equal(await errorOf(missing), `postgres.passwordFile ${missing}: the file does not exist`);
  const below = join(passwordFile("secret"), "below");
  assert.equal(await errorOf(below), `postgres.passwordFile ${below}: the file does not exist`);
  const directory = join(dir, "a-directory");
  mkdirSync(directory);
  assert.equal(await errorOf(directory), `postgres.passwordFile ${directory}: cannot be read (not a regular file)`);
});

test("a file its owner cannot read is refused", { skip: process.getuid?.() === 0 }, async () => {
  const path = passwordFile("secret", 0o000);
  assert.equal(await errorOf(path), `postgres.passwordFile ${path}: cannot be read (EACCES)`);
});

test("an empty file and one with only a line ending hold no password", async () => {
  for (const content of ["", "\n", "\r\n"]) {
    const path = passwordFile(content);
    assert.equal(await errorOf(path), `postgres.passwordFile ${path}: holds no password`);
  }
});

test("any permission of the group or others is refused, with the chmod command that corrects it", async () => {
  for (const mode of [0o640, 0o604, 0o620, 0o610]) {
    const path = passwordFile("made-up-secret", mode);
    const message = await errorOf(path);
    assert.equal(message, `postgres.passwordFile ${path}: the group or others have permissions on it ` +
      `(mode ${mode.toString(8)}), run: chmod 600 '${path}'`);
    assert.ok(!message.includes("made-up-secret"));
  }
  const awkward = passwordFile("made-up-secret", 0o644, "it's a password");
  assert.ok((await errorOf(awkward)).endsWith(`run: chmod 600 '${dir}/it'\\''s a password'`));
});

test("a file only its owner can read, or read and write, is accepted", async () => {
  const { readPasswordFile } = await passwordModule();
  for (const mode of [0o600, 0o400]) assert.equal(readPasswordFile(passwordFile("secret", mode)), "secret");
});

// What the driver makes of the options the sink gives its pool.
function connectionOf(postgres) {
  const sink = new PostgresSink({ postgres });
  const { user, password, host, port, database } = new pg.Client(sink.pool.options);
  return { user, password, host, port, database };
}

const expected = { user: "harness", password: AWKWARD, host: "server", port: 5433, database: "usage" };

test("the driver gets the password of the file, whatever the DSN holds", () => {
  const file = passwordFile(`${AWKWARD}\n`);
  for (const dsn of [
    "postgres://harness@server:5433/usage",
    "postgres://harness:other@server:5433/usage",
    "postgres://harness@server:5433/usage?password=other",
    "postgres://harness:100%wrong@server:5433/usage",
    "postgres://harness@server:5433/usage?sslmode=disable&application_name=agent",
  ]) {
    assert.deepEqual(connectionOf({ dsn, passwordFile: file }), expected, dsn);
  }
});

test("the driver gets the password of the file also for a DSN with an empty host", () => {
  const postgres = { dsn: "postgres:///usage?host=/run/x&user=harness&port=5433", passwordFile: passwordFile(AWKWARD) };
  assert.deepEqual(connectionOf(postgres), { ...expected, host: "/run/x" });
});

test("the driver gets the password of the file also for a DSN with a user and an empty host", () => {
  const file = passwordFile(AWKWARD);
  for (const dsn of [
    "postgres://harness@/usage?host=/run/x&port=5433",
    "postgresql://harness:other@/usage?host=/run/x&port=5433",
    "postgres://:other@/usage?host=/run/x&port=5433&user=harness",
  ]) {
    assert.deepEqual(connectionOf({ dsn, passwordFile: file }), { ...expected, host: "/run/x" }, dsn);
  }
});

test("the text that stands for an empty host while a DSN is read survives wherever it is written", () => {
  const marker = "___NO_HOST___";
  for (const password of [marker, `before${marker}after`]) {
    const file = passwordFile(password);
    const dsn = `postgres://harness@server:5433/usage${marker}`;
    assert.deepEqual(connectionOf({ dsn, passwordFile: file }),
      { ...expected, password, database: `usage${marker}` });
    const socket = `postgres://${marker}@/usage${marker}?host=/run/x&port=5433`;
    assert.deepEqual(connectionOf({ dsn: socket, passwordFile: file }),
      { user: marker, password, host: "/run/x", port: 5433, database: `usage${marker}` });
  }
});

test("a DSN that is no URL is refused without showing it", () => {
  const postgres = { dsn: "not a url harness:old-secret@server", passwordFile: passwordFile("secret") };
  assert.throws(() => new PostgresSink({ postgres }), (err) => {
    assert.equal(err.message, "postgres.dsn is not a valid URL");
    assert.ok(!JSON.stringify({ ...err }).includes("old-secret"));
    return true;
  });
});

test("without passwordFile the pool gets the DSN unchanged", () => {
  for (const passwordFileValue of [undefined, null]) {
    for (const dsn of ["postgres://u:p%40ss@server/db", "postgres://u@server/db"]) {
      const sink = new PostgresSink({ postgres: { dsn, passwordFile: passwordFileValue } });
      assert.equal(sink.pool.options.connectionString, dsn);
    }
  }
});

test("a password file that cannot be used makes the sink's constructor throw", () => {
  const postgres = { dsn: "postgres://u:p@server/db", passwordFile: join(dir, "no-such-file") };
  assert.throws(() => new PostgresSink({ postgres }), /postgres\.passwordFile .*no-such-file: the file does not exist/);
});

test("the example configuration has a DSN without a password and names the password file", () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), "..", "config.example.json");
  const { postgres } = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(new URL(postgres.dsn).password, "");
  assert.equal(postgres.passwordFile, "~/.config/harness-usage/postgres-password");
});
