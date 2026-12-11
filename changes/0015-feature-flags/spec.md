# 0015 Feature flags, with the recording of reads behind the first

## Context

Unit 0012 (`changes/0012-record-what-a-run-reads/`) made the agent record what a run reads and how it starts: the reads
of the read tools of Claude Code and OpenCode, a run and a role on every usage event of all five harnesses, the command
`harness-usage reads`, the dashboard panels and `doctor`'s "reads recorded" check. Nothing turns any of it on or off.
Its spec says so under item 19 of the checklist for harness sources: no new setting, reads are recorded wherever the
source is enabled.

The human wants that feature behind a feature flag in a configuration of the device, and expects more flags to come. So
the configuration holds a list of flags, each set explicitly to `true` or `false`, and `doctor` fails when a flag the
agent expects has no value, naming each one that is missing.

The device's configuration file today holds `device`, `postgres`, `sources`, `homes`, `pricing`, `sync`, `backup`,
`project` and `scenarios`. Every key has a built-in value, so a file that omits one behaves as the built-in value says.
The configuration of the live installation holds no flag, so the first run of the agent of this unit meets a file
without them.

## Requirements

1. The device's configuration file, the one the agent already reads, holds the feature flags under the key `features`,
   as an object of flag name to boolean:

   ```json
   "features": {
     "reads": true
   }
   ```

   The agent expects a fixed set of flags, which this unit makes the one flag `reads`. It has no built-in value for
   any flag.
2. A flag is enabled only when `features` holds the boolean `true` for it. It is disabled when `features` holds
   `false` for it, holds no value for it, or holds a value that is not a boolean, when `features` is absent or is not
   an object, and when there is no configuration file. None of these makes a command refuse to run, but for
   requirement 8, and none makes reading the configuration fail. A name in `features` that the agent does not expect
   has no effect outside `doctor`: it enables and disables nothing, stops no command and does not make reading the
   configuration fail.
3. `doctor` has a check named `feature flags`. It fails when `features` holds no boolean for a flag the agent
   expects, and its detail names every such flag, all of them when there are several, says for each whether it is
   missing or which value it holds that is not a boolean, and names the configuration file and the key to set. It
   passes when every expected flag holds a boolean and requirement 13 finds no name, and its detail then lists each
   expected flag with its value. It runs, and fails for every expected flag, also when there is no configuration
   file.
4. With `reads` enabled, the agent does everything unit 0012 specifies.
5. With `reads` disabled, a sync records no read: it writes none to the local store, to the archive or to the outbox,
   from the device's own sources and from the extra homes alike. It records the usage events exactly as with the flag
   enabled: the same events under the same keys, with the same tokens, cost, run and role.
6. Disabling `reads` removes nothing. The reads in the local store, in the archive and in Postgres stay, a read still
   queued in the outbox is shipped by the next sync that ships, and `restore-archive` and `compact-archive` treat the
   reads of the archive as they do with the flag enabled.
7. The first sync with `reads` enabled after one or more syncs with it disabled records every read that the
   transcripts and databases on disk hold, of the device's own sources and of the extra homes, those made while the
   flag was disabled among them, without the command `backfill` being run. The same holds when the flag was never
   enabled on the device before, and when the one-time re-read of unit 0012 ran with it disabled. That sync stores
   each read once, stores no usage event twice, and prices again no stored usage event whose pricing inputs, its
   provider, its model and its tokens, are unchanged. A stored usage event whose tokens differ on that sync's read
   is corrected and priced again, as a `backfill` does. The sync after it, with nothing read in between, records no
   new read.
8. With `reads` disabled, `harness-usage reads` prints to standard error that the feature is disabled, with the
   configuration file and the key that enables it, prints nothing to standard output, exits with status 1, and does
   not connect to Postgres. It does so whatever `--since` holds and also without it: where the flag is disabled and
   `--since` is not an ISO 8601 time or is not given at all, the command refuses for the disabled flag, with that
   message and status 1, and not for the time. With it enabled, the command is that of requirement 6 of unit 0012,
   its document is unchanged, with `version` 1, and a call without `--since` stays the usage error with status 2 it
   is today.
9. With `reads` disabled, `doctor` leaves out the "reads recorded" check, as it leaves out the check of a source that
   is disabled. With `reads` enabled and the last sync run with it disabled, the check passes with a note that reads
   are recorded from the next sync, and names no call.
10. The output of `sync` says, in place of its count of reads recorded, that reads are not recorded because the flag
    `reads` is disabled, where it is.
11. The example configuration holds `features` with `reads` set to `true` and a comment that says what the key is,
    that every flag `doctor` names must be set to `true` or `false`, and what `reads` turns on. The comment is the
    key `//features` beside `features`, as the example's `//homes` and `//scenarios` are, and `features` itself
    holds nothing but flags, so that the example passes the `feature flags` check. The README has a
    section on feature flags that states the key and its shape, each flag with what it covers and what it does not,
    that a flag without a boolean is disabled and fails `doctor`, that a name under `features` the agent does not
    expect fails `doctor` and has no other effect, a comment key inside `features` among them, what disabling
    `reads` leaves in place and what
    enabling it again records, and that a configuration written before this version needs the flag added. Its section
    on runs and reads, its entry of `harness-usage reads` and its list of `doctor`'s checks say what the flag changes
    in each, and the entry of `harness-usage reads` names status 1 for a disabled flag among the command's statuses.
12. Unit tests that touch no real home and pass with an empty `HOME` cover: the reading of a flag as `true`, as
    `false`, missing, with a value that is not a boolean, with `features` absent and with `features` not an object;
    the `feature flags` check on each of those and with two expected flags both missing, which names both; that check
    with one and with two names the agent does not expect, beside flags that are all set, which fails and names each,
    and with a missing flag and an unexpected name together, which names both; the `features` of the committed example
    configuration, which passes the check; a sync with an unexpected name under `features`, which runs as without
    it; a sync
    with `reads` disabled, which records the usage events with their run and role and no read; the sync that enables
    it again, which records the reads made meanwhile, and the one after, which records none; a queued read shipped
    while the flag is disabled; and the "reads recorded" check left out, and passing with its note. Tests through the
    command's entry point, as the project's end-to-end tests of the command line are, cover `sync`'s output and
    `harness-usage reads` with the flag disabled, which exits with status 1 with a valid `--since`, with one that is
    not an ISO 8601 time and with none, with the same message and nothing on standard output, and `doctor` with the
    flag missing.
13. `doctor`'s `feature flags` check also fails when `features` holds a name that the agent does not expect, whatever
    its value, and its detail names every such name, all of them when there are several. Where expected flags also lack
    a boolean, the one detail names those flags and these names. (was BTR1)

## Decisions

- **The supported usage.** The human, as the one user, sets the flags of each device in that device's configuration
  file, by hand, and reads `doctor` to learn that one is missing or that the file holds a name that is not a flag. A
  flag is read when a command starts, so a change
  takes effect with the next run of the agent, which for the timer is the next sync. The requirements hold for the
  device whose file is changed: another device keeps recording under its own file, and the server has no flag.
- **The device's configuration file, not a file of its own.** `features` is a key of
  `~/.config/harness-usage/config.json`, or of the file `HARNESS_USAGE_CONFIG` names. That file is already the one
  place a device is configured, `doctor` already reports its path, and the tests already point the agent at a
  throwaway one. Rejected: a second file beside it, which an installation would have to create and `doctor` to locate
  for no gain; environment variables, which differ between the timer's unit and a shell, so that `sync` and
  `harness-usage reads` could disagree; and the local store, which is not edited by hand.
- **An object of name to boolean.** It is the list the human asked for, each flag with `true` or `false`, in the
  form the file's other keys have. Rejected: an array of enabled names, in which a flag turned off and a flag never
  set look the same, so that `doctor` could not tell them apart; and an array of `{ name, enabled }` objects, which
  allows a name twice.
- **The key is `features` and the flag is `reads`.** The flag is named after what it turns on and off: the recording
  of reads, the command `reads` and the check "reads recorded". Rejected: `runs-and-reads`, since the runs are not
  behind it, below.
- **No built-in value.** Every other key of the file has one, and a flag has none, so that a flag is on or off
  because the file says so and `doctor` can report the one that was never decided. This is the one key that
  `doctor` requires in the file.
- **A flag without a boolean is disabled, and the agent keeps running.** The human decided only that `doctor` fails.
  Outside `doctor`, a feature whose flag was never set does not run, so that a later flag ships switched off until the
  device's file turns it on, and one rule holds for every flag. Rejected: treating a missing flag as enabled, which
  makes the built-in value `true` and the flag a way to opt out, and leaves "never decided" with no effect anyone
  would notice. Rejected: refusing to run, which would stop the timer's sync of all usage on the live installation,
  whose file has no flag, until someone looked, for a flag that concerns only reads. The cost of the choice: the live
  installation stops recording reads with the first sync of this version until `reads` is added to its file. `doctor`
  fails until then, requirement 3, and requirement 7 recovers the reads of the time between, as far as the
  transcripts are still on disk.
- **A value that is not a boolean counts as no value.** A string such as `"true"` or a number is not an explicit
  `true` or `false`, and guessing its meaning could enable a feature nobody enabled. `doctor` names it with its
  value. Reading the configuration does not fail on it, for the reason a missing flag does not stop the agent.
- **An unknown name fails `doctor` and nothing else.** The human took item 1 of "Beyond the request", requirement 13.
  A mistyped name already fails the check as the expected flag missing, and now the mistyped name is named beside it.
  A flag left behind by a feature that was removed is named too, and so is a flag of a newer version in the file of an
  older agent, which is correct for that agent: the name does nothing there. Outside `doctor` an unknown name has no
  effect, for the reason a missing flag does not stop the agent: a leftover name must not stop the timer's sync of
  all usage. Rejected: refusing to read a configuration with an unknown name.
- **The example's comment sits beside `features`, and no name under `features` is exempt.** The example's comments
  are keys, either inside the object they describe, as `//` and `//billing`, or beside the key they describe, as
  `//homes` and `//scenarios`. A comment key inside `features` would be a name the agent does not expect, and the
  example would fail the check of requirement 13. So the comment is `//features` beside it, which the agent ignores
  as it ignores every unknown key of the file's top level. Rejected: exempting names that start with `//` from
  requirement 13, which puts into the check an exception that only the example needs, and lets `//reads`, a flag
  commented out by the file's own convention, pass as if `reads` had been decided elsewhere. Someone who writes a
  comment inside `features` gets a failing check that names it, which the README says.
- **The flag covers the reads, and not the run and the role.** Behind `reads` are: the recording of reads in a sync,
  `harness-usage reads`, and the "reads recorded" check. Outside it, and always on, are the run and the role of every
  usage event of all five harnesses, the view of runs in Postgres and the one-time re-read of unit 0012 that gives
  the stored events their run and role. The run and the role are fields of the usage event and not a recording of
  their own: turning them off and on would rewrite stored events on each change, as the re-read of 0012 did once, and
  the draft unit 0014 files its new event under the session's run and role. The cost and the growth the flag is there
  to switch off are those of the reads. Rejected: one flag over everything 0012 added, for those reasons; and a
  second flag for runs and roles, which nothing asked for.
- **`harness-usage reads` refuses when the flag is disabled, though Postgres could answer.** The command is the
  device's access to the feature, and a feature that is off answers nothing. Its document would also say less than it
  seems to: for the runs of this device made while the flag was disabled it would give `reads_recorded` as true and
  no reads. Rejected: answering from Postgres whatever the flag says, which keeps AgentRite's report working on a
  device that does not record, with those empty runs in its figures.
- **The status of the refusal is 1, whatever `--since` holds and without it.** It is the status the command has today
  when
  Postgres cannot be reached or no DSN is configured, and the decision below has a disabled flag look to AgentRite
  like Postgres not answering. Status 2 is the command's status for a usage error, as a time that is not ISO 8601 or a
  call without `--since`,
  and a disabled feature is not one: the command was called correctly on a device that does not offer it. Rejected:
  status 2, which `pull-backup` gives when its key is not set; and a status of its own, which nothing that calls the
  command tells apart. The flag is held before the time, so that a device with the flag disabled answers the same
  whatever `--since` holds, a call without `--since` included, and a caller is not told to correct or add a time for
  a command that would refuse anyway. With the flag enabled the two usage errors keep status 2.
- **The contract with AgentRite is kept.** With the flag enabled nothing AgentRite sees changes: the document, its
  fields and `version` 1 are those of unit 0012, and no field the contract names changes, so `version` is not raised.
  With it disabled AgentRite sees what it sees when Postgres cannot be reached, a reason on standard error and
  status 1, which the contract already allows for. How AgentRite's unit 0150 reports a failing command was
  not checked from this project. After a time with the flag disabled, the document holds runs of that time with
  `reads_recorded` true and an empty `reads` until requirement 7 has recorded them, and for good where their
  transcripts were pruned first. The contract already says that an empty `reads` means none was recorded and not that
  the run read nothing, so that is within it, and is accepted as a limitation. Item 2 of "Beyond the request" would
  remove it, and the human declined that item.
- **Data already recorded stays, and what is queued is shipped.** The flag decides whether reads are recorded, not
  whether recorded reads exist. Deleting on a change of configuration would make a mistyped value destructive, and a
  read left queued for ever would show as unsynced on every sync. The archive commands maintain what is in the
  archive whatever the flag says, since a restore that dropped the reads would lose them.
- **Enabling again records what is still on disk.** A read is keyed by the harness's own id of the call, so recording
  one twice stores it once, and requirement 5 of unit 0012 already has a sync pick up what is on disk. Without
  requirement 7 the reads of the time the flag was disabled would be lost though their transcripts are still there,
  since the cursors have moved past them. Claude Code prunes its transcripts after about 30 days, so a read older than
  that when the flag is enabled again is lost: accepted as a limitation, which the README states. That sync reads
  the sources again in full, as a `backfill` does, by the human's decision on finding `S1` of the review of the
  implementation. Reads and usage come out of one pass over a source, behind cursors they share, so the reads that
  were missed are reached only by reading again from the start. A pass that reads only the reads was considered and
  not taken: it would be a second way of reading each source, to be kept equal to the first. What that sync does to a
  stored usage event is therefore what a `backfill` does to it as `master` stands, with bug 0006 implemented, and
  requirement 7 says what follows for its price: an event whose pricing inputs are unchanged keeps its valuation,
  as pricing is frozen at ingest, and one whose tokens differ is corrected and priced again. An earlier wording of
  requirement 7, that no stored usage event is priced again, was false of a `backfill` and is corrected. How the sync
  knows that the one before it ran with the flag disabled is left to the plan.
- **The dashboard is not behind the flag.** The panels are on the server, which a device's file does not reach, and
  they show what is in Postgres from every device. The panels of a run's first call and of a whole run rest on the run
  and the role, which stay on. The panel of the files read most shows the reads recorded, and for a time in which no
  device recorded any it shows none.
- **`doctor`'s "reads recorded" check follows the flag.** With the flag disabled the store holds no read of the calls
  in the transcripts, so the check would fail on a state that is as configured. It is left out, as a disabled
  source's check is, and the `feature flags` check shows that `reads` is `false`. Between enabling the flag and the
  first sync after it the calls of the disabled time are not yet recorded, so the check passes with a note, as it does
  before a device's first sync.
- **The example enables `reads`.** The example describes a complete installation, with every source enabled, and the
  README's installation steps copy it. A value in the example is not a built-in value: the agent still has none.
- **One list of expected flags.** `doctor`'s check and the reading of a flag take the expected flags from one list
  and name none themselves, so that a later flag is one entry and no new check. The test of two expected flags in
  requirement 12 holds the check to that.

### The checklist for harness sources

Of [`docs/harness-checklist.md`](../../docs/harness-checklist.md). The unit changes whether the reads of the Claude
Code and the OpenCode source are recorded, and nothing of what a read is or of any source's usage.

* **Incremental reading (12).** Requirement 7: the first sync with the flag enabled reads what is on disk, also what
  the cursors and watermarks of the syncs with the flag disabled have passed. With the flag disabled the reading of
  usage keeps its cursors and watermarks
* **Retention (13).** As in unit 0012. A read pruned while the flag was disabled is lost, the limitation above
* **Extra homes (16).** The flag holds for the reads of every extra home as for the device's own, requirements 5 and
  7. The checks on a home's input are unchanged
* **`doctor` (18).** Requirements 3, 9 and 13
* **Configuration (19).** This unit replaces the answer of unit 0012, whose documents stay as they are: reads are
  recorded where the source is enabled and `features.reads` is `true`. The entries under `sources` are unchanged
* **Tests (20).** Requirement 12. No check against a copy of real data is added: the unit changes no extraction
* **README (21).** Requirement 11
* **The other items**, 1 to 11, 14, 15 and 17, do not apply: where the reads live, what one read is, its key,
  identity, tokens, time, project, run and role, the formats read and how they are read stay those of unit 0012

## Non-goals

- A flag for anything but the reads. The `enabled` of a source, `scenarios`, `backup` and the other keys stay where
  they are and are not moved under `features`
- A flag for the run and the role of usage events
- A flag on the server, or hiding the dashboard's panels where a device has reads disabled
- Removing recorded reads when the flag is disabled, locally or in Postgres
- A command that sets or lists flags. The file is edited by hand, and `doctor` lists them
- Adding the flag to the configuration of the live installation. The unit ends at the committed change, and the human
  sets the flag when the version is put to use
- A change to AgentRite or to its unit 0150

## Beyond the request

1. BTR1: taken, now R13
2. Record per device from when to when its reads were not recorded, ship that to Postgres, and have
   `harness-usage reads` give `reads_recorded` as false for the runs of that device in that time. It costs a table or
   a column on the server with a migration, a change to the command's queries and a line in the contract, without a
   new `version` since the field keeps its meaning. Without it, such a run has `reads_recorded` true and an empty
   `reads`, which the contract defines as none recorded, and AgentRite's figures for a time with the flag disabled
   count those runs as having read nothing through the read tool.
