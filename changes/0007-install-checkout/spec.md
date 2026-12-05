# The installed agent runs from a checkout of its own

## Context

The project's instructions now require that a change to the tool is put to use only after the reviewer role has
reviewed its unit and the human has decided the findings. The installation does not allow that. The systemd units and
the launchd agent run the agent straight from the development checkout, `~/projects/harness-telemetry`, so whatever is
checked out there is what syncs the live data, every 5 minutes.

### Observed behavior

On 2026-12-05, during unit 0004, the development checkout was switched to the unit's branch to implement it. Within
minutes the timer synced the desktop client's live data with that branch's first version, before any review, and
shipped 52 requests with partial output counts to Postgres. They were repaired by hand later that day. The timer
went on running the branch for the rest of the unit, through four rounds of review.

### Expected behavior

The installed agent runs only code that is on `master`. Checking out a branch, committing, or editing files in the
development checkout does not change what the timer runs. A change goes live in one deliberate step, taken by the
human after the unit is reviewed and merged.

### Steps to reproduce

1. Install the agent as the README describes, with the units from `agent/install/`
2. In the development checkout, switch to a branch that changes the agent
3. The next timer run executes the branch's code against the live data

### Root cause

`agent/install/harness-usage.service`, `agent/install/harness-db-pull.service` and
`agent/install/com.ritenoar.harness-usage.plist` name `~/projects/harness-telemetry/agent/bin/harness-usage`, and the
README installs the agent from the same checkout the work is done in. There is no separate copy that only moves when
the human moves it.

### Fix

The agent is installed from a clone of its own at a fixed path, which is only ever on `master` and is updated by the
human after a merge. The units name that path, and the README and `AGENTS.md` describe it.

## Requirements

1. The README's installation instructions install the agent from a clone at `~/.local/lib/harness-telemetry`, with
   its own `npm ci` in `agent/`, and link `~/.local/bin/harness-usage` into that clone.
2. `harness-usage.service`, `harness-db-pull.service` and the launchd plist run `harness-usage` from that clone.
3. The README has a section on updating the installation: after a unit is merged into `master`, the human updates the
   clone with a fast-forward pull from the development checkout, runs `npm ci` in `agent/` when the dependencies
   changed, re-copies the units when they changed, and runs `harness-usage doctor`. It states that this is the only
   step that puts a change to use, and that the development checkout can be on any branch meanwhile.
4. The README has the steps that move an existing device from the old installation to the new one, without losing
   data: stop the timers, make the clone, re-copy the units, relink, start the timers, run `doctor`.
5. `AGENTS.md`, under the rule that a change is put to use only after review, says that the live installation is the
   clone, that an agent never points the timers, the units or the link at the development checkout or a branch, and
   that updating the clone is the human's step.
6. The install tests check that each shipped unit and the plist run the agent from the clone's path, so a unit that
   names the development checkout again fails the suite.

## Decisions

* **A clone, not a git worktree.** A worktree shares the development repository and cannot check out `master` while
  the development checkout has it checked out, so it would have to run detached and be moved by a command that is
  easy to get wrong. A clone has `master` checked out, updates with `git pull --ff-only`, which refuses anything
  that is not on `master`, and survives anything done to the development repository's worktrees. It costs a second
  copy of a small repository.
* **The clone pulls from the development checkout, not from a remote.** That is where `master` is merged, and it works
  on a device without network access to a remote. A device that has no development checkout clones from the remote
  instead; the README says so.
* **`~/.local/lib/harness-telemetry`.** It is where a user's installed programs go, beside `~/.local/bin`, and is kept
  apart from the agent's data in `~/.local/share/harness-usage`, so removing one never touches the other. The path is
  the default the units name; a device that installs elsewhere edits them, as the README already says for the
  repository's path today.
* **No command of the agent's own for updating.** The update is a pull and, now and then, `npm ci` and re-copying
  units: three commands the README lists. A command for it would need tests and a second way to fail, for a step that
  is run a few times a month.

## Non-goals

* Moving the desktop client and the laptop to the new installation. The human does that with the README's steps,
  after the unit is reviewed and merged.
* Releases, tags or version numbers for the agent.
* The server's stack in `server/`, which is deployed by its own steps.

## Beyond the request

1. A `doctor` check that fails when the running agent is not in a clone on `master`, or is behind the development
   checkout's `master`. It costs a check that reads git state and its tests. Without it, an installation that drifts
   is noticed only by its behaviour.
