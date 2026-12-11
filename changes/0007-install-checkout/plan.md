# The installed agent runs from a checkout of its own

## Approach

The agent is installed from a clone at `~/.local/lib/harness-telemetry`, which the human keeps on `master` and moves
with `git pull --ff-only` from the development checkout. The shipped systemd units and the launchd plist name that
path, and the install tests pin it, so a unit that names the development checkout again fails `npm test`.

The `doctor` check of R7 lives in a module of its own, `agent/src/installation.js`, which takes the directory to
inspect and runs `git` there through `spawnSync`, as `backup.js` runs `rsync`. Its tests drive it over throwaway
repositories, never the repository the suite runs from, so `npm test` stays without network or home access. The
registry entry in `doctor.js` passes it the repository root of the running agent, the directory two levels above
`doctor.js`, and adds nothing else.

The check is named `installation` and runs fourth, directly after `data dir`, with the other checks that say where
the agent reads and writes. It decides, in this order:

1. `git -C <agent dir> rev-parse --show-toplevel` fails: the directory is not a git clone. It fails and names the
   directory. It also fails when the top level it prints is not the directory itself, since a copy of the agent inside
   another repository is no installation (added after the review of 4d991e7)
2. `git symbolic-ref --quiet HEAD`, the full ref, in the top level is not `refs/heads/master`, so that a tag named
   `master` cannot confuse it, and the comparisons use `refs/heads/master` too: it fails and names the top level and
   what
   is checked out, the branch's name, or `detached at <short commit>` when `HEAD` is detached
3. `git ls-remote origin refs/heads/master`, run with `GIT_TERMINAL_PROMPT=0` and a timeout of 20 seconds, so that an
   offline remote or one that asks for a password cannot hang `doctor`, reads the commit of `origin`'s `master`
   without fetching. When it exits non-zero, times out or prints no line, the check passes, and its detail names the
   top level and its `master` commit and says that the comparison with `origin` was skipped, with the first line of
   `git`'s error output or `no master on origin` as the reason
4. The clone is behind when the commit of `origin`'s `master` is neither the clone's `master` nor one of its
   ancestors: unknown to the clone, which is the usual case since nothing was fetched, or known and not an ancestor
   (`git merge-base --is-ancestor <origin> master` exits non-zero). It then fails and names both commits, short. A
   clone level with `origin` passes, and so does one ahead of it, which R7 does not make a failure

## Files

- `agent/install/harness-usage.service`: `ExecStart` runs `%h/.local/lib/harness-telemetry/agent/bin/harness-usage
  sync`, and the comment above it names the clone's path
- `agent/install/harness-db-pull.service`: the same for `pull-backup`
- `agent/install/com.ritenoar.harness-usage.plist`: the program path is
  `/Users/USER/.local/lib/harness-telemetry/agent/bin/harness-usage`, and the comment names the clone's path
- `agent/test/install.test.js`: the tests of R6
- `agent/src/installation.js`: new, `inspectInstallation(dir)`, returning `{ ok, detail }` as a check does
- `agent/test/installation.test.js`: new, the tests of R7 over throwaway repositories
- `agent/src/doctor.js`: the registry entry `installation` and its function, and the header comment's list where it
  applies
- `agent/test/doctor.test.js`: the test of the registry's names and order
- `README.md`: "Install on a device", "Scheduling", two new sections after "Scheduling", and "`doctor` checks"
- `AGENTS.md`: the section "Review before the change is put to use"

## Tasks

- [x] In `agent/test/install.test.js`, add a test that reads `harness-usage.service` and `harness-db-pull.service`
  with `section()` and asserts that each `ExecStart` starts with
  `%h/.local/lib/harness-telemetry/agent/bin/harness-usage `, and a test that reads the plist and asserts that the
  first `<string>` inside the `ProgramArguments` array is `/Users/USER/.local/lib/harness-telemetry/agent/bin/harness-
  usage`. Each also asserts that the file does not contain `projects/harness-telemetry`. Leave the existing assertion
  of `harness-db-pull.service` that it runs through the wrapper as it is (R6)
- [x] Write `agent/test/installation.test.js`. A helper makes a scratch directory with `mkdtempSync`, runs `git init
  -b master` for an `origin` repository there with one commit, and clones it with `git clone`. Every `git` call of the
  tests runs with `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and an author and committer set in the
  environment, so the developer's git config plays no part. The tests, each removing its scratch directory:
  - a clone on `master` level with `origin` passes, and the detail names its directory
  - a plain directory with no repository fails and names the directory
  - a clone switched to a branch `other` fails, and the detail names the directory and `other`
  - a clone with a detached `HEAD` fails, and the detail says `detached`
  - a clone whose `origin` got a commit after the clone was made fails, and the detail names the short commits of the
    clone's `master` and of `origin`'s `master`
  - a clone whose `origin` URL is set to a path that does not exist passes, and the detail says that the comparison
    was skipped and gives `git`'s reason

  (R7)
- [x] In `agent/test/doctor.test.js`, change the test "CHECK_NAMES lists the 26 checks in order" to 27 checks, and
  assert that `installation` follows `data dir` (R7)
- [x] Commit point 1
- [x] Point the `ExecStart` of `agent/install/harness-usage.service` and `agent/install/harness-db-pull.service` at
  `%h/.local/lib/harness-telemetry/agent/bin/harness-usage`, and the program of
  `agent/install/com.ritenoar.harness-usage.plist` at
  `/Users/USER/.local/lib/harness-telemetry/agent/bin/harness-usage`.
  Change the comment "Adjust the path if the repo is not at ~/projects/harness-telemetry" in all three to say to
  adjust it when the clone is not at `~/.local/lib/harness-telemetry`, and that the units never name the development
  checkout. The log paths of the plist stay as they are (R2)
- [x] Write `agent/src/installation.js` with `inspectInstallation(dir)` as the Approach decides, with a header comment
  that says why the check exists (unit 0007) and why `origin` is read with `ls-remote` rather than fetched. Each `git`
  call goes through one local function that runs `spawnSync("git", ["-C", dir, ...args], { encoding: "utf8",
  timeout, env })` and returns the trimmed output or the reason it failed (R7)
- [x] In `agent/src/doctor.js`, add `{ name: "installation", run: checkInstallation }` after `data dir`, where
  `checkInstallation()` calls `inspectInstallation(fileURLToPath(new URL("../..", import.meta.url)))` (R7)
- [x] Run `npm test` in `agent/`, which passes in full
- [x] Commit point 2
- [x] In `README.md`, "Install on a device": the steps clone the repository with `git clone --branch master
  ~/projects/harness-telemetry ~/.local/lib/harness-telemetry`, or from the remote's URL on a device without a
  development checkout, then run `npm ci` in the clone's `agent/` and link
  `~/.local/lib/harness-telemetry/agent/bin/harness-usage` to `~/.local/bin/harness-usage` with `ln -sfn`. Say in one
  sentence that the clone is the installation, and that the development checkout is where work is done. `--branch
  master` is needed because a clone otherwise checks out the branch the development checkout is on (R1)
- [x] In `README.md`, "Scheduling": the `cp` commands copy from `~/.local/lib/harness-telemetry/agent/install/`, the
  comment on `ExecStart` and the macOS paragraph name the clone's path, and "After updating the repo, re-copy the
  timer" points to the new section on updating. Do the same for the `cp` of `harness-db-pull` in "Backups" (R1, R2)
- [x] In `README.md`, add a section "Updating the installation" after "Scheduling". After a unit is merged into
  `master` in the development checkout, the human runs `git -C ~/.local/lib/harness-telemetry pull --ff-only`, then
  `git -C ~/.local/lib/harness-telemetry diff --stat ORIG_HEAD HEAD -- agent/package-lock.json agent/install` to see
  what changed, runs `npm ci` in the clone's `agent/` when `package-lock.json` changed, re-copies the units and runs
  `systemctl --user daemon-reload` (or re-runs the `sed` and `launchctl` steps of the plist on macOS) when
  `agent/install/` changed, and ends with `harness-usage doctor`, whose `installation` check passes. State that this
  is the only step that puts a change to use, and that the development checkout may be on any branch meanwhile (R3,
  R7)
- [x] In `README.md`, add a section "Moving an existing device to the clone" after it, for a device installed from the
  development checkout. Linux: `systemctl --user stop harness-usage.timer harness-db-pull.timer`, the clone and `npm
  ci` of "Install on a device", re-copy both pairs of units, `systemctl --user daemon-reload`, `ln -sfn` the link at
  the clone, `systemctl --user start harness-usage.timer harness-db-pull.timer`, and `harness-usage doctor` with its
  `installation` check passing. macOS: `launchctl bootout gui/$(id -u)/com.ritenoar.harness-usage` in place of the
  stop, the `sed` copy and `launchctl bootstrap` in place of the copy and start. Say that the config in
  `~/.config/harness-usage` and the data in `~/.local/share/harness-usage` are not touched, so no data is lost, and
  that a run missed while the timers are stopped is caught up by the next one (R4, R7)
- [x] In `README.md`, "`doctor` checks", add an item **installation** after **config file / device name / data dir**:
  the directory the running agent is in must be a git clone with `master` checked out, and fails naming it and what is
  checked out otherwise; its `master` must not be behind `origin`'s, read without fetching, and fails naming both
  commits otherwise; when `origin` cannot be read the comparison is skipped and the detail says why (R7)
- [x] In `AGENTS.md`, "Review before the change is put to use", add a paragraph: the live installation is the clone
  at `~/.local/lib/harness-telemetry`, which the README describes; an agent never points the timers, the units or the
  `~/.local/bin/harness-usage` link at the development checkout or at a branch; and updating the clone is the human's
  step (R5)
- [x] Run `npx agentrite wrap README.md AGENTS.md`, and check that no line of the changed files is over 120 characters
- [x] Commit point 3
- [x] Have the specifier role write a task unit, numbered one more than the highest unit in `changes/` when it is
  written, whose record describes moving the desktop client and the laptop to the clone by the README's steps of
  "Moving an existing device to the clone", and checking on each that `harness-usage doctor` passes, its
  `installation` check included, and which is carried out after this unit is reviewed and merged. Its record is
  committed on `master`, in a commit that holds nothing but that unit's documents, as `process.md` requires of a unit
  before its approval, and not on this unit's branch. Tick this task once that commit is on `master`, and log the
  task unit's directory in this unit's `record.md` (R8)

- [x] Added after the review of `4d991e7`: `mkdir -p ~/.local/bin` before the link in the README, `systemctl --user
  restart harness-usage.timer` and the macOS `bootout` in "Updating the installation", canonical fixture paths in
  `installation.test.js`, the tests of a same-named tag and of a directory inside another repository, and an
  end-to-end test of `doctor --only installation` through a link from another directory

## Verification

- [x] `npm test` in `agent/` passes, the tests of `install.test.js` and `installation.test.js` included
- [x] At commit point 1, `npm test` fails only in the tests that task 1 to 3 added or changed
- [x] `grep -rn "projects/harness-telemetry" agent/install README.md` prints nothing but the development checkout's
  path as the source of `git clone`
- [x] `npm run check-changes` passes
- [x] In a throwaway clone of the working repository, made into a scratch directory with `git clone --branch master`,
  `inspectInstallation` imported from the clone's `agent/src/installation.js` passes on the clone, and after
  `git switch -c other` in it, fails naming `other`. Neither the live installation, its config nor its data directory
  is touched

## Commit Points

- [x] 1. `bugfix-0007 Test the clone's path in the units and the installation check`: the tests of R6 and R7, which
  fail until commit point 2
- [x] 2. `bugfix-0007 Run the installed agent from a clone of its own`: the units, the plist, `installation.js` and
  the registry entry
- [x] 3. `bugfix-0007 Describe the installation from a clone`: README and `AGENTS.md`
