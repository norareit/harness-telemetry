# 0012 Record what a run reads and how it starts

## Context

The agent records what each call to a model cost, but not what filled the context it paid for. The human maintains
AgentRite, whose instructions every session of a project that uses it loads, and wants to see at every release of
AgentRite how much context a session takes when it starts, per role, and which files sessions read while they work.
The figures are for following each harness over time, so that a change that makes its runs take in more shows as a
step in that harness's figures, and not for comparing harnesses, which load and read the instructions each in their
own way. An earlier measurement had a model search the transcripts by hand, which is costly, unchecked and only sees
the transcripts a harness has not yet pruned.

The agent already reads the usage of all five harnesses, so the start of a run and what a run cost can be told for
each of them once every event knows its run and its role. The transcripts of Claude Code and OpenCode also hold every
call of a read tool with the file's path and what it returned. Recording those reads beside the usage keeps the history
past the harness's retention and puts it on the dashboard. AgentRite's unit 0150 consumes the data through a command of
this project, `harness-usage reads`, and knows nothing of its database.

On the size of the data: in the 10 weeks of Claude Code transcripts on the desktop client there are about 3,600
calls of the read tool, some 50 a day. A read is part of a response, and the agent already stores a row per response,
so the reads grow more slowly than the usage the server already holds.

## Requirements

1. For Claude Code and OpenCode, every call of the harness's read tool that returned a file's content is recorded
   once, with the harness, device, session, run, time, project, the path, whether the whole file was returned, the
   characters returned, and the tokens estimated as those characters divided by 4, rounded up. The characters are
   what the tool returned into the context, counted in Unicode code points: for Claude Code the file's content in the
   result, and for OpenCode the whole text of the tool's result, with what the tool writes around the file's lines.
   The content is not stored.
2. The path is relative to the run's project directory when the file lies inside it, and absolute otherwise. The
   run's project directory is the directory the agent resolves the project of the run's usage from: for a run on the
   device, the repository root or `.harness-split` sub-project of the working directory its harness recorded, and for
   a run from an extra home, which is filed under the `project` of its `homes` entry, the repository root of the
   working directory recorded in that home, as `/work`. Where no repository root is found, because the directory lies
   in none or root detection is turned off, it is the working directory the harness recorded. For a run from an extra
   home, a file under that directory counts as the same file under `project`, so its path is relative. A read is whole
   only when the call asked for no range of lines
   and the harness reported its result as not truncated. A read of a directory, an image or a PDF, a call that failed
   and a call not yet completed are not recorded.
3. For all five harnesses, a run is a main session or one subagent of it. Every usage event and every read carries
   the run it belongs to, and the role of the run: the name of the agent it was started as, where the harness
   records one, and none where it records none. For Claude Code that is the `agentType` of a subagent's metadata, and
   the agent a main session was started with, which its transcript records as `agentSetting`. For OpenCode it is the
   agent of the run's first assistant message, which a later message of another agent, as `compaction`, does not
   change. For Codex and Junie it is the agent the source records today, a subagent's role for Codex and the agent's
   name for Junie, and for a main session the agent it was started as where the transcript records one. Antigravity
   records no agent, and its runs have none. A main session of Codex or Antigravity that AgentRite starts in a role is
   told the role in its prompt and not started as an agent, so it has no role either.
4. Reads are written to the local archive and the outbox and shipped to Postgres as usage events are, and a re-read,
   a `backfill` or an overlapping run stores each read once. An OpenCode call that completes after a sync has read its
   session is recorded by a later sync. `restore-archive` restores the reads and the run and role of the usage events
   with the rest of the archive, and `compact-archive` keeps them.
5. The first sync after the change records the reads and the runs of the transcripts already on disk, and the usage
   events stored before it get their run and role where the transcripts still hold them. An event whose transcript no
   longer holds it gets neither and belongs to no run.
6. `harness-usage reads --since <time>` prints, from Postgres and for every device, the JSON document of "The
   contract with AgentRite" below, and exits with 0. When Postgres cannot be reached or `<time>` is not an ISO 8601
   time, it prints the reason to standard error and exits with another status.
7. The dashboard shows, per harness, per role and per week, the median input tokens of a run's first call and the
   median tokens and cost of a whole run, and the files read most in a chosen period, with the number of reads and
   their estimated tokens. A week's sample is the runs that started in that week, each with the sum of all its usage
   events, whatever time range the dashboard shows. A run's first call is its first usage event.
8. `doctor` checks that every read-tool call of the transcripts it lists is either in the device's local store as a
   read or left out for a reason of requirement 2, and names the first one that is neither. A result of a shape the
   extractor does not recognise is neither.
9. The README describes what is recorded of a read and a run, the key of a read, the contract of `harness-usage
   reads` and the limits below, and lists the command under "Commands".
10. Unit tests that touch no real home cover the extraction of runs and roles from all five harnesses and of reads
    from Claude Code and OpenCode, the 1.x and 2.x database of OpenCode included, and the output of
    `harness-usage reads`. The extraction is checked against a copy of real data and not against the live
    installation.

## The contract with AgentRite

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

* `harness` is one of `claude-code`, `opencode`, `codex`, `junie` and `antigravity`, the names the agent stores
* `runs` holds the runs of every harness that started at or after `since`. A run's `started` is the time of its first
  usage event, and a run with no usage event is not in `runs`
* `role` is `null` where the harness records no agent for the run
* `reads_recorded` is false for a harness whose reads are not recorded, whose `reads` is then empty and says nothing
  about what the run read. Where it is true, `reads` holds the reads of the run recorded so far, and an empty `reads`
  says that none was recorded, not that the run read nothing: a read of an image or a PDF is never recorded, and a
  read that completes after the sync that shipped the run's usage comes with a later one
* `first_call_input_tokens` is the input, cache read and cache write tokens of the run's first call to the model, which
  is its first usage event. The exception: where the first usage event of an OpenCode run is a message of several
  steps, it is the input of the last of those steps and not of the first
* `path` is relative to `project` when the file lies inside it, and absolute otherwise. A file under the run's project
  directory of requirement 2 lies inside `project`, also when the run came from an extra home whose files lie under
  the container's working directory. `tokens` is that of requirement 1
* `whole` is true when the read returned the whole file, by the test of requirement 2. The exception: an OpenCode read
  of a file with a line longer than 2,000 characters, which OpenCode shortens without reporting the result as
  truncated, can be `whole` without the whole file
* A field this document does not name may be added without a new `version`. A change to a field it names raises
  `version`, since AgentRite refuses a version it does not know

## Decisions

- The supported usage: the human, as the one user, runs the agent on their own devices and reads the figures of the
  harnesses whose sources are enabled there, of the sandbox homes listed under `homes` among them. The figures hold
  for the runs whose events reached Postgres from a device that runs the agent of this unit, and a run on a device
  not yet upgraded, or whose events have not been shipped, is missing from them. The transcripts of an extra home are
  input from a container: the agent checks their shape so that a malformed record is skipped and does not stop the
  sync or write outside the archive, and takes what a well-formed record says as true. It does not defend against a
  home written to mislead it
- Every file read is recorded, not only AgentRite's. The agent stays general, as it is for usage, and what counts as
  AgentRite's is decided by AgentRite. Paths and sizes are small, and the estimate in "Context" puts the growth below
  that of the usage
- The contract is a command and not the tables, so that the schema can change without AgentRite and AgentRite needs
  no access to the database. The README states the contract, and a change to it is a unit of this project
- The contract fits AgentRite's approved unit 0150 without a change to it. 0150 names no spelling of a harness, so
  this spec gives the names the agent stores, and its example's `claude` is only an example. 0150 makes a path
  relative to `project` when the file lies inside it. A run from an extra home has a `project` that is a path or label
  of the device, while its files lie under the container's working directory, so requirement 2 maps that directory
  to `project`: a file under it is the same file under `project`, and its path is relative under both contracts.
  The two exceptions the contract states, for `first_call_input_tokens` and for `whole`, are not in 0150, which is
  left as approved, and the mismatch is accepted as a limitation. Both cases would enter 0150's report under its
  definitions, as a multi-step first message in the first-call median of OpenCode or a shortened line among its whole
  reads, but neither has been seen in the data the report is for: no OpenCode message of several steps was found, and
  AgentRite's instruction files have no line longer than 2,000 characters. Should either occur, aligning 0150 is a
  change to AgentRite then
- The estimate of 4 characters per token is the rule AgentRite uses too. No tokenizer covers every model the
  harnesses use
- A read counts the characters the tool returned into the context, not the file's own text. That is what the run took
  in, and it stays comparable over time within one harness. For OpenCode it includes what the tool writes around the
  file's lines, so a read there counts more than AgentRite's count of the same file. Stripping that wrapper was
  rejected: it depends on the tool's output format, which changes between versions
- A read is counted once, for the tokens it returned. Its cost on later turns, paid again from the cache, is not
  estimated
- A read is whole only on the harness's own evidence that it asked for the whole file and got it. A read whose result
  holds the whole file without that evidence counts as partial, which undercounts whole reads rather than inventing
  them. OpenCode shortens a line longer than 2,000 characters without reporting the result as truncated, so a read of
  a file with such a line can count as whole. That is accepted as a limitation: the instruction files the figures are
  for have no such line. Recognising OpenCode's notice of a shortened line was rejected, since it depends on the text
  of the tool's output, which changes between versions
- Runs and roles are recorded for all five harnesses, and reads only for the two with a read tool whose result holds
  the content
- The first call and the whole run follow a harness over time and do not compare harnesses. A harness that has the
  agent read its instructions after the first call, as Codex and Junie do, shows less in its first call than one that
  loads them before it, for the same instructions. The README and the dashboard say so where they show the figures
- A run's first call is its first usage event, which is what the agent stores. For OpenCode a usage event is a
  message, and in what was observed a message holds one step, one call to the model: in the 1.x database of the
  desktop client, none of 9,266 messages with a step's usage had more than one. OpenCode does not guarantee it. Should
  a message hold several steps, OpenCode keeps the
  tokens of the last of them on the message, and its usage event gives that step's input and not the first's. That
  is accepted as a limitation and the README says so. Reading OpenCode's usage per step was rejected, as a change to
  how its usage is recorded for a case not seen
- A run's reads are those recorded when the contract is printed. A read that a later sync picks up is missing until
  then, which is accepted as a limitation: a sync before the release's report records them
- A run starts at its first usage event and exists only with one, so that `started` and the first call are one event
  and a run's history either reached the agent or did not. A run whose transcript was pruned before the change is
  absent, not present with no reads
- A run's role is what the harness records, and is not told from the prompt, since that would need knowledge of
  AgentRite, which is a non-goal. The main sessions of Codex and Antigravity that AgentRite starts in a role are
  therefore without one, which is accepted as a limitation
- A run's role is fixed by its start, so that a run counts under one role and its totals are not split
- The first call of a run gives its start-up because it holds everything the harness loaded before any work, the
  harness's own system prompt and tools included, which this project does not separate
- A week of the dashboard is the runs that started in it, each counted whole, so that a run that crosses the end of a
  week or of the chosen range is not counted in part. A run still going counts at its total so far, which is accepted
  as a limitation: the figures of the current week can still rise
- `doctor` checks the device's local store and not Postgres, as its checks of stored cost and of unpriced events do,
  so that it works offline and says what the device recorded

### The checklist for harness sources

Of [`docs/harness-checklist.md`](../../docs/harness-checklist.md). Items 1 to 21 below are for the reads of the
Claude Code and the OpenCode source. For the run and the role, in all five sources:

* **Where (1) and incremental reading (12).** Taken from the records the source already reads, with no new file and
  no new cursor, but a Claude Code subagent's `meta.json`, and for OpenCode the agent of a session's first assistant
  message
* **Identity (4).** The run of a Claude Code subagent is its transcript's agent id, of an OpenCode subagent its child
  session, of Codex the `thread_id` its records carry, or its `session_id` where they carry none, of Junie the agent's
  id in the session, and of Antigravity its
  conversation. Each stays the same across a re-read, a `backfill` and two paths to the same file
* **Agent and sidechain (11).** Requirement 3. `agent` and `is_sidechain` keep what they hold
* **Extra homes (16).** Read in every extra home, as the source's usage is
* **Tests (20) and README (21).** Requirements 10 and 9
* **The other items** do not apply: the run and the role change no token, price, time, project or format of usage

For the reads:

1. **Where.** Claude Code: the tool calls and tool results of the session and subagent transcripts the source already
   lists, and a subagent's `agent-<id>.meta.json` beside its transcript. OpenCode: the tool parts of the read tool, in
   the 1.x `part` table, whose result is the part's `state.output`, and in the 2.x `session_part` table, whose result
   is the text of the part's `state.content`. The source reads neither table today. `doctor` lists them as the
   extractor does
2. **One event.** One read is one call of the read tool. Claude Code writes its result once, on the `tool_result`
   record that answers the call. The key is the harness, the session and the call's id: `tool_use_id` for Claude
   Code, `callID` for OpenCode 1.x and `call_id` for 2.x
3. **Records that differ.** Claude Code repeats no tool result. An OpenCode part is updated while the tool runs, and
   only a part whose status is `completed` gives a read, also when it completes after a sync, requirement 4. A read
   already stored is replaced by the same key
4. **Identity.** The call's id stays the same across a re-read, a `backfill` and OpenCode's conversion to 2.x, which
   keeps the call. Two homes that hold the same call give one read, as for usage
5. **Tokens.** Not a token mapping of usage: the estimate of requirement 1, from the characters of the result, which
   for Claude Code is the `file.content` of the result and for OpenCode the result named in item 1
6. **Records that are not usage.** A failed call, a directory, a read of an image or a PDF, which return no text, and
   a call not yet completed are not recorded as reads
7. **Provider and model.** Do not apply to a read, which is not priced
8. **Billing and price.** Do not apply, for the same reason
9. **Timestamp.** Claude Code: the `timestamp` of the result's record. OpenCode: the time the part completed. Both are
   the same on a re-read
10. **Project.** The run's project, resolved as for usage, and the path made relative to the run's project directory,
    requirement 2
11. **Agent and sidechain.** Requirement 3. `agent` and `is_sidechain` keep what they hold, so the dashboard does not
    change meaning
12. **Incremental reading.** A read completed after a sync is recorded by a later one, requirement 4. The first sync
    after the change reads what is on disk, requirement 5
13. **Retention.** Claude Code prunes its transcripts after about 30 days. Reads before that are lost, which is why
    they are recorded as they happen. OpenCode keeps its database
14. **Versions of the format.** Claude Code's result is recognised by its `type` of `text` and its `file`, and a
    result of another shape is named by `doctor`, requirement 8. OpenCode is read in both parts, as for usage, and a
    converted database gives one read per call. Whether a read is whole is told by requirement 2 from the range the
    call asked for and the truncation the result reports
15. **Reading while the harness writes.** As for usage: Claude Code's files only by lines complete, OpenCode's
    database read-only
16. **Extra homes and untrusted input.** Read in every extra home, under its rules and the supported usage. A result
    passes a shape check of its path, content and line counts before it is recorded, and a `meta.json` is read only as
    a regular file in the home
17. **Credentials.** Paths can name private files, so the data stays as private as the rest of the archive. No
    content is stored
18. **`doctor`.** Requirement 8
19. **Configuration.** No new setting: reads are recorded wherever the source is enabled
20. **Tests.** Requirement 10
21. **README.** Requirement 9

## Non-goals

- Reads made with a shell command, as `cat` or `sed -n`, in any harness. Codex reads files only this way, so its
  reads are not comparable with those of the harnesses with a read tool until shell reads are recorded. Telling a
  read from another command, and one file's part of a command's output from another's, is a decision of its own
- Junie's reads. Its events name the file it opened, but hold neither the content nor its size nor a line range, so a
  read would have a path and no tokens
- Antigravity's reads. Whether its conversations hold the calls of its tools is not established
- What a harness loads without a tool call, such as `CLAUDE.md` and the files it imports. It shows only in the first
  call's input, and AgentRite counts it from its files
- Any knowledge of AgentRite, its roles or its files in this project

## Beyond the request

1. Record what OpenCode 2 loaded as instructions at a session's start, which its database appears to keep in tables
   of its own (`instruction_entry` and `instruction_blob`). It would give the start-up per file for OpenCode, for the
   cost of finding out what those tables hold and a source change. Without it, the start-up is the first call's
   input as a whole, and AgentRite's counts from its files give the split
