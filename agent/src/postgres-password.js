// The password of the database from its own file, `postgres.passwordFile` (unit 0025), and the DSN that carries it
// to the driver.

import { readFileSync, statSync } from "node:fs";
import { expandHome } from "./config.js";

/**
 * The password in the file at `path`: its content without one line ending at its end. Synchronous, for the
 * constructor of the sink. Throws an error that names the file and why it cannot be used, and holds none of its
 * content.
 */
export function readPasswordFile(path) {
  const file = expandHome(path);
  const refuse = (reason) => new Error(`postgres.passwordFile ${file}: ${reason}`);
  const password = contentOf(file, refuse).replace(/\r?\n$/, "");
  if (!password) throw refuse("holds no password");
  return password;
}

function contentOf(file, refuse) {
  const stats = attempt(() => statSync(file), refuse);
  // Before the file is opened: opening a FIFO would block, and the timer with it.
  if (!stats.isFile()) throw refuse("cannot be read (not a regular file)");
  if (stats.mode & 0o077) {
    const quoted = `'${file.replaceAll("'", "'\\''")}'`;
    throw refuse(
      `the group or others have permissions on it (mode ${(stats.mode & 0o777).toString(8)}), run: chmod 600 ${quoted}`,
    );
  }
  return attempt(() => readFileSync(file, "utf8"), refuse);
}

function attempt(access, refuse) {
  try {
    return access();
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") throw refuse("the file does not exist");
    throw refuse(`cannot be read (${err.code})`);
  }
}

/**
 * `dsn` with `password` in the place of any it has. The password goes into the query, which the driver's parser takes
 * over the one before the `@`, and which also works with an empty host, where `URL` ignores its own password setter.
 * The one before the `@` is emptied: a stray `%` in it makes the parser encode the whole DSN a second time. The
 * driver's `password` option is no way either, since it is ignored beside a connection string.
 */
export function dsnWithPassword(dsn, password) {
  let url;
  try {
    url = new URL(dsn);
  } catch {
    // Not the error of `URL`, which carries the DSN and so any password in it.
    throw new Error("postgres.dsn is not a valid URL");
  }
  url.password = "";
  url.searchParams.set("password", password);
  return url.href;
}
