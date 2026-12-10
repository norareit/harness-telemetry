---
kind: task
status: implemented
timestamp: 2026-12-10T13:10:10Z
---

# 0013 A spec-reviewer role

## Task

Install the spec-reviewer role of the AgentRite repository in this project, as a role of the project's own. The kit's
package does not ship it: it is one of the AgentRite repository's own roles, and the kit's `SETUP.md`, in "Adding a
role", gives every step of adding such a role. The role reviews the spec of a `draft` unit, or the record of a `draft`
task, before the human approves it, sets no status and blocks nothing.

The work:

* `extra-roles/spec-reviewer.md` is a verbatim copy of `extra-roles/spec-reviewer.md` of the AgentRite repository at
  commit `83852077`, the last change to it that release `v9.1.0` holds. It lives in a directory of the same name as in
  that repository, so that its links to `../node_modules/agentrite/process.md` resolve unchanged. From then on the file
  is this project's, and does not follow later changes to the original
* `agentrite.json` names it in `roles` as `"spec-reviewer": "extra-roles/spec-reviewer.md"`, after `review-merger`
* `npx agentrite refresh` writes its wrappers in the five harness directories `AGENTS.md` lists, and its line in
  `.agentrite/instructions.md`
* `AGENTS.md`, which counts five roles in "Roles", counts six
* The table of "Project structure" in `README.md` gains an entry for `extra-roles/`, saying that it holds the
  project's own roles, which are not in the kit (was BTR1)
* `npm test` in `agent/` and `npm run check-changes` pass

## Decisions

* The copy is taken at `83852077`, and not from the head of the AgentRite repository. The head holds a later revision,
  from feature-0148, that is not in any release and that goes with a change to the specifier's role file that is not
  in `v9.1.0`, the kit this project installs: it reports a spec of a feature or a bug that does not state the usage it
  supports as a missing decision, which the installed specifier is not told to write. Taking the head would have the
  spec reviewer judge specs by a rule their writer never had. The revision at `83852077` matches the installed kit.
  Moving to the later revision is a unit of its own, together with the kit release that carries its specifier change
* The kit does not run the role at its moment: the human dispatches it, in a session or with
  `npx agentrite run spec-reviewer <harness> <unit>`. The orchestrator stays on the kit's definition, which has no
  step for it

## Beyond the request

1. BTR1: taken, now in the work above

## Log

- 2026-12-10T13:10:22Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote this record. A task: the kit's
  "Adding a role" gives every step, and the one choice, the revision of the role file to copy, is recorded under
  Decisions. Not checked: a run of the role in any harness. The status is left at `draft` for the human's approval
- 2026-12-10T13:11:08Z [human] approved the record. The status is `approved`
- 2026-12-10T13:12:17Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decision after the
  approval, took BTR1 into the work: the table of "Project structure" in `README.md` gains an entry for `extra-roles/`.
  The status stays `approved`
- 2026-12-10T13:14:00Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-10T13:14:35Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, built the task in 803dc44.
  `extra-roles/spec-reviewer.md` compared equal with `cmp` to the file at `83852077` of the AgentRite repository, and to
  the file at its tag `v9.1.0`. `npx agentrite refresh` wrote the five wrappers, each pointing at
  `extra-roles/spec-reviewer.md`, and the role's line in `.agentrite/instructions.md`, and a second run changed nothing.
  `AGENTS.md` counts six roles, and "Project structure" in `README.md` has a row for `extra-roles/`. On 803dc44,
  `npm test` in `agent/` passed 424 of 424 and `npm run check-changes` exited 0. Not checked: a run of the role in any
  harness. The status stays `in-progress` until the review
- 2026-12-10T13:16:28Z [human] reviewed the work on 803dc44 in place of the reviewer role and found nothing to change.
  Decided that the reviewer role does not review this unit
- 2026-12-10T13:16:46Z [human] set the unit to implemented by hand, on the human's own review at `803dc44` recorded
  above. `npx agentrite complete` refused for want of a review by the reviewer role, which the human decided this unit
  does not get. The status is `implemented`

## Amendments
