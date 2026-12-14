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
-- to is stored nowhere and computed by the views below, so that a label that
-- arrives late attributes usage already shipped.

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

-- Each event with the label it belongs to, or NULL: the first label of its
-- session, device, home and project at or after its time, else the last one.
-- `project` is the last segment of the stored project, as on the dashboards.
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
CROSS JOIN (SELECT DISTINCT scenario AS name FROM usage_scenario) scenario
LEFT JOIN usage_scenario priced
  ON priced.harness = a.harness AND priced.session_id = a.session_id AND priced.message_id = a.message_id
 AND priced.scenario = scenario.name AND priced.priced_by <> 'none';
