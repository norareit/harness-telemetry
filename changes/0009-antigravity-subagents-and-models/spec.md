# Read Antigravity subagents and models other than Gemini

## Context

Unit 0003 reads Antigravity CLI (`agy`) usage. Every generation its data held used `gemini-4-hydrogen`, and no
conversation ran a subagent, so it left both cases as known limits. This unit takes them up.

The maintainer now has a Gemini subscription, which gives `agy` a quota for Gemini models and a separate one for
"Claude and GPT models". On 2026-12-11, with `agy` 1.5.28 on the desktop client, the spec review ran a conversation
that started one subagent and two conversations on Claude Sonnet 5.5, one of a single generation and one of three.
`agy` offered Gemini 4 Neon, Carbon and Hydrogen, three "Orchestrator" models, and Claude Opus 5.5 and Claude
Sonnet 5.5, each Claude model at the efforts Low, Medium and High. It offered no GPT model.

On 2026-12-12, with `agy` 1.5.30 on the same client, the specifier ran a conversation that started one subagent and a
Claude Sonnet 5.5 conversation of two generations. `agy` offered the same models, and the databases were laid out as
this Context describes, with the one difference named under "What a Claude generation writes".

### What a subagent writes

* A subagent has a conversation database of its own, and a row of its own in `conversation_summaries.db`, with the
  workspace of the conversation that started it
* Its generations are laid out as any other. Their entries in field 20 hold `parent_cascade_id`, the id of the
  conversation that started it, `root_cascade_id`, the id of the conversation at the top, and `subagent_type`, the
  kind of subagent, as `research`. In a conversation that is no subagent's, `root_cascade_id` is its own id and there
  is no `parent_cascade_id` or `subagent_type`
* The table `parent_references` stays empty, in the subagent's database and in its parent's
* Nothing in the data names one subagent apart from another of the same type
* The usage of a subagent is in its own database only, and not repeated in its parent's

Unit 0003's reader records a subagent's generations as a conversation of their own: under the subagent's id as
`session_id`, with `agent` null and `is_sidechain` false. The dashboard's table of sessions then shows the subagent as
a session of its own, apart from the conversation that started it.

Since unit 0012 every event also carries a `run`, a main session or one subagent of it, and the `role` the run was
started in. The reader records every Antigravity generation with `run` the id of its conversation and `role` null, a
subagent's too.

### What a Claude generation writes

* The same `ModelUsageStats` as a Gemini generation, with the model's name in field 19, a `response_id`, and the same
  token counters
* The name carries the effort the session was started with, as `claude-sonnet-5-5-low`. A Gemini name carries none:
  a session at Gemini 4 Neon (Low) writes `gemini-4-neon`
* `input_tokens` does not include the cache reads, as for Gemini. The three generations of one conversation had 6,398,
  568 and 491 input tokens beside 8,754, 14,874 and 15,241 cache reads, while a first generation without cache had
  15,154 input tokens. With `agy` 1.5.30 a first generation read from the cache too: the two generations of one
  conversation had 15,089 and 584 input tokens beside 8,754 and 23,557 cache reads
* `cache_write_tokens` and `thinking_output_tokens` were absent in every one
* `api_provider` is 26, against 24 for Gemini, and the entries `used_claude` and `used_non_gemini_model` of field 20
  are `true`

Unit 0003's reader records such a generation with provider `anthropic` and model `claude-sonnet-5-5-low`. The price
table has no entry under that name, so `doctor`'s check "no unpriced billable events" fails on it, and it is costed
at $0.

### What is stored now

On 2026-12-12 the agent's store held six such events, from three Claude conversations: the two of the spec review, of
one generation and of three, and the one of that day, of two. All have model `claude-sonnet-5-5-low`, `billing`
`free` and `priced_by` `none`. They are the only events with tokens on which `doctor`'s check "no unpriced billable
events" fails. Its hint, to add an entry to `pricing-overrides.json` and run `harness-usage reprice
--unpriced-only`, would price them under the name with the effort.

The store also held the events of two subagents, each under the subagent's own id: one generation from the spec
review and three from 2026-12-12, all of `gemini-4-neon` and priced by the table. The databases of all five
conversations are still in the Antigravity home.

The price table of 2026-12-11 and that of 2026-12-12 list `anthropic/claude-sonnet-5-5` and
`anthropic/claude-opus-5-5`, the two Claude models `agy` offers, under the names without the effort. Neither
`pricing-overrides.json` nor the table has a name with an effort.

A sync skips a conversation whose row in `conversation_summaries.db` has not changed since the last sync, so a
conversation read before the change is not read again by a sync that only follows the watermarks.

### What a stored event keeps

An event is stored under its key: its harness, `session_id` and `message_id`. Two rules hold by that key. Since unit
0006 a re-read keeps the `project` of the stored event, so that a project put right by hand is not moved back. Since
plan 004 a re-read keeps the stored valuation, its cost, billing, rate card, `priced_by` and `priced_at`, as long as
the pricing inputs are those of the stored event, which are its provider, model and token counts. The billing is no
pricing input: it is part of the valuation, kept with it while those inputs are unchanged, and taken from the
source's configuration when the event is priced again. The counterfactual scenario rows of an event are frozen in
the same way, each with its amount and its `priced_at`: a re-read prices them anew only when the event's pricing
inputs change. `reprice` is the deliberate exception to both, and this unit does not change it. An event that is
read under another key than before has no stored event, and gets none of this.

A sync finishes its work in the agent's store also when the server is out of reach, and ships what it changed at the
first sync that reaches it.

The archive of events is appended to and never shortened by a sync: a line whose source data changed is followed by a
newer line of the same key, and `restore-archive` and `compact-archive` take the last line of each key. The archive
already holds the two subagents' events under the subagents' own ids. Nothing in the agent removes a stored event
today, from the store, the archive or Postgres.

## Requirements

1. A generation of a subagent is recorded with `session_id` the `root_cascade_id` of the generation, `agent` its
   `subagent_type`, and `is_sidechain` true. A generation is a subagent's when its `root_cascade_id` is set and differs
   from the id of its own conversation. Without `subagent_type`, `agent` is null. Its `run` is the id of its own
   conversation and its `role` its `subagent_type`, null without one. A `root_cascade_id` or a `subagent_type` that
   is not well-formed text, as unit 0003 asks of the other fields it takes, counts as absent: the generation is still
   recorded, by requirement 2 where the root is the malformed one, and with `agent` and `role` null where the type
   is.
2. A generation without `root_cascade_id`, or with its own conversation's id there, is recorded as unit 0003 records
   it, with `run` the id of its conversation and `role` null.
3. The model of a generation is the name in the row with the effort that `agy` appends removed, as `claude-sonnet-5-5`
   for `claude-sonnet-5-5-low`. The efforts are those `agy` takes: `none`, `low`, `medium`, `high`, `xhigh` and `max`.
   The provider is derived from that model, by the rule of unit 0003.
4. After the first sync with the change, each generation is in the ledger once, as requirements 1 to 3 say. Events
   recorded before the change, under a subagent's own id or with the effort in the model's name, are not left beside
   them, and neither are the counterfactual scenario rows of an event that is not left. This holds in the agent's own
   store after that sync, and in Postgres after the first ship that succeeds, in that sync or in a later one. It
   holds for a conversation read before the change whose row in `conversation_summaries.db` has not changed since.
5. The token mapping of unit 0003 holds unchanged for a model other than Gemini.
6. The README's section on the Antigravity source describes subagents and models other than Gemini as requirements 1
   to 3 do, and states the known limits of this unit in place of the two it lifts. Its section on runs and reads
   states the run and the role of an Antigravity subagent as requirement 1 does. Its section on the data model states
   the `session_id` of a subagent's event as requirement 1 does. Its guide on reading the archive gives a reading
   that counts each generation once, also in an archive that held a subagent's event under the subagent's own id.
7. The reader is covered by unit tests on databases built by the tests, with a subagent's conversation, a subagent of
   a subagent, a Claude generation, and a malformed root and type, that touch no real home and pass with an empty
   `HOME`. Tests of the same kind cover requirements 10 and 11: a subagent's event stored before the change keeps its
   project and its valuation under the new key, and a store restored from the archive holds it once. A test runs a
   sync against a sink that holds a subagent's event under the subagent's own id, with its scenario rows, and shows
   that after the ship the sink holds the event and its scenario rows under the new key and none under the old.
   Before the change is put to use, a sync with the change is run on a copy of the agent's store and of a real
   Antigravity home that holds a subagent and a Claude conversation, shipping to a throwaway Postgres that holds the
   events as they were stored before the change. It files the subagent's events under the root conversation, in the
   store and in that Postgres, and leaves no event and no scenario row under the subagent's own id in either. Every
   Antigravity event of a model the price table of that sync lists is then stored with a `priced_by` other than
   `none`, in both.
8. A generation whose name carries an effort is priced at ingest with the rate card of its provider and the model of
   requirement 3, from `pricing-overrides.json` where it has one, else from the price table, as any event is. With the
   price table of 2026-12-11, a generation of `claude-sonnet-5-5-low`, `-medium` or `-high` carries the rate card of
   `anthropic/claude-sonnet-5-5`, and one of `claude-opus-5-5` at any effort that of `anthropic/claude-opus-5-5`, with
   `priced_by` `table`.
9. The six Claude events of "What is stored now" are, after the first sync with the change, stored with model
   `claude-sonnet-5-5`, once each and under their own keys, in the agent's store, and in Postgres after the ship of
   requirement 4. Where the price table of that sync lists `anthropic/claude-sonnet-5-5`, as those of 2026-12-11
   and 2026-12-12 do, they carry its rate card by requirement 8, and where it does not, they stay unpriced under
   that name, as the known limits say. `doctor`'s check "no unpriced billable events" no longer lists
   `anthropic/claude-sonnet-5-5-low`. The check counts per provider and model and not per harness, so the evidence
   of this requirement is the stored events themselves, and whether the check passes as a whole is not required.
   Before the change is put to use, this is shown by the sync of requirement 7 on a copy of the agent's store and of
   the Antigravity home. On the live installation it follows from the first sync once the change is put to use,
   without an entry in `pricing-overrides.json` and without `reprice`.
10. A subagent's event that was stored before the change under the subagent's own id is, under its new key, stored
    with the `project` of that stored event. When its provider, model and token counts are those of the stored
    event, it also carries that event's valuation, its cost, billing, rate card, `priced_by` and `priced_at`, and
    its scenario rows carry their stored amounts and `priced_at` under the new key. When they differ, as for a
    subagent of a Claude model whose name loses its effort, the event is priced at that sync by requirement 8, and
    its scenario rows are priced anew as those of any event whose pricing inputs changed. This holds in the agent's
    store, and in Postgres after the ship of requirement 4.
11. After the first sync with the change, a store restored from the archive with `restore-archive` holds each
    generation once, under the key requirements 1 to 3 give it, and no event under a subagent's own id whose
    generation the archive holds under its root. This holds before and after `compact-archive`. No generation that
    the archive held before the change is lost from it. A subagent's event whose conversation was gone from the home
    before that sync is restored as it was stored, under the subagent's own id, as the known limits say.

## Decisions

* **The usage supported.** The maintainer's `agy` on the desktop client and in AgentRite sandbox homes, in the format
  of `agy` 1.5.28 and 1.5.30 that the Context records, with subagents started by `invoke_subagent` and the Claude
  models `agy` offers. A conversation is read by one device, or every device that reads a copy of it has the change
  (see the known limits). A later release that lays the data out otherwise is detected by unit 0003's `doctor` check
  as far as that check reaches, and not beyond it (see the known limits).
* **A subagent is filed under the root conversation, not its parent.** For a subagent started by the main agent the
  two are the same. For one started by another subagent, the root is the conversation the user started, and the
  dashboard's table of sessions shows the whole of it as one session. This is how the Claude Code and Codex sources
  file a subagent: under the session that the user started. Filing it under its parent was rejected: it would show a
  subagent's conversation, which no user started, as a session of its own. Keeping the subagent's own id was rejected
  for the same reason, although it would have needed no change to stored events (requirement 4).
* **`agent` is the subagent's type.** It is the one thing the data says of the subagent, and the Codex source records
  a subagent's role there too. Two subagents of the same type carry the same `agent` and `role`, and nothing names
  one apart from the other. Each is still a run of its own, by the next decision. None of this changes the cost of a
  session.
* **A subagent is a run of its own, with its type as the role.** Unit 0012 defines a run as a main session or one
  subagent of it, and the Codex source records a subagent with its own id as `run` and its role as `role`. The
  figures on runs, as the tokens of a run's first call per role, then hold for an Antigravity subagent as for any
  other. Giving a subagent the root conversation as its `run` and no role was rejected: its calls would count as
  later calls of the main run, and the first call of the subagent, which is what those figures are for, would not be
  seen.
* **The effort is removed from the model's name.** The price table keys on the model, and the effort changes the
  number of tokens, not the price per token. Recorded with the effort, every Claude generation is unpriced and costed
  at $0. Removing only the efforts `agy` takes, and only at the end of the name, leaves a name that carries no effort,
  as every Gemini name seen, as it is.
* **Stored events are put right, not left.** The key of an event is its harness, `session_id` and `message_id`, so a
  subagent's generation filed under the root has another key than the one stored before the change. Left in place,
  the old event would count the generation twice. An event whose model loses its effort keeps its key and is updated
  as any re-read event whose pricing inputs changed. Leaving the old events, as there were few, was rejected: subagents
  run in every conversation that uses them, and the count grows until the change is in use.
* **A subagent's event that moves keeps what was stored of it.** It is the same generation under another key, so the
  rules that hold by the key hold for it: the project is set once, when the event is first stored (unit 0006), and an
  event is valued once (plan 004). Deriving the project and pricing the event anew at the first sync was rejected: it
  would move an event back to a project that was put right by hand, and it would value a past generation at the price
  table of a later day, which the freeze exists to prevent. An event whose pricing inputs changed is priced again
  under either rule, so a subagent of a Claude model, stored unpriced with the effort, is priced at that sync. The
  billing follows the valuation, as on a re-read: kept with it while the pricing inputs are unchanged, and that of
  the source's configuration when the event is priced again.
* **The scenario rows of a moved event move with it.** Plan 004 freezes them as it freezes the event, so they follow
  the event under the same condition. Pricing them anew was rejected: the comparison of a frozen cost against
  alternatives priced on a later day would change without any token having changed.
* **The archive does not bring a removed event back.** `restore-archive` followed by a sync is the documented way to
  rebuild a lost store, and with the subagents' old lines left as they are it would restore each of their generations
  a second time, under the subagent's own id, which no sync would then remove. Recording that as a known limit was
  rejected: the double count would come back on exactly the day the store is rebuilt, when nobody looks for it. How
  the archive says that an event is gone is left to the plan, within requirement 11, and the README states what a
  reader of the archive can rely on (requirement 6).
* **Postgres is put right at the first ship, not at the first sync.** A device is often out of reach of the server,
  and its sync then does its local work and ships later. What the first sync with the change removes and moves is
  therefore kept for the server until a ship succeeds, as a changed event is. Requiring the server to be in reach at
  the first sync was rejected: the timer runs the sync wherever the device is. Each device is put right by its own
  first sync with the change, and files as before until it has the change.
* **A malformed root or type counts as absent.** Both come from untrusted input, a home's among it. Dropping the
  generation was rejected: its token counters are sound, and usage would be lost for a field that only says where
  the event is filed.
* **An effort-suffixed Claude name resolves to the rate card of the name without the effort.** The source removes the
  effort (requirement 3), and the event is then priced as any other, by `anthropic/<model>` (requirement 8). Two
  alternatives were rejected:
    * An entry in `pricing-overrides.json` per name with an effort, as `anthropic/claude-sonnet-5-5-low`, which is
      what `doctor`'s hint suggests. It takes one entry per model and effort, six for the two models `agy` offers and
      more with each new one, and each duplicates a rate the table has, which the overrides file asks not to do: a
      copy drifts when the table changes. The stored model would also keep the effort, and split one model in two on
      the dashboard
    * Removing an effort in the pricing lookup, for every source. Antigravity is the only source seen to append an
      effort, and the lookup would also change a name of another source that ends in one of the effort words by
      chance
* **The stored events are put right by the first sync, not by `reprice`.** `reprice` values an event under its stored
  model, so it finds no rate card for a name with the effort, and it cannot file a subagent under its root. A
  conversation read before the change is therefore read again by the first sync with the change (requirement 4),
  which renames the model and prices the event as a re-read event whose pricing inputs changed. That re-read covers
  the six Claude events of "What is stored now" (requirement 9) and any stored subagent alike.
* **A model other than Gemini is priced at the price table's rate for its provider.** The source's `billing`, `free`
  by default, applies to it as to a Gemini generation: the quota of the subscription covers both.
* **Known limits.**
    * Claude cache writes. `agy` reports none for a Claude generation, though Anthropic charges for them, so the cost
      of a Claude generation that writes to the cache is understated
    * A change of the subagent entries. A release that renames `root_cascade_id` files a subagent as a conversation
      of its own again, and no check shows it. A conversation that such a release writes on after it was read with
      the entry is then read under another key, and its generations are counted twice. Reading a format in conversion
      is outside the usage supported. A release that renames `subagent_type` alone leaves a subagent under its root,
      with `agent` and `role` empty
    * GPT models. `agy` 1.5.28 offers none. A GPT generation is recorded by requirements 3 and 5, untested
    * The "Orchestrator" models were not run. Whether they start subagents that are laid out as the one seen is not
      known
    * A conversation deleted from the Antigravity home before the first sync with the change is not read again. Its
      events stay as stored: a subagent under its own id, and a Claude generation under the name with the effort,
      unpriced, which `doctor`'s check names. An entry for that name in `pricing-overrides.json` and
      `reprice --unpriced-only` price it
    * A store lost and restored from the archive after the first sync with the change and before the first ship that
      succeeds. The restored store no longer holds what was to be removed on the server, so Postgres keeps a
      subagent's event under the subagent's own id beside the one under its root, until it is removed there by hand
    * A device without the change that reads a copy of a conversation another device reads with it, as a home copied
      to a second device. Its ship files a subagent's event under the subagent's own id again, after the other
      device has put Postgres right, and the generation is counted twice until that device has the change too and
      the event is removed on the server by hand
    * A Claude model the price table lacks stays unpriced under the name without the effort, and `doctor`'s check
      names it, as for the other sources

## Non-goals

* Everything unit 0003 covers
* Naming a subagent, or telling two of the same type apart other than as two runs
* The steps or the messages of a subagent, as `send_message`
* A price for the efforts of a model
* Recording what an Antigravity run reads
* A change to `doctor`'s check "no unpriced billable events" or to its hint
* Putting right a stored event whose conversation is no longer in the home

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`. Items the unit does not change are answered by
unit 0003 and are named as such:

1. Where the usage lives: "What a subagent writes". A subagent's database is listed and read as any conversation, by
   unit 0003
2. What one event is: one generation, as in unit 0003. A subagent's usage is not repeated in its parent's database
3. Records that differ for one request: unit 0003
4. Identity: requirements 1, 2, 4 and 11, and the decisions on filing under the root, on stored events and on the
   archive. The key comes from the row and its root, so a re-read and a `backfill` give the same keys. A malformed
   root counts as absent (requirement 1). The same generation read once with and once without its root is a known
   limit
5. Token mapping: requirement 5, "What a Claude generation writes", and the known limit on Claude cache writes
6. Records that are not usage: unit 0003
7. Provider and model: requirement 3, and the decisions on the effort and on how an effort-suffixed Claude name
   resolves. `agy`'s own cost figure: none was seen
8. Billing and price: requirement 8, and the decisions on how an effort-suffixed Claude name resolves and on pricing
   a model other than Gemini. Priced once at ingest; the events stored before the change are priced by the re-read of
   requirements 4 and 9, and a subagent's event that moves keeps its valuation (requirement 10). A model the table
   lacks is filled in `pricing-overrides.json`, as for the other sources
9. Timestamp: unit 0003. A subagent's steps are in its own database
10. Project: unit 0003. A subagent's summary row holds the workspace of the conversation that started it. A
    subagent's event that moves keeps its stored project (requirement 10)
11. Agent and sidechain: requirement 1 and the decision on the subagent's type. Run and role: requirements 1 and 2
    and the decision on a subagent as a run
12. Incremental reading: unit 0003. A subagent has its own row in `conversation_summaries.db`, so its own watermark.
    The first sync with the change reads again the conversations already read (requirement 4 and the decision on
    putting right the stored events)
13. Retention: unit 0003. A subagent whose root conversation is deleted keeps the root's id as `session_id`. A
    conversation deleted before the first sync with the change is a known limit
14. Versions of the format: the decision on the usage supported, and the known limit on a change of the subagent
    entries, which also says that a format in conversion is not read without counting twice
15. Reading while the harness writes: unit 0003
16. Extra homes and untrusted input: unit 0003. `root_cascade_id` and `subagent_type` come from untrusted input and are
    taken only as the well-formed text unit 0003 takes its other fields as. A malformed one counts as absent and the
    generation is still recorded (requirement 1 and the decision on a malformed root or type)
17. Credentials in the data: unit 0003
18. `doctor`: unit 0003's checks. Antigravity keeps no rollup of its usage, so there is none to reconcile against.
    The check "no unpriced billable events" no longer lists the model name of the events stored now (requirement
    9), and shows a model whose name requirement 3 does not map to a priced one. Beyond the request 1 would count
    the subagents
19. Configuration: unit 0003. Nothing is added
20. Tests and verification: requirements 7 and 9, with the tests of requirements 10 and 11 and the test at the sink
21. README: requirement 6

## Beyond the request

1. Count the subagents' events in `doctor`'s Antigravity check, beside its other counts. Cost: one count and a line in
   its detail. Without it, a release that drops the subagent entries shows only as a session of the dashboard that
   is split in two, which nobody may notice.
