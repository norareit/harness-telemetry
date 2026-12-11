// installation.test.js: the doctor check that the agent runs from a clone on master (unit 0007), over throwaway
// repositories, never the repository the suite runs from.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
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
  // realpath: git reports canonical paths, and tmpdir() can be under a symlink, as /var is on macOS.
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "installation-")));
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
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "installation-")));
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

test("a clone on master with a tag of the same name passes", () => {
  withClone(({ clone }) => {
    git(clone, "commit", "-q", "--allow-empty", "-m", "second");
    git(clone, "tag", "master", "HEAD~1");
    const result = inspect(clone);
    assert.equal(result.ok, true, result.detail);
  });
});

test("a directory inside another repository on master fails, though it is no clone itself", () => {
  withClone(({ clone }) => {
    const inner = join(clone, "agent");
    mkdirSync(inner);
    const result = inspect(inner);
    assert.equal(result.ok, false);
    assert.ok(result.detail.includes(inner));
  });
});

// End to end: the installed command, linked from another directory, inspects the clone it lives in and not the
// directory it is run from.
test("doctor --only installation, run through the link from another directory, checks the clone", () => {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "installation-e2e-")));
  try {
    const clone = join(scratch, "clone");
    mkdirSync(join(clone, "agent"), { recursive: true });
    for (const name of ["bin", "src", "package.json"]) {
      cpSync(new URL(`../${name}`, import.meta.url), join(clone, "agent", name), { recursive: true });
    }
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(clone, "agent", "node_modules"));
    execFileSync("git", ["init", "-q", "-b", "master", clone], { env: GIT_ENV });
    git(clone, "add", "agent/bin", "agent/src", "agent/package.json");
    git(clone, "commit", "-q", "-m", "agent");

    const home = join(scratch, "home");
    mkdirSync(join(home, "bin"), { recursive: true });
    const link = join(home, "bin", "harness-usage");
    symlinkSync(join(clone, "agent", "bin", "harness-usage"), link);
    const elsewhere = join(scratch, "elsewhere");
    mkdirSync(elsewhere);
    const env = { ...GIT_ENV, HOME: home, XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data") };
    const doctor = () =>
      spawnSync(link, ["doctor", "--only", "installation"], { cwd: elsewhere, env, encoding: "utf8" });

    const onMaster = doctor();
    assert.equal(onMaster.status, 0, onMaster.stdout + onMaster.stderr);
    assert.ok(onMaster.stdout.includes(clone), onMaster.stdout);

    git(clone, "switch", "-q", "-c", "other");
    const onBranch = doctor();
    assert.notEqual(onBranch.status, 0);
    assert.ok(onBranch.stdout.includes("other"), onBranch.stdout);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
