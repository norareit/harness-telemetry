# Read Antigravity subagents and models other than Gemini

## Context

Unit 0003 reads Antigravity CLI (`agy`) usage and left two cases as known limits, because its data held neither:
subagents and models other than Gemini. Both were run since, with `agy` 1.5.28 and 1.5.30 on the desktop client.

* A subagent has a conversation database of its own, laid out as any other, and its usage is in that database only.
  Each of its generations holds two more entries in field 20: `parent_cascade_id`, the id of the conversation that
  started it, and `subagent_type`, as `research`. A conversation that is no subagent's holds neither. Nothing names
  one subagent apart from another of the same type
* A Claude generation is laid out as a Gemini one, with the same token counters, and `input_tokens` excludes the
  cache reads there too. Its model name ends in the effort of the session, as `claude-sonnet-5-5-low`. A Gemini
  name carries none. `agy` offers Claude Opus 5.5 and Claude Sonnet 5.5, and takes the efforts `none`, `low`,
  `medium`, `high`, `xhigh` and `max`

Today the reader records a subagent's generation as it records any other, with `agent` and `role` null and
`is_sidechain` false. It records a Claude generation under the name with the effort, which the price table does not
list. The six stored events of that kind are unpriced and costed at $0, and `doctor`'s check "no unpriced billable
events" fails on them. The
table lists `anthropic/claude-sonnet-5-5` and `anthropic/claude-opus-5-5`.

On 2026-12-12 the store held six such Claude events and the events of two subagents. The conversations of all of them
are still in the Antigravity home.

A `backfill` updates an event it reads with other values under its key, in the store and at the next ship in
Postgres, and prices it again only when its provider, model or token counts changed. This was checked on a copy of
the store for one event of each kind.

## Requirements

1. A generation that holds a `parent_cascade_id` that decodes to text and is not empty is recorded with `is_sidechain`
   true, and with
   `agent` and `role` its `subagent_type`. A `subagent_type` that is missing, or that would not pass the shape check
   unit 0003 holds a home's event against, counts as absent: `agent` and `role` are null and the event is still
   recorded. Its `session_id` and its `run` stay the id of its own conversation.
2. A generation without such a `parent_cascade_id` is recorded with `agent` and `role` null and `is_sidechain`
   false, as before.
3. The model of a generation is the name in the row without the effort at its end, as `claude-sonnet-5-5` for
   `claude-sonnet-5-5-low`, for the efforts `agy` takes and whichever model the name is of. The provider follows
   from that model by the rule of unit 0003, and the event is priced at ingest under that provider and model, as any
   event is.
4. The key and the token mapping of unit 0003 are unchanged, for every model.
5. The reader is covered by tests on databases the tests build, with a subagent's conversation and a Claude
   generation, that touch no real home, pass with an empty `HOME` and fail before the change. Among them, a
   `backfill` over such databases and a store that holds their events as recorded before the change updates each
   under its key and adds none. Before rollout the reader is run once on a copy of the real Antigravity home.
6. The README states, in its section on the Antigravity source, what requirements 1 and 3 record and the known
   limits of this unit in place of the two it lifts, and in its section on runs the role of a subagent. It names the
   `backfill` that puts stored events right and the `backfill --dry-run` before it.

## Decisions

* **The usage supported.** The maintainer's `agy` on the desktop client and in AgentRite sandbox homes, in the format
  of `agy` 1.5.28 and 1.5.30, with the Claude models it offers. A home in conversion to another format is not.
* **A subagent keeps its own conversation as session and run.** Only `agent`, `role` and `is_sidechain` change, so no
  event changes its key and nothing stored has to move. The table "Top sessions by cost" shows a subagent as a row of
  its own, which is accepted. Filing a subagent under the conversation the user started was rejected: its stored
  events would change their key, and nothing in the agent removes an event today.
* **The effort is removed in the source, not in the pricing lookup.** The price table keys on the model, and the
  effort changes the number of tokens, not the price per token. Antigravity is the only source seen to append one,
  and a lookup that removed it for every source would change a name that ends in such a word by chance. An entry in
  `pricing-overrides.json` per model and effort was rejected: each would repeat a rate the table has, and the model
  would stay split by effort on the dashboard.
* **No migration.** Stored events are put right by one `backfill` at rollout, run by the maintainer after
  `backfill --dry-run` has shown no event as new. A subagent's events get their
  `agent`, `role` and `is_sidechain` and keep their valuation, unless their model changes too. An event whose name
  loses its effort is priced then, with the rates of that day, as any event whose model changed, and its
  counterfactual scenario rows are priced again, where their scenario still resolves. That is accepted.
* **Known limits.**
    * A conversation deleted from the Antigravity home before the backfill keeps its stored events as they are: a
      subagent's without its type, and a Claude one under the name with the effort
    * `agy` reports no cache write for a Claude generation, though Anthropic charges for one, so the cost of a Claude
      generation that writes to the cache is understated
    * A Claude model without a rate card, from the price table or an override, stays unpriced, as for the other
      sources
    * A release of `agy` that renames `parent_cascade_id` records a subagent as a main conversation again, and one
      that renames `subagent_type` leaves it without `agent` and `role`. No check shows either. No event changes
      its key, so nothing is counted twice
    * GPT and the "Orchestrator" models were not run

## Non-goals

* Everything unit 0003 covers
* Showing a subagent under the conversation that started it
* Telling two subagents of the same type apart by more than their conversation
* A price for the efforts of a model
* A change to `doctor`

## Harness checklist

Items 1 to 3, 6, 9, 10, 12, 13, 15, 17 and 19 of `docs/harness-checklist.md` are answered by unit 0003 and
unchanged: a subagent's database is read as any conversation.

* 4, identity: unchanged (requirements 1 and 4), so a re-read and a `backfill` give the same keys. A conversation
  held by two homes stays one event, with its stored project, as today
* 5, token mapping: unchanged (requirement 4). A missing Claude cache write is a known limit
* 7, provider and model: requirement 3 and the decision on the effort. No cost figure of `agy`'s own was seen
* 8, billing and price: the source's `billing` as before, priced once at ingest by the table, with
  `pricing-overrides.json` for a model the table lacks. The backfill prices the stored Claude events once
* 11, agent and sidechain: requirement 1
* 14, versions of the format: the usage supported, and the known limit on renamed entries
* 16, untrusted input: unit 0003's rules, unchanged. Requirement 1 says which `parent_cascade_id` and `subagent_type`
  count as absent
* 18, `doctor`: unit 0003's checks, unchanged. Antigravity keeps no rollup to reconcile against
* 20, tests and verification: requirement 5, and `backfill --dry-run` before the backfill at rollout
* 21, README: requirement 6

## Beyond the request

1. Count the subagents' events in `doctor`'s Antigravity check. Cost: one count and a line in its detail. Without
   it, a release that drops the subagent entries shows only as subagents missing from the dashboard's figures per
   role.
