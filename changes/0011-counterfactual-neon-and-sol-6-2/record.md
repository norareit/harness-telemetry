---
kind: task
status: implemented
timestamp: 2026-12-10T10:45:30Z
---

# 0011 Add Gemini 4 Neon and GPT-6.2 Sol to the counterfactual scenarios

## Log

- 2026-12-10T10:45:36Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote this record at the human's
  request to add Gemini 4 Neon and Sol 6.2 to the counterfactual pricing. A task: two catalogue keys join the scenario
  list and none leaves it. Checked against this client's OpenCode price table, they are
  `openrouter/google/gemini-4-neon` ($3 / $15, cache read $0.15) and `openrouter/openai/gpt-6.2-sol` ($2 / $10, cache
  read $0.1, cache write $2.5, with the 272k context tier). Both keys are added to the default `scenarios` in
  `agent/src/config.js` and to `agent/config.example.json`, each next to its family, and to the README's list of current
  targets under changing the dashboard models, and `npm test` runs in `agent/`. After the review and the human's
  decision on its findings, both keys are added to this client's `~/.config/harness-usage/config.json`, keeping its
  other settings, and `harness-usage doctor --only "scenarios resolve"` and `harness-usage sync` are run. Sync prices
  the new scenarios for every stored event at today's rates and leaves existing valuations frozen. Nothing is retired,
  so no Postgres rows are removed. The human updates another client with the README procedure. The status is `draft`
- 2026-12-10T10:47:33Z [human] approved the record. The status is `approved`
- 2026-12-10T10:47:36Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-10T10:47:57Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, added
  `openrouter/openai/gpt-6.2-sol` and `openrouter/google/gemini-4-neon` to the default scenarios in
  `agent/src/config.js`, to `agent/config.example.json` and to the README's list of current targets, in 105a670. No
  logic changed, so no test was added. `npm test` in `agent/` on 105a670: 424 passed, 0 failed. The project has no
  end-to-end suite. The client's live config is not touched until the review and the human's decision on its findings
- 2026-12-10T10:48:29Z [human] reviewed the work on 105a670 in place of the reviewer role and found nothing to change.
  Decided that the reviewer role does not review this unit, and that its change may be put to use on that review
- 2026-12-10T10:48:55Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, after the human's review, added both
  keys to this client's `~/.config/harness-usage/config.json`, changing nothing else in it.
  `harness-usage doctor --only "scenarios resolve"` passed for all 16 configured targets, both new ones with a full rate
  card. `harness-usage sync` recorded 13 new events and upserted 13 events and 126,876 scenario rows, with the backlog
  clear. Rows per target in Postgres were not counted. Another client is still to be updated by the human
- 2026-12-10T10:50:39Z [human] set the unit to implemented by hand, on the human's own review at `105a670` recorded
  above. `npx agentrite complete` refused for want of a review by the reviewer role, which the human decided this unit
  does not get. The status is `implemented`

## Amendments
