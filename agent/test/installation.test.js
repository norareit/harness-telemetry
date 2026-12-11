// installation.test.js — the doctor check that the agent runs from a clone on master (unit 0007), over throwaway
// repositories, never the repository the suite runs from.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { inspectInstallation } from "../src/installation.js";

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

function git(dir, ...args) {
  return execFileSync("git", ["-C", dir, ...args], { env: GIT_ENV, encoding: "utf8" }).trim();
}

/** An origin with one commit and a clone of it, in a scratch directory that `run` is given and that is removed. */
function withClone(run) {
  const scratch = mkdtempSync(join(tmpdir(), "installation-"));
  try {
    const origin = join(scratch, "origin");
    const clone = join(scratch, "clone");
    execFileSync("git", ["init", "-q", "-b", "master", origin], { env: GIT_ENV });
    git(origin, "commit", "-q", "--allow-empty", "-m", "first");
    execFileSync("git", ["clone", "-q", origin, clone], { env: GIT_ENV });
    run({ scratch, origin, clone });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// inspectInstallation runs git with the process environment, so the tests set the same variables there.
function inspect(dir) {
  const saved = {};
  for (const key of Object.keys(GIT_ENV)) {
    saved[key] = process.env[key];
    process.env[key] = GIT_ENV[key];
  }
  try {
    return inspectInstallation(dir);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("a clone on master level with origin passes and names its directory", () => {
  withClone(({ clone }) => {
    const result = inspect(clone);
    assert.equal(result.ok, true, result.detail);
    assert.ok(result.detail.includes(clone));
  });
});

test("a plain directory with no repository fails and names the directory", () => {
  const dir = mkdtempSync(join(tmpdir(), "installation-"));
  try {
    const result = inspect(dir);
    assert.equal(result.ok, false);
    assert.ok(result.detail.includes(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a clone switched to another branch fails and names the directory and the branch", () => {
  withClone(({ clone }) => {
    git(clone, "switch", "-q", "-c", "other");
    const result = inspect(clone);
    assert.equal(result.ok, false);
    assert.ok(result.detail.includes(clone));
    assert.ok(result.detail.includes("other"));
  });
});

test("a clone with a detached HEAD fails and says so", () => {
  withClone(({ clone }) => {
    git(clone, "checkout", "-q", "--detach");
    const result = inspect(clone);
    assert.equal(result.ok, false);
    assert.match(result.detail, /detached/);
  });
});

test("a clone behind origin fails and names both commits", () => {
  withClone(({ origin, clone }) => {
    const cloneCommit = git(clone, "rev-parse", "--short", "master");
    git(origin, "commit", "-q", "--allow-empty", "-m", "second");
    const originCommit = git(origin, "rev-parse", "--short", "master");
    const result = inspect(clone);
    assert.equal(result.ok, false);
    assert.ok(result.detail.includes(cloneCommit));
    assert.ok(result.detail.includes(originCommit));
  });
});

test("a clone ahead of origin passes", () => {
  withClone(({ clone }) => {
    git(clone, "commit", "-q", "--allow-empty", "-m", "ahead");
    assert.equal(inspect(clone).ok, true);
  });
});

test("an origin that cannot be read passes and says the comparison was skipped", () => {
  withClone(({ scratch, clone }) => {
    git(clone, "remote", "set-url", "origin", join(scratch, "missing"));
    const result = inspect(clone);
    assert.equal(result.ok, true, result.detail);
    assert.match(result.detail, /skipped/);
    assert.match(result.detail, /missing/);
  });
});
