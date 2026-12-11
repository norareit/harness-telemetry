// The contract of `harness-usage reads` with AgentRite (feature 0012): parsing
// its `--since` and building the JSON document from the rows of Postgres. Pure:
// the queries are a method of PostgresSink, the command is in cli.js.

// The harnesses whose reads the agent records: those with a read tool whose
// result holds the file's content.
const READS_RECORDED = new Set(["claude-code", "opencode"]);

const SINCE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * An ISO 8601 date (midnight UTC) or date-time, `Z` or `±HH:MM` after it, UTC
 * where it has neither, as a Date. A day or time that does not exist is
 * refused, as the Date constructor would roll it over.
 */
export function parseSince(text) {
  const refusal = new Error(`--since "${text}" is not an ISO 8601 date or date-time`);
  const match = SINCE.exec(text);
  if (!match) throw refusal;
  const [year, month, day, hour = 0, minute = 0, second = 0] = match.slice(1, 7).map((part) => Number(part ?? 0));
  const millisecond = Number((match[7] ?? "").padEnd(3, "0") || 0);
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millisecond));
  const roundTrips =
    wall.getUTCFullYear() === year && wall.getUTCMonth() === month - 1 && wall.getUTCDate() === day &&
    wall.getUTCHours() === hour && wall.getUTCMinutes() === minute && wall.getUTCSeconds() === second;
  if (!roundTrips) throw refusal;

  const zone = match[8];
  if (!zone || zone === "Z") return wall;
  const [offsetHour, offsetMinute] = zone.slice(1).split(":").map(Number);
  if (offsetHour > 23 || offsetMinute > 59) throw refusal;
  const offset = (offsetHour * 60 + offsetMinute) * 60_000;
  return new Date(wall.getTime() - (zone[0] === "+" ? offset : -offset));
}

// YYYY-MM-DDTHH:MM:SSZ, with milliseconds only when they are not zero.
function timeText(date) {
  return new Date(date).toISOString().replace(".000Z", "Z");
}

const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const runKey = (row) => [row.harness, row.session_id, row.run].join("\u0000");

/**
 * The document of the contract. `runs` are the rows of usage_run with a start
 * at or after `since`, `reads` those of usage_read of those runs.
 */
export function buildDocument({ since, runs, reads }) {
  const readsOfRun = new Map();
  for (const read of [...reads].sort((left, right) => left.ts - right.ts || compareText(left.call_id, right.call_id))) {
    const list = readsOfRun.get(runKey(read)) ?? [];
    list.push({ path: read.path, whole: read.whole, tokens: Number(read.tokens) });
    readsOfRun.set(runKey(read), list);
  }
  const ordered = [...runs].sort(
    (left, right) =>
      left.started - right.started || compareText(left.harness, right.harness) ||
      compareText(left.session_id, right.session_id) || compareText(left.run, right.run),
  );
  return {
    version: 1,
    since: timeText(since),
    runs: ordered.map((row) => {
      const recorded = READS_RECORDED.has(row.harness);
      return {
        harness: row.harness,
        project: row.project,
        role: row.role ?? null,
        started: timeText(row.started),
        first_call_input_tokens: Number(row.first_call_input_tokens),
        reads_recorded: recorded,
        reads: recorded ? (readsOfRun.get(runKey(row)) ?? []) : [],
      };
    }),
  };
}
