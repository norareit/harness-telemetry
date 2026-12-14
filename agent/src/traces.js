// The session traces the agent reads (unit 0022): that of the user's own home and that of every extra home, and the
// labels each gives. A trace of an extra home is untrusted, under the rules for such a home's files (homes.js).

import nodeFs, { closeSync, lstatSync, openSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expandHomes, fileInHome, realOrSame, wellFormedUnitLabel } from "./homes.js";
import { projectRootOf } from "./project.js";
import { NO_CURSORS, readAppendedLines } from "./sources/appended-lines.js";
import { LEFT_OUT, parseTraceLine } from "./trace-line.js";

const TRACE = [".local", "state", "agentrite", ".session-trace", "trace.jsonl"];

/**
 * The user's own trace first, then one per home of `homes`, each as `{ home, path, project, own }`: `home` is the
 * real path of the home, and `project` the one an extra home's usage is filed under, null for the user's own. A home
 * that is the user's own is not listed again.
 */
export function tracesOf(config) {
  const own = realOrSame(nodeFs, homedir());
  const extra = expandHomes(config.homes)
    .map(({ home, project }) => ({ home: realOrSame(nodeFs, home), path: join(home, ...TRACE), project, own: false }))
    .filter((trace) => trace.home !== own);
  return [{ home: own, path: join(homedir(), ...TRACE), project: null, own: true }, ...extra];
}

// Whether there is something at the path, a link to nothing too. Any failure but its absence is one to read it.
function isThere(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
}

// `absent`, `refused` or `read`, by what is at the trace's path before it is opened.
function stateOf(trace) {
  if (!isThere(trace.path)) return "absent";
  if (!trace.own) return fileInHome(trace.home, trace.path) ? "read" : "refused";
  // The user's own may be a link. One to nothing is there and cannot be read, so its stat throws.
  // A FIFO would block the sync when opened.
  if (!statSync(trace.path).isFile()) throw new Error(`not a regular file: ${trace.path}`);
  return "read";
}

function labelOf(line, trace, { device, detectRoot }) {
  const ownProject = () => (detectRoot ? projectRootOf(line.project) : line.project);
  return {
    harness: line.harness,
    device,
    home: trace.home,
    session_id: line.session,
    ts: line.time,
    project: trace.own ? ownProject() : trace.project,
    unit: line.unit,
    variant: line.variant,
    role: line.role,
    logged_project: line.project,
  };
}

/**
 * A trace of `tracesOf`, read from its start, as `{ state, labels, leftOut }`: `state` is `absent`, `refused` or
 * `read`, and `leftOut` the number of lines per reason of `LEFT_OUT`. Throws when the trace is there and cannot be
 * read. A last line without a line feed is neither a label nor left out.
 */
export async function readTrace(trace, { device, detectRoot }) {
  const state = stateOf(trace);
  const result = { state, labels: [], leftOut: {} };
  if (state !== "read") return result;
  // An empty file is not opened by the line reader, and one that cannot be read must throw too.
  closeSync(openSync(trace.path, "r"));
  const leave = (reason) => (result.leftOut[reason] = (result.leftOut[reason] ?? 0) + 1);
  for await (const { line: text, complete } of readAppendedLines({ store: NO_CURSORS, path: trace.path, full: true })) {
    if (!complete) continue;
    const { line, leftOut } = parseTraceLine(text);
    if (leftOut) {
      leave(leftOut);
      continue;
    }
    const label = labelOf(line, trace, { device, detectRoot });
    if (trace.own || wellFormedUnitLabel(label)) result.labels.push(label);
    else leave(LEFT_OUT.bounds);
  }
  return result;
}
