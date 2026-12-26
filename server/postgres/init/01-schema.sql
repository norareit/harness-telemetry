-- Harness usage telemetry — schema.
--
-- One fact row per LLM API response. PK (harness, session_id, message_id) makes
-- re-syncing and overlapping runs idempotent. Session / day / project views are
-- derived, not stored.

CREATE TABLE IF NOT EXISTS usage_event (
    harness                 text        NOT NULL,
    device                  text        NOT NULL,
    session_id              text        NOT NULL,
    message_id              text        NOT NULL,
    ts                      timestamptz NOT NULL,

    provider                text,
    model                   text,
    agent                   text,
    project                 text,
    git_branch              text,
    is_sidechain            boolean     NOT NULL DEFAULT false,
    run                     text,        -- the main session or subagent, NULL before migration 003 (feature 0012)
    role                    text,        -- the agent the run was started as, where the harness records one
    home                    text,        -- the home the event was read from, NULL where not known (unit 0022)

    input_tokens            bigint      NOT NULL DEFAULT 0,
    output_tokens           bigint      NOT NULL DEFAULT 0,  -- excludes reasoning
    reasoning_tokens        bigint      NOT NULL DEFAULT 0,
    cache_read_tokens       bigint      NOT NULL DEFAULT 0,
    cache_write_5m_tokens   bigint      NOT NULL DEFAULT 0,
    cache_write_1h_tokens   bigint      NOT NULL DEFAULT 0,

    cost_usd                numeric(14,6) NOT NULL DEFAULT 0,   -- potential cost, computed by the agent
    billing                 text        NOT NULL DEFAULT 'free' -- 'api' | 'local' | 'free'
                              CHECK (billing IN ('api', 'local', 'free')),
    priced_by               text        NOT NULL DEFAULT 'none' -- 'table' | 'override' | 'none'
                              CHECK (priced_by IN ('table', 'override', 'none')),

    -- The rate card actually APPLIED (plans/003): post-tier-selection and
    -- post-fallback, USD per 1e6 tokens. Storing these makes cost_usd
    -- reproducible from stored data (see usage_cost_audit) and makes a
    -- models.json price change visible instead of a silent step in the totals.
    -- Nullable on purpose: a row priced with no rate card has UNKNOWN rates,
    -- and 0 would be a lie that satisfies the audit check.
    cache_model             text        CHECK (cache_model IN ('full', 'read-only', 'none')),
    tier_applied            bigint,
    rate_input              numeric(12,6),
    rate_output             numeric(12,6),
    rate_cache_read         numeric(12,6),
    rate_cache_write_5m     numeric(12,6),
    rate_cache_write_1h     numeric(12,6),

    -- When the valuation was made (plans/004). A row is priced ONCE, at ingest,
    -- and never recomputed, so this is normally ~= ts. NULL means the row was
    -- valued before the freeze existed and the date is not recoverable.
    priced_at               timestamptz,

    synced_at               timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (harness, session_id, message_id)
);

CREATE INDEX IF NOT EXISTS usage_event_ts_idx        ON usage_event (ts);
CREATE INDEX IF NOT EXISTS usage_event_device_ts_idx ON usage_event (device, ts);
CREATE INDEX IF NOT EXISTS usage_event_project_idx   ON usage_event (project);
CREATE INDEX IF NOT EXISTS usage_event_model_idx     ON usage_event (provider, model);
CREATE INDEX IF NOT EXISTS usage_event_run_idx       ON usage_event (harness, session_id, run);

-- One row per run (feature 0012): a main session or one subagent of it. The one
-- definition of a run's start, first call and totals, which `harness-usage
-- reads` and the dashboard use. A run starts at its first usage event, by ts
-- and then message_id, and exists only with one.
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

-- Per-session rollup.
CREATE OR REPLACE VIEW usage_session AS
SELECT
    harness,
    device,
    session_id,
    max(project)                          AS project,
    mode() WITHIN GROUP (ORDER BY model)   AS model,
    min(ts)                               AS started_at,
    max(ts)                               AS last_event_at,
    max(ts) - min(ts)                     AS duration,
    count(*)                              AS responses,
    sum(input_tokens)                     AS input_tokens,
    sum(output_tokens)                    AS output_tokens,
    sum(reasoning_tokens)                 AS reasoning_tokens,
    sum(cache_read_tokens)               AS cache_read_tokens,
    sum(cache_write_5m_tokens + cache_write_1h_tokens) AS cache_write_tokens,
    sum(input_tokens + output_tokens + reasoning_tokens
        + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS total_tokens,
    sum(cost_usd)                         AS cost_usd,
    bool_or(billing = 'api')              AS has_api_spend
FROM usage_event
GROUP BY harness, device, session_id;

-- Per-day rollup (UTC day), split by device / harness / model / billing.
CREATE OR REPLACE VIEW usage_daily AS
SELECT
    date_trunc('day', ts)                 AS day,
    device,
    harness,
    provider,
    model,
    billing,
    count(*)                              AS responses,
    count(DISTINCT session_id)            AS sessions,
    sum(input_tokens)                     AS input_tokens,
    sum(output_tokens)                    AS output_tokens,
    sum(reasoning_tokens)                 AS reasoning_tokens,
    sum(cache_read_tokens)               AS cache_read_tokens,
    sum(cache_write_5m_tokens + cache_write_1h_tokens) AS cache_write_tokens,
    sum(input_tokens + output_tokens + reasoning_tokens
        + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS total_tokens,
    sum(cost_usd)                         AS cost_usd
FROM usage_event
GROUP BY date_trunc('day', ts), device, harness, provider, model, billing;

-- Per-project rollup.
CREATE OR REPLACE VIEW usage_project AS
SELECT
    coalesce(project, '(unknown)')        AS project,
    device,
    harness,
    count(*)                              AS responses,
    count(DISTINCT session_id)            AS sessions,
    min(ts)                               AS first_event_at,
    max(ts)                               AS last_event_at,
    sum(input_tokens + output_tokens + reasoning_tokens
        + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS total_tokens,
    sum(cost_usd)                         AS cost_usd
FROM usage_event
GROUP BY coalesce(project, '(unknown)'), device, harness;

-- ---------------------------------------------------------------------------
-- Counterfactual repricing (plans/002)
--
-- One row per (event, scenario): what this exact token stream would have cost
-- at another model's rates. The agent computes these in JS so the pricing rules
-- live in exactly one place; this table is only the materialized result for the
-- configured shortlist. Ad-hoc comparison across the whole price table happens
-- via `harness-usage compare`.
--
-- cache_model records whether the target actually supports prompt caching:
-- 'none' means its cache-read tokens were billed at the full input rate, which
-- dominates the comparison on a cache-heavy workload. Never read a cheap
-- headline rate without it.

CREATE TABLE IF NOT EXISTS usage_scenario (
    harness      text NOT NULL,
    session_id   text NOT NULL,
    message_id   text NOT NULL,
    scenario     text NOT NULL,              -- 'openrouter/qwen/qwen3.7-flash'
    cost_usd     numeric(14,6) NOT NULL DEFAULT 0,
    cache_model  text NOT NULL DEFAULT 'none'
                   CHECK (cache_model IN ('full', 'read-only', 'none')),
    priced_by    text NOT NULL DEFAULT 'none'
                   CHECK (priced_by IN ('table', 'override', 'none')),
    tier_applied bigint,                     -- context-tier size in effect, or NULL
    -- Applied rates, as on usage_event (plans/003).
    rate_input          numeric(12,6),
    rate_output         numeric(12,6),
    rate_cache_read     numeric(12,6),
    rate_cache_write_5m numeric(12,6),
    rate_cache_write_1h numeric(12,6),
    -- A scenario added long after the event carries a priced_at far later than
    -- that event's ts: the marker of a NON-contemporaneous counterfactual.
    priced_at    timestamptz,
    synced_at    timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (harness, session_id, message_id, scenario),
    FOREIGN KEY (harness, session_id, message_id)
        REFERENCES usage_event (harness, session_id, message_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS usage_scenario_scenario_idx ON usage_scenario (scenario);

-- Actual vs counterfactual per day. Joins back to usage_event for ts/device so
-- the scenario table itself stays narrow.
CREATE OR REPLACE VIEW usage_scenario_daily AS
SELECT
    date_trunc('day', e.ts)        AS day,
    e.device,
    e.harness,
    s.scenario,
    s.cache_model,
    count(*)                       AS responses,
    sum(e.cost_usd)                AS actual_cost_usd,
    sum(s.cost_usd)                AS scenario_cost_usd,
    sum(s.cost_usd) - sum(e.cost_usd) AS delta_usd
FROM usage_event e
JOIN usage_scenario s
  ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
WHERE s.priced_by <> 'none'
GROUP BY date_trunc('day', e.ts), e.device, e.harness, s.scenario, s.cache_model;

-- Actual vs counterfactual per project — the decision aid.
CREATE OR REPLACE VIEW usage_scenario_project AS
SELECT
    coalesce(e.project, '(unknown)') AS project,
    e.harness,
    s.scenario,
    s.cache_model,
    count(*)                         AS responses,
    sum(e.cost_usd)                  AS actual_cost_usd,
    sum(s.cost_usd)                  AS scenario_cost_usd,
    sum(s.cost_usd) - sum(e.cost_usd) AS delta_usd
FROM usage_event e
JOIN usage_scenario s
  ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
WHERE s.priced_by <> 'none'
GROUP BY coalesce(e.project, '(unknown)'), e.harness, s.scenario, s.cache_model;

-- What the local GPU is saving: local-billed events repriced onto hosted models.
CREATE OR REPLACE VIEW usage_local_savings AS
SELECT
    s.scenario,
    s.cache_model,
    e.device,
    count(*)                     AS responses,
    sum(e.input_tokens + e.output_tokens + e.reasoning_tokens) AS tokens,
    sum(s.cost_usd)              AS would_have_cost_usd
FROM usage_event e
JOIN usage_scenario s
  ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
WHERE e.billing = 'local' AND s.priced_by <> 'none'
GROUP BY s.scenario, s.cache_model, e.device;

-- ---------------------------------------------------------------------------
-- Cost audit (plans/003)
--
-- Recomputes cost_usd from the stored token counts and the stored applied
-- rates. Any row where the two disagree is a bug in the agent or a corrupted
-- write. This is the only invariant in the system that can be checked WITHOUT
-- trusting the client that produced the number.
--
-- Note the (output_tokens + reasoning_tokens) term: reasoning is normalized out
-- of output_tokens at extraction and billed at the output rate, which is exactly
-- the regression that once billed Anthropic thinking tokens at $0. It is now
-- permanently guarded here, in SQL, not only by a unit probe in the agent.

CREATE OR REPLACE VIEW usage_cost_audit AS
SELECT
    harness,
    device,
    session_id,
    message_id,
    ts,
    model,
    cache_model,
    tier_applied,
    cost_usd,
    round(( input_tokens                          * rate_input
          + (output_tokens + reasoning_tokens)    * rate_output
          + cache_read_tokens                     * rate_cache_read
          + cache_write_5m_tokens                 * rate_cache_write_5m
          + cache_write_1h_tokens                 * rate_cache_write_1h
          ) / 1e6, 6) AS recomputed_usd,
    cost_usd - round(( input_tokens                       * rate_input
                     + (output_tokens + reasoning_tokens) * rate_output
                     + cache_read_tokens                  * rate_cache_read
                     + cache_write_5m_tokens              * rate_cache_write_5m
                     + cache_write_1h_tokens              * rate_cache_write_1h
                     ) / 1e6, 6) AS drift_usd
FROM usage_event
WHERE rate_input IS NOT NULL;

-- What a run reads (feature 0012): one row per call of a read tool that returned a file.
CREATE TABLE IF NOT EXISTS usage_read (
    harness     text        NOT NULL,
    device      text        NOT NULL,
    session_id  text        NOT NULL,
    call_id     text        NOT NULL,
    run         text,
    role        text,
    ts          timestamptz NOT NULL,
    project     text,
    path        text        NOT NULL,   -- relative to the run's project directory when the file lies inside it
    whole       boolean     NOT NULL,   -- no range was asked for and the result is not truncated
    chars       bigint      NOT NULL,   -- code points the tool returned into the context
    tokens      bigint      NOT NULL,   -- chars / 4, rounded up

    synced_at   timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (harness, session_id, call_id)
);

CREATE INDEX IF NOT EXISTS usage_read_run_idx ON usage_read (harness, session_id, run);
CREATE INDEX IF NOT EXISTS usage_read_ts_idx  ON usage_read (ts);

-- ---------------------------------------------------------------------------
-- Units (unit 0022)
--
-- A label is one line of AgentRite's session trace: from which session, in which
-- home, work on which unit was logged in which role. Which label an event belongs
-- to is kept in usage_event.label_key by the triggers below, when an event or a
-- label is stored, so that a label that arrives late attributes usage already
-- shipped (unit 0027). It follows from the two, and migration 007 works it out
-- again.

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

-- The label the event belongs to (unit 0027). The triggers below keep it, and the agent does not write it. Added here
-- and not in the table above, so that `usage_run`, whose `SELECT *` takes the columns there when it is made, does not
-- depend on it, as in a database that migration 007 brought to this form.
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

-- ---------------------------------------------------------------------------
-- Sums of the scenarios (unit 0029)
--
-- What the counterfactual panels of the dashboard show, summed per hour, so that they do not read every event and
-- scenario row. The triggers below add and subtract what a statement changed, within that statement. The sums follow
-- from usage_event and usage_scenario alone, and migration 008 works them out again.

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
