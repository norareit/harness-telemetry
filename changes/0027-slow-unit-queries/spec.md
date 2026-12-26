# Slow unit queries

## Context

Unit 0022 divides the stored usage among the units of AgentRite. Which label a usage event belongs to is stored nowhere:
the query of `harness-usage units`, and every query of the dashboard `harness-units` but those of its selectors of the
project, the role and the cost, works it out again, for every stored event.
The stored usage has grown from some 5,000 events a week to some 30,000 a week since 2026-12-07, and the database holds
up to 18 scenarios for each event: 6 of the 18 are not stored for 4,954 older events. The command now ends in a timeout,
and the dashboard is slow.

### Observed behavior

Measured on the server on 2026-12-24, with 149,378 usage events, 3,823 labels and 2,659,080 scenario rows:

* `harness-usage units --since 2026-12-01` ends with the error of a cancelled statement. Its query takes 47 seconds, and
  the statement timeout of the client is 30 seconds.
* Each of the four panels of `harness-units`, and its selector of the unit, takes 2.5 to 3.7 seconds, and the dashboard
  runs them together.
* A query of the same table of usage that touches neither labels nor scenarios takes 0.07 seconds.

### Expected behavior

The command answers well within the timeout and the dashboard's queries each take under a second or two, with the same
figures as now, and stay so as usage is added.

### Steps to reproduce

1. On a database with the amounts of data above, run `harness-usage units --since 2026-12-01` from a client whose
   `features.units` is `true` and whose `postgres.statementTimeoutMillis` is 30000.
2. Open the dashboard `harness-units`, and read the time of each query in the query inspector.

### Root cause

Reproduced with `EXPLAIN ANALYZE` on the server, reading only.

* The view that gives each event its label runs a query of the labels once for each stored event, 149,378 times,
  whatever
  the reader filters on, since the filter is on the label it produces. That is 1.8 seconds for each use of the view, and
  the query of the command uses it three times.
* The view that adds the prices joins every stored event to every scenario, 2.7 million rows, before the units asked for
  are chosen. The query of the command then sorts a million rows in a file of 269 MB on disk.
* Both grow with all stored usage, and the second with the number of scenarios too, and not with what is asked for.

Not the cause, as measured: a missing index on the stored tables, the size of the database, 1.2 GB, and the refresh of
the dashboard, since the query of the command takes 47 seconds when it runs alone. With 64 MB of `work_mem` for the
session in place of the 4 MB of the server, the query of the command still took 37 seconds.

### Fix

Which label an event belongs to is worked out when an event or a label is stored, and kept, so that a reader reads it
and does not compute it. The queries of the command and of the dashboard choose the units and the price asked for
before they read the prices of scenarios. How it is kept, and by what, is for the plan, within the requirements below.

## Requirements

1. On a copy of the server's database of 2026-12-24 or later, on the server or a machine no faster, with the memory
   settings of the example of requirement 12, `harness-usage units --since 2026-12-01` prints its document within 10
   seconds, and `harness-usage units` with `--since` set to the day before the copy within 5 seconds.
2. On the same copy, every query of the dashboard `harness-units`, its selectors included, takes under 1 second with the
   list price and under 2 seconds with a scenario, each run alone, with all projects and roles selected. The time range
   is that of the dashboard's default, 7 days, ending at the newest usage event of the copy. The times are of a query
   whose data is in the cache: of a run after one that read the same tables.
3. The figures do not change. On the same copy, the document of `harness-usage units` is equal before and after this
   unit, and so are the rows of every panel of `harness-units`, with the list price and with one scenario, over the time
   range of requirement 2.
4. Requirements 5, 6 and 7 of unit 0022 hold as before. A label that arrives after its usage attributes that usage, an
   event that arrives after its labels is attributed, and a label that arrives between two others takes from them the
   events that requirement 6 of unit 0022 gives it.
5. Once a sync has shipped its events and labels, the dashboard and the command show them attributed, without a further
   step on a device or on the server.
6. The attribution of an event does not depend on `features.units` of the device that ships it: an event of a session
   with stored labels is attributed also when its device has the flag disabled, as now.
7. Syncs of two devices at the same time, of which no event has the key of an event of the other, leave the same
   attribution as the same syncs one after the other.
8. A migration brings an existing database to the new form, and attributes the events and labels stored before it. It
   can be run again and removes nothing stored. No device reads or ships anything again for it, and no stored token
   count, price, project or label changes by it. A fresh database gets the same form from the schema of the server
   stack.
9. `doctor`'s check of the Postgres schema covers what this unit adds to it, so that an agent of this unit against a
   database without the migration fails `doctor` and names what is missing.
10. The README says what the migration is, when to apply it and in which order with the update of the devices, and
    describes how the attribution is kept where it now says that it is computed. Its steps for this migration begin
    with a new dump of the database on the server and the pull of that dump to a client, by the commands the README's
    "Backups" gives, before the migration is applied. The migration names the same two steps in its header, where the
    earlier migrations say how they are applied.
11. Tests cover requirement 4 on labels and events that arrive in every order, requirement 6, requirement 7, and the
    migration of requirement 8 on a database that holds events and labels, run twice. A test holds that the stored
    attribution of a set of events and labels equals what the views of unit 0022 gave for it. Requirements 1 to 3 are
    checked against a copy of the real data and not against the live installation, and the record holds the times.
12. The site's configuration of the server stack can set two memory settings of Postgres, `shared_buffers` and
    `work_mem`. A site that sets neither runs with Postgres's own defaults, as now. The example of the site's
    configuration holds them with values for a server of 4 GB that runs other services too, 256 MB and 16 MB, and says
    that they are an example. The README says what each one does, that `work_mem` is a limit for each sort of a query
    and of each of its parallel workers and not for the query, that a step that hashes, a join or a grouping, may use
    twice as much by Postgres's default, 32 MB with the example, how to choose a value from the memory of the server,
    and that Postgres is restarted for a change to take effect. (was BTR2)

## Decisions

* **Supported usage.** The human, as the one user, with one server and a few devices that sync every few minutes, opens
  `harness-units` or runs `harness-usage units`. The times of requirements 1 and 2 hold for a database of the size of
  the copy, on the hardware of the server, with one such query running at a time.
* **Limitation: the first query of a scenario can take longer than the bound.** The times of requirement 2 are of a
  warm cache. On the server, on a copy of 2026-12-26, the table of the units with a scenario took 3.0 seconds in the
  first run after the migration and 2.2 in the second, and 1.1 from then on. To price one scenario it reads every row
  of that scenario, which lie across most of the table of scenarios. The dashboard no longer refreshes by itself, so
  a first look with a scenario is often such a query. With the list price, the default, it took 0.5 seconds in every
  run. The human accepted this on 2026-12-26. Rejected: a query that reads only the scenario rows of the units it
  shows, which is more work for a wait of one or two seconds on a first look.
* **The times are bounds on a copy and not a law of growth.** After this unit the time of a query still grows with the
  usage of the units it reports and with the number of scenarios, since it sums them. It no longer grows with the usage
  it does not report, but for one reading of the stored tables. The bounds leave room below the timeout of 30 seconds:
  with the attribution computed once, and the query still unchanged otherwise, the figures of the command for December
  took 11 seconds, of which 2 were the attribution and most of the rest a sort on disk.
* **The attribution is stored, and unit 0022's decision that labels are kept beside the usage stays.** The usage stays
  as its harness recorded it, and a label is not changed. What is added is which label each event belongs to, which
  follows from the two and can be worked out again from them at any time. Rejected: a result that is refreshed on a
  schedule, since requirement 5 would not hold between two refreshes, and the server stack has nothing that runs on a
  schedule in the database. Rejected: more memory for Postgres alone, since the measurement above shows that it does
  not bring the command under the timeout, and the cause would stay.
* **The backup before the migration is a step of the instructions and not a check.** The migration is SQL that is
  applied by hand, and cannot tell whether a dump was made or pulled. The nightly dump can be a day old, so the steps
  ask for a new one. The copy that requirements 1 to 3 are checked on is restored from such a dump.
* **Limitation: an event that two devices both ship.** The key of an event holds no device, so two devices that read
  the same session, as with a home copied from another device, write the same row, each with its own device and home,
  in batches that can fall between each other's. That is so before this unit and stays. Requirement 7 does not cover
  it: the attribution of such an event is that of requirement 4 for the row as it is stored in the end. Each such row
  is as one of the two orders of the syncs leaves it, but the rows together can be as neither order leaves them.
  Rejected: a requirement that one whole sync wins, since it changes how every sync writes, for a case this unit did
  not cause.
* **The memory settings are the site's, and the example is small.** The project's rule is that a value of one site is
  configuration and never a default, so a site that sets nothing keeps Postgres's defaults. The values of the example
  come from the server of the human: 4 GB, of which 1.8 GB was in use and 0.8 GB in swap when it was looked at, with
  other services beside this one. A panel runs with up to two parallel workers, and the dashboards run several panels
  together, so `work_mem` is used many times over at once. 64 MB was measured to halve the time of a rewritten query
  of the command, and is rejected for the example, since a refresh could then ask for more memory than the server has
  free. Requirements 1 and 2 are held with the values of the example, which are what the server will run with.
* **No new feature flag.** What the tool knows of AgentRite does not grow. Whatever this unit adds to the agent that
  requires AgentRite is behind `features.units`, the flag of unit 0022. What it adds to the server is in the schema, as
  the labels of unit 0022 are, and bothers no one without labels.
* **The document of `harness-usage units` keeps `version` 1**, since no field of it changes.
* **The harness checklist does not apply**: the unit adds and changes no harness source.

## Non-goals

* The statement timeout of the client, which stays at its default
* The dashboards `harness-usage` and `harness-runs`, and `harness-usage reads`
* The refresh and the default time range of `harness-units`, which unit 0028 changes
* The number of scenarios stored for each event, and the size of the table that holds them
* How usage is divided among the labels, which stays as unit 0022 decided it

## Beyond the request

1. Faster counterfactual panels on `harness-usage`. Its three panels that compare scenarios each read the whole table
   of scenarios, 543 MB, and take 1.3 to 2.2 seconds, two of them whatever the time range. They are not part of the
   units and nothing times out. Cost: a design of its own, likely stored sums per day, and a second migration.
   Without it: that dashboard stays as slow as it is now, and slows further as usage is added.
2. BTR2: taken, now R12
3. A test of requirements 1 and 2 against a copy with several times the data, made by repeating the stored usage. Cost:
   a script that multiplies a copy, and an hour of runs. Without it: how the times grow is known from the plan of the
   queries and not from a measurement, and a slowdown shows in use, as this one did.
