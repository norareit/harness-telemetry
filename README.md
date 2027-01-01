# harness-telemetry

Per-session token usage and (potential) cost for **Claude Code**, **OpenCode**, **Junie CLI**, **Codex** and
**Antigravity CLI**, across every device, on one Grafana dashboard, while keeping a readable, parseable copy of the data
on each device.

Local-first: a short-lived per-device agent reads each harness's own on-disk state, normalizes it, writes a local JSONL
archive, and upserts to Postgres on a server over Tailscale. Grafana queries Postgres. Extraction and shipping are
independent — the archive is written even with no network, and a backlog drains on the next run.

```
                 ┌────────────── each device ───────────────┐
  ~/.claude/projects/**/*.jsonl ─┐                             │
  ~/.local/share/opencode.db  ───┤─▶ harness-usage (agent) ────┼─▶ ~/.local/share/harness-usage/
  ~/.junie/sessions/*/ ──────────┤         │  every 5 min      │       events/YYYY-MM-DD.jsonl
  ~/.codex/sessions/**/*.jsonl ──┤         │                   │       state.sqlite (cursors + outbox)
  ~/.gemini/antigravity-cli/ ────┤         │                   │
    conversations/*.db           │         │                   │
  ~/.cache/opencode/models.json ─┘         │                   │
                                           ▼                   │
                              Postgres 17 on the server   ◀────┘   (Tailscale, idempotent upsert)
                                           ▼
                                   Grafana dashboard
```

The five harness paths are those of the user who runs the agent. The same five are read under every directory listed
in `homes` ([extra homes](#extra-homes)), for harnesses that run with another home, such as one in a container.

OpenCode 1 and OpenCode 2 use the same database path with different tables, and the agent reads both (plan 025): the
1.x tables, the 2.x tables, or both in a 1.x database that OpenCode 2 has converted, without counting a converted
message twice. OpenCode 2 no longer writes `models.json`: it keeps the price catalogue in its database, and the agent
uses whichever of the two is fresher. OpenCode 2 also keeps its logins in that database, so a copy of an OpenCode 2
home holds credentials: keep such a copy private.

OpenCode 2 adds the usage of a session's title, compaction and generation requests to the session's rollup in
`session_v2` and to no message. The source records it as one event per session, the remainder: the rollup less the
messages the source records for the session (bug 0014). Its message id is `remainder:` and the session id, its time is
the session's start, and its provider and model are the session's current model, or those of the session's latest
message that names one, so a title or an earlier model of a session that switched may be priced at the wrong rate. A
sync computes it for every session, records it only where it is new or its tokens or model differ from the stored
event, and brings a stored remainder to zero where the messages come to hold what the rollup does. The title,
compaction and generation requests are not told apart.

## The Junie source

The agent reads Junie CLI's sessions in `~/.junie/sessions` (`sources.junie.root`), which is also where the Junie that
JetBrains Air starts from IntelliJ writes. `enabled` and `billing` (default `free`) are set under `sources.junie`. On a
device without Junie, set `enabled` to `false`, or `doctor` fails on the missing directory.

* **Where.** `<session>/events.jsonl`, one event per entry of the `modelUsage` of each LLM response in it. The
  session's creation time and project directory come from its `summary.json`, and from `index.jsonl` when it has none.
  A session that has neither yet is left for a later run. Only what was added since the last run is read, and a line
  still being written is left for the next. The resume point is kept under the real path of `events.jsonl`.
* **Key.** `session_id` is the session directory's name, and `message_id` is `<byte offset of the line>:<index of the
  entry>`, as a response has no id of its own. A session reached through a symlink has the name of the directory the
  link leads to, whatever the link is named, or the link's own when that directory is not named as a session.
* **Tokens.** `inputTokens` → `input_tokens`, `cacheInputTokens` → `cache_read_tokens`, `cacheCreateTokens` →
  `cache_write_5m_tokens` (Junie reports no TTL), `outputTokens` → `output_tokens`. `reasoning_tokens` and
  `cache_write_1h_tokens` are 0, and a missing counter is 0.
* **Time.** The `timestampMs` of the response's line in `events.jsonl`: when Junie wrote it, to the millisecond, in
  UTC, so no time zone is involved. A response line without one is dropped, and its session then fails `doctor`'s
  "junie sessions".
* **Provider.** Junie routes every model through its own provider, so the provider comes from the model name: `claude-`
  → `anthropic`, `gpt-` and the `o` series → `openai`, `gemini-` → `google`. Any other name has none, stays unpriced
  and fails `doctor`'s "models priced". `gpt-4.1-2025-04-14` and `gpt-4.1-mini-2025-04-14` are priced through
  `pricing-overrides.json` at the rates of the undated names.
* **Other fields.** `project` is the repository root of the session's project directory, `git_branch` is empty, `agent`
  is the agent's name and `is_sidechain` is true for every agent but the main one. Junie's own cost figure is not
  stored.

A Junie home holds the login in `.junie/secure_credentials.json`, so keep a copy of one private.

## The Codex source

The agent reads Codex's sessions in `~/.codex/sessions` (`sources.codex.root`). `enabled` and `billing` (default
`free`) are set under `sources.codex`. On a device without Codex, set `enabled` to `false`, or `doctor` fails on the
missing directory.

* **Where.** `<YYYY>/<MM>/<DD>/rollout-*.jsonl`, one file per session and per subagent, one event per
  `token_usage_record` line, which is one API response. Only what was added since the last run is read, and a line
  still being written is left for the next. A record takes its model and session fields from lines before it, so the
  agent keeps them per file in its store for a run that starts further on.
* **Key.** `session_id` is the record's `session_id` and `message_id` its `response_id`. A record without a
  `response_id` is not recorded, and `doctor` counts it.
* **`token_count` lines are ignored.** They carry the same counts as the records, but repeat and have no id.
* **Tokens.** `cached_input_tokens` → `cache_read_tokens`, `cache_write_input_tokens` → `cache_write_5m_tokens` (Codex
  reports no TTL), and `input_tokens` is Codex's `input_tokens` without both. `reasoning_output_tokens` →
  `reasoning_tokens`, and `output_tokens` is Codex's `output_tokens` without it. Neither goes below 0,
  `cache_write_1h_tokens` is 0, and a missing counter is 0.
* **Time.** The `timestamp` of the record's line.
* **Provider and model.** The provider is the `model_provider` of the file's first `session_meta`. The model is that of
  the last `turn_context` before the record, with `-fast` appended when the last `thread_settings_applied` before it
  has the `priority` service tier, which is how OpenCode names that tier.
* **Other fields.** From the file's first `session_meta`: `project` is the repository root of its `cwd`, `git_branch`
  its branch, and `agent` its `source` (`cli`, `exec` or `vscode`), or for a subagent the subagent's role.
  `is_sidechain` is true when the record's `thread_id` differs from its `session_id`.

Known limits:

* Codex reported no cache write in any session seen. They are taken to be part of `input_tokens`, as cache reads are.
  If they are not, the input is undercounted by that many tokens, and no check shows it.
* A rejected request or a compaction was not seen. One that writes a `token_usage_record` is recorded like any other,
  and one that writes none is not visible to the agent.
* Whether Codex deletes rollout files is not known. A file deleted before a sync has read it loses what was not read.
* Only the `default` and `priority` tiers were seen. A turn on another tier is recorded under its base model.
* Codex was not seen to make hard links. A rollout file reached through hard links under more than one path is read
  again from its start when a later run reads it by another of them. Nothing is counted twice, though its events may
  move to the project of the other path.
* Sessions that Codex has archived out of `sessions` are not read, and `CODEX_HOME` is not honoured: set
  `sources.codex.root` instead.

A Codex home holds the login in `.codex/auth.json`, so keep a copy of one private.

## The Antigravity source

The agent reads Antigravity CLI (`agy`) in `~/.gemini/antigravity-cli` (`sources.antigravity.root`). `enabled` and
`billing` (default `free`) are set under `sources.antigravity`. On a device without Antigravity CLI, set `enabled` to
`false`, or `doctor` fails on the missing directory.

The usage is in protobuf messages whose schema Google does not publish. The agent decodes them itself, with field
numbers read from the `agy` 1.5.23 binary, so any release can break the reading. `doctor`'s `antigravity
conversations` check shows such a change: it fails when a row with token counters lacks a model name, a `response_id`
or a step time, and when most model calls have no token counters.

* **Where.** `conversations/<conversation id>.db`, one SQLite database per conversation: one event per row of
  `gen_metadata` that holds a token counter, with its time from the `steps` table. `conversation_summaries.db` gives
  each conversation's workspace and last change. Every database is opened read-only, so a running `agy` is not
  disturbed. A conversation is read again in full when its `last_modified_time` has changed, and on every run when it
  is not in the summaries.
* **Key.** `session_id` is the conversation id and `message_id` the row's `response_id`. A row without a `response_id`
  is not recorded, and `doctor` counts it as a failure. A row without a token counter, such as a rejected request or a
  generation left unfinished, is not usage.
* **Tokens.** `input_tokens` → `input_tokens`, as reported: it excludes the cache reads. `cache_read_tokens` →
  `cache_read_tokens`, `cache_write_tokens` → `cache_write_5m_tokens` (Antigravity reports no TTL),
  `thinking_output_tokens` → `reasoning_tokens`, and `output_tokens` is Antigravity's `output_tokens` without the
  thinking, not below 0. `cache_write_1h_tokens` is 0, and a missing counter is 0.
* **Time.** The creation time of the step that the row's `last_step_index` names, else of the conversation's first
  step. A row in a conversation without either gives no event.
* **Provider and model.** The model is the name in the row without the effort at its end, one of `-none`, `-low`,
  `-medium`, `-high`, `-xhigh` and `-max`, so `claude-sonnet-5-5-low` is recorded as `claude-sonnet-5-5`. The provider
  follows from that model as for Junie, and the event is priced under them.
* **Other fields.** `project` is the repository root of the first `file://` URI of the conversation's `workspace_uris`,
  or empty without one. `git_branch` is empty. A generation with a `parent_cascade_id` that is a text and not empty is a
  subagent's: `is_sidechain` is true and `agent` is its `subagent_type`, empty where that is missing or not usable. Its
  `session_id` stays the id of its own conversation, so it is a session of its own. Any other generation, one whose
  `parent_cascade_id` is empty or does not decode as text included, is a main conversation's: `agent` is empty and
  `is_sidechain` false.

Events stored before the agent read subagents and removed the effort are put right by one `harness-usage backfill`,
after `harness-usage backfill --dry-run` has shown no event as new. A subagent's event keeps its valuation, unless its
model changes too. An event whose name loses its effort is priced at the rates of that day, and so are its
counterfactual rows where their scenario still resolves.

Known limits:

* No conversation seen compacted its context. A compaction that writes a row with usage is recorded like any
  generation, and one that writes none is not visible to the agent.
* Whether Antigravity deletes conversations is not known. A conversation deleted before a sync has read it loses what
  was not read.
* A conversation deleted from the Antigravity home before that backfill keeps its stored events as they are: a
  subagent's without its type, and a Claude one under the name with the effort.
* `agy` reports no cache write for a Claude generation, though Anthropic charges for one, so the cost of a Claude
  generation that writes to the cache is understated.
* A Claude model without a rate card, from the price table or `pricing-overrides.json`, stays unpriced, as for the other
  sources.
* A release of `agy` that renames `parent_cascade_id` records a subagent as a main conversation again, and one that
  renames `subagent_type` leaves it without `agent` and `role`. No check shows either. No event changes its key, so
  nothing is counted twice.
* GPT and the "Orchestrator" models were not run.
* A release that moves the model call itself within the row leaves no row that is recognised as a model call, and the
  `doctor` check then passes with none. Its detail gives the number of rows with a model call.
* `doctor`'s "models priced" does not read Antigravity's databases. A model without a price shows in "no unpriced
  billable events" after a sync.

A sandbox home holds the login in `.gemini/antigravity-cli/antigravity-oauth-token`, so keep a copy of one private.

## Runs and reads

Beside the usage of each call, the agent records which **run** a call belongs to and what the run **read**. Both exist
to follow a harness over time: how much context a run takes in when it starts, per role, and which files runs read.

The figures are on the `harness-runs` dashboard, see [Server stack](#server-stack-you-deploy-this).

Reads are recorded only with `features.reads` set to `true`, see [Feature flags](#feature-flags). Runs and roles are
recorded whatever it says.

### A run and its role

A run is a main session or one subagent of it. Every usage event carries `run` and `role`:

* **Claude Code**: `run` is a main session's `sessionId`, or a subagent's agent id. `role` is the `agentType` of a
  subagent's `agent-<id>.meta.json`, and for a main session the `agentSetting` of its first `agent-setting` record
  before its first usage event
* **OpenCode**: `run` is the session, a subagent's own child session. `role` is the `agent`, else `mode`, of the
  session's first assistant message, which a later message of another agent, as `compaction`, does not change
* **Codex**: `run` is the `thread_id` of the record, else its `session_id`. `role` is a subagent's `agent_role`, and a
  main session has none
* **Junie**: `run` is the agent's `id` and `role` its name
* **Antigravity**: `run` is the conversation, for a subagent its own. `role` is a subagent's `subagent_type`, empty
  where that is missing or not usable, and a main conversation has none

A role is what the harness records. It is not told from the prompt, so a main session of Codex or Antigravity that a
tool starts in a role has none. An event whose transcript the harness had pruned before the first sync of this version
belongs to no run.

A run starts at its first usage event and exists only with one. Its first call is that event. The first call's input,
cache read and cache write tokens say what the harness loaded before any work, its own prompt and tools included. They
follow one harness over time and do not compare harnesses: Codex and Junie have the agent read its instructions after
the first call, so for the same instructions they show less there than a harness that loads them first.

### What is recorded of a read

For Claude Code and OpenCode, every call of the harness's read tool that returned a file's content is recorded, once:
`harness`, `device`, `session_id`, `call_id`, `run`, `role`, `ts`, `project`, `path`, `whole`, `chars` and `tokens`. The
content is not stored. The key is `(harness, session_id, call_id)`, the harness's own id of the call.

* `chars` counts what the tool returned into the context, in Unicode code points: for Claude Code the file's content in
  the result, for OpenCode the whole text of the result, with what the tool writes around the file's lines. `tokens` is
  `chars / 4`, rounded up. The estimate is the rule AgentRite uses too
* `whole` is true only when the call asked for no range of lines and the harness reported the result as not truncated
* `path` is relative to the run's project directory when the file lies inside it, and absolute otherwise. That
  directory is the repository root, or the `.harness-split` sub-project, of the working directory recorded at the start
  of the run, and the working directory itself where there is none or `project.detectRoot` is false. For a run from an
  extra home it is the same rule on the container's directory, such as `/work`, and a file under it is relative
* A read of a directory, an image or a PDF, a call that failed and a call not yet completed are not recorded. An
  OpenCode call that completes after a sync is recorded by a later one

Reads are written to `reads/YYYY-MM-DD.jsonl` beside `events/`, to the outbox and to Postgres, and
`restore-archive` and `compact-archive` cover them. Shell reads, such as `cat`, are not recorded, and neither are
Junie's and Antigravity's, so Codex has runs and no reads. `doctor`'s "reads recorded" check holds the device's own
transcripts and database against the local store.

The first sync after this version reads every transcript and database again, once, so that the events already stored
get their run and role and the transcripts still on disk give their reads. Each event it changes appends a line to the
archive, which `compact-archive` folds.

### `harness-usage reads`

```sh
harness-usage reads --since 2026-11-01
```

Prints, from Postgres and for every device, the runs that started at or after `--since`, and what each read. `--since`
is an ISO 8601 date (midnight UTC) or date-time, with `Z` or `±HH:MM`, UTC where it has neither. It is the contract with
AgentRite, which knows nothing of the database:

```json
{
  "version": 1,
  "since": "2026-11-01T00:00:00Z",
  "runs": [
    {
      "harness": "claude-code",
      "project": "/home/someone/projects/example",
      "role": "implementer",
      "started": "2026-11-02T09:15:00Z",
      "first_call_input_tokens": 41200,
      "reads_recorded": true,
      "reads": [
        { "path": "node_modules/agentrite/roles/implementer.md", "whole": true, "tokens": 2210 }
      ]
    }
  ]
}
```

* `harness` is one of `claude-code`, `opencode`, `codex`, `junie` and `antigravity`
* `role` is `null` where the harness records no agent for the run
* `reads_recorded` is false for a harness whose reads are not recorded, whose `reads` is then empty and says nothing
  about what the run read. Where it is true, `reads` holds the reads recorded so far, and an empty `reads` says that
  none was recorded: a read of an image or a PDF is never recorded, and a read that completes after the sync that
  shipped the run's usage comes with a later one
* `first_call_input_tokens` is the input, cache read and cache write tokens of the run's first call
* `path` is relative to `project` when the file lies inside it, and absolute otherwise
* Times have the form `YYYY-MM-DDTHH:MM:SSZ`, with milliseconds only when they are not zero. Runs come ordered by
  `started`, `harness`, `session_id` and `run`, a run's reads by time and call id
* A field that is not named here may be added without a new `version`. A change to one that is named raises `version`

It exits with 0. When Postgres cannot be reached, or the DSN is missing, it prints the reason to standard error, nothing
to standard output, and exits with 1. A `--since` that is not an ISO 8601 time exits with 2.

With `features.reads` disabled, the command prints the reason to standard error, nothing to standard output, and exits
with 1, whatever `--since` holds and also without it, and it does not connect to Postgres.

### Limits

* The first call is the first usage event. For OpenCode a usage event is a message, and none of 9,266 messages with a
  step's usage in one 1.x database held more than one step. Should a message hold several, OpenCode keeps the tokens of
  the last one, and `first_call_input_tokens` is that step's input, not the first's
* A line longer than 2,000 characters in a file is shortened by OpenCode's read tool without the result being reported
  as truncated, so a read of such a file can be `whole` without the whole file
* A read that a later sync picks up is missing from the output until then: sync before reading the figures
* A week of the dashboard is the runs that started in it, counted whole. A run still going counts at its total so far,
  so the figures of the current week can still rise
* A run whose transcript was pruned before the first sync of this version is absent, not present with no reads
* An OpenCode read counts more characters than AgentRite counts for the same file, as it includes what the tool writes
  around the lines
* The figures hold for the runs whose events reached Postgres from a device that runs this version

## Units

With [AgentRite](https://github.com/norareit/agentrite), software is built in **units**, each with several agents in
several roles, on several harnesses. The agent divides the stored usage among them, so that the `harness-units`
dashboard and `harness-usage units` can say what each unit cost, per role, harness, model and session, in tokens and in
dollars. With `features.units` set to `true`, a sync reads the traces and stores their labels, and the command and the
check of `doctor` are there, see [Feature flags](#feature-flags). The home of an event is recorded and the schema and
the dashboard are there whatever the flag says, and labels already queued are still shipped.

It holds for sessions for which `agentrite log`, from AgentRite 9.5.0 on, wrote a line to the trace, on a device that
runs this version, in your own home or in a home listed under [`homes`](#extra-homes).

### The session trace and its labels

A run of `agentrite log` that leaves an entry, and finds the session of exactly one harness, appends a line to the trace
of the home it runs in, `.local/state/agentrite/.session-trace/trace.jsonl`:

```json
{"version":1,"time":"2026-12-02T10:00:00Z","project":"/work","unit":"0123-export-to-csv","variant":null,
 "role":"reviewer","author":"OpenCode, openai/gpt-6.2","harness":"opencode","session":"ses_1"}
```

(shown over two lines; in the file it is one). Each sync reads the trace of your home and of every home that `homes`
resolves to, from its start. A home without a trace is no error. A line of `version` 1 with a role, a unit and a session
of Claude Code (`claude`), OpenCode, Codex, Antigravity CLI (`agy`) or Junie gives one **label**. A line without a role,
of another version, with another harness or not of this form (the fields the contract names in the order above, and a
unit that is one directory name) gives none, and stops neither the sync nor the lines after
it. A field not named here is ignored, and a last line without a line feed waits for a later sync.

A label holds the harness, the session, the time, the project, the unit, the variant, the role, and the device and home
the trace is in. The project of a line in your own trace is its `project`, resolved as the project of usage is. In the
trace of an extra home it is the one the home's usage is filed under, whatever the line says. A label is stored once,
however often its line is read, and the same line in the traces of two homes gives two. It never changes: it keeps the
project it was first stored with, also after its repository or the `project` of its `homes` entry is renamed. The one
exception is [the move of variant runs](#moving-variant-runs-to-a-project-of-their-own), which moves it with its usage.
It is kept when the trace is removed. Labels are appended to `labels/YYYY-MM-DD.jsonl` in the data directory and shipped
to the table `usage_label`, `restore-archive` restores them and `compact-archive` keeps them.

A trace of an extra home is untrusted, as the rest of the home: it is read only when it is a regular file whose real
path lies in the home, and a line whose values are beyond the bounds of [an extra home](#extra-homes) (a session over
200 bytes, a unit, variant or role over 500, a project over 4096, a time outside 2000 to 2100) gives no label.

### How usage is divided

A usage event can belong to a label only when both have the same harness and session, the event was read from the home
the label's trace is in, on the same device, and both have the same project. So no line in the trace of an extra home
labels usage of your own sessions or of another home, also where both are filed under one project.

Among the labels that apply, the event belongs to the first whose time is at or after the event's, and, when all are
earlier, to the last: a role mostly logs when it has done its work. Of labels with one time the same one is taken every
time. An event to which none applies is **unattributed**. No event belongs to two, so no usage is counted twice.

The label each event belongs to is stored with it, in `usage_event.label_key`, and triggers in Postgres keep it when an
event or a label is stored. So a label that arrives after its usage was shipped attributes it, an event that arrives
after its labels is attributed, and no device and no one on the server takes a further step. The attribution changes no
stored token count, price or project, and no label. It follows from the usage and the labels, and can be worked out
again from them at any time by applying [migration 007](#migration-007-the-stored-attribution) again, which is also what
a label that was changed or deleted by hand needs, since no trigger watches for that. The view `usage_attributed` reads
the stored label.

### The home of an event

Every usage event records the home it was read from, as `home`: the real path of your home directory for your own
sessions, also where `sources` points elsewhere, and that of the extra home otherwise. It is recorded whatever
`features.units` says. Events stored before this version get theirs at the first sync with the flag enabled, which reads
every source once more and changes nothing else, as far as the harness still holds the session. An event whose home is
not known is unattributed.

A stored event keeps its home, and one stored without a home gets it from that first sync alone, which reads your own
home before the extra ones. Where only a copy in an extra home still holds its session by then, it gets that home. For
an event shipped before, only the home is sent to Postgres, to the row of the same device, so that values corrected
there stay.

### `harness-usage units`

```sh
harness-usage units --since 2026-12-01
```

It prints, from Postgres and for every device, every unit with usage at or after that time, each with the figures of all
its usage. `--since` takes what [`harness-usage reads`](#harness-usage-reads) takes, and the exit status is the same: 0,
2 for a missing or invalid time, 1 when Postgres cannot be reached or `features.units` is disabled, which is held before
`--since` is looked at. Standard output holds the document and nothing else.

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

* `project` is the last segment of the stored project, as on the dashboard, and `variant` is `null` for the unit without
  one
* `usage` has one entry per role, harness, session and model, and its entries add up to the unit's figures. `started` is
  the time of the entry's first usage
* `cost_usd` is the list price. `scenarios` holds, for every unit and entry, each scenario stored in Postgres by its
  name. `events_without_price` is the number of events it has no price for, and its `cost_usd` is `null` where it prices
  none of them
* Units are ordered by project, unit and variant, the one without a variant first, and entries by `started`, harness,
  session, role and model
* A field not named here may be added without a new `version`. A change to a named field raises it

### Moving variant runs to a project of their own

A unit that is run in several variants, to compare models, is filed under its project, and so the project's own figures
count every variant. `agent/scripts/move-variants.mjs` moves that usage to a project of its own, in the device's store
and on the server. It needs `features.units`.

What moves from the project `--from` to the project `--to`:

* every event and label read from a variant home, an extra home that lies directly in a directory named `variants`
* from another extra home, every session with an event there and a label that names a variant: all its events and
  labels in that home. So a session that has such a label and others moves whole
* the reads of the sessions whose events move

Sessions of your own home stay. Of a moved record only the project changes. A run that moves a session for the first
time keeps the unit, variant and role of each of its events. An event or label stored under `--from` after that is,
once a further run has moved it, divided by all the labels of its session, so that an event can get a label it had not
or belong to another one.

Run it once per project. `--from` is the project as it is stored, which the dashboards shorten to its last segment: for
a home it is what its `homes` entry gives, a name (`example`) for an entry without `project` or with `*`, and a path for
a path. A run that finds nothing to move may have been given the other form. `--to` is a name and need not be a
directory: `~` is expanded, and the dashboards show its last segment, so `example-variants` reads as a project of its
own beside `example`.

Run it on the device whose agent read the homes, with Postgres reachable, in this order:

1. Stop the timer, so that no sync runs beside it:
   `systemctl --user stop harness-usage.timer`, on macOS
   `launchctl bootout gui/$(id -u)/com.ritenoar.harness-usage`
2. `harness-usage sync`, again until it reports `ship: nothing to send`, so that nothing is left queued. `backlog
   clear` is not enough: one run ships at most 100000 events, 100000 reads and 200000 scenario rows, and reports that
   also where more are queued. While a harness is still at work each run finds new usage, so let it finish first
3. Copy the data directory: `cp -R ~/.local/share/harness-usage ~/.local/share/harness-usage.bak`
4. Dump the server as under [Backups](#backups): on the server, `systemctl --user start harness-db-backup`
5. See what would move, which writes nothing:

   ```sh
   node ~/.local/lib/harness-telemetry/agent/scripts/move-variants.mjs \
     --from example --to example-variants
   ```

6. Run the same command with `--apply`
7. `harness-usage sync`
8. Start the timer again: `systemctl --user start harness-usage.timer`, on macOS
   `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ritenoar.harness-usage.plist`

Without `--apply` the command prints, per home, the events, sessions, labels, reads and cost that would move, and the
totals. The command changes nothing and says why where a record to move has no line in the archive, or where an archive
line cannot be read. With `--apply` it also refuses where the server does not agree with the device's store: it holds an
event or read to be moved under a third project, or an event that the store lacks under a label that would move. With
`--apply` it also ships the moved events and reads that were still queued and are not on the server. A run that stopped,
such as for a server that went away, is run again. Later variant usage of the project is moved by running it again, and
for variant homes a `homes` entry files it under the other project from the start, see [Extra homes](#extra-homes). To
undo a move, restore the copy of the data directory and the dump of the server.

The command does not define what it does with a session whose events were read from more than one home, with a `--to`
that is a path inside a repository without being its root, or with a home whose usage was filed under the target at one
time and under the source at another. Nor does it define what it does where the device's store and the server do not
agree when it runs: something is still queued, a row was changed or removed in Postgres by hand, or the server was
restored from a dump older than what the store shipped. It refuses some of these, as above, and not all, and for a
record on which the two differ it promises neither that it arrives under `--to` nor that only its project changes. Of
two labels of one session with the same time, a moved event can belong to the other one after the move, so that the
role shown changes.

### Limits of the units

* An event stored before this version, whose session is left only as a copy in an extra home, gets that home
* Usage from before AgentRite 9.5.0 is unattributed, and so is that of a session without a line in the trace: it never
  logged, or the kit found no session or those of several harnesses, or could not write the line, which nothing reports.
  A range that starts before that release shows a large unattributed remainder
* The division is approximate for a session with several labels, as its last words on one unit fall to the next. A
  session of the orchestrator has one unit and one role, and is exact
* A line without a role gives no label, so a session that logs only without a role is unattributed
* Usage does not tell the rounds of a review apart: an orchestrated role keeps one session over its rounds
* A subagent that logs may be traced under its parent's session, or under an id the usage does not have. The kit did not
  test it
* The usage of a subagent in OpenCode and Antigravity is stored under a session of its own and is unattributed. In the
  other three harnesses it is part of the session that started it and gets its label
* Copilot CLI is neither traced by the kit nor read by the agent
* Two projects whose paths end in the same segment are shown as one, and so are units of theirs with the same name. In
  return a project worked on from two devices is one project
* In your own home, a session that works on one project from another project's directory is unattributed until it is
  retagged to the project it logged for, with `agent/scripts/retag-project.mjs`
* In your own home, a session that logs only from a temporary copy of the project is unattributed, since the line names
  the copy. Once it also logs from the project, its usage goes to the labels of those lines. In an extra home such a
  line gives a label as any other, since the project it names is not used

## Layout

| Path | What |
|---|---|
| `agent/` | the per-device sync agent (Node ≥22.13, one dependency: `pg`) |
| `agent/scripts/` | one-off repairs for already-recorded state — see its README |
| `server/` | `docker compose` stack for the server: Postgres + Grafana, provisioned |
| `agent/test/` | `node --test` suite: `npm test` (`npm ci` first; own Postgres; no network, no home access; not root) |
| `changes/` | the AgentRite change units; `history-NNN-*` are the earlier plans 001 to 026, each self-contained |
| `docs/harness-checklist.md` | what a unit that adds or changes a harness source answers in its spec |

---

## How it works

The agent is a **normalizer**. Each harness records usage in its own shape; `harness-usage` converts each into one
canonical row, prices it, and stores it in three places: a JSONL archive, a local SQLite outbox, and Postgres.

### Raw → canonical: three transformations

Most fields are a straight rename (`cwd` → `project`, `gitBranch` → `git_branch`, `requestId` → `message_id`). Only
three things actually change:

1. **Reasoning is split out of output.** Claude Code reports `output_tokens: 1514` with `thinking_tokens: 292`; the
   canonical row stores `output_tokens: 1222` + `reasoning_tokens: 292`. Same total — separated because OpenCode reports
   reasoning as a *separate* counter while Anthropic folds it in. Normalizing here means one costing rule works for
   both, and the cost is unchanged (both are billed at the output rate).
2. **Cache-creation is split by TTL.** `cache_creation_input_tokens` becomes `cache_write_5m_tokens` /
   `cache_write_1h_tokens`, because Anthropic's 1-hour writes cost `2 × input` while the table only carries the 5-minute
   rate.
3. **Deduplication.** Claude Code writes one JSONL line *per content block*, each repeating identical usage. The agent
   keeps one row per `requestId`. Without this, totals overcount by roughly 2.3×.

### Where cost is computed

**`pricing.js`, in `computeCost()` — the only place, ever.** No SQL computes cost; Postgres only sums a finished
`cost_usd`. A worked example, `claude-fable-5-1`:

```
    32 × $10      input                        =      320
  1514 × $50      output + reasoning           =   75,700
104645 × $0.25    cache read                   =   26,161.25
   727 × $20      cache write 1h (= 2 × input) =   14,540
                                                 ─────────
                                         ÷ 1e6 =  $0.116721
```

The `rate_*` columns store exactly those multipliers, so any row can be re-derived from itself — that is what
`usage_cost_audit` checks.

### Is the JSONL line the Postgres row?

Yes. `record()` builds one JSON string and writes it to *both* the archive and the outbox; shipping parses that same
string, and `COLUMNS = FIELD_ORDER`, so every field the agent sends is a column in the same order. Postgres adds two
columns of its own, which the agent does not send: `synced_at` and `label_key`.

### How the modules relate

```
cli.js ──▶ sync.js ──┬──▶ sources/claude-code.js ─┐
                     │    sources/opencode.js  ───┤
                     │    sources/junie.js  ──────┤
                     │    sources/codex.js  ──────┤
                     │    sources/antigravity.js ─┴──▶ raw events
                     ├──▶ pricing.js        cost is computed HERE
                     ├──▶ valuation.js      freeze/reprice policy (what a row's cost SHOULD be)
                     ├──▶ record.js         canonical shape (FIELD_ORDER)
                     ├──▶ event-homes.js    the home of events stored before it was recorded
                     ├──▶ traces.js         the session traces and their labels (trace-line.js)
                     ├──▶ counterfactual.js scenario costs + `compare`
                     ├──▶ archive.js        the JSONL file format + hash rule
                     ├──▶ local-store.js    state.sqlite (outbox, cursors) + owns an Archive
                     └──▶ sink-postgres.js  idempotent upsert
                            └──▶ postgres-password.js  the password from its own file
```

`harness-usage reads` and `units` query `sink-postgres.js` and build their documents in `reads-contract.js` and
`units-contract.js`, both with the times of `contract-time.js`.

`config.js` feeds all of them; `doctor.js` re-reads the same modules — importing the sources' own parsers rather than
re-implementing them. `valuation.js` is the single place that decides whether a stored cost may be reused (ingest
freeze) or must move (`reprice`); after plan 006 the word "reprice" means exactly one thing in the tree — the
escape-hatch command — while the counterfactual code lives in `counterfactual.js`.

### Why counterfactuals are not in the JSONL

Because they are **derived, not observed**. The archive exists for one job: preserving token counts past Claude Code's
~30-day prune. Token counts are facts from the harness; scenario costs are recomputable from those facts plus a price
table. Archiving them would add bulk and, worse, churn — every price change would append a duplicate line per event.

Scenario rows live in `outbox_scenario` (state.sqlite) and ship to `usage_scenario` in Postgres, joined back on
`(harness, session_id, message_id)`. One event therefore has one archive line and *N* scenario rows — same tokens, N
different rate cards.

### Inspecting the local store

```sh
harness-usage show          # the readable summary

# raw archive — one JSON object per line, but read it LAST-WINS per event
jq -s 'group_by(.harness + .session_id + .message_id) | map(last)
       | map(.cost_usd) | add' ~/.local/share/harness-usage/events/*.jsonl

# state.sqlite — no sqlite3 binary needed, node:sqlite is built in.
# A quoted heredoc, not -e '...': the SQL needs single quotes around '$.model'
# (SQLite reads double quotes as an identifier), which would close an outer -e '...'.
node --no-warnings - <<'EOF'
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(
  process.env.HOME + "/.local/share/harness-usage/state.sqlite",
  { readOnly: true },
);
console.table(
  db.prepare(`SELECT json_extract(payload, '$.model')                     AS model,
                     COUNT(*)                                             AS n,
                     ROUND(SUM(json_extract(payload, '$.cost_usd')), 4)   AS cost
              FROM outbox GROUP BY 1 ORDER BY cost DESC`).all(),
);
db.close();
EOF
```

Always open it `{readOnly: true}` — the timer may be mid-sync, and SQLite readers never block the writer.

| table | what |
|---|---|
| `outbox` | one row per event, `payload` = the canonical JSON, `synced` = shipped yet |
| `outbox_scenario` | one row per (event, scenario) counterfactual |
| `cc_cursor` | `(inode, byte offset)` resume points per file: Claude Code transcripts, Junie logs, Codex rollouts |
| `kv` | the OpenCode `time_updated` watermark, and the model and session fields of each Codex rollout file |
| `kv` | also a watermark per Antigravity conversation |
| `archived` | hash per event deciding whether a JSONL line needs appending |

---

## Agent

### Install on a device

```sh
# on a device without a development checkout, clone the remote's URL instead
git clone --branch master ~/projects/harness-telemetry ~/.local/lib/harness-telemetry
(cd ~/.local/lib/harness-telemetry/agent && npm ci --omit=dev)   # pulls `pg`; SQLite is built into Node
mkdir -p ~/.local/bin
ln -sfn ~/.local/lib/harness-telemetry/agent/bin/harness-usage ~/.local/bin/harness-usage   # or anywhere on PATH

mkdir -p ~/.config/harness-usage
cp ~/.local/lib/harness-telemetry/agent/config.example.json ~/.config/harness-usage/config.json
$EDITOR ~/.config/harness-usage/config.json   # set device name + Postgres DSN
```

The password of the database goes into a file of its own, which `postgres.passwordFile` of the configuration names.
Make it so that only its owner can read it, and type the password in an editor, not into a command line:

```sh
touch ~/.config/harness-usage/postgres-password
chmod 600 ~/.config/harness-usage/postgres-password
$EDITOR ~/.config/harness-usage/postgres-password   # the POSTGRES_PASSWORD of server/.env, and nothing else
```

The clone is the installation, and it stays on `master`. The development checkout is where work is done: switching
it to a branch changes nothing that the timers run. `--branch master` is needed because a clone otherwise checks out
the branch the development checkout is on (unit 0007).

**Set `device` before the first sync.** It defaults to the hostname, but a config copied from another machine keeps that
machine's name, and every row ships under it — `agent/scripts/retag-device.mjs` exists to clean that up.

You also need to fill in the correct IP for the Postgres DSN. The password goes into the password file, not into the
DSN.

`bin/harness-usage` is a POSIX-sh wrapper that resolves `node` at run time (PATH, then `nvm.sh`, then the newest
`~/.nvm/.../node`), skipping any candidate whose `node:sqlite` is missing — that needs Node ≥22.13, and an older one
fails at import with `ERR_UNKNOWN_BUILTIN_MODULE` before the agent can explain itself. **Always invoke the wrapper**,
never `node src/cli.js` directly — systemd and launchd do not get an nvm `node` on their `PATH`, and a version-pinned
nvm path breaks on the next `nvm install`.

### Feature flags

The device's configuration file holds the feature flags under the key `features`, an object of flag name to boolean:

```json
"features": {
  "reads": true,
  "units": false
}
```

The agent has no built-in value for a flag. A flag is enabled only when the file holds `true` for it. A flag without a
boolean, whether missing or holding a string or a number, is disabled, and `doctor`'s `feature flags` check fails and
names it. A name under `features` that the agent does not expect fails that check too and has no other effect, a
comment key inside `features` among them, so a comment goes beside the key, as `//features` does in the example. A flag
is read when a command starts, so a change takes effect with the next run, which for the timer is the next sync.

* **`reads`** covers the recording of reads in a sync, [`harness-usage reads`](#harness-usage-reads) and `doctor`'s
  "reads recorded" check. It does not cover the run and the role of usage events, the view of runs or the dashboard.
    * Disabling it removes no recorded read: the reads in the local store, in the archive and in Postgres stay, the
      reads already queued are shipped, and `restore-archive` and `compact-archive` treat the archive as before
    * The first sync after enabling it again reads every source again, as a backfill, and records the reads still on
      disk, those made while it was disabled among them. A read whose transcript was pruned meanwhile, as Claude Code
      does after about 30 days, is lost

* **`units`** covers the reading of the session traces and the storing of labels in a sync,
  [`harness-usage units`](#harness-usage-units), `doctor`'s "unit traces" check and [the move of variant
  runs](#moving-variant-runs-to-a-project-of-their-own), see [Units](#units). Leave it
  `false` without AgentRite. It does not cover the recording of the home of an event, the dashboard or the Postgres
  schema.
    * Disabled, a sync opens no trace and stores no label, and says so. Disabling it removes nothing: the labels stay,
      those already queued are shipped, and `restore-archive` and `compact-archive` treat them as before
    * The first sync with it enabled, also after syncs with it disabled, stores the labels of the traces on disk

A configuration written before this version has no `features.units`: add it, or `doctor` fails.

A configuration written before `reads` has no `features`. Add it, as the example shows: without it reads are
not recorded and `doctor` fails.

### Commands

```sh
harness-usage sync        # incremental: extract → local archive → Postgres upsert
harness-usage backfill    # ignore cursors, re-scan everything, drain the outbox
harness-usage backfill --dry-run  # print what a backfill would change, field by field, write nothing
harness-usage show        # local summary: totals, per-model cost, unsynced backlog
harness-usage doctor      # preflight + regression checks (see below)
harness-usage pull-backup # fetch the server's database dumps (see "Backups")
harness-usage reads --since 2026-11-01  # runs since a time and what they read, as JSON (see "Runs and reads")
                                        # needs features.reads
harness-usage units --since 2026-12-01  # units with usage since a time, as JSON (see "Units"); needs features.units

harness-usage sync --no-ship   # write the local archive only, skip Postgres

npm test                   # the unit suite (node:test; no network, no ~ access), see below
```

A `backfill` corrects what the harness reports, such as token counts, and prices an event again when they change. It
keeps an event's valuation while its tokens are unchanged (plan 004) and always keeps the stored `project` of an event
and of a read, so that a retag or reroot, a renamed repository and a changed `homes` entry leave stored events and reads
where they are. A `sync` that reads one again, such as OpenCode's boundary row at the watermark, does the same. The
`project` of an event or read not stored yet is derived from its working directory or its extra home, as before.

`backfill --dry-run` prints what a backfill would change and writes nothing: the key of each event that would be new,
and for each event that would change its key and every field whose value would differ, with the stored value and the
value a backfill would store, then the counts of a backfill and how many events would change in each field. Run it on
the device that holds the data directory, with no sync running, to check a backfill before it runs.

`npm test`, in `agent/`, needs `npm ci` there, which also installs the development dependency `embedded-postgres`. The
suite starts a throwaway Postgres 17 of its own from it, on Linux and macOS, needs no Docker and no network, and does
not run as root, since Postgres refuses to.

`npm test` checks the code before it lands; `doctor` checks this machine's live data. They are complements, not
substitutes — keep both.

### Counterfactual repricing

`compare` answers "what would this exact token stream have cost somewhere else?" It works against **any** model in the
price table (~7,600), not just the configured scenarios:

```sh
harness-usage compare --as openrouter/qwen/qwen3.7-flash
harness-usage compare --as openrouter/anthropic/claude-sonnet-5 \
                      --as tokengo/z-ai/glm-5.2 --group project
harness-usage compare --only-local --as openrouter/qwen/qwen3.5-9b   # what Ollama saves
```

`--group` takes `project`, `model`, `agent`, `day`, `harness` or `device`.

**Always read the `cache` column.** A target marked `none` has no prompt caching, so its cache-read tokens are billed at
the full input rate. On this workload — which is overwhelmingly cache reads — that matters far more than the headline
per-token price, and a "cheap" model without caching can easily cost more than an expensive one with it.

Repriced figures are **estimates**: token counts are not portable across tokenizers, so treat them as "2x or 20x", not
as a budget.

The `scenarios` list in `config.json` is the subset materialized into Postgres for the dashboard; set it to `[]` to skip
that work entirely.

#### Changing the dashboard models

Do this **on each device** that contributes usage (for example, both a desktop and a laptop):

1. Edit `~/.config/harness-usage/config.json` and change the `scenarios` array. Each entry is an exact catalogue key.
   The current Fable, Sol 6.2, Gemini and Kimi targets are:

   ```json
   "openrouter/anthropic/claude-fable-5.2",
   "openrouter/openai/gpt-6.2-sol",
   "openrouter/google/gemini-4-hydrogen",
   "openrouter/google/gemini-4-carbon",
   "openrouter/google/gemini-4-neon",
   "openrouter/moonshotai/kimi-k3.1-pro"
   ```

   Keep the other models you want; remove the old Gemini 3.1 and Kimi K2.7 entries when replacing them.
   Updating the repo's defaults or example does **not** change a device's explicit `scenarios` array.
2. Run `harness-usage doctor --only "scenarios resolve"`. If a new model is missing, open OpenCode to refresh that
   device's price table and check again.
3. Run `harness-usage sync`. This adds the new scenarios for **all events in the local store**, including old ones,
   and ships them. No backfill or `reprice` is needed. Newly added historical comparisons use today's available rates;
   existing valuations stay frozen. The next scheduled run also picks up config changes; no scheduler restart is needed.
4. Retired scenarios are removed from the local store, but their already-shipped Postgres rows remain visible.
   After taking a [server backup](#backups), remove those rows in a transaction on the server, scoped to the device
   whose config was updated. For example, substitute the actual device name and the exact retired keys:

   ```sql
   BEGIN;
   DELETE FROM usage_scenario s USING usage_event e
   WHERE s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
     AND e.device = '<updated-device>'
     AND s.scenario IN (
       'openrouter/google/gemini-3.1-pro-preview',
       'openrouter/google/gemini-3.1-pro-preview-customtools',
       'openrouter/moonshotai/kimi-k2.7-code'
     );
   COMMIT;
   ```

   Repeat for each updated device. A device still configured with the old targets can continue shipping them.
   The dashboard reads scenario names from Postgres, so no Grafana edit or restart is needed. The
   [sums per hour](#data-model) that three panels of `harness-counterfactuals` read follow the `DELETE` by themselves.

Exit codes are split between the agent and its launcher (`bin/harness-usage`) so a launch failure can never be mistaken
for a healthy run — it once was, silently, for 13 hours (plans/007):

| code | meaning | who |
|---|---|---|
| `0` | ok | agent |
| `1` | error | agent |
| `2` | usage | agent |
| `3` | extracted, shipping failed, rows queued locally | agent |
| `127` | launcher could not start the agent (e.g. no usable node) | wrapper |

The systemd unit keeps `SuccessExitStatus=0 3` (a queued-offline run is a success); the wrapper reserves `127` and now
aborts to it via an `EXIT` trap, so a launch failure shows as `Failed`, not the whitelisted `3`.

### Extra homes

The agent reads the Claude Code transcripts, the OpenCode database, the Junie sessions, the Codex rollouts and the
Antigravity
conversations of the user who runs it (`sources`). A harness that runs with another home is invisible to it: one in a
container whose home is
mounted from the
host, one under a
second `CLAUDE_CONFIG_DIR`, a home directory synced from another machine. List such directories under `homes` in
`config.json`:

```json
"homes": [
  { "home": "~/.local/share/agentrite/*" },
  { "home": "~/.local/share/agentrite/*/variants/*", "project": "*" },
  { "home": "~/backup/laptop-home", "project": "~/projects/finrite" }
]
```

* `home` is a directory laid out like a user's home. `~` is expanded, and a path segment that is exactly `*` matches
  every directory at that level (a symlink to a directory is not matched). There is no other wildcard syntax.
* Under each one the agent reads `.claude/projects`, `.local/share/opencode/opencode.db`, `.junie/sessions`,
  `.codex/sessions` and `.gemini/antigravity-cli`. A missing one is skipped. A Junie home holds the login in
  `.junie/secure_credentials.json`, a Codex home in `.codex/auth.json` and an Antigravity sandbox home in
  `.gemini/antigravity-cli/antigravity-oauth-token`, so keep a copy of one private.
* Every event from a home is filed under `project`: the working directory recorded in such a home is a path inside a
  container (`/work`, say) and means nothing on this device. `~` is expanded, so `project` can be the real path of the
  project here, which makes the rows identical to those of sessions run on the host. Without it, the home directory's
  own name is used: a home directory called `norareit` gives `norareit`. A `project` of `*` stands for the name of the
  directory that the first `*` of the entry's `home` matched, so the second entry files each variant under its project's
  directory name, the name the first entry files that project's other usage under.
* `sources.<harness>.enabled` and `.billing` apply to the homes too. `device` is the device that runs the agent.
* A directory reached twice (two entries that match it, or a home that is the device's own) is read once. The device's
  own input wins, then the first entry.

The first example is where an AgentRite sandbox writes each project's harness logs. The reading of a home knows nothing
about AgentRite. With `features.units` the agent also reads each home's [session
trace](#the-session-trace-and-its-labels). The second entry is where the sandbox writes the sessions and the session
trace of each variant of a unit, from the release of AgentRite that holds its unit 0181, each in a directory under
`variants/` of its project's directory named after the variant's branch. On each device, update [the
installation](#updating-the-installation) to a version that reads `project` `*` as above before you add the second
entry to `config.json`: an older version files the usage of every variant under the project `*`, and a later sync, a
`backfill` included, does not move it.

To file the variant homes of one project under a project of their own from the first sync on, add an entry such as this
one before the entry with `*/variants/*`, since the first entry that names a home wins:

```json
{ "home": "~/.local/share/agentrite/example/variants/*", "project": "example-variants" }
```

Changing an entry moves no stored event, which [the move of variant
runs](#moving-variant-runs-to-a-project-of-their-own) does.

A home may be written by a sandboxed agent, so its content is treated as untrusted. A file is read from a home only
when it really is in that home: its real path, with every symlink followed, must lie under the home's, and it must be
a regular file. A symlink is the one way a sandbox can make the agent read a file it cannot touch itself, such as your
own transcripts or another home's database, and reading those through the link would re-file real events under the
home's name. What is skipped for this reason is reported by `doctor`'s "extra homes" check. A record in a home that
does not have the expected shape, or that Postgres would refuse (an id or model name over 200 bytes, a token count
over 1e9, a timestamp outside 2000 to 2100), is dropped, and a file there that cannot be read is skipped, so one
home cannot stop the sync or the shipping of the others or of your own sessions. Two limits remain. The
check and the read are two steps, so a sandbox running during a sync could swap a file in between. And the event key
has no project in it, so a home that presents the session id and message id of an existing event overwrites that
event; the ids are not guessable.

A new home beside a listed one, such as the home of a new sandbox, is not read until it is listed, by an entry of its
own or a `*` that matches it. `doctor`'s "unlisted homes" check names it. Choose its `project` before the first sync
that reads it, since a stored event keeps its project, also in a `backfill`, and so does a stored read.

### Scheduling

**Linux — systemd user timer:**

```sh
mkdir -p ~/.config/systemd/user
cp ~/.local/lib/harness-telemetry/agent/install/harness-usage.{service,timer} ~/.config/systemd/user/
# the unit's ExecStart assumes the clone is at ~/.local/lib/harness-telemetry, edit it if not
systemctl --user daemon-reload
systemctl --user enable --now harness-usage.timer
systemctl --user list-timers | grep harness-usage      # confirm it is armed
journalctl --user -u harness-usage -f                   # watch a run
```

The first run is 2 minutes after login (`OnStartupSec`, not `OnBootSec`, which counts from kernel boot and never
fires if login is later than that; plan 012), then every 5 minutes. To put a change to use, follow "Updating the
installation" below. User timers only run while the user has a login
session (`Linger=no`). That is fine: new data only appears while someone is logged in using the harnesses, and
anything missed self-heals on the next run. Run `sudo loginctl enable-linger $USER` only if headless operation is ever
wanted.

**macOS — launchd LaunchAgent:**

The shipped plist has `/Users/USER` placeholders in its program and log paths, so it does not work verbatim — fill them
in while copying (and adjust the clone's path if it is not `~/.local/lib/harness-telemetry`):

```sh
sed "s#/Users/USER#$HOME#g" ~/.local/lib/harness-telemetry/agent/install/com.ritenoar.harness-usage.plist \
  > ~/Library/LaunchAgents/com.ritenoar.harness-usage.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ritenoar.harness-usage.plist
launchctl kickstart -k gui/$(id -u)/com.ritenoar.harness-usage      # run once now
launchctl print gui/$(id -u)/com.ritenoar.harness-usage | grep -E 'state|last exit'
tail -f ~/Library/Logs/harness-usage.log
```

`StartInterval: 300` fires once on wake rather than stacking missed runs.

**Optional, opt-in: near-live sync.** A 5-minute timer means the dashboard can lag up to 5 minutes. Claude Code's
`SessionEnd` hook and OpenCode's `session.idle` plugin event can each call `harness-usage sync` when a session ends.
This adds coupling to each harness that the base design avoids — not enabled by default.

### Updating the installation

After a unit is merged into `master` in the development checkout, the human updates the clone. This is the only step
that puts a change to use, and the development checkout can be on any branch meanwhile.

```sh
git -C ~/.local/lib/harness-telemetry pull --ff-only
git -C ~/.local/lib/harness-telemetry diff --stat ORIG_HEAD HEAD -- agent/package-lock.json agent/install
```

The diff shows what changed. When `agent/package-lock.json` did, run `npm ci --omit=dev` in the clone's `agent/`. When
`agent/install/` did, re-copy the units, run `systemctl --user daemon-reload` and `systemctl --user restart
harness-usage.timer`. On macOS, run `launchctl bootout gui/$(id -u)/com.ritenoar.harness-usage` first, then the `sed`
copy and the `launchctl bootstrap` of "Scheduling", since a loaded LaunchAgent keeps the plist it was bootstrapped
with. End with `harness-usage doctor`, whose **installation** check must pass.

### Moving an existing device to the clone

A device installed from the development checkout moves like this. On Linux:

```sh
systemctl --user stop harness-usage.timer harness-db-pull.timer
git clone --branch master ~/projects/harness-telemetry ~/.local/lib/harness-telemetry
(cd ~/.local/lib/harness-telemetry/agent && npm ci --omit=dev)
cp ~/.local/lib/harness-telemetry/agent/install/harness-usage.{service,timer} ~/.config/systemd/user/
cp ~/.local/lib/harness-telemetry/agent/install/harness-db-pull.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
mkdir -p ~/.local/bin
ln -sfn ~/.local/lib/harness-telemetry/agent/bin/harness-usage ~/.local/bin/harness-usage
systemctl --user start harness-usage.timer harness-db-pull.timer
harness-usage doctor
```

On macOS, `launchctl bootout gui/$(id -u)/com.ritenoar.harness-usage` takes the place of the stop, and the `sed` copy
and `launchctl bootstrap` of "Scheduling" take the place of the copy and the start. The config in
`~/.config/harness-usage` and the data in `~/.local/share/harness-usage` are not touched, so no data is lost, and a run
missed while the timers are stopped is caught up by the next one. The **installation** check of `doctor` must pass.

### `doctor` checks

`doctor` runs against *this machine's live data* — it answers "is the data sane right now", where `npm test` answers "is
the code right" before it lands. Each check is a named entry in the `doctor.js` registry; `harness-usage doctor --only
"<name>"` runs one. In order:

* **config file / device name / data dir** — where it is reading and writing
* **feature flags** — every flag the agent expects must be a boolean in `features`, and no other name may be there. It
  fails naming each flag that is missing or holds another value, and each name that is not a flag, with the file and
  the key to set, also without a configuration file; it passes with each flag and its value
* **installation** — the directory the running agent is in must be a git clone with `master` checked out, and fails
  naming it and what is checked out otherwise. Its `master` must not be behind `origin`'s, read without fetching, and
  fails naming both commits otherwise. When `origin` cannot be read, the comparison is skipped and the detail says why
* **claude-code transcripts** — the source path resolves; file count
* **claude-code dedupe regression** — deduped vs naive output / cache-creation totals; the naive sum must stay ≥1.5× the
  deduped one (it runs ~2.2–2.3×; a dedupe bug collapses it to ~1.0), and 0 usage conflicts within a `requestId`
* **opencode db / opencode reconciliation** — the DB opens, with its 1.x and 2.x row counts and, after OpenCode 2 has
  converted it, the conversion phase; per-message token sums match the rollup columns: `session` for 1.x, and
  `session_v2` for every 2.x session, summing its 1.x messages (which alone still hold a converted session's compaction
  calls' tokens), its messages that exist only in 2.x and its remainder. The 2.x part fails only for a session whose
  messages hold more than its rollup in some counter, or whose row cannot be read, and reports how many sessions have a
  remainder and the sum of their tokens
* **junie sessions**: the number of sessions and response events, and per session with a `summary.json` the response
  events summed per agent and model against its totals: the main agent's and each subagent's. A mismatch fails and
  names the session, as does a summary with usage and no response in `events.jsonl`, or no such file, which is how a
  change of Junie's format would show. In a session that is compared, a response line without a time fails
  it too. Sessions with usage and no `summary.json`, or no creation time anywhere, are
  counted and do not fail it; one without a creation time is not compared, as the sync leaves it unread. Fails when the
  sessions directory is missing; absent when the source is disabled
* **codex sessions**: the number of rollout files and records, and the records skipped for lack of a `response_id` or
  of the shape to be keyed. Per file, the `usage` of its records summed against the `thread_token_usage` of its last
  one. A mismatch fails and names the file, as does a file with `token_count` lines and no `token_usage_record` line,
  which is how a change of Codex's format would show. Fails when the sessions directory is missing; absent when the
  source is disabled
* **antigravity conversations**: the number of conversations, of rows with a model call, of events, and of rows with a
  model call and no token counters. Fails, naming the conversation, when a row with token counters has no model name,
  no `response_id` or no step time, or when a database cannot be read, and fails when the rows without token counters
  outnumber those with them over all conversations. That is how a change of Antigravity's format would show. Fails when
  the directory is missing; absent when the source is disabled
* **reads recorded**: every call of the read tool in the device's own Claude Code transcripts and OpenCode database is
  either a read in the local store or left out for a reason: it failed, it read a directory, an image or a PDF, or it
  had not completed. It names the first call that is neither, with the transcript or database and the call id, and an
  unrecognised result counts as neither, which is how a change of a harness's format would show. A call whose result
  came after the last sync began is not held, since it cannot have been recorded yet. Passes with a note before the
  first sync, and after a sync that ran with `features.reads` disabled, with a note that reads are recorded from the
  next sync; absent when both sources are disabled or the flag is
* **unit traces**: per trace that is there, the number of labels, how many of them name a session with no stored usage
  from that home, and the lines left out, per reason. It reads them as the sync does and prints nothing a line holds. It
  fails, naming the trace, for one that is refused or cannot be read, and for a line of another `version` or an unknown
  harness, which a newer AgentRite would write. A line that is no JSON does not fail it, as a write that is cut short
  leaves one. Absent with `features.units` disabled
* **extra homes**: each directory the `homes` entries resolve to, with its project, transcript count, OpenCode
  event count, Junie event count, Codex event count and Antigravity event count. The OpenCode event count includes the
  remainders. Fails when an entry without `*` does
  not exist, when a
  transcript, database or
  Junie event log, Codex rollout or Antigravity conversation is there and cannot be read the way the extractor reads it,
  or when one was skipped
  because it is not
  a file inside its home (the file is named). Absent without `homes`. The checks above and "models priced" keep reading
  the device's own home only,
  except that "models priced" reads the Junie sessions and Codex rollouts of the extra homes too.
* **unlisted homes**: the directories beside the listed homes, in every directory that holds a home the `homes` entries
  resolve to. Fails naming each one that no entry resolves to and that holds events a sync would record if it were
  listed, with their number per harness and the configuration file. Input a sync already reads, as the device's own or
  through a listed home, does not count, and a symlink to a directory is not looked at. Passes naming the directories it
  looked in, so a directory without events does not fail it. It reads and writes nothing else. Absent without `homes`
* **price table** — loads, model count, and which source won (`models.json` or OpenCode 2's catalogue). A source that is
  there but unusable (no usable rate card, or a catalogue without a valid `updatedAt`) is named and never wins on
  freshness; with no usable source the check fails
* **reasoning tokens billed** — 1M reasoning tokens cost the full output rate (the permanent guard against the
  reasoning-exclusion regression)
* **scenarios resolve** — every configured counterfactual target has a rate card
* **cost reproducible from stored rates** — recomputes `cost_usd` from the stored token counts and applied rates; drift
  is a corrupted write
* **price table freshness** — the table in use is newer than 14 days (stale = permanent mis-valuation under the freeze)
* **override drift** — each pin vs the live table, reporting pins the table can no longer confirm rather than passing
  them silently
* **no unpriced billable events** — every non-local event carries a rate card
* **models priced**: every provider/model pair in use resolves, Junie's and Codex's included, those of the extra homes
  too
* **postgres connection / postgres schema**: the DSN connects; `usage_event`, `usage_scenario`, `usage_read` and
  `usage_label` exist with no missing columns, and so do the views `usage_run`, `usage_attributed`,
  `usage_attributed_price` and `usage_scenario_name`. The schema check also names what is missing of what keeps
  `usage_event.label_key`: the function `usage_event_label`, its four triggers, each enabled, and the index
  `usage_event_label_idx`. The connection check also fails, naming the file and the reason, when the file of
  `postgres.passwordFile` cannot be used
* **last sync / last ship** — how long since the agent last ran extraction to the end, and last shipped with nothing
  left queued. Both fail past `sync.staleAfterMinutes` (default 60) with the `systemctl`/`journalctl` (or
  `launchctl`/log) hint; this is the check that catches a dead timer, since the outbox and Postgres freeze at the last
  good run and otherwise look healthy. "last ship" is skipped when no DSN is configured.
* **last backup** — the newest pulled database dump is younger than `backup.staleAfterHours` (default 48). A dump keeps
  the server's mtime, so this also catches a server that stopped dumping. Skipped without `backup.source`.
* **projects are repo roots** — every stored `project` is a repository root, a `.harness-split` sub-project, or a
  genuine non-repository; a value that resolves to a different root on this machine is a pre-plan-008 subdirectory,
  repairable with `reroot-project.mjs`. Skipped when `project.detectRoot` is false.

---

## Pricing

Rates come from OpenCode's copy of the models.dev catalogue (covers both harnesses, but only refreshed while OpenCode
runs — see [The price table depends on OpenCode](#the-price-table-depends-on-opencode)): `~/.cache/opencode/models.json`
from OpenCode 1, or the `kv` row `models-dev:v4:catalog` in OpenCode 2's `opencode.db` (`pricing.catalogDb`), or its
row `models-dev:v3:catalog` where the v4 row is missing or not usable, whichever of the file and the row is fresher. The
catalogue's costs are in a newer schema; `fromCatalogCost` converts them to `models.json`'s shape,
keeping the text rates and context tiers and ignoring what `models.json` never had (service-tier, region and
time-of-day multipliers, image, audio and video prices). `agent/pricing-overrides.json`
does two jobs: it fills table misses (a model the table does not carry, or carries only under another provider), and it
pins a rate you want to use in place of the table's. Note it is **not** what protects historical rows from a table
update — the plan-004 freeze does that, by valuing each row once at ingest. That makes a pin pure forward policy: it
applies to future ingests and to an explicit `reprice`, and can drift from the table unnoticed, which is why `doctor`'s
override-drift check exists. Rules, in order:

* a local provider (`ollama`, `lmstudio`, `llamacpp`, `local`) → cost `0`, `billing='local'`, checked *before* the table
  so a coincidental name match cannot attribute spend to it
* no entry otherwise → cost `0`, `priced_by='none'` (stays visibly distinct from spend)
* Anthropic **1-hour** cache write → `2 × input` rate (the table only carries the 5-minute rate; 100% of Claude Code
  cache-creation is 1-hour TTL)
* OpenAI context tiers → when `input + cache_read` exceeds `tier.size` (272k), the tier rates apply to the whole request
* `cost = (input·in + billable_output·out + cache_read·cr + cw5m·cw + cw1h·cw1h) / 1e6`

**Reasoning tokens.** At extraction, `output_tokens` is normalized to *exclude* reasoning for **every** harness — Claude
Code subtracts `thinking_tokens`, and OpenCode/OpenAI already report `reasoning` as a separate counter (verified against
the live DB: `total == input + output + reasoning + cache_read`). `reasoning_tokens` is stored alongside and billed at
the output rate, so billable output is uniformly `output_tokens + reasoning_tokens`, with **no per-provider special
case**.

An earlier version kept a `provider === 'anthropic'` branch here, left over from before that normalization existed. The
two were individually correct and jointly wrong: Anthropic thinking tokens were billed at $0, understating the history
by $25.41. `usage_cost_audit` now recomputes with `(output_tokens + reasoning_tokens)` in SQL, so the regression cannot
come back unnoticed.

`billing` is `free` (a subscription, such as a Claude Max plan or OpenCode auth), `api` (paid per token), or `local`
(`ollama`/`lmstudio` and friends, genuinely $0). Set per source in `config.json`.

### Stored rates and the cost audit

Every row also stores the rate card that was **actually applied** — `rate_input`, `rate_output`, `rate_cache_read`,
`rate_cache_write_5m`, `rate_cache_write_1h`, plus `cache_model` and `tier_applied`. These are post-tier-selection and
post-fallback, so they can differ from `models.json` as written: a model with no `cache_read` has its cache reads billed
at the input rate, and Anthropic 1h writes are `2 × input`.

That makes `cost_usd` reproducible from stored data alone:

```sql
SELECT count(*) FROM usage_cost_audit WHERE abs(drift_usd) > 0.000001;  -- expect 0
```

This is the only invariant in the system checkable **without trusting the agent that produced the number**. It also
permanently guards the reasoning-token regression, since the view recomputes with `(output_tokens + reasoning_tokens)`.

Rates are nullable on purpose: a row priced with no rate card has *unknown* rates, and `0` would be a lie that silently
passes the audit.

**Prices are frozen at ingest.** An event is costed once, when it is first extracted, and never recomputed. Postgres is
a **ledger of what each request would have cost when it happened** — a vendor changing its prices does not rewrite your
history.

`priced_at` records when each valuation was made. For a normally-ingested event it lands close to `ts`; `NULL` means the
row was valued before this rule existed and the date is not recoverable. A scenario added long after the fact carries a
`priced_at` far later than its event's `ts`, which is the visible marker that the counterfactual could **not** use
contemporaneous rates — no archive of past rate tables exists to price it against.

*"What would this cost at today's rates"* is still answerable, on demand and without mutating anything, via
`harness-usage compare`.

Deliberate correction — after fixing a pricing bug or adding an override — is explicit:

```sh
harness-usage reprice --dry-run                  # what would change, writes nothing
harness-usage reprice --unpriced-only            # events that never got a rate card
harness-usage reprice --model openai/gpt-5.6-terra-fast
harness-usage reprice --scenario openrouter/qwen/qwen3.7-flash   # drop + recompute
```

Because frozen costs do not self-heal, `doctor` now watches the two things that would otherwise rot silently: the age of
`models.json` (which OpenCode maintains, not this repo) and any pinned override that has diverged from the live table.

### The price table depends on OpenCode

The agent only **reads** the price table; OpenCode writes it (`models.json` under OpenCode 1, its catalogue row under
OpenCode 2), and only while OpenCode is running. Nothing in this repo
refreshes it. On a machine where you mostly use Claude Code, the table stays at whatever OpenCode last fetched, even
though it prices Claude Code events too.

Combined with the ingest freeze, that has a sharp edge: a model released after the last OpenCode launch has no rate
card, so every event for it is stored at `$0` (`priced_by='none'`) and **stays** there, even after the table catches
up. Real case: Opus 5.5 was used in Claude Code from 2026-09-23, but OpenCode had not run since early July. Opening
OpenCode on 2026-09-25 refreshed the table, so events from then on priced normally, but the 92 events before it stayed
at `$0` until an explicit `reprice` five days later.

Each machine has its own price table, so each can be stale independently. On a machine that has moved to OpenCode 2,
`models.json` stays on disk and stops being updated; the catalogue is newer, so it wins. `doctor` flags both symptoms
— a table older than 14 days, and unpriced billable events — but only when it is run. Recovery:

1. Open OpenCode once on that machine to refresh the table. Add the model to `pricing-overrides.json` only if the
   refreshed table still does not carry it: an override that merely duplicates the table can only drift from it.
2. `harness-usage reprice --unpriced-only` (after `--dry-run`) to value the events stored at `$0`.

The agent fetching the catalogue itself would remove this dependency; that is not implemented.

---

## Server stack (you deploy this)

On the server, with Docker + compose installed. Both images are multi-arch, so a Raspberry Pi (arm64) works as
well as an amd64 machine:

```sh
cd server
cp .env.example .env
$EDITOR .env        # set POSTGRES_PASSWORD, GRAFANA_ADMIN_PASSWORD;
                    # TAILSCALE_IP: the server's Tailscale IP (`tailscale ip -4`)
docker compose up -d
docker compose ps
docker compose logs -f grafana
```

* `postgres:17-alpine` — schema in `postgres/init/01-schema.sql` is applied on first boot (fresh volume only). Session /
  day / project rollups are **views**.
* **Schema changes to an existing database** go in `postgres/migrations/`, because `postgres/init/` only ever runs
  against an empty data directory. `harness-usage doctor` reports missing tables *and* missing columns, and points here.
  Apply with:

  ```sh
  docker compose exec -T postgres psql -U harness -d harness \
    < postgres/migrations/001-add-rates.sql
  ```

  Migrations are idempotent and non-destructive. Reach for `down -v` only when you actually intend to destroy stored
  history. Migrations `003-add-run-and-role.sql` (the `run` and `role` columns and the view `usage_run`) and
  `004-add-reads.sql` (the table `usage_read`) go on the server before a device runs the version that records runs
  and reads, since its first sync ships them. Migration `005-add-run-model.sql` (the model of a run's first call in
  `usage_run`) goes on the server before the `harness-runs` dashboard is loaded. Migration `006-add-unit-labels.sql`
  (the home of an event, the table `usage_label` and the views of [Units](#units)) goes on the server before a device
  runs this version, whether it enables `units` or not, and before the `harness-units` dashboard is loaded. Migration
  `007-store-attribution.sql` has [steps of its own](#migration-007-the-stored-attribution), and so has
  [`008-store-scenario-sums.sql`](#migration-008-the-sums-of-the-scenarios).
* `grafana/grafana:11.4.0`: datasource and four dashboards, `harness-usage`, `harness-counterfactuals`,
  `harness-runs` and `harness-units`, are provisioned from
  `grafana/provisioning/` and `grafana/dashboards/`, so it comes up populated. The top row's **Minutes since last ship,
  per device** stat (green/orange/red on 30/180 min)
  ignores the time range and `$device` so a silent device stays visible; it is the glanceable companion to `doctor`'s
  authoritative `last sync`/`last ship` checks.
  `harness-counterfactuals` (**Harness Counterfactuals**) is for weighing another model or provider. It shows the
  actual cost over time against that of each stored scenario, what the local model saves, the cheapest alternative per
  project and the rates applied per model. Its selectors are those of `harness-usage`, the device, the harness and the
  model. It opens on the last 30 days and does not refresh on its own.
  `harness-runs` (**Harness Runs and Reads**) follows one harness and model over time, across the releases of
  AgentRite. Its selectors are a single harness and model, filed by the model of a run's first call, and the
  projects. It charts, per role and week, the median input tokens of a run's first call, the median tokens and the
  median cost of a whole run, each only for a week with at least 3 runs of the role, and below them the runs per
  week behind each point. The three charts mark each release of AgentRite at its npm publication date, labelled with
  its version, and a table lists the files read most, summed over the selected projects.
  `harness-units` (**Harness Units**) shows what each unit cost, see [Units](#units). Its selectors are the projects,
  the unit, one or more roles (all by default) and the cost: the list price, its default, or a stored scenario. A table
  lists the units with usage of the selected roles in the time range, each with its variant, sessions, tokens and cost,
  all of its usage and not only that in the range. Two tables show the selected unit per role, harness and model, and
  per
  session and role. The last shows per project the usage in the range that belongs to a unit and that which is
  unattributed, whatever roles are selected. Where a scenario has no price for some events their number is beside the
  cost, and where it has none the cost reads `no price`. The total of that cost then reads `$0`. Without any label all
  usage is unattributed. The table per role, harness and model is ordered by when each row's usage for the unit began,
  the oldest first, and shows that moment as `started`. Every table has the totals of its tokens, cost and events
  without price at its bottom, and none of the sessions.
* Both ports are published on `${TAILSCALE_IP}` only — not the LAN, not the internet. Open `http://<server>:3000`
  from any tailnet device.

Verify the binding is tailnet-only:

```sh
ss -tlnp | grep -E ':3000|:5432'          # should show 100.x.y.z, not 0.0.0.0
curl -sS --max-time 3 http://<server-LAN-ip>:3000 && echo REACHABLE || echo "blocked (good)"
```

### Memory settings of Postgres

The site's `server/.env` can set three memory settings, which `docker-compose.yml` takes. Two of them,
`POSTGRES_SHARED_BUFFERS` and `POSTGRES_WORK_MEM`, it hands to Postgres. A site that sets neither of these two runs with
Postgres's own defaults. `.env.example` holds both with values for a server of 4 GB that runs other services too. Their
values are an example, and not a default of the tool. The third, `POSTGRES_SHM_SIZE`, is a size of the container, and
has a default.

| In `.env` | Example | What it does |
|---|---|---|
| `POSTGRES_SHARED_BUFFERS` | `256MB` | `shared_buffers`: memory that holds pages of the database, taken once |
| `POSTGRES_WORK_MEM` | `16MB` | `work_mem`: the memory a sort may use before it writes to disk |
| `POSTGRES_SHM_SIZE` | `512mb` | `shm_size`: the size of `/dev/shm` of the container of Postgres |

`work_mem` is a limit for each sort of a query and of each of its parallel workers, not for the query. A step that
hashes, a join or a grouping, may use twice as much by Postgres's default, 32 MB with the example. One query can
therefore use it several times over, and the panels of a dashboard run together.

To choose values, start from the memory of the server that is free when the other services run. For `shared_buffers`,
a quarter of the memory of a server that runs Postgres alone is a common start, and less where it shares the server, as
in the example. For `work_mem`, divide what is left by the number of sorts and hashes that can run at once: each panel
of a refresh, times three for a query with two parallel workers, times the sorts and hashes of a query. Keep the product
well below the free memory, since a server that swaps is slower than a sort on disk.

`POSTGRES_SHM_SIZE` is the size of `/dev/shm` of the container, where the parallel workers of a query share memory, as
for a parallel hash. Its default is 512 MB, also when it is empty, where Docker's own is 64 MB. It is a ceiling and not
memory taken in advance, and what is used of it counts as memory of the server. A higher `work_mem` or more queries at
once need more of it. When it is too small, a panel shows
`could not resize shared memory segment ... No space left on device`, which is about this memory and not about the disk.

Postgres is restarted for a change to take effect: `docker compose up -d` makes the container again with the new
values, and with that restarts Postgres. `docker compose restart` does not read `.env` again.

### Migration 007: the stored attribution

`007-store-attribution.sql` adds the column `usage_event.label_key`, its index, the functions and triggers that keep it
and the view `usage_scenario_name`, replaces the two views of migration 006, and attributes the events and labels stored
before. It removes nothing, changes no token count, price, project or label, can be run again, and no device reads or
ships anything again for it. Syncs and dashboards wait while it runs, and a run that fails, as on a deadlock with a
sync, leaves nothing changed and is run again. In this order:

1. On the server, make a new dump: `systemctl --user start harness-db-backup`
2. On a client, pull it: `harness-usage pull-backup`
3. From the development checkout, with the change merged into `master`, copy the schema and the compose file, then set
   the [memory settings](#memory-settings-of-postgres) in the server's `.env`, and on the server, in `server/`, run
   `docker compose up -d`:

   ```sh
   rsync -av server/postgres server/docker-compose.yml <user>@<server>:<path-to-server>/
   ```

4. On the server, in `server/`, apply the migration:

   ```sh
   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U harness -d harness \
     < postgres/migrations/007-store-attribution.sql
   ```

   Go on only when the command succeeds. `ON_ERROR_STOP` makes `psql` stop at the first error and fail; without
   it, it can report success for a migration that was rolled back.

5. Where [migration 008](#migration-008-the-sums-of-the-scenarios) is due too, apply it first. Then copy the dashboards,
   as [below](#updating-the-server-stack)
6. [Update the devices](#updating-the-installation)

A device with the older version keeps shipping against the new schema. One with the new version ships against a database
without the migration too, but its `doctor` and `harness-usage units` fail there.

### Migration 008: the sums of the scenarios

`008-store-scenario-sums.sql` adds the table `usage_scenario_hour`, its index, the functions and triggers that keep it,
and sums the events and scenario rows stored before. The panels "Counterfactual cost over time", "What the local model
is saving" and "Cheapest alternative per project" of `harness-counterfactuals` read it. The migration removes nothing,
changes no stored event or scenario row, and no device is updated or reads or ships anything again for it. It goes on
the server alone, after [migration 007](#migration-007-the-stored-attribution) and before the changed dashboard is
copied there. Syncs wait while it runs. Dashboards can read during the first run; during a later one, the three panels
wait until it
commits. A sync that waits longer than its statement timeout fails and ships again with its next run. A run of the
migration that fails, as on a deadlock with a sync, leaves nothing changed and is run again. It can be run again at any
time, which works the sums out anew and is their repair. In this order:

1. On the server, make a new dump: `systemctl --user start harness-db-backup`
2. On a client, pull it: `harness-usage pull-backup`
3. From the development checkout, with the change merged into `master`, copy the schema to the server:

   ```sh
   rsync -av server/postgres <user>@<server>:<path-to-server>/
   ```

4. On the server, in `server/`, apply the migration:

   ```sh
   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U harness -d harness \
     < postgres/migrations/008-store-scenario-sums.sql
   ```

   Go on only when the command succeeds.

5. Copy the dashboards, as [below](#updating-the-server-stack)

A dashboard that is copied before the migration shows an error in the three panels, which names the missing relation,
until the migration is applied.

### Updating the server stack

The server's `server/` directory is a copy of this one and not a clone, so a change to the stack reaches it by copying.
From the development checkout, with the change merged into `master`:

```sh
rsync -av server/grafana/ <user>@<server>:<path-to-server>/grafana/
```

A change to the schema, its migrations or the services is copied beside `grafana/`, without the server's `.env`:

```sh
rsync -av server/postgres server/docker-compose.yml <user>@<server>:<path-to-server>/
```

On the server, `docker compose up -d` then puts a changed `docker-compose.yml` to use.

Grafana scans `grafana/dashboards/` on its own, so a changed or added dashboard shows within a minute and needs no
restart. A change to `grafana/provisioning/` (the datasource or the dashboard provider) is read at start:
`docker compose restart grafana`. Apply a new migration from `postgres/migrations/` first, as above, when the dashboard
reads what it adds. Leave out `--delete`, so that a dashboard added on the server by hand is kept.

### Point an agent at it

In `~/.config/harness-usage/config.json`:

```json
"postgres": {
  "dsn": "postgres://harness@100.x.y.z:5432/harness",
  "passwordFile": "~/.config/harness-usage/postgres-password"
}
```

Make the password file with the three commands of [Install on a device](#install-on-a-device), then run
`harness-usage doctor` and `harness-usage backfill`.

The file holds the password of the database as it is, not encoded for a URL, and nothing else. One line ending at its
end is ignored, and every other character counts. The group and others must have no permissions on it, or the agent
does not connect. A leading `~/` in `passwordFile` is the home directory. A password in the DSN keeps working without
`passwordFile`, and with both the file wins.

### Moving the password out of the DSN

For a device with the password in its DSN. On each device, in this order:

1. Update the installation first, see [Updating the installation](#updating-the-installation). An older version
   ignores `passwordFile`.
2. Make the password file with the three commands of [Install on a device](#install-on-a-device), with the password in
   use. A DSN has it before the `@`, as `harness:PASSWORD@`, or in its query, as `?password=PASSWORD`. The one in use is
   that of the last `password` parameter of the query. When the query has none, or the last one is empty, it is the one
   before the `@`. In a DSN it may be URL-encoded, as `%40` for `@`, and in the query a `+` stands for a space. In the
   file it is written decoded.
3. In `config.json`, set `postgres.passwordFile` to `~/.config/harness-usage/postgres-password`, and take every password
   out of the DSN: the one before the `@` with the `:` before it, and each `password` parameter of the query. The name
   of a parameter may be URL-encoded too, as `%70assword`. Keep the other parameters.
4. Run `harness-usage doctor --only "postgres connection"`.

A `sync` that fails between these steps keeps its rows queued, and a later one ships them.

### Changing the database password

`POSTGRES_PASSWORD` is read only when the database is created. A change of `server/.env` alone therefore does not
change the password of an existing database, and Grafana would then log in with a wrong one.

Take these steps in this order:

1. Every device runs a version with `passwordFile` and has its password in the file, by
   [the section above](#moving-the-password-out-of-the-dsn).
2. In `server/` on the server, run `docker compose exec postgres psql -U harness -d harness` and in it
   `\password harness`. Choose a password of letters and digits only: Grafana would expand a `$` in it, and its
   dashboards could then not log in. The command asks for the new password and shows it nowhere. From here until its own
   step, a device cannot
   log in, and its `sync` keeps the rows queued.
3. Set the same password as `POSTGRES_PASSWORD` in `server/.env`. It needs no quotes there.
4. Run `docker compose up -d`, which makes the containers again with the new value. `docker compose restart` does not
   read `.env` again. The data is in the volume and stays.
5. On every device, put the new password in the password file with `$EDITOR`, then run
   `harness-usage doctor --only "postgres connection"` and `harness-usage sync`, which ships what was queued. A device
   that is off is done when it is back on, and keeps its rows until then.
6. Open a dashboard, to see that Grafana logs in.

### Backups

Most of the database can be rebuilt from the devices (`restore-archive` + `sync`), but not all of it: the cost of a
row that was repriced (Postgres is authoritative for cost), anything fixed by hand in Postgres, and the history of a
device that is gone. So the server dumps the database every night, and a client pulls the dumps, because a backup that
stays on the server doesn't survive its disk.

Both run on systemd timers that catch up a missed run: the server's dump as soon as it is back up, a client's pull at
its next login. The server keeps 14 dumps, a client 60, so a client can be off for two weeks without missing one.

**On the server.** `server/backup/backup.sh` writes `harness-telemetry-<UTC time>.dump` (`pg_dump -Fc`) to
`~/backups/harness-telemetry`, checks it with `pg_restore --list`, and keeps the newest 14. Override with
`HARNESS_BACKUP_DIR` / `HARNESS_BACKUP_KEEP`. Your user must be in the `docker` group.

```sh
mkdir -p ~/.config/systemd/user
cp server/backup/harness-db-backup.{service,timer} ~/.config/systemd/user/   # adjust ExecStart if not ~/projects/…
sudo loginctl enable-linger $USER     # headless: run user timers without a login
systemctl --user daemon-reload
systemctl --user enable --now harness-db-backup.timer
systemctl --user start harness-db-backup && journalctl --user -u harness-db-backup -n 5   # first dump now
```

The dump runs at 03:30 local time.

**On a client.** It needs `rsync` on both machines and key-based SSH to the server that works without a prompt
(`ssh -o BatchMode=yes <server-host> true`). In `~/.config/harness-usage/config.json`:

```json
"backup": { "source": "<server-host>:backups/harness-telemetry/" }
```

`source` is anything rsync accepts, so a `user@` or an alias from `~/.ssh/config` works. The dumps go to
`~/.local/share/harness-usage/db-backups` (`backup.dir`), and the newest 60 are kept (`backup.keep`). Then:

```sh
harness-usage pull-backup             # first pull, by hand
cp ~/.local/lib/harness-telemetry/agent/install/harness-db-pull.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now harness-db-pull.timer
```

The pull runs at 11:30 local time, or at the next login if the client was off then. If the server is unreachable, it
retries every 10 minutes, up to 6 times. To move it, run `systemctl --user edit harness-db-pull.timer` and add:

```ini
[Timer]
OnCalendar=
OnCalendar=*-*-* 14:00
```

`doctor`'s **last backup** check fails when the newest dump is older than 48 hours (`backup.staleAfterHours`).
On macOS, `pull-backup` and the check work the same, but there is no launchd job for it: schedule it yourself.

**Restore.** Stop the agent's timer on every device so nothing ships halfway, then on the server:

```sh
docker compose exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < harness-telemetry-<time>.dump
```

Restart the timers. Each device's next `sync` ships anything newer than the dump from its outbox.

A dump made before [migration 007](#migration-007-the-stored-attribution) is restored into an emptied database, and not
over the new one: `--clean` cannot drop a table that a view the dump does not know reads. In `server/` on the server,
with the timers stopped as above:

```sh
docker compose exec -T postgres sh -c \
  'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < harness-telemetry-<time>.dump
```

Then apply migration 007 again, and restart the timers.

A dump made before [migration 008](#migration-008-the-sums-of-the-scenarios) is restored into an emptied database in the
same way, since `--clean` cannot drop a table that a function the dump does not know takes as an argument. Then apply
migration 008, after 007 where the dump is older than that one too, and restart the timers.

**Before fixing data by hand,** run `server/backup/backup.sh` first, and make the change inside `BEGIN` … `COMMIT`
so you can check it before it sticks. A fix made only in Postgres is overwritten by the next `backfill` from a
device's outbox. A fix that should last belongs in the outbox, the way `agent/scripts/retag-project.mjs` and
`reroot-project.mjs` do it.

---

## Data model

One fact row per LLM API response, PK `(harness, session_id, message_id)` — so re-syncing and overlapping runs are
idempotent. For Claude Code `message_id` is the API `requestId` (the dedupe key: Claude Code repeats `message.usage` on
every content-block record; summing naively overcounts output ~127% and cache-creation ~121%). For OpenCode it is the
message row id (no dedupe needed). For Junie it is the byte offset of the response's line in `events.jsonl` and the
index of its `modelUsage` entry (see [The Junie source](#the-junie-source)). For Codex it is the API's `response_id`
(see [The Codex source](#the-codex-source)). For Antigravity it is the generation's `response_id`, and `session_id` the
conversation id (see [The Antigravity source](#the-antigravity-source)).

```
harness device session_id message_id ts
provider model agent project git_branch is_sidechain
input_tokens output_tokens reasoning_tokens cache_read_tokens
cache_write_5m_tokens cache_write_1h_tokens
cost_usd  billing('api'|'local'|'free')  priced_by('table'|'override'|'none')
run role home
```

`run` and `role` say which main session or subagent the event belongs to and what it was started as, as set out under
[Runs and reads](#runs-and-reads). The view `usage_run` is one row per run, with its first call and its totals, and the
table `usage_read`, with a primary key of `(harness, session_id, call_id)`, holds the reads.

`home` is the [home the event was read from](#the-home-of-an-event). The table `usage_label` holds the labels of the
session traces, keyed by a hash of the fields that divide usage. `label_key` is the label an event belongs to, which
[triggers keep](#how-usage-is-divided) and the agent does not write. The view `usage_attributed` gives each event with
its label, `usage_scenario_name` lists the names of the stored scenarios,
and `usage_attributed_price` repeats those rows once per price, see [Units](#units).

The table `usage_scenario_hour` holds sums of the scenario rows that have a price, per hour, device, harness, model,
project, billing, scenario and cache model: the number of rows, their input, output and reasoning tokens, the cost of
their events and the cost under the scenario. The comparisons on `harness-counterfactuals` read it in place of the
rows. Triggers keep it within every write that changes an event or a scenario row, a statement entered by hand
included, and the agent does not write it. It follows from `usage_event` and `usage_scenario` alone, so
[migration 008](#migration-008-the-sums-of-the-scenarios) can work it out again at any time. Two kinds of statement
cannot be kept right, and are refused with an error so that nothing of them is stored:

* One statement that changes or deletes events and also writes scenario rows, as with a `WITH`. Make two statements in
  one transaction
* A change or deletion of events, or a write of scenario rows, in a transaction at `REPEATABLE READ` or `SERIALIZABLE`.
  Make it at the default isolation

`project` is **the repository root** the work belongs to: at extraction each event's working directory is resolved to
its nearest `.git` ancestor (a directory or a file, so a submodule counts), so subdirectories of one repo no longer
split into separate "projects" on the dashboard. A linked git worktree is filed under its main checkout, so the
worktrees a harness creates for subagents (`<repo>/.claude/worktrees/agent-…`) do not become projects of their own.
This includes a working directory that is missing at sync time, e.g. one that exists only on a branch that is not
checked out. A working directory with no `.git` above it keeps its raw
value, and a `.git` at or above `$HOME` is ignored so a dotfiles repo cannot swallow everything into `~`. Set
`"project": { "detectRoot": false }` in `config.json` to store the raw working directory instead (pre-plan-008
behaviour). Events recorded before this was introduced keep their old subdirectory value until repaired in place with
`node agent/scripts/reroot-project.mjs` (run per device — it walks that machine's filesystem; `doctor`'s "projects are
repo roots" check flags what still needs it).

An event read from an [extra home](#extra-homes) is the exception: its `project` is what the `homes` entry says, a
name such as `norareit` unless the entry gives a path. A name is left alone by the repository-root rule and by
`reroot-project.mjs`. The dashboard shows the last path segment of `project`, so `norareit` and
`~/projects/norareit` appear as one project in every panel that groups by that; the scenario table groups by the raw
value and shows the two separately.

#### Splitting one repo into several projects — `.harness-split`

Sometimes one git repo is, in your head, several projects — a `janestreet/` repo that holds `archmadness`,
`pentupfrustration`, `hint-singles` as distinct things. By default all of those collapse into `janestreet`. To keep them
separate **without splitting the repo**, drop an empty marker file named **`.harness-split`** in the container
directory:

```sh
touch ~/projects/janestreet/.harness-split   # content is ignored; a comment is nice
```

Now each **immediate child** of `~/projects/janestreet` (`archmadness`, `pentupfrustration`, …) becomes its own
`project`, while:

- work at `janestreet`'s own top level still resolves to `janestreet` (the repo root);
- every *other* repo still collapses to its root as usual;
- the marker lives in the repo, so it is identical on every device — no per-device config.

The fine print, because this is finicky:

- **Presence is the whole signal.** An empty file is enough; its contents are never read.
- **One level only.** It splits the container's *immediate* children, not grandchildren. A path deeper inside a child
  (`archmadness/puzzles/x`) still resolves to `archmadness`.
- **It beats the repo's `.git`** for paths inside a child (the marker sits one level above the children, so the walk
  reaches it first), which is why the sub-projects win.
- **It only takes effect at extraction time**, on the machine that has the files — and `reroot-project.mjs` honours it
  too, so **create the marker _before_ you run the repair**, or the old rows will collapse to the repo root instead of
  staying split. Adding the marker later means re-running the repair.
- **Ignored at or above `$HOME`**, same as `.git`.

Local readable copy: `~/.local/share/harness-usage/events/YYYY-MM-DD.jsonl`, one object per line. `state.sqlite`
alongside holds the sync cursors and the unsynced outbox. Claude Code prunes its own transcripts after ~30 days, so the
JSONL archive is the only durable history past that window — which is why extraction runs and archives regardless of
whether the server is reachable.

If `state.sqlite` is ever lost, recovery is two steps, in this order:

```sh
harness-usage restore-archive   # JSONL archive -> outbox (all durable history)
harness-usage sync              # ship it, then pick up anything newer
```

`restore-archive` reads the archive last-wins per event and inserts only what the outbox is missing, so it never
overwrites live state with an archived line whose cost fields are as-of-first-archival. **`backfill` alone is not
enough** — it only re-reads the harnesses' own files, and Claude Code has pruned anything past ~30 days.

### Reading the archive correctly

The archive is **append-only, and a line can be superseded**. Read it *last-wins per `(harness, session_id,
message_id)`* — never as a naive sum:

```sh
# WRONG — double-counts superseded lines
jq -s 'map(.cost_usd) | add' events/*.jsonl

# right — last line per event wins
jq -s 'group_by(.harness + .session_id + .message_id)
       | map(last) | map(.cost_usd) | add' events/*.jsonl
```

Postgres is unaffected either way: `sink-postgres.js` upserts on the same key, so superseded lines collapse onto one
row.

A line is appended only when the **extracted** data is new or changed — never for a reprice, since costs are derived and
recomputable. Under the plan-004 freeze the archive's cost and Postgres therefore agree for every row **except one
repriced since it was first archived**: `reprice` re-values the outbox (and Postgres) but appends no archive line, since
the token counts did not change. So the archive is authoritative for token counts and **Postgres is authoritative for
cost** — they differ only where an explicit reprice has run.

The reads are archived likewise under `reads/`, and the [labels](#the-session-trace-and-its-labels) under `labels/`.

`harness-usage compact-archive` rewrites the files keeping the last line per event, if duplicates accumulated before
this rule existed.
