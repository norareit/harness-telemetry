// Postgres sink — idempotent upsert of canonical events into usage_event.
//
// PK is (harness, session_id, message_id). ON CONFLICT DO UPDATE so that a
// re-synced row (e.g. reprice, or an OpenCode message edited after first read)
// converges instead of duplicating. Re-running sync twice must leave both the
// row count and SUM(cost_usd) unchanged.
//
// `pg` is pure JS — no native build on any platform.

import pg from "pg";
import { dsnWithPassword, readPasswordFile } from "./postgres-password.js";
import { FIELD_ORDER, LABEL_FIELD_ORDER, READ_FIELD_ORDER, labelKey } from "./record.js";

const { Pool } = pg;

// Columns we write, in a fixed order. (device stays; it is part of the row but
// not the PK.)
const COLUMNS = FIELD_ORDER.slice();

export const UPDATE_SET = COLUMNS.filter(
  (c) => !["harness", "session_id", "message_id"].includes(c),
)
  .map((c) => `${c} = EXCLUDED.${c}`)
  .concat("synced_at = now()")
  .join(", ");

const READ_COLUMNS = READ_FIELD_ORDER.slice();

export const UPDATE_READ_SET = READ_COLUMNS.filter((column) => !["harness", "session_id", "call_id"].includes(column))
  .map((column) => `${column} = EXCLUDED.${column}`)
  .concat("synced_at = now()")
  .join(", ");

const LABEL_COLUMNS = ["label_key", ...LABEL_FIELD_ORDER];

// What Postgres needs to keep usage_event.label_key (unit 0027), by kind and name.
const ATTRIBUTION = [
  "function usage_event_label",
  "trigger usage_event_lock", "trigger usage_event_attribute",
  "trigger usage_label_lock", "trigger usage_label_attribute",
  "index usage_event_label_idx",
];

export class PostgresSink {
  constructor(config) {
    const pgCfg = config.postgres || {};
    if (!pgCfg.dsn) {
      throw new Error(
        "postgres.dsn is not set in config. See config.example.json / README.",
      );
    }
    const connectionString = pgCfg.passwordFile
      ? dsnWithPassword(pgCfg.dsn, readPasswordFile(pgCfg.passwordFile))
      : pgCfg.dsn;
    this.pool = new Pool({
      connectionString,
      connectionTimeoutMillis: pgCfg.connectionTimeoutMillis ?? 10000,
      statement_timeout: pgCfg.statementTimeoutMillis ?? 30000,
      max: 4,
    });
  }

  async close() {
    await this.pool.end();
  }

  async ping() {
    const { rows } = await this.pool.query("SELECT 1 AS ok");
    return rows[0].ok === 1;
  }

  /**
   * Which expected tables are absent. Checks every table we write to, not just
   * usage_event — the init script only runs on a fresh volume, so a database
   * created before a schema addition looks healthy right up until a sync fails
   * partway through with a missing relation.
   */
  async missingTables() {
    const expected = [
      "usage_event", "usage_scenario", "usage_read", "usage_run",
      "usage_label", "usage_attributed", "usage_attributed_price", "usage_scenario_name",
    ];
    const { rows } = await this.pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1)`,
      [expected],
    );
    const present = new Set(rows.map((r) => r.table_name));
    return expected.filter((t) => !present.has(t));
  }

  /**
   * Missing tables, missing columns and what is missing of the stored attribution. Columns matter for the same reason
   * tables do: postgres/init only runs on an empty volume, so a database
   * created before a schema addition looks healthy right up until a write
   * fails on an unknown column — halfway through, after the events committed.
   */
  async schemaGaps() {
    const missingTables = await this.missingTables();
    const expected = {
      // label_key is not the sink's to write, but its query reads it.
      usage_event: [...COLUMNS, "label_key"],
      usage_scenario: SCENARIO_COLUMNS,
      usage_read: READ_COLUMNS,
      usage_label: LABEL_COLUMNS,
    };
    const missingColumns = [];
    for (const [table, cols] of Object.entries(expected)) {
      if (missingTables.includes(table)) continue;
      const { rows } = await this.pool.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [table],
      );
      const present = new Set(rows.map((r) => r.column_name));
      for (const c of cols) if (!present.has(c)) missingColumns.push({ table, column: c });
    }
    return { missingTables, missingColumns, missingAttribution: await this.missingAttribution() };
  }

  /** What of the function, the enabled triggers and the index of the stored attribution is absent. */
  async missingAttribution() {
    const { rows } = await this.pool.query(
      `SELECT 'function ' || proname AS name FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       UNION ALL
       SELECT 'trigger ' || t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
         WHERE c.relnamespace = 'public'::regnamespace AND t.tgenabled IN ('O', 'A')
       UNION ALL
       SELECT 'index ' || indexname FROM pg_indexes WHERE schemaname = 'public'`,
    );
    const present = new Set(rows.map((row) => row.name));
    return ATTRIBUTION.filter((name) => !present.has(name));
  }

  /**
   * Upsert a batch of canonical events, or with `keepStored` add those that are not stored. Returns the number of rows
   * sent.
   * Throws on any failure so the caller leaves them unsynced for the next run.
   */
  async upsert(events, { batchSize = 500, keepStored = false } = {}) {
    if (!events.length) return 0;
    const client = await this.pool.connect();
    try {
      for (let i = 0; i < events.length; i += batchSize) {
        const chunk = events.slice(i, i + batchSize);
        const values = [];
        const params = [];
        chunk.forEach((ev, r) => {
          const base = r * COLUMNS.length;
          values.push(`(${COLUMNS.map((_, c) => `$${base + c + 1}`).join(", ")})`);
          for (const col of COLUMNS) params.push(normalize(col, ev[col]));
        });
        const sql = `
          INSERT INTO usage_event (${COLUMNS.join(", ")})
          VALUES ${values.join(", ")}
          ON CONFLICT (harness, session_id, message_id)
          DO ${keepStored ? "NOTHING" : `UPDATE SET ${UPDATE_SET}`}
        `;
        await client.query(sql, params);
      }
    } finally {
      client.release();
    }
    return events.length;
  }

  /**
   * The rows `harness-usage reads` prints (feature 0012): the runs that started
   * at or after `since`, from every device, and the reads of those runs.
   */
  async runsAndReadsSince(since) {
    const runs = await this.pool.query(
      `SELECT harness, session_id, run, project, role, started, first_call_input_tokens
       FROM usage_run WHERE started >= $1`,
      [since],
    );
    const reads = await this.pool.query(
      `SELECT r.harness, r.session_id, r.run, r.call_id, r.ts, r.path, r.whole, r.tokens
       FROM usage_read r
       JOIN usage_run u ON u.harness = r.harness AND u.session_id = r.session_id AND u.run = r.run
       WHERE u.started >= $1`,
      [since],
    );
    return { runs: runs.rows, reads: reads.rows };
  }

  /**
   * Upsert reads (feature 0012), by the key (harness, session_id, call_id), so
   * that a replay converges as for events. With `keepStored` a stored read stays as it is.
   */
  async upsertReads(reads, { batchSize = 500, keepStored = false } = {}) {
    if (!reads.length) return 0;
    const client = await this.pool.connect();
    try {
      for (let start = 0; start < reads.length; start += batchSize) {
        const chunk = reads.slice(start, start + batchSize);
        const values = [];
        const params = [];
        chunk.forEach((read, row) => {
          const base = row * READ_COLUMNS.length;
          values.push(`(${READ_COLUMNS.map((_, column) => `$${base + column + 1}`).join(", ")})`);
          for (const col of READ_COLUMNS) params.push(read[col] ?? null);
        });
        await client.query(
          `INSERT INTO usage_read (${READ_COLUMNS.join(", ")})
           VALUES ${values.join(", ")}
           ON CONFLICT (harness, session_id, call_id)
           DO ${keepStored ? "NOTHING" : `UPDATE SET ${UPDATE_READ_SET}`}`,
          params,
        );
      }
    } finally {
      client.release();
    }
    return reads.length;
  }

  /**
   * The rows `harness-usage units` prints (unit 0022): for every unit with usage at or after `since`, the sums of all
   * its usage per role, harness, session, model and price. One query, so that the figures are of one moment.
   */
  async unitsSince(since) {
    // Three steps, so that the prices of the scenarios are read for the chosen units alone, and summed under the number
    // of their entry and not under its eight texts.
    const { rows } = await this.pool.query(
      `WITH usage AS MATERIALIZED (
         SELECT unit_key, project, unit, variant, unit_role, harness, session_id, message_id, model, ts, tokens,
           cost_usd
         FROM usage_attributed
         WHERE unit_key IN (SELECT unit_key FROM usage_attributed WHERE unit_key IS NOT NULL AND ts >= $1)
       ), entry AS MATERIALIZED (
         SELECT row_number() OVER () AS id, unit_key, project, unit, variant, unit_role, harness, session_id, model,
           sum(tokens) AS tokens, sum(cost_usd) AS cost_usd, count(*) AS events, count(cost_usd) AS priced,
           min(ts) AS started
         FROM usage
         GROUP BY unit_key, project, unit, variant, unit_role, harness, session_id, model
       ), priced AS (
         SELECT entry.id, scenario.scenario, sum(scenario.cost_usd) AS cost_usd, count(*) AS events
         FROM usage
         JOIN entry ON entry.unit_key = usage.unit_key AND entry.unit_role = usage.unit_role
           AND entry.harness = usage.harness AND entry.session_id = usage.session_id
           AND entry.model IS NOT DISTINCT FROM usage.model
         JOIN usage_scenario scenario ON scenario.harness = usage.harness
           AND scenario.session_id = usage.session_id AND scenario.message_id = usage.message_id
         WHERE scenario.priced_by <> 'none'
         GROUP BY entry.id, scenario.scenario
       )
       SELECT project, unit, variant, unit_role AS role, harness, session_id, model, 'list price' AS price,
         tokens, cost_usd, entry.events - entry.priced AS events_without_price, started
       FROM entry
       UNION ALL
       SELECT project, unit, variant, unit_role, harness, session_id, model, name.name,
         tokens, priced.cost_usd, entry.events - COALESCE(priced.events, 0), started
       FROM entry
       CROSS JOIN usage_scenario_name name
       LEFT JOIN priced ON priced.id = entry.id AND priced.scenario = name.name`,
      [since],
    );
    return rows;
  }

  /**
   * Insert labels (unit 0022), by their key. A stored label never changes, but by scripts/move-variants.mjs, which
   * stores it under a new key and removes the old one (unit 0032). It gives in `previousKeys` the old key of each
   * label, whose `synced_at` the new one takes, where that row is there.
   */
  async upsertLabels(labels, { batchSize = 500, previousKeys } = {}) {
    if (!labels.length) return 0;
    const columns = previousKeys ? [...LABEL_COLUMNS, "synced_at"] : LABEL_COLUMNS;
    const client = await this.pool.connect();
    try {
      for (let start = 0; start < labels.length; start += batchSize) {
        const chunk = labels.slice(start, start + batchSize);
        const params = [];
        const placeholder = (value) => `$${params.push(value)}`;
        const values = chunk.map((label, row) => {
          const keyed = { ...label, label_key: labelKey(label) };
          const cells = LABEL_COLUMNS.map((column) => placeholder(keyed[column] ?? null));
          if (previousKeys) {
            const previous = placeholder(previousKeys[start + row]);
            cells.push(`COALESCE((SELECT synced_at FROM usage_label WHERE label_key = ${previous}), now())`);
          }
          return `(${cells.join(", ")})`;
        });
        await client.query(
          `INSERT INTO usage_label (${columns.join(", ")})
           VALUES ${values.join(", ")}
           ON CONFLICT (label_key) DO NOTHING`,
          params,
        );
      }
    } finally {
      client.release();
    }
    return labels.length;
  }

  /**
   * Set the home of stored events (unit 0022), only where a row of the same device has none, since a home is a path
   * of one device, and without touching its other columns.
   * These rows must be sent after the events still queued, one of which a home may belong to.
   */
  async upsertHomes(rows, { batchSize = 500 } = {}) {
    for (const [home, ofHome] of Map.groupBy(rows, (row) => row.home)) {
      for (let start = 0; start < ofHome.length; start += batchSize) {
        const chunk = ofHome.slice(start, start + batchSize);
        const keys = chunk.map((_, row) => `($${row * 4 + 2}, $${row * 4 + 3}, $${row * 4 + 4}, $${row * 4 + 5})`);
        await this.pool.query(
          `UPDATE usage_event SET home = $1
           WHERE home IS NULL AND (harness, session_id, message_id, device) IN (VALUES ${keys.join(", ")})`,
          [home, ...chunk.flatMap((row) => [row.harness, row.session_id, row.message_id, row.device])],
        );
      }
    }
    return rows.length;
  }

  /**
   * Upsert counterfactual scenario rows. Same idempotency contract as
   * `upsert`: PK is (harness, session_id, message_id, scenario), so replays
   * converge instead of duplicating.
   *
   * These rows FK back to usage_event, so they must be sent only after the
   * events they reference are committed.
   */
  async upsertScenarios(rows, { batchSize = 500 } = {}) {
    if (!rows.length) return 0;
    const client = await this.pool.connect();
    try {
      for (let i = 0; i < rows.length; i += batchSize) {
        const chunk = rows.slice(i, i + batchSize);
        const values = [];
        const params = [];
        chunk.forEach((row, r) => {
          const base = r * SCENARIO_COLUMNS.length;
          values.push(
            `(${SCENARIO_COLUMNS.map((_, c) => `$${base + c + 1}`).join(", ")})`,
          );
          for (const col of SCENARIO_COLUMNS) params.push(row[col] ?? null);
        });
        const sql = `
          INSERT INTO usage_scenario (${SCENARIO_COLUMNS.join(", ")})
          VALUES ${values.join(", ")}
          ON CONFLICT (harness, session_id, message_id, scenario)
          DO UPDATE SET ${SCENARIO_UPDATE_SET}
        `;
        await client.query(sql, params);
      }
    } finally {
      client.release();
    }
    return rows.length;
  }
}

export const SCENARIO_COLUMNS = [
  "harness",
  "session_id",
  "message_id",
  "scenario",
  "cost_usd",
  "cache_model",
  "priced_by",
  "tier_applied",
  "rate_input",
  "rate_output",
  "rate_cache_read",
  "rate_cache_write_5m",
  "rate_cache_write_1h",
  // scenarioRows() has always produced this, but it was missing here, so every
  // shipped scenario row landed with priced_at NULL — and schemaGaps() derives
  // its expectations from this same list, so nothing could detect the gap. It
  // is the plans/004 marker for a counterfactual priced at rates from long
  // after its event's ts, which is the only honest reading of those rows.
  "priced_at",
];

const SCENARIO_UPDATE_SET = SCENARIO_COLUMNS.filter(
  (c) => !["harness", "session_id", "message_id", "scenario"].includes(c),
)
  .map((c) => `${c} = EXCLUDED.${c}`)
  .concat("synced_at = now()")
  .join(", ");

function normalize(col, v) {
  if (v === undefined) return null;
  if (col === "ts") return v; // ISO string; Postgres casts to timestamptz
  return v;
}
