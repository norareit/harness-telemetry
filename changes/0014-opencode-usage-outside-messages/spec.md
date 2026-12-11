# OpenCode 2 usage recorded outside its messages is counted

## Context

The OpenCode source of plan 025 (`changes/history-025-*`) records one usage event per assistant message: a `message`
row of the 1.x tables, or a `session_message` row of type `assistant` of the 2.x tables whose id is not also in
`message`. `doctor`'s "opencode reconciliation" check holds the sum of those messages against the rollup columns of
each session, `tokens_input`, `tokens_output`, `tokens_reasoning`, `tokens_cache_read` and `tokens_cache_write`: of
`session` for 1.x, and of `session_v2` for every 2.x session. Plan 025 was written against OpenCode 2.4.2. The client
now runs OpenCode 2.4.5.

### Observed behavior

On the client on 2026-12-11, against its live OpenCode database, read only, `harness-usage doctor` fails the
"opencode reconciliation" check with `2.x: 403/434 sessions reconcile`, the first mismatch being a session whose
assistant messages sum to 7,377 input and 15 output tokens against a rollup of 7,854 and 64.

The 401 sessions that OpenCode 2 converted from 1.x all reconcile. The 31 mismatches are all among the 33 sessions
that exist only in the 2.x tables, every one of them created by OpenCode 2.4.5. In every mismatch the rollup exceeds
the message sum in one or more counters and falls short of it in none, so these tokens are in the rollup and in no
event the agent records:

* 30 sessions have a title OpenCode generated and nothing else unusual. Their rollup exceeds the message sum by
  roughly the size of one title request: about 448 input and 10 output tokens for `openai/gpt-6.2-sol`, and about 477
  input and 35 to 70 output tokens for the local `llamacpp` models, where the input shows in some sessions as about 473
  cache-read tokens and 4 input tokens instead
* One session has a generated title and also one compaction. Its rollup exceeds the message sum by 1,885 input, 8,767
  output and 124,811 cache-read tokens. Its `compaction` row of `session_message` holds the summary and no tokens
* The two sessions that reconcile are the two with no title, whose first request did not get as far as one

OpenCode's `cost` is 0 for every message and every rollup of these sessions, so a gap in cost could not be observed.

### Expected behavior

Every token OpenCode 2 adds to a session's rollup is recorded as usage, and the "opencode reconciliation" check passes
on this database: 434 of 434 sessions reconcile for 2.x, and the 1.x part as before.

### Steps to reproduce

1. On a machine with OpenCode 2.4.5, start a new session and send one prompt, so that OpenCode generates the session's
   title
2. Run `harness-usage doctor --only "opencode reconciliation"`
3. The check fails for the new session: its `session_v2` rollup exceeds the sum of its `assistant` rows by the title
   request's tokens

### Root cause

Established from the database and from the code of the installed OpenCode 2.4.5, whose bundle holds its JavaScript as
text; the sessions above are the reproduction.

OpenCode 2.4.5 makes three kinds of model request that are not an assistant message of the session: the title of a
session, a compaction's summary, and a session generation request. For each it publishes the event
`session.usage.recorded`, whose schema is the session id, a `source` of `title`, `compaction` or `generate`, the cost
and the tokens, and which names no model. Its projection into the database adds the cost and the tokens to the
`session_v2` row, `tokens_input = tokens_input + tokens.input` and so on for each counter, and leaves the row's
`time_updated` as it was. The projection of the session's messages ignores the event, so no `session_message` row and
no `session_part` row carries those tokens. A compaction is stored as a `session_message` row of type `compaction`
with its summary and without tokens.

Nothing else in the database keeps them: the `event` table is empty on this machine, and the `job` table has no row
for the example session. So the rollup is the only place the usage of these requests exists, and it exists there as a
sum per session, with no split by source, no model and no time.

The 1.x tables are not affected: 1.x stored a compaction as an assistant message with its tokens, and its rollup is
the sum of the assistant messages. A converted session reconciles because the conversion computed its rollup from its
messages, and it shows the gap only once OpenCode 2.4.5 adds a compaction or a generation request to it.

The rollup is only ever increased in 2.4.5: the only statements that set it are this increment, the conversion's sum
of a session's messages, the 1.x synchronisation, and a zero on creation. Whether a forked session's rollup starts at
zero while it holds copies of its parent's messages was not checked.

### Fix

The source records, for each 2.x session, the part of its rollup that its messages do not account for: the rollup
less the sum of the messages it records for that session, which is what the check computes today. That remainder is
one usage event of the session, kept current as the rollup grows. `doctor`'s check sums the same events, and fails
only where the messages hold more than the rollup.

## Requirements

1. For each `session_v2` session whose rollup exceeds, in at least one counter, the sum of the messages the source
   records for it, and falls short of it in none, the source records one further usage event: the session's
   remainder. Its tokens are, counter by counter, the rollup less that sum, mapped to the event's fields as a 2.x
   message's tokens are: `input`, `output` exclusive of reasoning, `reasoning`, `cache read`, and `cache write` as the
   5-minute cache write. A session whose remainder is zero in every counter has no such event.
2. The remainder's event has the session's `session_id`, `run`, `role`, `project` and `is_sidechain`, derived as for
   the session's messages, an `agent` of null, and a `message_id` derived from the session id alone that no OpenCode
   message id can equal. It is the same on every read of the same database, in a `backfill`, and in an extra home.
3. The remainder's provider and model are those of `session_v2.model`, and when that is absent or not readable, those
   of the session's latest assistant message that names a model. It is priced at ingest as a message of that model
   is, under the source's `billing`.
4. The remainder's `ts` is the session's `time_created`, so that a re-read gives the same value.
5. A sync after the rollup of a session has grown records the larger remainder as a change of the stored event, also
   when the session's `time_updated` did not move, as it does not for a title. A sync in which no session's rollup or
   messages changed records no new and no changed event.
6. The first sync after the fix records the remainder of every session already in the database, the 33 sessions above
   included, without a `backfill`.
7. A session whose messages hold more than its rollup in any counter gets no remainder event.
8. Every extra home's OpenCode database is read for remainders as the client's own is, and a `session_v2` row takes
   part only when its id is text and each rollup counter is an integer JavaScript can represent; a row that fails is
   left out without ending the read.
9. `doctor`'s "opencode reconciliation" check sums, per 2.x session, the messages and the remainder the source records
   for it, with the same function, and fails for a session whose messages hold more than its rollup in any counter.
   Its detail states, besides the count of sessions that reconcile, how many sessions have a remainder and the sum of
   their remainders' tokens. On the client's database as of 2026-12-11 it passes, with 434 of 434 sessions for 2.x.
10. The 1.x part, the sessions that reconcile today and the events already stored are unaffected: no stored event
    changes key, and a session whose rollup equals its messages' sum gets no event.
11. Unit tests, which touch no real home and pass with an empty `HOME`, cover a session with a title's remainder, one
    whose remainder grows between two syncs, one with no remainder, one whose messages exceed the rollup, a converted
    session that gains a remainder under 2.x, a row of a home with a malformed rollup, and the doctor check on each. A
    regression test builds a 2.x database whose rollup exceeds its messages as the example session's does, and fails
    without the fix: the sync records no remainder and the check fails.
12. A copy of the client's OpenCode database, not the live one, synced into a throwaway store, records for each of the
    33 sessions that exist only in 2.x events whose tokens sum to its rollup, counter by counter, and `doctor` run
    against the copy passes its "opencode reconciliation" check. The record names the copy, the machine and the
    figures.
13. The README states that OpenCode 2 adds the usage of a session's title, compaction and generation requests to the
    session's rollup and to no message, that the source records it as one event per session with the rollup less the
    messages, under the session's model and at its start, and what the check now compares.

## Decisions

* **Usage supported.** The maintainer, on the client and in the extra homes, compares harnesses and models by what
  they cost. The requirements hold for OpenCode 2.4.5 databases, with or without a 1.x part, read while OpenCode runs.
  An extra home's database is untrusted input as for the other sources: a malformed row is left out, and nothing in it
  can make the read fail or read beyond the database.
* **The remainder, not a reconstruction of each request.** The database keeps the usage of these requests only as a
  sum in the rollup. The event that publishes them is not kept: the `event` table is empty here, so reading it was
  rejected. Reading OpenCode's logs was rejected for the same reason, and because they are not the database the source
  reads. One event per session is the finest grain the data allows.
* **Record it rather than only explain it in `doctor`.** A check that accepts a rollup larger than its messages
  passes on this database, but leaves the usage unrecorded, and the remainder of the one session with a compaction is
  over 135,000 tokens. Teaching `doctor` to accept the gap was rejected: the gap is the usage the tool exists to count.
* **The session's model.** The event names no model, and neither does anything else in the database. A title request
  uses the model of OpenCode's `title` agent, which is `small_model` when the configuration sets one and is otherwise
  not established; the client's configuration sets none. A compaction uses the session's model. `session_v2.model` is
  the session's current model, so the remainder is priced at it. Where a title model, or an earlier model of a session
  that switched, differs from it, the remainder is priced at the wrong model's rate: recorded as a limitation.
* **The session's start as `ts`.** The rollup has no time of its own, and its `time_updated` does not move when a
  title's usage is added. The session's `time_created` never changes, so a re-read does not report the event as
  changed. A compaction late in a long session is dated at its start: recorded as a limitation.
* **No remainder where the messages exceed the rollup.** That is a change of OpenCode's format or a fork's copied
  messages, not usage, and a negative count would subtract usage that was recorded. `doctor` reports it instead.
* **No split by source.** The `source` of a request is not stored, so the remainder of a session with a title and a
  compaction is one event. A role or an agent such as `title` would claim a split the data does not have, so `agent`
  is null.
* **Recomputed for every session on each sync.** A title's usage does not move the session's `time_updated`, so a
  watermark on the session would miss it. How the recomputation is bounded is left to the plan.
* **Checklist items not changed by this unit.** The rows read for messages and their dedupe, the reading of the read
  tool's parts, retention, the read-only open, the credentials in the database and the source's configuration entry
  stay as plan 025 and unit 0012 left them: the remainder is read from the same database, in the same read-only
  open, under the same `sources.opencode` entry and its `enabled`, path and `billing`, in the client and in every
  extra home. OpenCode deletes a session's rows with the session, and a remainder already stored stays stored, as a
  message's event does.

## Non-goals

* Splitting a remainder into title, compaction and generation requests, or giving each its own time or model.
* Recovering the cost of a request from OpenCode's `cost` figures: the event is priced from the price table, as every
  OpenCode event is.
* OpenCode 2.4.2 or another 2.x release than 2.4.5. No session of this database was created by another, and a release
  that changes how the rollup is kept is a new unit.
* The tokens of a 1.x title request, which OpenCode 1 recorded nowhere.

## Beyond the request

1. A `doctor` warning when a session's model changed during the session, so that a remainder priced at the session's
   current model can be read with care. It costs a query of the `model-switched` rows. Without it, a session that
   switched has its remainder priced at the last model with nothing saying so; one such row exists on this machine.
2. A `harness-usage` report or dashboard figure of remainders apart from message usage. It costs a field on the event
   or a query on the message id, and a panel. Without it, a remainder counts with the session's other usage and cannot
   be told from it in the dashboard.
