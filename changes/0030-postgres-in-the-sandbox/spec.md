# Postgres in the sandbox

## Context

The server stores usage in Postgres 17, and the tests of the agent have no Postgres. They run the statements of the
sink and two views of the schema in SQLite, with functions that stand in for those SQLite lacks. That holds for plain
statements. It does not hold for what Postgres alone has: its procedural language, triggers, the behavior of two
transactions at the same time, and a migration as `psql` applies it. Unit 0027 needs all of these, and a run of it in
the sandbox can test none of them, since the sandbox's image has no Postgres and the sandbox reaches no server.

## Requirements

1. The image of the sandbox holds the server programs of PostgreSQL in the major version of the server stack, 17.
2. A test can ask for a Postgres of its own. The test run starts it as the user that runs the tests, in a directory of
   its own, creates an empty database in it, and stops and removes it when the run ends, also when a test fails.
   Nothing of it is left in the project or in the user's home, and two test runs at the same time do not disturb each
   other.
3. That Postgres accepts connections from the machine of the test run alone, and the tests that use it connect to
   nothing else: no test reads a DSN or a password from the configuration of the user.
4. Where the programs of PostgreSQL are not found, a test that needs them is skipped, with a reason that names what is
   missing, and `npm test` in `agent/` passes as before. Where they are found, such a test runs.
5. A test loads the schema of the server stack into that Postgres, and applies every migration of the server stack to
   it, in their order, twice, without an error.
6. A test applies every migration, in their order, to an empty database, and holds that its tables, columns, indexes
   and views are those of a database made from the schema.
7. The tests that run in SQLite stay, and pass as before.
8. The README says, where it describes the tests and a fresh clone, that some tests need PostgreSQL 17, how to install
   it for them, that they are skipped without it, and that the sandbox has it.

## Decisions

* **Supported usage.** An agent in the sandbox, and the human on a machine with PostgreSQL installed, run `npm test` in
  `agent/`. Someone who uses the tool without AgentRite and without PostgreSQL on the machine runs the same tests, and
  loses nothing by this unit.
* **Postgres is in the image, and a test run starts it.** The kit forbids a project's image to change the entrypoint,
  so the image starts no service. A second container with Postgres was rejected: the configuration of the sandbox is
  the kit's, and the tests would then run in the sandbox alone. Programs on the path serve the sandbox and a host
  alike.
* **Version 17, as the server.** A test on another major version could pass where the server fails. The image is
  Debian trixie, whose packages hold version 17.
* **Skipped and not failed without Postgres.** A fresh clone of someone without PostgreSQL has to pass its tests. The
  limitation: a skipped test shows only as a count and a reason in the output of the run.
* **The image changes only from the human's checkout.** The kit builds the image from the checkout the sandbox is
  started from, so the Postgres of this unit is in the sandbox from the first start after this unit is on the default
  branch, and not during its own run. Requirements 5 and 6 are therefore checked on the host, or in a sandbox started
  from the unit's branch, and the record says which.
* **No real data.** The Postgres of a test run starts empty. A copy of the server's data stays out of the sandbox,
  whose agents the project does not trust with it.
* **No feature flag.** The unit adds nothing to the agent. **The harness checklist does not apply.**

## Non-goals

* Moving the tests that run in SQLite to Postgres
* The tests of unit 0027, which that unit writes
* A check of a unit's times against a copy of the real data, which stays a step outside the sandbox
* A Postgres for the human's use in a shell of the sandbox, beyond what a test run starts

## Beyond the request

1. A test run that fails, and does not skip, without PostgreSQL when it is told to require it, with the sandbox telling
   it so. Cost: a switch and a line in the sandbox's configuration. Without it: an image that lost its Postgres skips
   these tests in the sandbox, and only the count of skipped tests shows it.
2. The attribution tests of unit 0022 run in Postgres as well as in SQLite. Cost: each of some twenty tests gets a
   second form. Without it: those views are tested in SQLite alone, as now, until unit 0027 replaces how they work.
