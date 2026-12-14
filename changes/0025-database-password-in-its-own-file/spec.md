# Database password in its own file

## Context

The agent takes the password of the database from the DSN in `config.json`. That file also holds what is looked up and
changed often, such as the homes, the feature flags and the scenarios, so whoever prints it, shares it or has an agent
work on it shows the password as well. That has happened: the password in use has been printed into the transcripts of
agent sessions, so it also has to be replaced.

## Requirements

1. `postgres.passwordFile` in `config.json` names a file that holds the password of the database and nothing else. A
   leading `~/` stands for the user's home directory, as in the other paths of the configuration.
2. With `postgres.passwordFile` set, every command of the agent that connects to Postgres logs in with the password of
   that file, and `postgres.dsn` needs none. Where the DSN has one as well, that of the file is used.
3. The password is the content of the file without one line ending at its end, if it has one. Every other character
   counts as written, also one that has a meaning in a URL. A line ending is a line feed, or a carriage return and a
   line feed.
4. Without `postgres.passwordFile`, the agent connects as before, also with a password in the DSN.
5. The agent does not connect when the file is missing, cannot be read, holds no password or gives the group or others
   any permission. The error names the file and says which of these it is, and for the permissions also the `chmod`
   command that corrects them.
6. With an error of requirement 5, a `sync` still collects and keeps the rows queued, as when Postgres cannot be
   reached, and the next `sync` after the correction ships them. `doctor` fails its check "postgres connection" with the
   error.
7. Nothing the agent prints or logs, errors included, and nothing it stores holds the password of the file.
8. The agent uses nothing its Postgres driver has deprecated to do this, and gets no new dependency.
9. `config.example.json` has a DSN without a password and a `postgres.passwordFile` of
   `~/.config/harness-usage/postgres-password`. The README's installation and its "Point an agent at it" set up a device
   that way, including how the file is made so that only its owner can read it, without the password in a command line.
   The comment on the credentials in `server/.env.example` names the file instead of the DSN.
10. The README describes how a device with the password in its DSN moves to the file, and how the password is changed:
    in the database itself, in `server/.env`, in Grafana and on every device, in an order that loses no rows. It says
    that a change of `server/.env` alone does not change the password of an existing database.
11. Tests hold requirements 1 to 7, with made-up passwords, files in temporary directories and no real database. One of
    the passwords has characters with a meaning in a URL.

## Decisions

* **Supported usage**: the devices that run the agent on Linux or macOS, each with a password file of its own that the
  user who runs the agent owns, and a DSN in the form of a URL. `postgres.passwordFile` is absent, `null`, or a path
  that is absolute or starts with `~/`. What the agent does with any other value, such as a relative path or an empty
  text, is not specified.
* **What it defends against**: the password being shown by printing, sharing, copying or editing `config.json`, and
  being read by other users of the device. It does not defend against a program that runs as the same user, an agent
  included: that can open the file as the agent does.
* **Limitation: the permissions of requirement 5 are the mode bits of the file.** On macOS an access control list can
  give another user access beside them, and the agent does not look at it. The file gets one only when somebody sets it,
  or sets one on its directory that new files inherit, and the unit does not defend against that.
* **A file with only the password, and not a `.env` file.** A `.env` file has names, quotes and escapes to get wrong,
  and there is one value to hold.
* **Not `~/.pgpass`.** The driver's support for it is deprecated and goes away in its next major version. Reading it
  without that support takes a dependency on the module that parses it.
* **Not the driver's own `password` option beside the DSN.** The driver, version 8.23.0, ignores it without an error
  when it also gets a connection string. This was tried against a fake local server, where a DSN completed in memory
  with the encoded password arrived intact, also with special characters.
* **A password in the DSN keeps working.** Devices are updated one at a time, and an update must not stop one from
  shipping.
* **A file others can read is refused and not warned about.** The timer runs unattended, so nobody would see a warning.
* **The password is changed by the human, when the unit is put to use.** The steps are those of requirement 10, after
  the review and once every device runs the new version. The new password is typed by the human into `server/.env` and
  the password files only, so it is never in a `config.json`. Until then the old password stays in use, which is
  accepted: the database is reachable over the tailnet only. The change is not a condition for setting the unit to
  `implemented`, since the project puts a unit to use only after its review.
* **No agent that works on the unit opens the live `config.json`, the live password file or `server/.env`**, in any
  role, nor runs a command that prints them. Nothing in the unit needs them.
* **No feature flag.** Nothing here requires AgentRite, and a device that does not set `postgres.passwordFile` sees no
  change.

## Non-goals

* The Grafana password and the way the server stack gets its credentials
* Removing the old password from existing transcripts and file histories. Changing it makes them harmless
* Permission rules of a harness that keep an agent from opening the file. They are settings of the user and not of this
  project

## Beyond the request

1. `doctor` fails when the DSN holds a password although `postgres.passwordFile` is set. It costs one check and its
   tests. Without it, a device whose DSN was not cleaned up connects as it should and keeps an old password in its
   `config.json`, which is harmless once that password is changed.
2. A command as the source of the password, such as one that asks a password manager. It costs a second setting, a
   timeout and its errors. Without it, the password is in a file on the disk that only its owner can read.
