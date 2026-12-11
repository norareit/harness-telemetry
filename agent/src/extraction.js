// The extraction pass over the enabled sources, shared by `runSync` and by
// `backfill --dry-run`: both read the same files the same way and differ only
// in what they do with each event.

import { extractClaudeCode } from "./sources/claude-code.js";
import { extractOpenCode } from "./sources/opencode.js";
import { extractJunie } from "./sources/junie.js";
import { extractCodex } from "./sources/codex.js";
import { extractAntigravity } from "./sources/antigravity.js";

const SOURCES = {
  "claude-code": extractClaudeCode,
  opencode: extractOpenCode,
  junie: extractJunie,
  codex: extractCodex,
  antigravity: extractAntigravity,
};

/**
 * Run every enabled source once. `transact(work)` wraps each source's pass, so
 * the caller decides whether the cursors a source advances commit with its
 * events. `onEvent(raw, billing)` gets each usage event and `onRead(raw)` each
 * read, both possibly async. Returns the number of usage events extracted per
 * source.
 */
export async function extractAll({ store, config, full, transact, onEvent, onRead }) {
  const extracted = {};
  for (const [name, extract] of Object.entries(SOURCES)) {
    const srcCfg = config.sources[name];
    if (!srcCfg || srcCfg.enabled === false) continue;

    const billing = srcCfg.billing || "free";
    let count = 0;
    await transact(async () => {
      for await (const raw of extract({ store, config, full })) {
        // A read comes from the same pass over the same lines as the usage
        // events, under one cursor. It is not priced.
        if (raw.kind === "read") {
          await onRead(raw);
          continue;
        }
        await onEvent(raw, billing);
        count++;
      }
    });
    extracted[name] = count;
  }
  return extracted;
}
