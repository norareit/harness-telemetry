// ingest.test.js: the event a re-read stores (unit 0006): the stored project, and the valuation of plan 004.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Pricing } from "../src/pricing.js";
import { makeEvent } from "../src/record.js";
import { ingestEvent } from "../src/ingest.js";
import { table, event } from "./helpers.js";

const PRICING = new Pricing(
  table({ "anthropic/claude-sonnet-5": { input: 2, output: 10, cache_read: 0.2, cache_write: 2.5 } }),
  {},
);

const read = (over = {}) => event({ input_tokens: 1_000_000, project: "/derived", ...over });
const stored = (over = {}) =>
  makeEvent(
    event({
      input_tokens: 1_000_000,
      project: "/stored",
      device: "testdev",
      cost_usd: 99,
      priced_by: "table",
      billing: "free",
      priced_at: "2026-01-01T00:00:00Z",
      ...over,
    }),
  );

test("ingestEvent: with no stored event the read's project is kept and the event is priced afresh", () => {
  const { event: out, frozen } = ingestEvent({
    raw: read(),
    stored: null,
    pricing: PRICING,
    billing: "free",
    device: "dev",
  });
  assert.equal(out.project, "/derived");
  assert.equal(frozen, false);
  assert.equal(out.cost_usd, 2);
  assert.equal(out.device, "dev");
});

test("ingestEvent: with a stored event the stored project wins, also a null one", () => {
  for (const project of ["/stored", null]) {
    const { event: out } = ingestEvent({
      raw: read(),
      stored: stored({ project }),
      pricing: PRICING,
      billing: "free",
      device: "dev",
    });
    assert.equal(out.project, project);
  }
});

test("ingestEvent: with a stored event every other field comes from the read", () => {
  const { event: out } = ingestEvent({
    raw: read({ git_branch: "feature", agent: "build", is_sidechain: true }),
    stored: stored({ git_branch: "main", agent: null, is_sidechain: false }),
    pricing: PRICING,
    billing: "free",
    device: "dev",
  });
  assert.equal(out.git_branch, "feature");
  assert.equal(out.agent, "build");
  assert.equal(out.is_sidechain, true);
  assert.equal(out.device, "dev");
});

test("ingestEvent: unchanged tokens keep the stored valuation, changed tokens price afresh", () => {
  const same = ingestEvent({ raw: read(), stored: stored(), pricing: PRICING, billing: "free", device: "dev" });
  assert.equal(same.frozen, true);
  assert.equal(same.event.cost_usd, 99);
  assert.equal(same.event.priced_at, "2026-01-01T00:00:00.000Z");

  const changed = ingestEvent({
    raw: read({ input_tokens: 2_000_000 }),
    stored: stored(),
    pricing: PRICING,
    billing: "free",
    device: "dev",
  });
  assert.equal(changed.frozen, false);
  assert.equal(changed.event.cost_usd, 4);
  assert.equal(changed.event.project, "/stored");
  assert.notEqual(changed.event.priced_at, "2026-01-01T00:00:00.000Z");
});
