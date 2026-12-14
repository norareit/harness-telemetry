// The contract of `harness-usage reads` with AgentRite (feature 0012): building
// the JSON document from the rows of Postgres. Pure: the queries are a method of
// PostgresSink, the command is in cli.js.

import { timeText } from "./contract-time.js";

// The harnesses whose reads the agent records: those with a read tool whose
// result holds the file's content.
const READS_RECORDED = new Set(["claude-code", "opencode"]);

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
