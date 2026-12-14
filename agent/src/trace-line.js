// One line of AgentRite's session trace (unit 0022), as the kit's contract C32 states it. Pure.

import { isAbsolute } from "node:path";

export const LEFT_OUT = {
  noRole: "no role",
  version: "another version",
  harness: "unknown harness",
  form: "not of the contract's form",
  bounds: "outside the bounds",
};

// The harness as a line names it, to the name the agent stores.
const HARNESSES = {
  claude: "claude-code",
  opencode: "opencode",
  codex: "codex",
  agy: "antigravity",
  junie: "junie",
};

// The fields the contract names, in its order.
const FIELDS = ["version", "time", "project", "unit", "variant", "role", "author", "harness", "session"];

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// Postgres refuses a NUL, and a lone surrogate would arrive there as another text.
const isText = (value) => typeof value === "string" && value.isWellFormed() && !value.includes("\u0000");
const isFilled = (value) => isText(value) && value !== "";
const isFilledOrNull = (value) => value === null || isFilled(value);

// A day or time that does not exist does not come back from the Date as written.
function isTime(value) {
  if (typeof value !== "string" || !TIME.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value.replace("Z", ".000Z");
}

const isDirectoryName = (value) => isFilled(value) && !value.includes("/") && value !== "." && value !== "..";

function inContractOrder(line) {
  const places = Object.keys(line).map((key) => FIELDS.indexOf(key)).filter((place) => place !== -1);
  return places.every((place, index) => index === 0 || places[index - 1] < place);
}

const hasForm = (line) =>
  inContractOrder(line) &&
  isTime(line.time) && isText(line.project) && isAbsolute(line.project) && isDirectoryName(line.unit) &&
  isFilled(line.session) && isFilled(line.author) && isFilledOrNull(line.variant) && isFilledOrNull(line.role);

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * `{ line }` with the fields of a line that gives a label, `harness` under the name the agent stores, or
 * `{ leftOut }`, the reason of `LEFT_OUT` that it gives none. A field the contract does not name is dropped.
 */
export function parseTraceLine(text) {
  const line = parseObject(text);
  if (!line || !Object.hasOwn(line, "version")) return { leftOut: LEFT_OUT.form };
  if (line.version !== 1) return { leftOut: LEFT_OUT.version };
  if (typeof line.harness !== "string") return { leftOut: LEFT_OUT.form };
  if (!Object.hasOwn(HARNESSES, line.harness)) return { leftOut: LEFT_OUT.harness };
  if (!hasForm(line)) return { leftOut: LEFT_OUT.form };
  if (line.role === null) return { leftOut: LEFT_OUT.noRole };
  const { time, project, unit, variant, role, session } = line;
  return { line: { harness: HARNESSES[line.harness], time, project, unit, variant, role, session } };
}
