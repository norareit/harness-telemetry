# 0012 Record what a run reads and how it starts

## Context

The agent records what each call to a model cost, but not what filled the context it paid for. The human maintains
AgentRite, whose instructions every session of a project that uses it loads, and wants to see at every release of
AgentRite how much context a session takes when it starts, per role, and which files sessions read while they work.
An earlier measurement had a model search the transcripts by hand, which is costly, unchecked and only sees the
transcripts a harness has not yet pruned.

The agent already reads the transcripts of Claude Code and OpenCode, which hold every call of a read tool with the
file's path and what it returned. Recording those reads beside the usage keeps the history past the harness's
retention and puts it on the dashboard. AgentRite's unit 0150 consumes the data through a command of this project,
`harness-usage reads`, and knows nothing of its database.

On the size of the data: in the 10 weeks of Claude Code transcripts on the desktop client there are about 3,600
calls of the read tool, some 50 a day. A read is part of a response, and the agent already stores a row per response,
so the reads grow more slowly than the usage the server already holds.

## Requirements

1. For Claude Code and OpenCode, every call of the harness's read tool that returned a file's content is recorded
   once, with the harness, device, session, run, time, project, the path, whether the whole file was returned, the
   characters returned, and the tokens estimated as those characters divided by 4, rounded up. The content of the
   file is not stored.
2. The path is relative to the project's repository root when the file lies inside it, and absolute otherwise. A
   read of a directory, or a call that failed, is not recorded.
3. A run is a main session or one subagent of it. Every usage event and every read carries the run it belongs to, and
   the role of the run: the name of the agent it was started as, where the harness records one. For Claude Code that
   is the `agentType` of a subagent's metadata, and the agent a main session was started with, which its transcript
   records as `agentSetting`. For OpenCode it is the agent of the run's messages.
4. Reads are written to the local archive and the outbox and shipped to Postgres as usage events are, and a re-read,
   a `backfill` or an overlapping run stores each read once.
5. The first sync after the change records the reads and the runs of the transcripts already on disk, and the usage
   events stored before it get their run and role where the transcripts still hold them.
6. `harness-usage reads --since <time>` prints, from Postgres and for every device, the JSON document of "The
   contract with AgentRite" below, and exits with 0. When Postgres cannot be reached or `<time>` is not an ISO 8601
   time, it prints the reason to standard error and exits with another status.
7. The dashboard shows, per role and per week, the median input tokens of a run's first call, and the files read most
   in a chosen period, with the number of reads and their estimated tokens.
8. `doctor` checks that every read-tool call of the transcripts it lists is either recorded or left out for a reason
   of requirement 2, and names the first one that is neither.
9. The README describes what is recorded of a read and a run, the key of a read, the contract of `harness-usage
   reads` and the limits below, and lists the command under "Commands".
10. Unit tests that touch no real home cover the extraction of reads and runs from both harnesses, the 1.x and 2.x
    database of OpenCode included, and the output of `harness-usage reads`. The extraction is checked against a copy
    of real data and not against the live installation.

## The contract with AgentRite

```json
{
  "version": 1,
  "since": "2026-11-01T00:00:00Z",
  "runs": [
    {
      "harness": "claude",
      "project": "/home/someone/projects/example",
      "role": "implementer",
      "started": "2026-11-02T09:15:00Z",
      "first_call_input_tokens": 41200,
      "reads": [
        { "path": "node_modules/agentrite/roles/implementer.md", "whole": true, "tokens": 2210 }
      ]
    }
  ]
}
```

* `runs` holds the runs that started at or after `since`, of the harnesses whose reads are recorded
* `role` is `null` where the harness records no agent for the run
* `first_call_input_tokens` is the input, cache read and cache write tokens of the run's first usage event
* A field this document does not name may be added without a new `version`. A change to a field it names raises
  `version`, since AgentRite refuses a version it does not know

## Decisions

- Every file read is recorded, not only AgentRite's. The agent stays general, as it is for usage, and what counts as
  AgentRite's is decided by AgentRite. Paths and sizes are small, and the estimate in "Context" puts the growth below
  that of the usage
- The contract is a command and not the tables, so that the schema can change without AgentRite and AgentRite needs
  no access to the database. The README states the contract, and a change to it is a unit of this project
- The estimate of 4 characters per token is the rule AgentRite uses too, so that a read and a file counted by
  AgentRite compare. No tokenizer covers every model the harnesses use
- A read is counted once, for the tokens it returned. Its cost on later turns, paid again from the cache, is not
  estimated
- Shell reads, as `cat` or `sed -n`, are not recorded. Telling a read from another command and its output from that
  of the other files of one command is guesswork
- The first call of a run gives its start-up because it holds everything the harness loaded before any work, the
  harness's own system prompt and tools included, which this project does not separate

### The checklist for harness sources

Of [`docs/harness-checklist.md`](../../docs/harness-checklist.md), for the Claude Code and the OpenCode source:

1. **Where.** Claude Code: the tool calls and tool results of the session and subagent transcripts the source already
   lists, and a subagent's `agent-<id>.meta.json` beside its transcript. OpenCode: the tool parts of the 1.x `part`
   table and of the 2.x tables, which the source already reads. `doctor` lists them as the extractor does
2. **One event.** One read is one call of the read tool. Claude Code writes its result once, on the `tool_result`
   record that answers the call. The key is the harness, the session and the call's id: `tool_use_id` for Claude
   Code, `callID` for OpenCode
3. **Records that differ.** Claude Code repeats no tool result. An OpenCode part is updated while the tool runs, and
   only a part whose status is `completed` gives a read. A read already stored is replaced by the same key
4. **Identity.** The call's id stays the same across a re-read, a `backfill` and OpenCode's conversion to 2.x, which
   keeps the part. Two homes that hold the same call give one read, as for usage
5. **Tokens.** Not a token mapping of usage: the estimate of requirement 1, from the characters of the returned
   content, which for Claude Code is the `file.content` of the result and for OpenCode the `output` of the part
6. **Records that are not usage.** A failed call, a directory and a read of an image or a PDF, which return no text,
   are not recorded as reads
7. **Provider and model.** Do not apply to a read, which is not priced
8. **Billing and price.** Do not apply, for the same reason
9. **Timestamp.** Claude Code: the `timestamp` of the result's record. OpenCode: the end time of the part. Both are
   the same on a re-read
10. **Project.** The run's project, resolved as for usage. A path is made relative to that repository root
11. **Agent and sidechain.** Requirement 3. `agent` and `is_sidechain` keep what they hold, so the dashboard does not
    change meaning
12. **Incremental reading.** The cursors of the sources already cover the records that hold the reads, so no new
    cursor is added. The first sync after the change reads what is on disk, requirement 5
13. **Retention.** Claude Code prunes its transcripts after about 30 days. Reads before that are lost, which is why
    they are recorded as they happen. OpenCode keeps its database
14. **Versions of the format.** Claude Code's result is recognised by its `type` of `text` and its `file`, and a
    result of another shape is counted by `doctor`. OpenCode is read in both parts, as for usage, and a converted
    database gives one read per call
15. **Reading while the harness writes.** As for usage: Claude Code's files only by lines complete, OpenCode's
    database read-only
16. **Extra homes and untrusted input.** Read in every extra home, under its rules. A result passes a shape check of
    its path, content and line counts before it is recorded, and a `meta.json` is read only as a regular file in the
    home
17. **Credentials.** Paths can name private files, so the data stays as private as the rest of the archive. No
    content is stored
18. **`doctor`.** Requirement 8
19. **Configuration.** No new setting: reads are recorded wherever the source is enabled
20. **Tests.** Requirement 10
21. **README.** Requirement 9

## Non-goals

- Reads in Junie, Codex and Antigravity. AgentRite runs its roles in Claude Code and OpenCode above all, and each other
  harness is a source unit of its own
- What a harness loads without a tool call, such as `CLAUDE.md` and the files it imports. It shows only in the first
  call's input, and AgentRite counts it from its files
- Any knowledge of AgentRite, its roles or its files in this project

## Beyond the request

1. Record what OpenCode 2 loaded as instructions at a session's start, which its database appears to keep in tables
   of its own (`instruction_entry` and `instruction_blob`). It would give the start-up per file for OpenCode, for the
   cost of finding out what those tables hold and a source change. Without it, the start-up is the first call's
   input as a whole, and AgentRite's counts from its files give the split
