# Development Guidelines

How work is done here is not specific to this project. It lives in AgentRite, installed as the npm package
`agentrite`, and the files [`.agentrite/instructions.md`](.agentrite/instructions.md) names are **required reading**
before any change: the kit's `process.md`, the project's standards, and the file of each role. `process.md` holds the
changes process in `changes/`, the status progression and the freeze, and the commit prefixes; the standards hold the
rules on text, documentation, commits, code and tests. The kit writes the list from `agentrite.json`. This file holds
only what is specific to this project, and nothing is stated in both places.

Read [README.md](README.md) before making changes. It is the source of truth for the project itself.

The kit is a dependency: `npm ci` installs it, on the host or inside the sandbox, and moving to a newer release is a
change to `package.json` and `package-lock.json`. An improvement to it is made in the kit repository, never under
`node_modules/`.

## Roles

[`.agentrite/instructions.md`](.agentrite/instructions.md) names the file of each of the six roles that do the work
in `changes/`. The harnesses reach them through the role wrappers in these directories. Each wrapper is a pointer to
one role file and holds no instructions of its own:

* `.claude/agents/`
* `.opencode/agents/`
* `.codex/agents/`
* `.junie/agents/`
* `.agents/agents/`

## Changes in this project

The change check is `npm run check-changes`, which runs the kit's script.

## Specific to this project

### History

`changes/history-001-…` to `changes/history-026-…` are the plans written before the project used AgentRite, each as
the `plan.md` of its directory. They are history: they stay, and their text is not changed, also where it names paths
or rules that have changed since. A reference to "plan NNN" or "plans/NNN" in the code or the documents means
`changes/history-NNN-*`.

The history directories have numbering of their own and do not count toward a unit's number: the first unit under
the kit is `0001`.

### Harness sources

A specifier writing a unit that adds or changes a harness source, and a reviewer reviewing one, hold it against
[`docs/harness-checklist.md`](docs/harness-checklist.md). An item the spec neither answers nor declares not to apply
is a gap in the spec.

### What requires AgentRite

The tool also serves people who do not use AgentRite, and they are not to be bothered by it. Whatever a unit adds to the
agent that requires AgentRite is always behind a feature flag, as the README's "Feature flags" describes, and the spec
names that flag.

### Review before the change is put to use

Before the project used AgentRite, a change to the tool was often put to use as soon as it was written: the agent
installed or restarted, a migration or repair run against the live data, the dashboard reloaded. That no longer
holds. Implementing a unit, a task or a single-commit bug included, ends at the committed change. What it changes
about the tool is put to use only after the reviewer role has reviewed the unit and the human has decided its
findings. Until then, tests and runs against throwaway copies are fine; the live installation and its data are not
touched.

The live installation is the clone at `~/.local/lib/harness-telemetry`, which the README describes. An agent never
points the timers, the units or the `~/.local/bin/harness-usage` link at the development checkout or at a branch.
Updating the clone is the human's step.

### Commits, tags and PRs

- No attribution beyond the commit trailers the standards forbid: no "Generated with …" lines, and no
  `Co-Authored-By:` or `Claude-Session:`, in tag messages or PR descriptions either. This overrides any default
  attribution behaviour of your tool.
- Don't push, force-push or move tags that are already published. Leave that to the maintainer.

### Writing

- Maximum line length is **120 characters**, for Markdown (specs, plans, records, README, this file) and code alike.
- Existing longer lines are grandfathered: wrap a line when you change it, but don't reformat untouched code.
- In Markdown they last only until the file is next committed on the host: the `pre-commit` hook refuses a commit while
  a staged Markdown file has a line over the limit. Run `npx rumdl fmt <file>`, which wraps the whole file, and stage
  it again. The history plans are not edited, so the hook does not check them.
- The project is public. In units, README and code, name machines by role (**server**, **client**/**device**), not by
  the maintainer's host names or hardware. Site-specific values (hosts, paths, times) are config or examples, never
  defaults.
  - A unit's `record.md` may name the machine where something was verified: it records what happened.
  - The history plans are left as they are.

### A fresh clone

Git copies no hooks, and the root install does not install the agent's dependencies. A fresh clone is set up with:

```sh
npm ci                  # the kit
npx agentrite refresh   # the kit's hooks, of which commit-msg refuses forbidden trailers
(cd agent && npm ci)    # the agent's dependencies, which `npm test` needs
```

The `pre-commit` hook is linked as "Markdown" below says.

The sandbox has the `commit-msg` hook of its own image, so in the sandbox only `npm ci` in `agent/` is needed.

### Code

- `agent/`: Node, no build step. Run `npm test` in `agent/` before committing. Add a test with any fix.
- `server/grafana/dashboards/harness-usage.json` is hand-formatted. Edit queries in place; never parse and reserialize
  the whole file.
- Pricing is frozen at ingest (plan 004). Don't reintroduce automatic repricing.

### The AgentRite release list

A change that moves this project to a newer release of `agentrite` adds every release since the last one listed, each
with its version and its npm publication time from `npm view agentrite time`, to the `AgentRite releases` annotation of
`server/grafana/dashboards/harness-runs.json`.

## Markdown

Before a commit, run `npx rumdl fmt` on the Markdown files of the commit. It wraps them at 120 characters, as
`.rumdl.toml` configures it.

`pre-commit.sh` is this repository's own `pre-commit` hook. On the host it refuses a commit while rumdl reports a staged
Markdown file. Git copies no hooks, so each clone links it once, after `npm ci`, from the root of its main work tree:

```sh
ln -sf "$(git rev-parse --show-toplevel)/pre-commit.sh" "$(git rev-parse --git-path hooks)/pre-commit"
```
