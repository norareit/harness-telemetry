# 0022 Tokens and cost per unit and role

## Context

The human builds software with AgentRite, where several agents on several harnesses work on one unit, and wants to see
what each unit cost, per role and per session, in tokens and in dollars. The stored usage cannot tell it: three of the
five harnesses record no branch, the work before a unit's approval is on the default branch, and the role is recorded
by some harnesses and not by others.

Since release 9.5.0, a run of `npx agentrite log` that leaves an entry, and finds the session of exactly one harness in
its environment, appends a line to a trace in the home it runs in, which names that session, the unit and the role.
Every role runs that command, so the trace ties a session to its unit and role. The form of the trace is entry C32 of
the kit's `CONTRACTS.md`, described in "The session trace" of its `COMMANDS.md`.

The division by session, project and time below was tried on 2026-12-13, by reading the stored usage of the desktop
client and the traces of the host and of one sandbox. Every line of a real session matched stored usage by its session
id, for all five harnesses, and the kit's unit 0171 came to $14.35 over nine sessions, from its specifier to its
review-merger. The comparison of the home in requirement 5 was not tried, since no stored usage names its home.

## Requirements

1. The agent reads the trace of the home of the user who runs it and of every home that `homes` resolves to, at
   `.local/state/agentrite/.session-trace/trace.jsonl` in that home. A home without a trace is no error.
2. A line of the trace with `version` 1, a role, a unit and a session of one of the five harnesses gives one label: the
   harness under the name the agent stores, the session, the time, the project, the unit, the variant, the role, and the
   device and the home the trace is in. The project of a line in the user's own trace is its `project`, resolved as the
   project of usage is. The project of a line in an extra home's trace is the one the home's usage is filed under,
   whatever the line says.
3. A line without a role gives no label. Neither does a line of another `version`, one with an unknown harness and one
   that is not of the contract's form, and none of these stops the sync or the reading of the lines after it. A field
   the contract does not name is ignored. A last line without a line feed is left for a later sync.
4. A label is stored once, however often its line is read, while the same line in the traces of two homes gives two
   labels. A label is kept when the trace it came from is removed. Labels are written to the local archive and shipped
   to Postgres as reads are, `restore-archive` restores them and `compact-archive` keeps them.
5. A label applies to a usage event only when the event is of the label's harness and session, the event was read from
   the home the label's trace is in, on the label's device, and the event's project is the label's. So no line in the
   trace of an extra home labels usage of the user's own sessions or of another home, also where both are filed under
   one project. The home an event was read from is recorded with it, whatever the flag of requirement 17 says, and is
   kept by the archive and `restore-archive`. An event stored before this unit gets its home at the first sync with the
   flag enabled, as far as the harness still holds the session. An event whose home is not known is unattributed.
6. A usage event belongs to the first label that applies to it whose time is at or after the event's, and, when every
   label that applies is earlier, to the last of them. Of labels with the same time, the same one is taken every time.
   An event to which no label applies is unattributed. An event belongs to at most one label, so no usage is counted
   twice.
7. A label that arrives after the usage it applies to was stored and shipped attributes that usage, and so do the labels
   of the traces already on disk at the first sync with the flag of requirement 17 enabled, for events whose home is
   known. No stored token count, price or project changes by it.
8. A dashboard of its own shows the units. It has a selector of the project, a selector of the unit, a selector of the
   role, and a selector of the cost. The selector of the role takes one or more of the roles of the stored labels, or
   all of them, its default. The selector of the cost offers the list price, its default, and every scenario stored in
   Postgres. With the list price the cost is the stored cost of the event, and with a scenario the stored cost of the
   event under that scenario. A project is the last segment of the stored project, as on the other dashboards. In
   requirements 8 to 12 and 18, a unit is one project, one unit name and one variant or none: each variant is a unit of
   its own with its own usage alone, and usage whose label has no variant is of the unit without one.
9. For the selected projects, the dashboard lists every unit that has usage of the selected roles in the chosen time
   range, with its project, its variant or that it has none, the number of sessions, the tokens and the cost. These are
   of all the unit's usage of the selected roles, also where part of it lies outside the range.
10. For the selected unit and roles, the dashboard shows the tokens and the cost per role, harness and model, and per
    session and role, with the session's harness, its models, its id and the time of its first usage for the unit. Each
    of the two adds up to the unit's row of requirement 9.
11. For the selected projects, the dashboard shows per project the tokens and the cost in the time range that belong to
    a unit and those that are unattributed. The selector of the role does not change them.
12. Where a scenario holds no price for part of the usage a figure sums, the dashboard shows beside the figure how many
    of its events have none. Where it holds a price for none of that usage, the dashboard shows that there is no price,
    and not a cost of 0.
13. `doctor` has a check of the traces. It gives per trace the number of labels, how many of them name a session with no
    stored usage from that home, and the number of lines left out, per reason of requirements 3 and 14. It fails, naming
    the trace, when one is there and cannot be read or is refused by requirement 14, and when a line holds another
    `version` or an unknown harness. It does not fail on a line that is no JSON: the contract allows for none, but a
    write that is cut short can leave one. `doctor`'s check of the Postgres schema covers what this unit adds to it.
14. The trace of an extra home is untrusted input, under the rules for such a home's files: it is read only when it is
    a regular file whose real path lies in the home, and a line whose values are outside the bounds the agent sets on
    a home's text and times gives no label.
15. The README describes the trace the agent reads, what a label is, how usage is divided among the labels of a session,
    the new dashboard, the check of `doctor`, the flag, the command with its document, and the limitations below.
16. Unit tests that touch no real home cover requirements 1 to 7, 13, 14, 17 and 18, among them: a line of an extra home
    that names a session of the user's own, with both filed under one project; a session with labels of two units and of
    two projects; a label that arrives after its usage; usage recorded with the flag disabled; the same line in the
    traces of two homes; labels and homes after `restore-archive`; and a trace that is a symbolic link out of its home.
    The whole is checked against a copy of real data and not against the live installation.
17. The agent expects a second feature flag, `units`, under the rules unit 0015 set for a flag. It covers requirements 1
    to 7, 13 and 18, but for the recording of the home of an event in requirement 5. With it disabled:
    - a sync opens no trace and stores no label, and its output says so in place of the number of labels it stored. It
      records usage, and its home, as it does with the flag enabled
    - `harness-usage units` refuses as `harness-usage reads` does with its flag disabled
    - `doctor` leaves out the check of the traces
    - nothing stored is removed: the labels stay, those already queued are shipped, and `restore-archive` and
      `compact-archive` treat them as with the flag enabled

    The first sync with the flag enabled, also after syncs with it disabled, stores the labels of the traces on disk.
    The example configuration holds the flag as `false`, and its comment says what the flag turns on.
18. `harness-usage units --since <time>` prints, from Postgres and for every device, the JSON document described below,
    with every unit that has usage at or after `<time>`, and exits with 0. The figures are of the whole unit, and are
    those the dashboard shows for it with all roles selected. A time that is missing or not valid, and a Postgres that
    cannot be reached, end it as they end `harness-usage reads`. (was BTR2)

## The document of `harness-usage units`

```json
{
  "version": 1,
  "since": "2026-12-01T00:00:00Z",
  "units": [
    {
      "project": "example",
      "unit": "0123-export-to-csv",
      "variant": null,
      "tokens": 1840200,
      "cost_usd": 2.62,
      "scenarios": { "all-on-one-model": { "cost_usd": 3.1, "events_without_price": 0 } },
      "usage": [
        {
          "role": "reviewer",
          "harness": "opencode",
          "session": "ses_1",
          "model": "gpt-6.2",
          "started": "2026-12-02T09:15:00Z",
          "tokens": 1840200,
          "cost_usd": 2.62,
          "scenarios": { "all-on-one-model": { "cost_usd": 3.1, "events_without_price": 0 } }
        }
      ]
    }
  ]
}
```

* `project` is the last segment of the stored project, as on the dashboard, and `variant` is `null` for the unit
  without one
* `usage` has one entry per role, harness, session and model, and its entries add up to the unit's figures. `started` is
  the time of the entry's first usage
* `cost_usd` is the list price. `scenarios` holds, for every unit and every entry, each scenario stored in Postgres by
  its name. `events_without_price` is the count of requirement 12, and the `cost_usd` of a scenario is `null` where it
  prices none of the events
* A field this document does not name may be added without a new `version`. A change to a field it names raises it

## Decisions

- **Usage.** The human, as the one user, opens the dashboard to see what a unit cost and which role, harness and model
  it went to, or runs the command to use the same figures in a script. The requirements hold for sessions for which
  `agentrite log`, from release 9.5.0 on, wrote a line to the trace, on a device that runs the agent of this unit, in
  the user's own home or in a home listed under `homes`.
- **What it defends against.** The trace of a sandbox is written by an agent that may have been misled. Such an agent
  can mislabel the usage of its own home and nothing else, by requirement 5. That it can write false usage into its own
  home, and what the README says of an event whose ids a home repeats, stays as it is. The user's own trace is trusted.
- **The home is compared, and not only the project.** A sandbox home is filed under the project's real path, as the
  user's own sessions in that project are, so a comparison of projects alone would let a sandbox label the user's own
  sessions. Which home usage was read from is not stored today. It is recorded with the flag disabled too, since it
  tells nothing of AgentRite, and enabling the flag later then attributes what was recorded in between. How it is
  recorded is for the plan.
- **The project is compared too.** One session can log for units in two repositories, whose units have numbers of their
  own. Without the comparison the usage of one project would go to a unit of the other. This also drops the 12 lines a
  test of the kit wrote to the user's trace before the kit's unit 0171 fixed it. The limitation that follows: in
  the user's own home, a session that works on one project from another project's directory is unattributed, until it is
  retagged to the project it logged for, with the script the project has for that.
- **Usage is divided by time.** A role mostly logs when it has done its work, so the work before an entry belongs to it.
  Rejected: counting the whole session under each of its labels, which counts usage twice. The limitation: the division
  is approximate for a session with several labels, as its last words on one unit fall to the next. A session of the
  orchestrator has one unit and one role, and is exact.
- **A line without a role gives no label.** Such a line is mostly an agent recording a decision of the human, and would
  take the usage before it from the role that did the work. The limitation: a session that logs only without a role is
  unattributed.
- **Labels are kept beside the usage and not written into it.** A label comes after the usage it applies to, often after
  that usage was shipped. The usage stays as its harness recorded it.
- **`role` of a label and `role` of a usage event are two things.** The second is what the harness records, and stays.
  The dashboard of this unit uses the first, which all five harnesses have. The existing dashboards do not change.
- **Harness and model are those of the usage.** The line's `author` holds a model too, but it is what the agent typed.
- **What this project knows of AgentRite** is the trace's path and the form of its line, and nothing else: no branch
  name, no `record.md`, no list of roles. Unit 0012 made any knowledge of AgentRite a non-goal. That is given up for
  this contract alone, since no harness records the unit.
- **A unit is shown whole.** A unit cut off by the time range would show a cost it never had. The unattributed remainder
  has no unit to be whole, so requirement 11 is of the range.
- **Each variant has a row of its own.** The variants of a unit can then be compared, and no usage is counted twice.
  What they share, as the spec and its review, is in the row without a variant. Rejected: adding the shared work to each
  variant, after which the rows add up to more than was used, and one total per unit, which hides the comparison.
- **The role narrows the units, and not the remainder.** With one role selected, the list compares what that role cost
  in each unit, and with all of them it shows whole units. Unattributed usage has no role, so a role selected there
  would always show a remainder of nothing.
- **The list price is the default.** It is what the model that ran would have cost when it ran. A scenario answers what
  the same tokens would have cost on another model, with the limits the README gives for such a comparison.
- **Behind a feature flag, `units`.** Someone who uses this project without AgentRite is not to be bothered by what
  only AgentRite's users have, and the human made that a rule of the project, in `AGENTS.md`. So the example
  configuration, which an installation copies, holds the flag as `false`, though it enables `reads`. What such a user
  still meets: `doctor` fails after the upgrade until the file holds `false`, as unit 0015 decided for every flag.
- **The server is not behind the flag**, as in unit 0015, since a flag is of a device. The dashboard is there for
  everyone and shows all usage as unattributed where there are no labels, and the check of the Postgres schema holds for
  every device.
- **The command takes a time and nothing else**, as `harness-usage reads` does. One unit or role is picked from the
  document by the script that reads it. The document leaves out the unattributed remainder, which is of no unit, and
  gives one total of tokens, as the dashboard does.
- **A dashboard of its own**, as unit 0017 decided for the runs: its selectors are of no use on the other two.
- **Limitations, accepted:**
    - Usage from before release 9.5.0 is unattributed, and so is that of a session without a line in the trace: it never
      logged, or the kit found no session or those of several harnesses, or could not write the line, which nothing
      reports. The remainder of requirement 11 holds it, so a range that starts before that release shows a large one
    - Usage does not tell the rounds of a review apart: an orchestrated role keeps one session over its rounds
    - A subagent that logs may be traced under its parent's session, or under an id the usage does not have. The kit did
      not test it
    - The usage of a subagent in OpenCode and Antigravity is stored under a session of its own and is unattributed, see
      BTR1. In the other three harnesses it is part of the session that started it and gets its label
    - Copilot CLI is neither traced by the kit nor read by the agent
    - Two projects whose paths end in the same segment are shown as one on the dashboard and in the document, and so are
      units of theirs with the same name. In return a project that is worked on from two devices is one project
    - In the user's own home, a session that logs only from a temporary copy of the project is unattributed, since the
      line names the copy. Once it also logs from the project, its usage goes to the labels of those lines. In an extra
      home such a line gives a label as any other, since requirement 2 does not use the project it names
    - An event stored before this unit, whose session is left only as a copy in an extra home, gets that home

### The checklist for harness sources

Of [`docs/harness-checklist.md`](../../docs/harness-checklist.md). The trace is no source of usage, and the items are
answered for it as an input:

* **Where (1).** Requirement 1. `doctor` finds the traces as the sync does
* **One event (2) and records that differ (3).** One label per line, requirement 2. A line is never changed
* **Identity (4).** Requirements 2 and 4. Two lines that are equal in every field of the label are one label. A home
  reached twice is read once, under the rule that holds for its usage
* **Records that are not usage (6).** Requirement 3
* **Timestamp (9).** The line's `time`, the same on every read
* **Project (10).** Requirements 2 and 5
* **Agent and sidechain (11).** Unchanged
* **Incremental reading (12).** Requirements 3, 4 and 7. The kit only appends, but the user may remove the file at any
  time, after which a new one is read from its start
* **Retention (13).** The kit trims nothing. The archive keeps the labels when the file is removed
* **Versions (14).** Requirements 3 and 13. Another version is left out and named
* **Reading while the harness writes (15).** A line is appended whole, and one without its line feed waits
* **Extra homes (16).** Requirements 5 and 14
* **Credentials (17).** The trace holds none: unit names, session ids and paths
* **`doctor` (18), configuration (19), tests (20), README (21).** Requirements 13, 17, 16 and 15
* **Tokens, provider and model, billing and price (5, 7, 8)** do not apply: a label has none, and changes none

## Non-goals

- Tokens and cost per round of a review or per step of the orchestrator
- Units of before the trace, by matching the times in their records or the names of their branches
- A change to the trace or to the kit
- A change to the other two dashboards, or to `harness-usage reads` and its contract
- Applying the change to the server and the live installation, which is the human's step

## Beyond the request

1. The usage of a subagent in OpenCode and Antigravity goes to the label of the session that started it. It costs
   recording the parent session of those events, for two sources, with a column and a migration. Without it that usage
   shows in the unattributed remainder: since 2026-11-01 on the desktop client, $5.84 of OpenCode's $216.94 and $0.06
   of Antigravity's $65.70.
2. BTR2: taken, now R18
3. The tokens on the dashboard split by kind: input, output, reasoning, cache read and cache write. It costs wider
   tables. Without it one total is shown, most of which is cache reads, so the cost says more than the tokens.
