# Read Antigravity subagents and models other than Gemini

## Context

Unit 0003 reads Antigravity CLI (`agy`) usage. Every generation its data held used `gemini-4-hydrogen`, and no
conversation ran a subagent, so it left both cases as known limits. This unit takes them up.

The maintainer now has a Gemini subscription, which gives `agy` a quota for Gemini models and a separate one for
"Claude and GPT models". On 2026-12-11, with `agy` 1.5.28 on the desktop client, the spec review ran a conversation
that started one subagent and two conversations on Claude Sonnet 5.5, one of a single generation and one of three.
`agy` offered Gemini 4 Neon, Carbon and Hydrogen, three "Orchestrator" models, and Claude Opus 5.5 and Claude
Sonnet 5.5, each Claude model at the efforts Low, Medium and High. It offered no GPT model.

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

### What a Claude generation writes

* The same `ModelUsageStats` as a Gemini generation, with the model's name in field 19, a `response_id`, and the same
  token counters
* The name carries the effort the session was started with, as `claude-sonnet-5-5-low`. A Gemini name carries none:
  a session at Gemini 4 Neon (Low) writes `gemini-4-neon`
* `input_tokens` does not include the cache reads, as for Gemini. The three generations of one conversation had 6,398,
  568 and 491 input tokens beside 8,754, 14,874 and 15,241 cache reads, while a first generation without cache had
  15,154 input tokens
* `cache_write_tokens` and `thinking_output_tokens` were absent in every one
* `api_provider` is 26, against 24 for Gemini, and the entries `used_claude` and `used_non_gemini_model` of field 20
  are `true`

Unit 0003's reader records such a generation with provider `anthropic` and model `claude-sonnet-5-5-low`. The price
table has no entry under that name, so `doctor`'s check "no unpriced billable events" fails on it, and it is costed
at $0.

## Requirements

1. A generation of a subagent is recorded with `session_id` the `root_cascade_id` of the generation, `agent` its
   `subagent_type`, and `is_sidechain` true. A generation is a subagent's when its `root_cascade_id` is set and differs
   from the id of its own conversation. Without `subagent_type`, `agent` is null.
2. A generation without `root_cascade_id`, or with its own conversation's id there, is recorded as unit 0003 records
   it.
3. The model of a generation is the name in the row with the effort that `agy` appends removed, as `claude-sonnet-5-5`
   for `claude-sonnet-5-5-low`. The efforts are those `agy` takes: `none`, `low`, `medium`, `high`, `xhigh` and `max`.
   The provider is derived from that model, by the rule of unit 0003.
4. After the first sync with the change, each generation is in the ledger once, as requirements 1 to 3 say. Events
   recorded before the change, under a subagent's own id or with the effort in the model's name, are not left beside
   them. This holds in the agent's own store and in the Postgres sink.
5. The token mapping of unit 0003 holds unchanged for a model other than Gemini.
6. The README's section on the Antigravity source describes subagents and models other than Gemini as requirements 1
   to 3 do, and states the known limits of this unit in place of the two it lifts.
7. The reader is covered by unit tests on databases built by the tests, with a subagent's conversation, a subagent of
   a subagent, and a Claude generation, that touch no real home and pass with an empty `HOME`. Before the change is
   put to use, a sync of a copy of a real Antigravity home that holds a subagent and a Claude conversation files the
   subagent's events under the conversation that started it, and `doctor` reports no unpriced Antigravity event.

## Decisions

* **The usage supported.** The maintainer's `agy` on the desktop client and in AgentRite sandbox homes, in the format
  of `agy` 1.5.28 that the Context records, with subagents started by `invoke_subagent` and the Claude models `agy`
  offers. A later release that lays the data out otherwise is detected by unit 0003's `doctor` check as far as that
  check reaches, and not beyond it (see the known limits).
* **A subagent is filed under the root conversation, not its parent.** For a subagent started by the main agent the
  two are the same. For one started by another subagent, the root is the conversation the user started, and the
  dashboard's table of sessions shows the whole of it as one session. This is how the Claude Code and Codex sources
  file a subagent: under the session that the user started. Filing it under its parent was rejected: it would show a
  subagent's conversation, which no user started, as a session of its own. Keeping the subagent's own id was rejected
  for the same reason, although it would have needed no change to stored events (requirement 4).
* **`agent` is the subagent's type.** It is the one thing the data says of the subagent, and the Codex source records
  a subagent's role there too. Two subagents of the same type are not told apart, which does not change the cost of a
  session.
* **The effort is removed from the model's name.** The price table keys on the model, and the effort changes the
  number of tokens, not the price per token. Recorded with the effort, every Claude generation is unpriced and costed
  at $0. Removing only the efforts `agy` takes, and only at the end of the name, leaves a name that carries no effort,
  as every Gemini name seen, as it is.
* **Stored events are put right, not left.** The key of an event is its harness, `session_id` and `message_id`, so a
  subagent's generation filed under the root has another key than the one stored before the change. Left in place,
  the old event would count the generation twice. An event whose model loses its effort keeps its key and is updated
  as any re-read event whose pricing inputs changed. Leaving the old events, as there were few, was rejected: subagents
  run in every conversation that uses them, and the count grows until the change is in use.
* **A model other than Gemini is priced at the price table's rate for its provider.** The source's `billing`, `free`
  by default, applies to it as to a Gemini generation: the quota of the subscription covers both.
* **Known limits.**
    * Claude cache writes. `agy` reports none for a Claude generation, though Anthropic charges for them, so the cost
      of a Claude generation that writes to the cache is understated
    * A change of the subagent entries. A release that renames `root_cascade_id` or `subagent_type` files a subagent
      as a conversation of its own again, and no check shows it
    * GPT models. `agy` 1.5.28 offers none. A GPT generation is recorded by requirements 3 and 5, untested
    * The "Orchestrator" models were not run. Whether they start subagents that are laid out as the one seen is not
      known

## Non-goals

* Everything unit 0003 covers
* Telling two subagents of the same type apart
* The steps or the messages of a subagent, as `send_message`
* A price for the efforts of a model

## Harness checklist

Where this spec answers each item of `docs/harness-checklist.md`. Items the unit does not change are answered by
unit 0003 and are named as such:

1. Where the usage lives: "What a subagent writes". A subagent's database is listed and read as any conversation, by
   unit 0003
2. What one event is: one generation, as in unit 0003. A subagent's usage is not repeated in its parent's database
3. Records that differ for one request: unit 0003
4. Identity: requirements 1, 2 and 4, and the decisions on filing under the root and on stored events. The key comes
   from the row and its root, so a re-read and a `backfill` give the same keys
5. Token mapping: requirement 5, "What a Claude generation writes", and the known limit on Claude cache writes
6. Records that are not usage: unit 0003
7. Provider and model: requirement 3 and the decision on the effort. `agy`'s own cost figure: none was seen
8. Billing and price: the decision on pricing a model other than Gemini. A model the table lacks is filled in
   `pricing-overrides.json`, as for the other sources
9. Timestamp: unit 0003. A subagent's steps are in its own database
10. Project: unit 0003. A subagent's summary row holds the workspace of the conversation that started it
11. Agent and sidechain: requirement 1 and the decision on the subagent's type
12. Incremental reading: unit 0003. A subagent has its own row in `conversation_summaries.db`, so its own watermark.
    Requirement 4 holds after the first sync with the change
13. Retention: unit 0003. A subagent whose root conversation is deleted keeps the root's id as `session_id`
14. Versions of the format: the decision on the usage supported, and the known limit on a change of the subagent
    entries
15. Reading while the harness writes: unit 0003
16. Extra homes and untrusted input: unit 0003. `root_cascade_id` and `subagent_type` come from untrusted input and are
    taken only as the well-formed text unit 0003 takes its other fields as
17. Credentials in the data: unit 0003
18. `doctor`: unit 0003's checks. The check "no unpriced billable events" shows a model whose name requirement 3 does
    not map to a priced one. Beyond the request 1 would count the subagents
19. Configuration: unit 0003. Nothing is added
20. Tests and verification: requirement 7
21. README: requirement 6

## Beyond the request

1. Count the subagents' events in `doctor`'s Antigravity check, beside its other counts. Cost: one count and a line in
   its detail. Without it, a release that drops the subagent entries shows only as a session of the dashboard that
   is split in two, which nobody may notice.
