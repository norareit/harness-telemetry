-- Migration 003 — the run and the role of every usage event (feature 0012)
--
-- Context: the agent now records, with each usage event, the run it belongs to (a
-- main session or one subagent of it) and the role of the run (the agent it was
-- started as, where the harness records one). The view usage_run is one row per
-- run, with its first call and its totals, for `harness-usage reads` and the
-- dashboard.
--
-- Both columns are NULLABLE ON PURPOSE: an event shipped before this migration,
-- whose transcript the harness has pruned since, has neither and belongs to no
-- run.
--
-- Apply BEFORE any device runs the new agent: its first sync writes these
-- columns.
--
-- Safe to re-run. Non-destructive: ADD COLUMN with no default rewrites no rows.
--
-- Apply on the server:
--   docker compose exec -T postgres psql -U harness -d harness \
--     < server/postgres/migrations/003-add-run-and-role.sql

BEGIN;

ALTER TABLE usage_event ADD COLUMN IF NOT EXISTS run  text;
ALTER TABLE usage_event ADD COLUMN IF NOT EXISTS role text;

CREATE INDEX IF NOT EXISTS usage_event_run_idx ON usage_event (harness, session_id, run);

CREATE OR REPLACE VIEW usage_run AS
SELECT
    first.harness,
    first.session_id,
    first.run,
    first.device,
    first.project,
    first.role,
    first.input_tokens + first.cache_read_tokens
      + first.cache_write_5m_tokens + first.cache_write_1h_tokens AS first_call_input_tokens,
    totals.started,
    totals.tokens,
    totals.cost_usd
FROM (
    SELECT DISTINCT ON (harness, session_id, run) *
    FROM usage_event
    WHERE run IS NOT NULL
    ORDER BY harness, session_id, run, ts, message_id
) first
JOIN (
    SELECT harness, session_id, run,
           min(ts) AS started,
           sum(input_tokens + output_tokens + reasoning_tokens
               + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS tokens,
           sum(cost_usd) AS cost_usd
    FROM usage_event
    WHERE run IS NOT NULL
    GROUP BY harness, session_id, run
) totals USING (harness, session_id, run);

COMMIT;

-- Verify:
--   SELECT count(*) FILTER (WHERE run IS NULL) AS without_run, count(*) AS events FROM usage_event;
--   SELECT harness, role, count(*) FROM usage_run GROUP BY 1, 2 ORDER BY 1, 2;
