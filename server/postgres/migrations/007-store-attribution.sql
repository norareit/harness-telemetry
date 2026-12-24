-- Migration 007: the label of each event is stored (unit 0027)
--
-- Context: the views of migration 006 worked out the label of every stored event in every query, and `harness-usage
-- units` ran into its timeout. The label is now kept in usage_event.label_key, by triggers, and this attributes the
-- events and labels stored before.
--
-- Apply BEFORE the dashboard `harness-units` of this version is loaded and before a device runs this version: it reads
-- what this adds. A device with an older version keeps shipping against the new schema.
--
-- Safe to re-run. Non-destructive: it adds a column, an index, functions, triggers and a view, and replaces the two
-- views of migration 006. A run that fails, as on a deadlock with a sync, leaves nothing changed and is run again.
-- Migration 006 applied after this one puts its own views back, and needs this one once more.
--
-- Apply on the server, after a new dump of the database and the pull of that dump to a client:
--   on the server:  systemctl --user start harness-db-backup
--   on a client:    harness-usage pull-backup
--   on the server:  docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U harness -d harness \
--                     < postgres/migrations/007-store-attribution.sql
-- Go on only when that succeeds: without ON_ERROR_STOP, psql can report success for a run that was rolled back.

BEGIN;

-- No sync writes while the events are attributed: one that did would not see the triggers.
LOCK TABLE usage_label, usage_event IN ACCESS EXCLUSIVE MODE;

ALTER TABLE usage_event ADD COLUMN IF NOT EXISTS label_key text;

CREATE INDEX IF NOT EXISTS usage_event_label_idx ON usage_event (label_key);

-- The label of an event: the first label of its session, device, home and project at or after its time, else the
-- last one, or NULL. The one place that holds the rule.
CREATE OR REPLACE FUNCTION usage_event_label(
    harness text, session_id text, device text, home text, project text, ts timestamptz
) RETURNS text
LANGUAGE sql STABLE
AS $$
    SELECT l.label_key
    FROM usage_label l
    WHERE l.harness = $1 AND l.session_id = $2 AND l.device = $3 AND l.home = $4 AND l.project = $5
    ORDER BY l.ts < $6,
             CASE WHEN l.ts >= $6 THEN l.ts END,
             CASE WHEN l.ts < $6 THEN l.ts END DESC,
             l.label_key
    LIMIT 1
$$;

-- An event and its label that are stored at the same time would not see each other, and the event would stay
-- unattributed. So every transaction that stores either waits for one lock, taken before it locks any row: a lock per
-- session, taken row by row, can end in a deadlock.
CREATE OR REPLACE FUNCTION usage_attribution_lock() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('usage_attribution'));
    RETURN NULL;
END
$$;

-- Volatile, as by default, so that the query of the label sees what was committed while the statement waited.
CREATE OR REPLACE FUNCTION usage_event_attribute() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.label_key := usage_event_label(NEW.harness, NEW.session_id, NEW.device, NEW.home, NEW.project, NEW.ts);
    RETURN NEW;
END
$$;

-- A new label can take events from another one of its session. `synced_at` stays: no device shipped the event.
CREATE OR REPLACE FUNCTION usage_label_attribute() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE usage_event e
    SET label_key = usage_event_label(e.harness, e.session_id, e.device, e.home, e.project, e.ts)
    FROM (SELECT DISTINCT harness, session_id FROM inserted) session
    WHERE e.harness = session.harness AND e.session_id = session.session_id
      AND e.label_key IS DISTINCT FROM
          usage_event_label(e.harness, e.session_id, e.device, e.home, e.project, e.ts);
    RETURN NULL;
END
$$;

CREATE OR REPLACE TRIGGER usage_event_lock
    BEFORE INSERT OR UPDATE ON usage_event
    FOR EACH STATEMENT EXECUTE FUNCTION usage_attribution_lock();

CREATE OR REPLACE TRIGGER usage_event_attribute
    BEFORE INSERT OR UPDATE OF harness, session_id, device, home, project, ts ON usage_event
    FOR EACH ROW EXECUTE FUNCTION usage_event_attribute();

CREATE OR REPLACE TRIGGER usage_label_lock
    BEFORE INSERT ON usage_label
    FOR EACH STATEMENT EXECUTE FUNCTION usage_attribution_lock();

CREATE OR REPLACE TRIGGER usage_label_attribute
    AFTER INSERT ON usage_label
    REFERENCING NEW TABLE AS inserted
    FOR EACH STATEMENT EXECUTE FUNCTION usage_label_attribute();

-- The names of the stored scenarios, each found by one step through the index on the scenario: `SELECT DISTINCT`
-- reads an entry for every event and scenario.
CREATE OR REPLACE VIEW usage_scenario_name AS
WITH RECURSIVE found AS (
    SELECT min(scenario) AS name FROM usage_scenario
    UNION ALL
    SELECT (SELECT min(scenario) FROM usage_scenario WHERE scenario > found.name)
    FROM found
    WHERE found.name IS NOT NULL
)
SELECT name FROM found WHERE name IS NOT NULL;

-- Each event with the label it belongs to, or NULL. `project` is the last segment of the stored project, as on the
-- dashboards. `unit_key` is computed over the labels alone, from the label's project, which is that of its events, so
-- that a reader of one unit finds its labels first and its events by their index.
CREATE OR REPLACE VIEW usage_attributed AS
SELECT
    event.harness,
    event.session_id,
    event.message_id,
    event.ts,
    event.model,
    regexp_replace(COALESCE(event.project, '(unknown)'), '^.*/', '') AS project,
    label.unit,
    label.variant,
    label.role AS unit_role,
    label.unit_key,
    event.input_tokens + event.output_tokens + event.reasoning_tokens
      + event.cache_read_tokens + event.cache_write_5m_tokens + event.cache_write_1h_tokens AS tokens,
    event.cost_usd
FROM usage_event event
LEFT JOIN (
    SELECT label_key, unit, variant, role,
           CAST(jsonb_build_array(regexp_replace(COALESCE(project, '(unknown)'), '^.*/', ''), unit, variant)
                AS text) AS unit_key
    FROM usage_label
) label ON label.label_key = event.label_key;

-- The same rows once per price: the list price and every stored scenario, with
-- a NULL cost where a scenario has no price for the event.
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
CROSS JOIN usage_scenario_name scenario
LEFT JOIN usage_scenario priced
  ON priced.harness = a.harness AND priced.session_id = a.session_id AND priced.message_id = a.message_id
 AND priced.scenario = scenario.name AND priced.priced_by <> 'none';

UPDATE usage_event e
SET label_key = usage_event_label(e.harness, e.session_id, e.device, e.home, e.project, e.ts)
WHERE e.label_key IS DISTINCT FROM usage_event_label(e.harness, e.session_id, e.device, e.home, e.project, e.ts);

COMMIT;

ANALYZE usage_event;

-- Verify:
--   SELECT unit IS NOT NULL AS in_a_unit, count(*) FROM usage_attributed GROUP BY 1;
