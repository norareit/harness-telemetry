// The document of `harness-usage units` (unit 0022), built from the rows of Postgres. Pure: the query is a method of
// PostgresSink, the command is in cli.js.

import { timeText } from "./contract-time.js";

const LIST_PRICE = "list price";

// Costs are added as whole millionths of a dollar, the scale of numeric(14,6), so that a sum equals that of Postgres.
const micros = (cost) => Math.round(Number(cost) * 1e6);
const dollars = (amount) => (amount === null ? null : amount / 1e6);
// A cost that no part has is null and not 0.
const addCost = (sum, cost) => (cost === null ? sum : (sum ?? 0) + cost);

const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const compareNullFirst = (left, right) => compareText(left ?? "", right ?? "");

const emptyFigures = () => ({ tokens: 0, cost: null, scenarios: new Map() });

// One row added to the figures of a unit or an entry. The rows of the list price give its tokens and cost, those of a
// scenario the cost under it.
function addRow(figures, row) {
  const cost = row.cost_usd === null ? null : micros(row.cost_usd);
  if (row.price === LIST_PRICE) {
    figures.tokens += Number(row.tokens);
    figures.cost = addCost(figures.cost, cost);
    return;
  }
  const scenario = figures.scenarios.get(row.price) ?? { cost: null, unpriced: 0 };
  figures.scenarios.set(row.price, {
    cost: addCost(scenario.cost, cost),
    unpriced: scenario.unpriced + Number(row.events_without_price),
  });
}

function figuresText({ tokens, cost, scenarios }) {
  return {
    tokens,
    cost_usd: dollars(cost),
    scenarios: Object.fromEntries(
      [...scenarios]
        .sort(([left], [right]) => compareText(left, right))
        .map(([name, scenario]) =>
          [name, { cost_usd: dollars(scenario.cost), events_without_price: scenario.unpriced }]),
    ),
  };
}

// The item of `map` under the values of `key`, made by `make` where there is none yet.
function itemOf(map, key, make) {
  const text = JSON.stringify(key);
  if (!map.has(text)) map.set(text, make());
  return map.get(text);
}

function unitsOf(rows) {
  const units = new Map();
  for (const row of rows) {
    const { project, unit, variant, role, harness, session_id: session, model } = row;
    const held = itemOf(units, [project, unit, variant], () =>
      ({ project, unit, variant, figures: emptyFigures(), entries: new Map() }));
    const entry = itemOf(held.entries, [role, harness, session, model], () =>
      ({ role, harness, session, model, started: new Date(row.started), figures: emptyFigures() }));
    addRow(held.figures, row);
    addRow(entry.figures, row);
  }
  return [...units.values()];
}

const byUnit = (left, right) =>
  compareText(left.project, right.project) || compareText(left.unit, right.unit) ||
  compareNullFirst(left.variant, right.variant);

const byStart = (left, right) =>
  left.started - right.started || compareText(left.harness, right.harness) ||
  compareText(left.session, right.session) || compareText(left.role, right.role) ||
  compareNullFirst(left.model, right.model);

/**
 * The document of the contract. `rows` are those of `unitsSince`: the sums of each unit's usage per role, harness,
 * session, model and price.
 */
export function buildUnitsDocument({ since, rows }) {
  return {
    version: 1,
    since: timeText(since),
    units: unitsOf(rows).sort(byUnit).map(({ project, unit, variant, figures, entries }) => ({
      project,
      unit,
      variant,
      ...figuresText(figures),
      usage: [...entries.values()].sort(byStart).map(({ role, harness, session, model, started, figures: own }) => ({
        role,
        harness,
        session,
        model,
        started: timeText(started),
        ...figuresText(own),
      })),
    })),
  };
}
