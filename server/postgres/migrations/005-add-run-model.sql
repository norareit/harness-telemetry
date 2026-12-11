-- Migration 005: the model of a run's first call in usage_run (feature 0017)
--
-- Context: the dashboard `harness-runs` selects a harness and model, and files each
-- run under the model of its first call, the call whose input tokens its first
-- chart shows. The view usage_run gains that model as its last column.
--
-- Apply BEFORE the `harness-runs` dashboard is loaded: its queries read the column.
--
-- Safe to re-run. Non-destructive: CREATE OR REPLACE VIEW with a column appended at
-- the end changes no data and no other column.
--
-- Apply on the server:
--   docker compose exec -T postgres psql -U harness -d harness \
--     < server/postgres/migrations/005-add-run-model.sql

BEGIN;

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
    totals.cost_usd,
    first.model AS model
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
--   SELECT harness, model, count(*) FROM usage_run GROUP BY 1, 2 ORDER BY 1, 2;
