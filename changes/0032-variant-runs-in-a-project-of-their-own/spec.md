# Variant runs in a project of their own

## Context

A unit of AgentRite can be run in several variants, each a run of the unit on a branch of its own. The maintainer ran
many variants of two units of one project within a week, to compare models, and all of that usage is filed under the
project itself. The outbox of the device that ran them holds, for that project:

* Read from its 164 variant homes: 33,336 events in 563 sessions, 1,266.52 USD, from 2026-12-19 to 2026-12-26, with
  2,713 labels and the 2,988 reads of those sessions. No session there has events in another home
* Read from the project's own sandbox home, on 2026-12-27 and 2026-12-28: 55 sessions with 1,093 events and 64.31 USD
  that ran as variants. Each has a label that names a variant and no label that names none
* Everything else of the project: 12,415 events and 973.07 USD

So more than half of what the dashboards show as work on the project is a comparison of models, and the project's own
figures cannot be read from them.

Nothing that exists moves this usage. The script that files sessions under another project takes session ids, accepts
only a repository root as the target, and moves events alone. A label keeps the project it was first stored with, and
an event belongs to a label only when both have the same project, so events moved alone would lose their unit, variant
and role on `harness-units`. A read has a project of its own too, by which the table of the files read most on
`harness-runs` selects.

## Requirements

- R1. A command of the kind of the scripts that retag and reroot, given a source project and a target project, moves the
  variant usage of the source project in the device's store to the target project. Variant usage is:
    - Every event filed under the source project that was read from a variant home: an extra home whose directory lies
      directly in a directory named `variants`
    - Every event filed under the source project that was read from another extra home and whose session, by harness and
      session id, has in that home at least one label that names a variant, whether that label is filed under the source
      or, after an earlier move, under the target
    - Every label filed under the source project whose trace is in a variant home, and every label of a session of the
      second kind in its home
    - Every read filed under the source project whose session, by harness and session id, has an event that this run
      moves or that an earlier move filed under the target
- R2. The target project is stored as it is given, with `~` expanded. It need not be a directory or a repository. The
  source and the target are arguments, and the command holds no project name of its own
- R3. The move changes the project of those records and nothing else. Of a moved record no token count, cost, rate,
  time, device, home, session, unit, variant, role, logged project or path changes. The numbers of events, labels and
  reads in the store are the same before and after, and so are the sums of cost and of each kind of token over the
  source and the target together. No record of another project, of the device's own home or of another device changes
- R4. After the move the parts of the local store agree, as after the existing retag:
    - A sync that reads the same sources again appends no line to an archive and stores no label a second time
    - A backfill leaves every moved record under the target
    - What `restore-archive` restores from the archive holds every moved record under the target
- R5. After the move and one sync, on the server:
    - Every moved event, label and read is stored under the target, and no label of the moved ones is left under the
      source
    - Every moved event belongs to the label that the rule of "How usage is divided" gives, and no event names a label
      that is not stored. Where a run moves a session none of whose records an earlier run moved, that label names the
      unit, variant and role the event had before the move, but for an event whose session has two labels of one time,
      see the decisions. Where a run moves records stored later for a session moved before, the rule over all labels of
      the session under the target governs, and an event may belong to another label than it did under the source, or to
      one where it had none
    - The stored sums of the scenarios equal the sums worked out from the events and their scenarios, as unit 0029
      requires
    - This takes no migration and no SQL by hand
- R6. Without `--apply` the command writes nothing, on the device or on the server, and prints what it would move: per
  home the events, sessions, labels, reads and cost, and the totals. With `--apply` it moves them and prints the same
- R7. Run again after a move, the command moves nothing and says so. Run after new variant usage of the source project
  was stored, it moves that usage and nothing else. That includes what was stored later for a session moved before: an
  event, a label or a read of it under the source
- R8. The command writes nothing and exits with an error that names the cause when `features.units` is disabled, when
  the source and the target are the same, and with `--apply` when Postgres cannot be reached
- R9. No check of `doctor` fails because of the moved records where it passed before, for a target as the supported
  usage has it
- R10. The README describes the command beside the other repair scripts, with the steps around it: stopping the timer,
  the copy of the data directory, the dump of the server, the run without `--apply`, the run with it, and the sync. Its
  section on extra homes says how to file the variant homes of a project under a project of their own from the first
  sync on, with the `homes` entry for it, and that changing an entry moves no stored event
- R11. Tests cover which records are variant usage, among them a session of the second kind beside a session in the same
  home with no label that names a variant, the agreement of the local store of R4, R5 against a throwaway Postgres, and
  R12 for a sync and for a backfill
- R12. A read that is stored keeps its stored project when it is read again, in a sync and in a backfill, as a stored
  event does. The project of a read not stored yet is derived as before. This holds for every read, moved or not, and
  the README says so where it says it of events

## Decisions

- **The home and the label say what a variant run is, not the branch.** A variant's branch holds `--`, but the branch is
  not stored for every harness: Junie and Antigravity, two of the four harnesses in these runs, store none. The checkout
  a run started from is not stored at all. The home is stored with every event, and the sandbox gives each variant a
  home under `variants`. The runs of the last two days used the project's own sandbox home, where only the label tells a
  variant run from the project's other work, hence the second kind of R1
- **A session of the second kind moves whole.** Every one of the 55 found has only labels that name a variant. A session
  with both kinds of label would move with all its events and labels, and that is a limitation: none exists, and telling
  its events apart would need the attribution, which only the server works out
- **The labels move, as an exception to the rule that a label never changes.** The human chose this over events that
  lose their unit. The exception holds for this command alone. The project is part of a label's key, so a moved label
  has a new key, and the key by which a line read again is known, which holds the logged project, stays as it is
- **The reads move with their sessions,** since the table of the files read most on `harness-runs` would otherwise count
  the reads of the variants under the source project
- **The target is a text and not a repository root.** No checkout of that name exists. The dashboards show the last
  segment of a project, so a target beside the source, with `-variants` after its name, reads as a project of its own,
  and a `homes` entry can file later variant homes under the same text
- **A stored read keeps its project, as a stored event does.** A read took the project of its home's entry again every
  time it was read, in a backfill and in the reading again that OpenCode does at its watermark, so a moved read would
  have gone back to the source. Not moving the reads was rejected, since the table would then count the reads of the
  variants under the source project. The rule is the one events have, and it holds without AgentRite, so it is behind no
  flag beyond `features.reads`, which reads have already
- **Among labels of one time the role shown may change.** Of two labels of one session with the same time, the server
  takes the one with the lower key, and a moved label has a new key. A moved event of such a session can then belong to
  the other of the two, which is a label of the same session, home and time. This is a limitation: both follow the rule.
  The trace holds the order in which the two lines were written, but a stored label holds only its time
- **A session brought together again is divided as one.** Between two runs the later records of a moved session lie
  under the source, apart from its labels under the target, and are divided there by the labels beside them alone. Once
  the next run has moved them, the rule sees every label of the session, which is how the session would have been
  divided had it never been split. So that result governs, and not the one of the time in between
- **The command works on the server too.** The sync ships a changed event and read and adds a label with a new key, but
  removes none, so the old labels would stay. The plan decides what the command does on the server and what the sync
  does, within R5
- **Supported usage.** The maintainer runs the command on the device whose agent read the homes, with the timers stopped
  so that no sync runs beside it, with `features.units` enabled, Postgres reachable and a copy of the data directory and
  a dump of the server made first. Undoing a move is restoring those. The command trusts the stored homes and labels as
  the sync that stored them did, and defends against nothing further. Four cases are outside this usage, and what the
  command does with them is not defined:
    - A session whose events were read from more than one home. A read stores no home, so its session alone says whether
      it moves, and the reads a per-home count holds are those of the sessions of that home
    - A target that is a path inside a repository without being its root, which the check of `doctor` on project roots
      takes for a subdirectory. The target is a name, or a path that lies in no repository or is a repository's root
    - A home whose usage was filed under the target at one time and under the source at another, where two labels that
      differ only in their project would become one
    - A store and a server that do not agree when the command runs. They agree when a sync completed after the last
      record was stored and left nothing queued, and the server holds every record that the store holds as shipped, as
      the sync shipped it: none was changed or removed there by hand, and the server was not restored from a dump older
      than what the store shipped. For a record on which they differ, R3 and R5 promise nothing
- **The flag is `features.units`.** Variants and labels exist only with AgentRite, so the command does nothing without
  the flag. Beyond R12 no sync and no other command changes

## Non-goals

- Filing variant usage under another project when it is stored. Later variant homes are filed by a `homes` entry, which
  is the human's change to the device's configuration, and later variant runs in a project's own sandbox home by running
  the command again
- Sessions of the device's own home, also those on a branch whose name holds `--`
- A move for every project at once. The command takes one source project per run
- A command that undoes a move
- Any change to a dashboard, a migration or a view

## Beyond the request

1. Filing variant usage under `<project>-variants` at the first sync, without a `homes` entry and without the command.
   It would change how a project is chosen when an event is stored, and a label can arrive after its events, which keep
   their project, so it needs a rule for moving stored events on a later sync. Without it, the `homes` entry covers the
   variant homes, and the variant runs in a project's own sandbox home stay under the project until the command is run
   again
2. A selector on `harness-usage` that leaves projects out. It would put a fourth selector in every panel's query of a
   hand-formatted dashboard. Without it, the move alone separates the two, each as a project in the panels that group by
   project
