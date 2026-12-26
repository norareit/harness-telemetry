-- Migration 008: the sums of the scenarios are stored (unit 0029)
--
-- Context: panels 40 to 42 of the dashboard `harness-usage` joined every event to its scenario rows, and their time
-- grew with all stored usage. The sums per hour are now kept in usage_scenario_hour, by triggers, and this sums what
-- was stored before. It needs migration 007.
--
-- Apply on the server alone, BEFORE the dashboard `harness-usage` of this version is copied there: it reads what this
-- adds. No device is updated, and none ships anything again.
--
-- Safe to re-run, which is also the repair of sums that are in doubt. Non-destructive: it adds a table, an index,
-- functions and triggers. A run that fails, as on a deadlock with a sync, leaves nothing changed and is run again.
--
-- Apply on the server, after a new dump of the database and the pull of that dump to a client:
--   on the server:  systemctl --user start harness-db-backup
--   on a client:    harness-usage pull-backup
--   on the server:  docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U harness -d harness \
--                     < postgres/migrations/008-store-scenario-sums.sql
-- Go on only when that succeeds: without ON_ERROR_STOP, psql can report success for a run that was rolled back.

BEGIN;

-- No sync writes while the sums are filled: one that did would not see the triggers. A first run lets the dashboards
-- read. A later one empties the sums, and the panels that read them wait until it commits.
LOCK TABLE usage_scenario, usage_event IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS usage_scenario_hour (
    hour              timestamptz NOT NULL,
    device            text        NOT NULL,
    harness           text        NOT NULL,
    model             text,
    project           text,
    billing           text        NOT NULL,
    scenario          text        NOT NULL,
    cache_model       text        NOT NULL,
    responses         bigint      NOT NULL,
    tokens            numeric     NOT NULL,     -- input, output and reasoning, as panel 41 shows them
    actual_cost_usd   numeric     NOT NULL,
    scenario_cost_usd numeric     NOT NULL
);

-- Not unique and not over the whole key: a long project, model and device do not fit one entry together, and hour and
-- scenario always do. The lock lets one writer at a time add to the sums, which keeps one row for each key.
CREATE INDEX IF NOT EXISTS usage_scenario_hour_idx ON usage_scenario_hour (hour, scenario);

-- What one event and one scenario row count in the sums, times `sign`, and no row where the scenario has no price. The
-- one place that says what is counted. The hour is that of UTC, not of the session's time zone.
CREATE OR REPLACE FUNCTION usage_scenario_hour_part(sign integer, event usage_event, scenario usage_scenario)
RETURNS SETOF usage_scenario_hour
LANGUAGE sql STABLE
AS $$
    SELECT date_trunc('hour', event.ts, 'UTC'), event.device, event.harness, event.model, event.project,
           event.billing, scenario.scenario, scenario.cache_model, sign::bigint,
           sign * (event.input_tokens + event.output_tokens + event.reasoning_tokens)::numeric,
           sign * event.cost_usd, sign * scenario.cost_usd
    WHERE scenario.priced_by <> 'none'
$$;

-- Adds the parts to the sums. A sum that no scenario row is left in is deleted.
CREATE OR REPLACE FUNCTION usage_scenario_hour_add(parts usage_scenario_hour[]) RETURNS void
LANGUAGE sql
AS $$
    MERGE INTO usage_scenario_hour AS total
    USING (
        SELECT hour, device, harness, model, project, billing, scenario, cache_model, sum(responses) AS responses,
               sum(tokens) AS tokens, sum(actual_cost_usd) AS actual_cost_usd,
               sum(scenario_cost_usd) AS scenario_cost_usd
        FROM unnest(parts)
        GROUP BY hour, device, harness, model, project, billing, scenario, cache_model
        HAVING sum(responses) <> 0 OR sum(tokens) <> 0 OR sum(actual_cost_usd) <> 0 OR sum(scenario_cost_usd) <> 0
    ) AS part
    ON total.hour = part.hour AND total.scenario = part.scenario AND total.device = part.device
       AND total.harness = part.harness AND total.project IS NOT DISTINCT FROM part.project
       AND total.model IS NOT DISTINCT FROM part.model AND total.billing = part.billing
       AND total.cache_model = part.cache_model
    WHEN MATCHED AND total.responses + part.responses = 0 THEN DELETE
    WHEN MATCHED THEN UPDATE SET
        responses = total.responses + part.responses,
        tokens = total.tokens + part.tokens,
        actual_cost_usd = total.actual_cost_usd + part.actual_cost_usd,
        scenario_cost_usd = total.scenario_cost_usd + part.scenario_cost_usd
    WHEN NOT MATCHED THEN INSERT VALUES (
        part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario, part.cache_model,
        part.responses, part.tokens, part.actual_cost_usd, part.scenario_cost_usd)
$$;

-- The parts are grouped before they are made an array, so that a large statement does not hold one for every row.
CREATE OR REPLACE FUNCTION usage_scenario_hour_of_scenarios() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    parts usage_scenario_hour[] := '{}';
BEGIN
    IF TG_OP <> 'DELETE' THEN
        parts := parts || ARRAY(
            SELECT ROW(part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario,
                       part.cache_model, sum(part.responses), sum(part.tokens), sum(part.actual_cost_usd),
                       sum(part.scenario_cost_usd))::usage_scenario_hour
            FROM added
            JOIN usage_event event ON event.harness = added.harness AND event.session_id = added.session_id
             AND event.message_id = added.message_id
            CROSS JOIN LATERAL usage_scenario_hour_part(1, event, added::usage_scenario) part
            GROUP BY part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario,
                     part.cache_model);
    END IF;
    IF TG_OP <> 'INSERT' THEN
        parts := parts || ARRAY(
            SELECT ROW(part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario,
                       part.cache_model, sum(part.responses), sum(part.tokens), sum(part.actual_cost_usd),
                       sum(part.scenario_cost_usd))::usage_scenario_hour
            FROM removed
            JOIN usage_event event ON event.harness = removed.harness AND event.session_id = removed.session_id
             AND event.message_id = removed.message_id
            CROSS JOIN LATERAL usage_scenario_hour_part(-1, event, removed::usage_scenario) part
            GROUP BY part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario,
                     part.cache_model);
    END IF;
    PERFORM usage_scenario_hour_add(parts);
    RETURN NULL;
END
$$;

-- Moves what the scenario rows of a changed event count from what the event was to the event that is at its key when
-- the statement has ended. That is the changed event, or another one where the statement gave it a new key and stored
-- an event at the old one, which the scenario rows then belong to. A trigger with transition tables takes no list of
-- columns, so they are compared here.
CREATE OR REPLACE FUNCTION usage_scenario_hour_of_events() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM usage_scenario_hour_add(ARRAY(
        SELECT ROW(part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario,
                   part.cache_model, sum(part.responses), sum(part.tokens), sum(part.actual_cost_usd),
                   sum(part.scenario_cost_usd))::usage_scenario_hour
        FROM removed
        JOIN usage_event event ON event.harness = removed.harness AND event.session_id = removed.session_id
         AND event.message_id = removed.message_id
        JOIN usage_scenario priced ON priced.harness = event.harness AND priced.session_id = event.session_id
         AND priced.message_id = event.message_id
        CROSS JOIN LATERAL (
            SELECT * FROM usage_scenario_hour_part(-1, removed::usage_event, priced)
            UNION ALL
            SELECT * FROM usage_scenario_hour_part(1, event, priced)
        ) part
        WHERE ROW(event.ts, event.device, event.model, event.project, event.billing, event.cost_usd,
                  event.input_tokens, event.output_tokens, event.reasoning_tokens)
              IS DISTINCT FROM
              ROW(removed.ts, removed.device, removed.model, removed.project, removed.billing, removed.cost_usd,
                  removed.input_tokens, removed.output_tokens, removed.reasoning_tokens)
        GROUP BY part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario,
                 part.cache_model));
    RETURN NULL;
END
$$;

-- The scenario rows of a deleted event are deleted first. The cascade of the foreign key deletes them only when the
-- event is gone, and what they counted in can then no longer be read.
CREATE OR REPLACE FUNCTION usage_event_delete_scenarios() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM usage_scenario
    WHERE harness = OLD.harness AND session_id = OLD.session_id AND message_id = OLD.message_id;
    RETURN OLD;
END
$$;

CREATE OR REPLACE FUNCTION usage_scenario_hour_truncate() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    TRUNCATE usage_scenario_hour;
    RETURN NULL;
END
$$;

-- Refuses the writes whose triggers could not keep the sums right. Above read committed, they would not see what was
-- committed while the statement waited for the lock. In one statement that changes or deletes events and also writes
-- scenario rows, the triggers of each table would see the other one as it is at the end. A trigger's own writes, as
-- the deletion of an event's scenario rows, are not held to this.
CREATE OR REPLACE FUNCTION usage_scenario_hour_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN NULL;
    END IF;
    IF TG_WHEN = 'AFTER' THEN
        PERFORM set_config('usage.writing', '', true);
        RETURN NULL;
    END IF;
    IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
        RAISE EXCEPTION 'the sums of the scenarios cannot be kept right above read committed: '
            'write % at the default isolation', TG_TABLE_NAME;
    END IF;
    IF COALESCE(current_setting('usage.writing', true), '') NOT IN ('', TG_TABLE_NAME) THEN
        RAISE EXCEPTION 'one statement cannot change or delete events and also write scenario rows: '
            'make two statements in one transaction';
    END IF;
    PERFORM set_config('usage.writing', TG_TABLE_NAME, true);
    RETURN NULL;
END
$$;

-- Every write of either table waits for the lock of the attribution before it touches a row, as inserts and updates of
-- an event do already. Without it, an event that changes while its scenario row is stored leaves the row counted under
-- the old event, and a lock taken row by row can end in a deadlock.
CREATE OR REPLACE TRIGGER usage_scenario_lock
    BEFORE INSERT OR UPDATE OR DELETE ON usage_scenario
    FOR EACH STATEMENT EXECUTE FUNCTION usage_attribution_lock();

CREATE OR REPLACE TRIGGER usage_event_delete_lock
    BEFORE DELETE ON usage_event
    FOR EACH STATEMENT EXECUTE FUNCTION usage_attribution_lock();

CREATE OR REPLACE TRIGGER usage_event_delete_scenarios
    BEFORE DELETE ON usage_event
    FOR EACH ROW EXECUTE FUNCTION usage_event_delete_scenarios();

CREATE OR REPLACE TRIGGER usage_scenario_hour_insert
    AFTER INSERT ON usage_scenario
    REFERENCING NEW TABLE AS added
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_of_scenarios();

CREATE OR REPLACE TRIGGER usage_scenario_hour_update
    AFTER UPDATE ON usage_scenario
    REFERENCING OLD TABLE AS removed NEW TABLE AS added
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_of_scenarios();

CREATE OR REPLACE TRIGGER usage_scenario_hour_delete
    AFTER DELETE ON usage_scenario
    REFERENCING OLD TABLE AS removed
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_of_scenarios();

CREATE OR REPLACE TRIGGER usage_scenario_hour_event
    AFTER UPDATE ON usage_event
    REFERENCING OLD TABLE AS removed
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_of_events();

CREATE OR REPLACE TRIGGER usage_scenario_hour_truncate
    AFTER TRUNCATE ON usage_scenario
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_truncate();

CREATE OR REPLACE TRIGGER usage_event_guard_before
    BEFORE UPDATE OR DELETE ON usage_event
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_guard();

CREATE OR REPLACE TRIGGER usage_event_guard_after
    AFTER UPDATE OR DELETE ON usage_event
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_guard();

CREATE OR REPLACE TRIGGER usage_scenario_guard_before
    BEFORE INSERT OR UPDATE OR DELETE ON usage_scenario
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_guard();

CREATE OR REPLACE TRIGGER usage_scenario_guard_after
    AFTER INSERT OR UPDATE OR DELETE ON usage_scenario
    FOR EACH STATEMENT EXECUTE FUNCTION usage_scenario_hour_guard();

TRUNCATE usage_scenario_hour;

INSERT INTO usage_scenario_hour
SELECT part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario, part.cache_model,
       sum(part.responses), sum(part.tokens), sum(part.actual_cost_usd), sum(part.scenario_cost_usd)
FROM usage_event event
JOIN usage_scenario priced ON priced.harness = event.harness AND priced.session_id = event.session_id
 AND priced.message_id = event.message_id
CROSS JOIN LATERAL usage_scenario_hour_part(1, event, priced) part
GROUP BY part.hour, part.device, part.harness, part.model, part.project, part.billing, part.scenario, part.cache_model;

COMMIT;

ANALYZE usage_scenario_hour;

-- Verify:
--   SELECT count(*), sum(responses) FROM usage_scenario_hour;
