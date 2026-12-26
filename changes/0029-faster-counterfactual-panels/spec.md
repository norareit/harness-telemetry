# Faster counterfactual panels

## Context

The dashboard `harness-usage` compares what the stored usage cost with what it would have cost under each configured
scenario. Three of its panels do so by joining every usage event to its scenario rows: "Counterfactual cost over
time" (panel 40), "What the local model is saving" (panel 41) and "Cheapest alternative per project" (panel 42). This
was item 1 of "Beyond the request" of unit 0027, which the human left out of that unit and asked for as a unit of its
own.

Measured on the server on 2026-12-24, with `EXPLAIN ANALYZE`, reading only:

* The database holds 149,378 rows in `usage_event` and 2,659,080 rows in `usage_scenario`, for 18 scenarios.
  `usage_scenario` is 543 MB of table and 518 MB of primary key, of 1.2 GB in total.
* Usage arrives at about 30,000 events a week since 2026-12-07, against 3,000 to 10,000 a week before, and every
  event gets up to one scenario row for each configured scenario: a scenario that the price table of the device does
  not resolve is skipped.
* Each of the three panels reads the whole of `usage_scenario` with a sequential scan. Panel 40 takes 2.2 seconds
  over the default 30 days, with a sort of some 110 MB on disk across three workers. Panel 42 takes 1.3 seconds and
  has no time filter. Panel 41 has the same join and no time filter, and was not timed.
* A panel of the same dashboard that reads `usage_event` alone takes 0.07 seconds.
* The server runs Postgres 17 with its default memory settings, 128 MB of `shared_buffers` and 4 MB of `work_mem`.
  The dashboard refreshes every 5 minutes and runs its panels together.

So the time of these panels grows with all stored usage times the number of scenarios, and for panels 41 and 42 it
does so whatever time range is chosen. Nothing fails today and the human finds the dashboard quick enough. This unit
keeps it from slowing down as usage is added. It is a feature and not a bug for that reason: no behavior is faulty.

Unit 0027 was `draft` when this spec was first written and is `implemented` since 2026-12-26. Its migration 007
stores on each event the label it belongs to, kept by triggers in the database, and its requirement 12 made
`shared_buffers` and `work_mem` values of the site's configuration.

## Requirements

"The copy" below is a copy of the server's database of 2026-12-24 or later, restored on the server or on a machine no
faster, with the memory settings of the example of the site's configuration, 256 MB of `shared_buffers` and 16 MB of
`work_mem`. "The sums" are what this unit stores, see the decisions.

1. On the copy, each query of panels 40, 41 and 42 takes under 0.5 seconds, run alone, with all devices, harnesses
   and models selected: panel 40 over the 30 days and over the 24 hours that end at the newest usage event of the
   copy, panels 41 and 42 as they are, without a time range. The times are of a query whose data is in the cache: of
   a run after one that read the same tables.
   These bounds are targets and are not yet achieved: as measured, the scenario query of panel 40 takes 2.2 seconds
   over 30 days and that of panel 42 takes 1.3 seconds. Panel 40 over 24 hours and panel 41 were not timed.
2. The queries of panels 41 and 42 read neither `usage_event` nor `usage_scenario`. The scenario query of panel 40
   reads them only for the hours that the ends of the time range cut, and never for a whole hour inside the range.
3. The figures do not change. On the copy, the rows of each of the three panels are equal before and after this
   unit, in their values, their columns and their order, for each of these selections, each with fixed ends of the
   time range and not with `now`. Where the queries of today leave the result open, any result they allow is equal:
   rows that tie in what a panel orders by may come in any order, and for a project whose cheapest scenarios cost the
   same, panel 42 may show any one of them. The ranges of selections 1 to 3 end at the newest usage event of the
   copy:
    1. All devices, harnesses and models over 30 days
    2. All devices, harnesses and models over 24 hours, where panel 40 buckets by hour
    3. One device, one harness and one model, each chosen so that the panels are not empty, over 30 days
    4. A range of more than a day whose ends both fall within an hour and not on one
    5. A range that holds a change of the clock in Europe/Brussels, where the copy holds usage on such a day
4. Panel 40 buckets by hour for a range of a day or less and by day for a longer one, in the time zone
   Europe/Brussels, all as now. Its first bucket carries the time it carries now: where the range starts within the
   bucket, the start of the range as the dashboard gives it in whole seconds, which can lie up to a second before
   the start that the filter on the events uses.
5. After every committed write, the sums equal what the join of `usage_event` and `usage_scenario` gives for the same
   grouping at that moment. This holds after each of:
    1. A sync that stores new events and their scenario rows
    2. An event that is upserted again, unchanged, and with another device, model, project, billing, cost or time
    3. A scenario row that is upserted again, unchanged, and with another cost, cache model or `priced_by`, a change
       from or to `none` included
    4. A scenario that is added later for events stored before it
    5. Scenario rows that are deleted by hand, as the README's "Changing the dashboard models" has for a retired
       scenario, and an event that is deleted, with its scenario rows
6. Requirement 5 holds whichever writer made the write: the agent of this version, the agent of any earlier version
   that the schema still accepts, and a statement entered by hand. No step on a device or on the server follows a
   write, and no device is updated for this unit.
7. Syncs of two devices at the same time that share no event key leave the same sums as the same syncs one after the
   other.
8. On the copy, with the sums in place, a sync that adds one scenario for every stored event, in the batches the agent
   sends, completes without a statement reaching the client's default statement timeout of 30 seconds. The record
   holds how long it took before and after this unit.
9. A migration brings an existing database to the new form and fills the sums from the rows stored before it. It is
   applied on the server alone, can be run again, after which the sums equal the join as requirement 5 has it, and
   removes nothing stored.
   No device reads or ships anything again for it, and no stored row of `usage_event` or `usage_scenario` changes by
   it. A fresh database gets the same form from the schema of the server stack.
10. A sync that arrives while the migration runs leaves the sums right once both have ended. Each of its statements
    that writes an event or a scenario row waits for the migration or fails, and its other statements, as those that
    write reads or labels, are not held to either. A sync is not one transaction: what a statement stored before a later
    one
    failed stays stored, and what was not stored is shipped by the device's next run, as after any failed sync.
11. Pricing stays frozen at ingest. No SQL that this unit adds or changes computes a cost: none multiplies a token
    count by a rate. The sums add stored values of `cost_usd` and of token counts and count rows, and nothing more.
    No stored cost, rate or `priced_at` changes by this unit.
12. The provisioned dashboard `harness-usage` changes only in the queries of panels 40, 41 and 42.
13. The README says that the sums exist, what keeps them right, what the migration is and when it is applied: on the
    server, before the changed dashboard is copied there, with no update of a device. Its steps for this migration
    begin with a new dump of the database on the server and the pull of that dump to a client, by the commands the
    README's "Backups" gives, before the migration is applied. The migration names the same two steps in its header,
    where the earlier migrations say how they are applied.
14. Tests cover every case of requirement 5, requirement 7, and the migration of requirement 9 on a database that
    holds events and scenario rows, run twice. They hold each time that the sums equal the join. They run in the
    Postgres that the suite of the agent starts for itself, of the major version of the server stack, as the tests of
    unit 0027 do, and never against the live installation. Requirements 1, 2, 3, 8 and 10 are checked against the copy,
    and the record holds the times.

## Decisions

* **Supported usage.** The human, as the one user, with one server and a few devices that sync every few minutes,
  opens `harness-usage`. The times of requirement 1 hold for a database of the size of the copy, on the hardware of the
  server, with one such query running at a time. Requirement 7 holds for the syncs of the agent. A statement by hand
  that runs at the same time as a sync is kept right by requirement 5, and may wait for the sync or make it fail and
  be shipped again by the next run.
* **Limitation: an event that two devices both ship.** The key of an event holds no device, so two devices that read
  the same session, as with a home copied from another device, write the same row and the same scenario rows, in
  statements that can fall between each other's. The stored rows can then be as neither order of the two syncs leaves
  them. That is so before this unit and stays, as unit 0027 recorded for its own requirement. Requirement 7 does not
  cover it. Requirement 5 does: the sums equal the join of the rows as they are stored in the end. Rejected: a
  requirement that one whole sync wins, since it changes how every sync writes, for a case this unit did not cause.
* **Limitation: two kinds of statement by hand are refused.** What keeps the sums cannot keep them right in two
  cases, and refuses the write in each, with an error that names what to do: a change or deletion of an event, or a
  write of a scenario row, in a transaction above the default isolation, read committed, where a plain insert of an
  event is stored as before, and one statement that changes or deletes events and
  also writes scenario rows, which works as two statements in one transaction. A refused statement stores nothing,
  so requirement 5 holds. The agent makes neither kind of write, and the README's removal of a retired scenario's
  rows is neither. Requirements 5 and 6 do not promise that such a statement is accepted. Rejected: keeping the sums
  right in both cases, since it adds work to every write of every sync for statements only a hand makes. The human
  decided so on finding `S4` of the review of the implementation.
* **Limitation: a cost is a finite number.** The column of a cost accepts `NaN`, which no writer of the tool stores.
  A sum that took in a `NaN` entered by hand shows `NaN` and stays so after the cost is corrected, until the
  migration is applied again, which works the sums out anew. Requirement 5 does not cover a cost that is not finite.
  Rejected: sums that survive it, since that needs more columns or a recomputation on every write. The human decided
  so on finding `S6`.
* **Ties stay as open as they are.** The queries of today do not order rows of equal cost, and for a project with
  several cheapest scenarios Postgres may show any of them. This unit adds no order to break a tie, since that could
  change which scenario a project shows today. Requirement 3 compares accordingly.
* **The conditions of the times are those of unit 0027.** The ranges end at the newest event of the copy, so that
  they hold the busiest weeks and not a quiet stretch. The memory settings are those of the example, which the
  server runs with. The cache is warm, since on the server the first run after a restore took two to three times as
  long as a later one in the check of unit 0027, and a dashboard that refreshes every 5 minutes is seldom cold.
* **How the bounds were arrived at.** They are chosen and not measured. 0.5 seconds is well under the 1.3 and 2.2
  seconds measured for panels 42 and 40 and several times the 0.07 seconds of a panel that reads `usage_event` alone,
  since the sums are
  still read for 18 scenarios and are far fewer rows than the events. A count on the server on 2026-12-26, reading
  only, found 4,320 combinations of hour, device, harness, model, project and billing in 162,502 events, over 1,168
  hours, of which 2,513 in the last 30 days. With up to 18 scenarios each that is some 78,000 sums, against some 2.9
  million scenario rows, where the scenario rows of a combination hold one cache model for each scenario. How often
  they hold two was not counted, and each such case adds one sum. No query was timed on sums, so the bounds stay
  targets. When the bounds turn out not to be
  reachable within the other requirements,
  the spec is corrected with the human, and the bounds are not loosened in the plan or in the work.
* **The times are bounds on a copy and not a law of growth.** After this unit the time of the three panels grows
  with the number of sums: the hours with usage, times the combinations of device, harness, model, project and
  billing in them, times the scenarios. It no longer grows with the number of events, but for panel 40, which also
  reads the events of the range for its line of the actual cost, as now, and the rows of at most two hours.
* **Sums are stored, per hour.** For each hour, device, harness, model, project, billing, scenario and cache model
  the database keeps what the three panels show: the number of scenario rows, their tokens as panel 41 sums them,
  the cost of their events and the cost under the scenario, counting as the panels do only rows whose `priced_by`
  is not `none`. Their exact form is for the plan. Rejected: making the queries more selective without stored sums,
  since over 30 days most of the table is asked for, and two panels ask for all of it. Rejected: more memory for
  Postgres alone, which unit 0027 made a setting of the site, and which leaves the growth.
* **Why per hour, and how the hour buckets and Europe/Brussels keep working.** An hour is stored as a moment and
  not as a local time. The offset of Europe/Brussels is a whole number of hours, in summer and in winter, so every
  hour and every day of that zone is a whole number of stored hours, on a day the clock changes too. The panel
  buckets the stored hours by hour or by day in the zone as it now buckets events. Rejected: sums per day of
  Europe/Brussels, which cannot give the hours of a range of a day or less and would store one site's time zone in
  the data, where the project keeps what is specific to a site out of its defaults. Rejected: sums per day in UTC,
  whose days are not the days of the zone.
* **The ends of a time range.** A range of the dashboard seldom starts on the hour. For figures that do not change,
  panel 40 takes whole hours from the sums and the hours its ends cut from the rows themselves, as requirement 2
  allows. Rejected: rounding the range to whole hours, which is simpler and changes the first bucket.
* **The database keeps the sums, within the write that changes them.** That is what makes requirement 6 hold for a
  device that was not updated and for a delete by hand, and it leaves the devices out of the migration. Rejected: the
  agent keeps them, since an agent of an earlier version and a statement by hand would leave them wrong. Rejected: a
  result that is refreshed on a schedule or after each sync, since it reads the whole of `usage_scenario` each time,
  the server stack has nothing that runs on a schedule in the database, and the figures would lag behind the sync.
* **The cost on a sync is accepted and bounded by requirement 8.** Every write of an event or a scenario row now
  also changes sums. The largest write the tool makes is a new scenario for all stored events, which is why that one
  is held against the timeout.
* **The sums are derived and can be made again.** They follow from `usage_event` and `usage_scenario` alone. Running
  the migration again is the repair when they are ever in doubt, which is why requirement 9 has a second run end in
  sums that equal the join, and not only leave them alone.
* **A real Postgres for the tests.** What keeps the sums runs inside Postgres, and so do two syncs at once. Since
  unit 0027 the suite of the agent starts a throwaway Postgres 17 of its own for its tests of SQL, so the tests of
  requirement 14 run there with the rest of the suite, and none is skipped for want of a database.
* **Order with the migration of unit 0027.** Unit 0027 is built, so this unit's migration is the one after its
  migration 007, is applied to a database that holds 007, and is written against the schema with it. A server that
  has not applied 007 applies it first, by its own steps in the README. Unit 0027 stores its attribution by writes
  to the row of an event, when an event or a label arrives. Requirement 5 holds for those writes as for any other,
  and they change nothing the sums are grouped by or add up.
* **No check in `doctor`.** The agent neither reads nor writes the sums, so no device depends on them. A dashboard
  that is copied to the server before the migration shows an error that names what is missing, and the migration
  mends it. See item 1 of "Beyond the request".
* **No feature flag.** The unit adds nothing to the agent, and nothing that requires AgentRite.
* **The harness checklist does not apply**: the unit adds and changes no harness source.

## Non-goals

* The dashboard `harness-units` and `harness-usage units`, which unit 0027 covers
* The refresh and the default time range of `harness-units`, which unit 0028 changed
* The memory settings of Postgres, which requirement 12 of unit 0027 made values of the site's configuration
* The refresh of `harness-usage`, its default time range, and its panels other than 40, 41 and 42
* The number of scenarios stored for each event, and the size of `usage_scenario`, which stays and is joined by the
  size of the sums
* The views `usage_scenario_daily`, `usage_scenario_project` and `usage_local_savings`, which no panel and no
  command reads and which stay as they are
* `harness-usage compare`, which computes on the device and reads nothing of the server
* The removal of a retired scenario's rows, which stays the step by hand that the README describes

## Beyond the request

1. A check in `doctor` that the server's schema holds the sums. Cost: a few lines in the check of the Postgres
   schema and a test. Without it: a server without the migration shows in the three panels as an error that names
   the missing relation, and not in `doctor`.
2. A test of requirement 1 against a copy with several times the data, made by repeating the stored usage. Cost: a
   script that multiplies a copy, and an hour of runs. Unit 0027 left the like item of its own out. Without it:
   how the times grow is known from what the queries read and not from a measurement.
3. A check that compares the sums with the join and reports a difference, as a command or as a view like
   `usage_cost_audit`. Cost: a view or a subcommand, its test and a paragraph in the README. Without it: sums that
   went wrong would show only as figures that look off, and the repair is to run the migration again.
4. Moving the three views of the non-goals onto the sums, or removing them. Cost: three views in the schema and in
   the migration, and for a removal the human's approval. Without it:
   they stay correct and as slow as the panels are today, for whoever queries them by hand.
