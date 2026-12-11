// The doctor check that the agent runs from the installation it is meant to be (unit 0007). The timers run the agent
// from a clone of its own, kept on master and moved only by the human, so that work in the development checkout never
// changes what runs against the live data. `origin` is read with `ls-remote` rather than fetched, so the check
// changes nothing in the clone.

import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";

const REMOTE_TIMEOUT_MS = 20_000;
const LOCAL_TIMEOUT_MS = 10_000;

/** Runs git in `dir`: `{ output }` trimmed on success, `{ reason }` (first line of the error) on failure. */
function git(dir, args, { timeout = LOCAL_TIMEOUT_MS, env = process.env } = {}) {
  const run = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", timeout, env });
  if (run.error) return { reason: run.error.code === "ETIMEDOUT" ? "timed out" : run.error.message };
  if (run.status !== 0) return { reason: run.stderr.trim().split("\n")[0] || `git exited ${run.status}` };
  return { output: run.stdout.trim() };
}

const MASTER = "refs/heads/master";

// The full ref, never the abbreviated one: a tag named master makes `--short` print heads/master.
function checkedOut(top) {
  const branch = git(top, ["symbolic-ref", "--quiet", "HEAD"]);
  if (branch.output) return branch.output.replace(/^refs\/heads\//, "");
  const commit = git(top, ["rev-parse", "--short", "HEAD"]);
  return `detached at ${commit.output ?? "an unknown commit"}`;
}

// A commit unknown to the clone makes git exit non-zero too: the usual way of being behind, as nothing was fetched.
function isBehind(top, originCommit) {
  return git(top, ["merge-base", "--is-ancestor", originCommit, MASTER]).reason !== undefined;
}

/** Whether the clone containing `dir` is on master and not behind origin's master, as `{ ok, detail }`. */
export function inspectInstallation(dir) {
  const toplevel = git(dir, ["rev-parse", "--show-toplevel"]);
  if (toplevel.reason) return { ok: false, detail: `${dir} is not a git clone (${toplevel.reason})` };
  const top = toplevel.output;
  // A copy of the agent inside some other repository, such as a dotfiles repository, is not an installation.
  if (realpathSync(top) !== realpathSync(dir)) {
    return { ok: false, detail: `${dir} is not the top of a git clone (it lies inside ${top})` };
  }

  const current = checkedOut(top);
  if (current !== "master") return { ok: false, detail: `${top} has ${current} checked out, not master` };

  const local = git(top, ["rev-parse", "--short", MASTER]).output;
  const remote = git(top, ["ls-remote", "origin", "refs/heads/master"], {
    timeout: REMOTE_TIMEOUT_MS,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  const line = remote.output?.split("\n")[0];
  if (!line) {
    const why = remote.reason ?? "no master on origin";
    return { ok: true, detail: `${top} at master ${local}; comparison with origin skipped: ${why}` };
  }

  const originCommit = line.split(/\s/)[0];
  if (isBehind(top, originCommit)) {
    return { ok: false, detail: `${top}: master ${local} is behind origin's master ${originCommit.slice(0, 7)}` };
  }
  return { ok: true, detail: `${top} at master ${local}, level with or ahead of origin` };
}
