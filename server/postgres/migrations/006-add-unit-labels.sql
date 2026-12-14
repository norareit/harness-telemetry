-- Migration 006: tokens and cost per unit and role (unit 0022)
--
-- Context: the agent records the home each usage event was read from and ships the
-- labels of AgentRite's session traces. The dashboard `harness-units` and
-- `harness-usage units` read the two views that divide usage among the labels.
--
-- Apply BEFORE a device runs this version: the agent writes usage_event.home and
-- usage_label, and a batch with an unknown column or table is refused.
--
-- Safe to re-run. Non-destructive: it adds a column, a table, an index and two views.
--
-- Apply on the server:
--   docker compose exec -T postgres psql -U harness -d harness \
--     < server/postgres/migrations/006-add-unit-labels.sql

BEGIN;

ALTER TABLE usage_event ADD COLUMN IF NOT EXISTS home text;

CREATE TABLE IF NOT EXISTS usage_label (
    label_key       text        NOT NULL,   -- SHA-256 over the fields that divide usage, see record.js
    harness         text        NOT NULL,
    device          text        NOT NULL,
    home            text        NOT NULL,   -- the home the trace is in
    session_id      text        NOT NULL,
    ts              timestamptz NOT NULL,
    project         text,                   -- as the usage of that home is filed
    unit            text        NOT NULL,
    variant         text,
    role            text        NOT NULL,
    logged_project  text,                   -- the project as the line of the trace has it
    synced_at       timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (label_key)
);

CREATE INDEX IF NOT EXISTS usage_label_session_idx ON usage_label (harness, session_id);

CREATE OR REPLACE VIEW usage_attributed AS
SELECT
    event.harness,
    event.session_id,
    event.message_id,
    event.ts,
    event.model,
    event.project,
    label.unit,
    label.variant,
    label.role AS unit_role,
    CASE WHEN label.unit IS NOT NULL
         THEN CAST(jsonb_build_array(event.project, label.unit, label.variant) AS text) END AS unit_key,
    event.tokens,
    event.cost_usd
FROM (
    SELECT
        e.harness, e.session_id, e.message_id, e.ts, e.model, e.cost_usd,
        regexp_replace(COALESCE(e.project, '(unknown)'), '^.*/', '') AS project,
        e.input_tokens + e.output_tokens + e.reasoning_tokens
          + e.cache_read_tokens + e.cache_write_5m_tokens + e.cache_write_1h_tokens AS tokens,
        (SELECT l.label_key
         FROM usage_label l
         WHERE l.harness = e.harness AND l.session_id = e.session_id
           AND l.device = e.device AND l.home = e.home AND l.project = e.project
         ORDER BY l.ts < e.ts,
                  CASE WHEN l.ts >= e.ts THEN l.ts END,
                  CASE WHEN l.ts < e.ts THEN l.ts END DESC,
                  l.label_key
         LIMIT 1) AS label_key
    FROM usage_event e
) event
LEFT JOIN usage_label label ON label.label_key = event.label_key;

CREATE OR REPLACE VIEW usage_attributed_price AS
SELECT
    harness, session_id, message_id, ts, model, project, unit, variant, unit_role, unit_key, tokens,
    'list price' AS price,
    cost_usd
FROM usage_attributed
UNION ALL
SELECT
    a.harness, a.session_id, a.message_id, a.ts, a.model, a.project, a.unit, a.variant, a.unit_role, a.unit_key,
    a.tokens,
    scenario.name AS price,
    priced.cost_usd
FROM usage_attributed a
CROSS JOIN (SELECT DISTINCT scenario AS name FROM usage_scenario) scenario
LEFT JOIN usage_scenario priced
  ON priced.harness = a.harness AND priced.session_id = a.session_id AND priced.message_id = a.message_id
 AND priced.scenario = scenario.name AND priced.priced_by <> 'none';

COMMIT;

-- Verify:
--   SELECT unit IS NOT NULL AS in_a_unit, count(*) FROM usage_attributed GROUP BY 1;
