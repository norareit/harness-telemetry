# Plan: a checklist for harness sources

## What the record asks

The record's statements, numbered here so that each task can name the one it delivers:

* **R1**: `docs/harness-checklist.md` exists and holds a numbered list of what every unit that adds or changes a
  harness source answers in its spec
* **R2**: each item of the list names the history plans or units it was learned from
* **R3**: `AGENTS.md` has a rule under "Specific to this project" that a specifier writing such a unit, and a reviewer
  reviewing it, hold the unit against the list
* **R4**: the README's layout table names the new file

Holding the specs of units 0001 to 0003 against the list is outside the task, as the record says, and no task here
touches them.

## Approach

The work is documentation only: one new file and two edits. No code under `agent/` or `server/` changes.

The substance is the list. Its items are drawn from the history plans and unit 0004, and the list below maps each
item to the sources it was learned from, read for this plan on the tree at `ed5b9bc`. The implementer writes each item
as a question that a spec answers, in the project's own words, and checks every cited source before naming it: an
item cites only a plan or unit whose text shows the lesson. Where a check finds that a cited source does not show it,
the citation is dropped, and an item left with no source is dropped with a log entry in `record.md`. No item is added
that the list lacks unless the implementer finds it in a history plan or unit 0004 while checking, and then it is
logged too.

1. **Where the usage lives**: every place the harness writes usage, nested ones included, and how the files are listed.
   `doctor` lists them with the same function as the extractor. Learned from history-001 (sources table), history-006
   (move 3), 0004 (subagent transcripts, R6)
2. **What one event is**: the grain of the records, whether usage repeats across records, and the dedupe key. Learned
   from history-001 (finding 1), 0004
3. **Records that differ for one request**: whether records of one request can carry different usage, as while a
   response streams, and which one gives the event. Learned from 0004 (partial usage while streaming, R8 to R10)
4. **Identity**: where `session_id` and `message_id` come from, and that they stay the same across a re-read, a
   `backfill` and a conversion of the harness's format. The key holds neither project nor device. Learned from
   history-018 (accepted risk), history-025 (findings 2 and 5)
5. **Token mapping**: input, output without reasoning, reasoning whether separate or folded into output, cache read,
   cache write per TTL, and what a missing counter means. Learned from history-001 (finding 3, reasoning), history-002
   (bug B)
6. **Records that are not usage**: pseudo-models, requests the provider rejected with zero tokens, compaction calls, and
   rows of other roles. Learned from history-001 (`<synthetic>`), history-024, history-025 (findings 6 and 7)
7. **Provider and model**: the provider and model ids as the price table keys them, model names that carry a tier or
   variant, and whether the harness's own cost figure is usable. Learned from history-001 (finding 2), history-022,
   history-023, history-025 (finding 3)
8. **Billing and price**: the `billing` of the source, the price table it is priced from, priced once at ingest, and an
   override where the table has no entry. Learned from history-001 (pricing), history-002, history-004, history-022
9. **Timestamp**: which field gives `ts`, and that a re-read gives the same value, so the event is not reported as
   changed. Learned from history-025 (finding 5)
10. **Project**: the working directory as recorded, resolved to its repository root under the rule of the other sources,
    including a directory gone by the time of the sync and a worktree. Learned from history-008, history-014,
    history-015, history-017
11. **Agent and sidechain**: where `agent` and `is_sidechain` come from. Learned from history-001 (Claude Code mapping),
    history-017, 0004
12. **Incremental reading**: the cursor or watermark per file or database, whether the files are only appended to, a
    line not yet complete, one cursor per physical file when it is reached by more than one path, and that the first
    sync after the change reads what is already on disk. Learned from history-001 (cursor), history-018 (watermark per
    database), 0004 (R3, R5, findings C3 and S6)
13. **Retention**: whether the harness deletes its own files, and after how long. Learned from history-001 (finding 5),
    0004 (non-goals)
14. **Versions of the format**: how a change of the harness's format or schema is detected, how both are read during a
    conversion, and how nothing is counted twice. Learned from history-025
15. **Reading while the harness writes**: that the read is safe against a running harness, as a read-only open. Learned
    from history-001 (opencode.js), history-018
16. **Extra homes and untrusted input**: that the source is read in every extra home, that a file is read only when its
    real path lies in the home and it is a regular file, that a record passes the shape check before it takes part in
    the dedupe, which project a home's events get, and that the same input reached twice is read once. Learned from
    history-018, 0004 (R4, findings S3 and C1)
17. **Credentials in the data**: whether the harness's files hold logins, so that a copy of a home must stay private.
    Learned from history-025 (findings)
18. **`doctor`**: the check the source gets, and a reconciliation against a rollup where the harness keeps one. Learned
    from history-001 (dedupe regression check, reconciliation), history-006, history-025
19. **Configuration**: the source's entry under `sources`, with `enabled`, its path and `billing`, which apply to the
    homes too. Learned from history-018 (config)
20. **Tests and verification**: unit tests that touch no real home and pass with an empty `HOME`, a regression test that
    fails before the change, and a check against a copy of real data rather than the live installation. Learned from
    history-005, history-025 (verification), 0004 (R7, R11)
21. **README**: what the README states about the source: where it reads, the key, the mapping and its limits. Learned
    from history-018 (README), history-025

The list states what a spec answers and not what the answer is: a new source may answer an item with "does not
apply" and why.

## Files

* `docs/harness-checklist.md` (new): an opening paragraph saying what the list is for and who holds a unit against it,
  then the numbered list
* `AGENTS.md`: a new subsection under "Specific to this project"
* `README.md`: one row in the table under "Layout"

## Tasks

- [ ] 1. Write `docs/harness-checklist.md`. An opening paragraph says that a unit adding or changing a harness source
  answers every item in its spec, or says why an item does not apply, and that the specifier and the reviewer hold the
  unit against the list. Then one numbered item per item of the list under "Approach", in its order, each a question
  or a short set of questions, each ending with its sources as `(history-001, 0004)`. Check every cited source against
  its text before naming it, as "Approach" says, and log in `record.md` any citation or item dropped or added. No em
  dashes, lines of at most 120 characters, machines named by role only (R1, R2)
- [ ] 2. Add a subsection `### Harness sources` under "Specific to this project" in `AGENTS.md`, after "History". It
  says that a specifier writing a unit that adds or changes a harness source, and a reviewer reviewing one, hold it
  against [`docs/harness-checklist.md`](docs/harness-checklist.md), and that an item the spec neither answers nor
  declares not to apply is a gap in the spec. It does not restate the items (R3)
- [ ] 3. Add a row to the table under "Layout" in `README.md`, after the `changes/` row:
  `| docs/harness-checklist.md | what a unit that adds or changes a harness source answers in its spec |` (R4)
- [ ] 4. Check the three files: every line the task wrote or changed is at most 120 characters
  (`awk 'length > 120' docs/harness-checklist.md`, and the changed lines of the other two), the link in `AGENTS.md`
  resolves, and no em dash was added (`grep -n '—'` over the added lines) (R1, R3, R4)
- [ ] 5. Commit the three files as `task-0005 Add the harness checklist`, log the work in `record.md` and commit it,
  then run `npm run check-changes` and `npm test` in `agent/`, which must pass unchanged since no code changed
  (R1 to R4)

## Commit points

* After task 5: the checklist, the `AGENTS.md` rule and the README row in one commit, since the rule and the row both
  point at the file and none is coherent alone. The record's entry in a commit of its own after it
