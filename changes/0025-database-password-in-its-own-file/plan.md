# Database password in its own file

## Approach

Every command that connects does so through the constructor of `PostgresSink`: `sync` and `backfill` in `sync.js`,
`reads` and `units` in `cli.js`, and `doctor`. Each of them already catches what the constructor throws and prints its
message only. So the constructor is the one place that gets the password, it throws before it makes the `Pool`, and
the three callers do not change. In `sync.js` that error becomes the `shipError`, with the rows still queued and no
ship time stamped (R6).

**`src/postgres-password.js`**, a new module with these exported functions:

* `readPasswordFile(path)` expands `~/` with `expandHome`, checks the file and returns the password. It is synchronous,
  since a constructor calls it. Its errors begin with `postgres.passwordFile <expanded path>` and come in this order:
    1. `stat` gives `ENOENT` or `ENOTDIR`: the file does not exist
    2. `stat` fails otherwise, or it is not a regular file: it cannot be read, with the error code or "not a regular
       file". The check on the kind comes before the file is opened, so that a FIFO cannot block the timer
    3. `mode & 0o077` is not 0: the group or others have permissions on it, with its mode in octal and
       `chmod 600 '<expanded path>'`, the path in single quotes and a single quote in it written as `'\''`
    4. `readFileSync` fails: it cannot be read, with the error code
    5. The content without one `\r?\n` at its end is empty: it holds no password

  No error holds anything of the content. The content is decoded as UTF-8 and nothing else is trimmed
* `parseDsn(dsn)` is pure. It reads the DSN as the driver's parser does, which also takes a user with an empty host, as
  in `user@/db`, by putting a placeholder host in for the parse
* `dsnWithPassword(dsn, password)` is pure. It takes the `URL` of `parseDsn`, empties its `password`, sets the query
  parameter `password` with `searchParams.set`, and returns its text without the placeholder. For a DSN that the driver
  would refuse it throws `postgres.dsn is not a valid URL`, an error of its own, since that of `URL` carries the DSN as
  `input`

The query parameter and not the place before the `@`: `pg-connection-string` 2.14.0, which the driver uses, takes
`password` of the query over the other one, so a DSN that already has it there would win from a password put before
the `@`. A DSN with an empty host, such as `postgres:///db?host=/run/x`, also takes a password in the query only: the
setter of `URL` ignores it there without an error. `searchParams.set` replaces every `password` the query had, and the
old password before the `@` is emptied because a stray `%` in it makes the parser encode the whole DSN once more. This
was tried against the installed driver with passwords of URL characters, spaces, quotes, a lone carriage return and a
non-ASCII letter, and each arrived intact. A comment at the function records why, and the tests go through the
driver's own `Client`, so an upgrade that changes this fails them.

The driver always gets a password this way, so it never reaches its deprecated `pgpass` support (R8).

`redactDsn` in `doctor.js` masked only a password before the `@`. While a device moves, its DSN and its file can hold
the same password, so it first masks what the driver takes for the password, by `parseDsn`: the one before the `@` and
every query parameter whose decoded name is `password` (R7). The rule on the last `@` follows, for what the driver
refuses and `doctor` still prints.

Nothing is added to what `doctor` checks: warning about a password left in the DSN is item 1 of "Beyond the request",
which the human declined.

## Files

- `agent/src/postgres-password.js`: new, as above
- `agent/src/sink-postgres.js`: the constructor takes the connection string from it when `passwordFile` is set
- `agent/src/config.js`: `passwordFile: null` in `DEFAULTS.postgres`
- `agent/src/doctor.js`: `redactDsn`
- `agent/test/postgres-password.test.js`: new, the unit tests of the module and of the sink's constructor
- `agent/test/postgres-password-e2e.test.js`: new, the commands against a fake server, and a `sync` in process
- `agent/test/helpers.js`: the fake server and `runAsync`
- `agent/test/doctor.test.js`: `redactDsn`
- `agent/test/features.test.js`: not changed. It shows how a test finds `config.example.json`
- `agent/config.example.json`, `server/.env.example`, `README.md`: the documentation

## Tasks

The passwords in all tests are made up, the files are in temporary directories, and no test opens the live
`config.json`, the live password file or `server/.env`. Neither does the implementer.

### Tests

- [x] In `agent/test/helpers.js`, add `runAsync(...argv)` to `scratch()`, with the environment and the result of `run`
      but by `spawn`, since `spawnSync` blocks a server in the same process. Both take the environment from one place,
      and `runAsync` leaves out `--no-warnings` and `NODE_NO_WARNINGS`, so that a deprecation of the driver shows on
      standard error (R8, R11)
- [x] In `agent/test/helpers.js`, add `fakePostgres()`: a `node:net` server on `127.0.0.1` and a free port that reads
      the startup message, asks for the password in clear text (`R`, length 8, code 3), records the password of the
      `p` message and answers with an `ErrorResponse` of code `28P01`. It gives the port, the recorded passwords, the
      number of connections and `close()`. An `SSLRequest` does not come, as the DSN of the tests asks for none (R11)
- [x] In `agent/test/postgres-password.test.js`, cover `readPasswordFile`: a password without a line ending, with
      `\n` and with `\r\n`; only one ending removed from `secret\n\n`; spaces at both ends and a lone `\r` at the end
      kept; `~/` expanded, with `HOME` set to a temporary directory for the test (R1, R3, R11)
- [x] In the same file, cover each error with its path and its reason: missing; a directory, as "cannot be read"; mode
      `000`, as "cannot be read", skipped when the tests run as root; empty, and only a line ending, as "holds no
      password"; modes `640`, `604`, `620` and `610`, with the `chmod` command, also for a path with a space and a
      single quote. Modes `600` and `400` are accepted. No message holds the content of the file (R5, R7, R11)
- [x] In the same file, cover the connection string of `new PostgresSink(config)` by giving `sink.pool.options` to
      `new pg.Client` and reading its `password`, `user`, `host`, `port` and `database`: a DSN without a password, one
      with another before the `@`, one with another in the query, one with a stray `%` in its old password, one with
      other query parameters, and one with an empty host. One password is ``p@ss:w/o?r#d%41&x=1+ 2'"\é``. A DSN that
      is no URL throws an error that does not hold the DSN (R2, R3, R7, R11)
- [x] In the same file, pin what stays: without `passwordFile`, and with it `null`, the pool gets `postgres.dsn`
      unchanged, with a password in it and without. A wrong `passwordFile` makes the constructor throw (R4, R5, R11)
- [x] In `agent/test/doctor.test.js`, cover `redactDsn` with a `password` query parameter: as the first and as a later
      one, with an `@` in its value, and beside a password before the `@`. The other parameters stay (R7, R11)
- [x] In `agent/test/postgres-password-e2e.test.js`, run `sync` with an event to ship, `backfill`,
      `doctor --only "postgres connection"`, `reads --since` and `units --since` with both feature flags on, each
      against `fakePostgres()` with the password of URL characters in the file and another one in the DSN. The server
      records the password of the file each time, and standard output and error hold neither that password, nor its
      URL-encoded form, nor `DeprecationWarning`. The data directory is searched for both forms as well: the
      JSONL files and `state.sqlite` (R2, R7, R8, R11)
- [x] In the same file, run the same five commands with a password file of mode `644`: the server counts no
      connection, and the output has the path and the `chmod` command. `doctor` fails "postgres connection" with it,
      and `sync` ends with status 3 and says the rows are queued (R5, R6, R11)
- [x] In the same file, with `inProcessArea()` and the sink's `upsert` methods and `close` mocked as in
      `units-sync.test.js`: a `sync` with the password file missing stores and archives the event, leaves it unsynced,
      reports the error as `shipError` and stamps no ship time. After the file is written with mode `600`, the next
      `sync` ships the event and the outbox has nothing unsynced (R6, R11)
- [x] In `agent/test/postgres-password.test.js`, hold `config.example.json`: its DSN parses as a URL without a password,
      and its `postgres.passwordFile` is `~/.config/harness-usage/postgres-password` (R9)

### Code

- [x] Write `agent/src/postgres-password.js` with `readPasswordFile` and `dsnWithPassword` (R1, R2, R3, R5, R7)
- [x] In the constructor of `PostgresSink`, after the check on the DSN, use
      `dsnWithPassword(pgCfg.dsn, readPasswordFile(pgCfg.passwordFile))` as the `connectionString` when `passwordFile`
      is set, and `pgCfg.dsn` as it is otherwise. `package.json` and `package-lock.json` do not change (R2, R4, R6, R8)
- [x] Add `passwordFile: null` to `DEFAULTS.postgres` in `agent/src/config.js` (R1, R4)
- [x] Mask the `password` query parameter in `redactDsn`, and say in its comment why that comes first (R7)

### Documentation

- [x] In `agent/config.example.json`, set the DSN to `postgres://harness@100.x.y.z:5432/harness`, add
      `"passwordFile": "~/.config/harness-usage/postgres-password"`, and have the comment say that the file holds the
      `POSTGRES_PASSWORD` of `server/.env` and nothing else, and that only its owner may have permissions on it (R9)
- [x] In `server/.env.example`, change the comment on the credentials: the user and the database must match the DSN of
      the agent's `config.json`, and the password that of the file `postgres.passwordFile` names (R9)
- [x] In the README's "Install on a device", add the password file after the configuration, made with these three
      commands, and have the sentence on the DSN below it say that the IP goes into the DSN and the password into the
      file (R9):

      ```sh
      touch ~/.config/harness-usage/postgres-password
      chmod 600 ~/.config/harness-usage/postgres-password
      $EDITOR ~/.config/harness-usage/postgres-password   # the POSTGRES_PASSWORD of server/.env, and nothing else
      ```

- [x] In the README's "Point an agent at it", show the `postgres` block with the DSN without a password and the
      `passwordFile`, refer to the three commands, and say what the file may hold: the password as it is, not encoded
      for a URL, with one line ending at its end ignored, and no permissions for the group or others. Say that a
      password in the DSN keeps working without `passwordFile`, and that the file wins with both (R9)
- [x] After it, add the section "Moving the password out of the DSN", with these steps per device, in this order:
      update the installation first, since an older version ignores `passwordFile`; make the file with the password in
      use, which in a DSN may be URL-encoded and in the file is not; set `passwordFile` and take the password and the
      `:` before it out of the DSN; run `harness-usage doctor --only "postgres connection"`. Say that a `sync` that
      fails between these steps keeps its rows queued (R10)
- [x] After that, add the section "Changing the database password", with the rule first: `POSTGRES_PASSWORD` is read
      only when the database is created, so a change of `server/.env` alone does not change the password of an existing
      database, and Grafana would then log in with a wrong one. Then the steps, in this order (R10):
    1. Every device runs a version with `passwordFile` and has its password in the file, by the section above
    2. In `server/` on the server, run `docker compose exec postgres psql -U harness -d harness` and in it
       `\password harness`, which asks for the new password and shows it nowhere. From here until its own step, a
       device cannot log in, and its `sync` keeps the rows queued
    3. Set the same password as `POSTGRES_PASSWORD` in `server/.env`. One of letters and digits only needs no quotes
       there
    4. Run `docker compose up -d`, which makes the containers again with the new value. `docker compose restart` does
       not read `.env` again. The data is in the volume and stays
    5. On every device, put it in the password file with `$EDITOR`, then run `harness-usage doctor --only "postgres
       connection"` and `harness-usage sync`, which ships what was queued. A device that is off is done when it is back
       on, and keeps its rows until then
    6. Open a dashboard, to see that Grafana logs in
- [x] In the README, add `postgres-password.js` to the diagram of "How the modules relate" under `sink-postgres.js`, and
      to "postgres connection / postgres schema" under "`doctor` checks" that the connection check also fails, naming
      the file and the reason, when the password file cannot be used (R5, R6)
- [x] Run `npx agentrite wrap README.md` and check that the diff has only the lines of this unit, and that no code block
      changed (R9, R10)

## Verification

- [x] `npm test` in `agent/`: at the commit of the tests only the new and changed ones fail, and those that pin
      requirement 4 pass. At the end all pass
- [x] `git diff` of the unit's branch against the default branch has no change in `agent/package.json` and
      `agent/package-lock.json`
- [x] `npm run check-changes` in the root, after the last commit
- [x] The documented commands that need Docker are checked by reading, since the sandbox has none. The human runs them
      when the unit is put to use, which is after its review and no condition for `implemented`

## Review findings

From the merged review of `a61bd98`, in this order.

- [x] Refactoring, with no change of behavior: wrap the long comment line of `postgres-password.js` (C1), name the
      variable of `redactDsn` (C2), and move the handling of a connection out of `fakePostgres` (C3)
- [x] Tests that fail first: `redactDsn` with an encoded `password` query name and with `&password=` in the password
      before the `@`, and `doctor` with the same password in the DSN and the file (S1); the file password with a DSN
      that has a user and an empty host (S2). The DSN of the end-to-end tests asks for no TLS (P1)
- [x] `postgres-password.js` reads a DSN as the driver does, also with a user and an empty host, and `dsnWithPassword`
      and `redactDsn` both use that (S1, S2)
- [x] README: the move takes the password out of the query too (S3), and the change of the password asks for letters
      and digits only, before the prompt (S4)

## Review findings of the second review

From the merged review of `2c40e6c`, in this order.

- [x] Refactoring, with no change of behavior: split the long line of the end-to-end fixture (C4)
- [x] A test that fails first: the text of the placeholder host survives in the file password and elsewhere in the DSN,
      and in what `redactDsn` shows (S5)
- [x] `parseDsn` takes out only the placeholder host that it put in (S5)
- [x] README: which password a DSN uses, with an empty or repeated query parameter and an encoded name (S3). This
      plan no longer counts the functions of the module (P2)

## Commit Points

- [x] The tests and their helpers, before the code. `postgres-password.test.js` imports the new module inside the tests
      that need it, so that those which pin requirement 4 run and pass there
- [x] The code: the module, the sink, the default and `redactDsn`, with `config.example.json`, whose test is among those
      of the first commit, so that the whole suite passes from here
- [x] The documentation: `server/.env.example` and the README
