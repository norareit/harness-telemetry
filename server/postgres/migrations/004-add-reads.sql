-- Migration 004 — what a run reads (feature 0012)
--
-- Context: the agent now records every call of the read tool of Claude Code and
-- OpenCode that returned a file's content: the path, whether the whole file
-- came back and the characters returned, never the content. The tokens are
-- estimated as characters / 4, rounded up. One row per call, keyed by the
-- harness's own id of the call.
--
-- Apply BEFORE any device runs the new agent: its sync ships these rows. Apply
-- migration 003 first: the dashboard and `harness-usage reads` join the runs of
-- usage_run with these rows.
--
-- Safe to re-run. Non-destructive: it creates a table and indexes only.
--
-- Apply on the server:
--   docker compose exec -T postgres psql -U harness -d harness \
--     < server/postgres/migrations/004-add-reads.sql

BEGIN;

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

COMMIT;

-- Verify:
--   SELECT harness, count(*), sum(tokens) FROM usage_read GROUP BY 1;
