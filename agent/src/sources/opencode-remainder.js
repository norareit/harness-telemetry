// The usage OpenCode 2 adds to a session's rollup and to no message (bug 0014): the usage of a session's title, of a
// compaction's summary and of a generation request. The database keeps it only as a sum in the rollup, so the source
// records, per session, the rollup less the sum of the messages it records for it. This module is the arithmetic and
// the decisions that need no database.

import { hasTokens } from "../pricing.js";
import { samePricingInputs } from "../valuation.js";

// Each rollup column of `session_v2` and the field of the event it fills. The one table of the mapping: `doctor` names
// a counter by its column without the `tokens_` prefix. OpenCode has no cache TTL, so its cache
// write is the 5-minute one, as for a message.
export const COUNTERS = {
  tokens_input: "input_tokens",
  tokens_output: "output_tokens",
  tokens_reasoning: "reasoning_tokens",
  tokens_cache_read: "cache_read_tokens",
  tokens_cache_write: "cache_write_5m_tokens",
};

const TOKEN_FIELDS = [...Object.values(COUNTERS), "cache_write_1h_tokens"];

/** The token fields of an event, all 0. */
export const emptySums = () => Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0]));

/** The sums with the token fields of `event` added: a new object, `sums` is left as it was. */
export const withEvent = (sums, event) =>
  Object.fromEntries(TOKEN_FIELDS.map((field) => [field, sums[field] + event[field]]));

/**
 * The token fields of the rollup less `sums`, or null where the sums exceed the rollup in any counter. All 0 where
 * they are equal.
 */
export function remainderOf(rollup, sums) {
  const remainder = emptySums();
  for (const [column, field] of Object.entries(COUNTERS)) {
    remainder[field] = rollup[column] - sums[field];
    if (remainder[field] < 0) return null;
  }
  return remainder;
}

// OpenCode's message ids start with `msg_` and hold no colon, so none can equal this.
export const remainderMessageId = (sessionId) => `remainder:${sessionId}`;

/**
 * Whether a computed remainder event is recorded, given the event stored under its key, or null. Decided by what is
 * stored and not by what moved in the database: a new one only where it has tokens, a changed one only where its
 * tokens, provider or model differ, so that a fresh store and a backfill record what a sync would.
 */
export function toRecord(computed, stored) {
  return stored ? !samePricingInputs(stored, computed) : hasTokens(computed);
}
