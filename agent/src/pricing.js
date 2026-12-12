// Pricing — turns a normalized token count into a USD figure, either at the
// model's own rates (`price`) or at some other model's rates (`repriceEvent`).
//
// The price table is the models.dev catalogue that OpenCode keeps up to date
// (it covers both harnesses), from whichever of two places is FRESHER
// (plans/025):
//
//   - ~/.cache/opencode/models.json, written by OpenCode 1. On a device that
//     has moved to OpenCode 2 it stays on disk and ages, and under the freeze
//     (plan 004) a stale table is permanent damage — hence fresher wins.
//   - OpenCode 2's copy, in opencode.db: table `kv`, row
//     `models-dev:v4:catalog`, or `models-dev:v3:catalog` where the v4 row is
//     missing or not usable (CATALOG_KEYS): `{updatedAt, digest, body}` with
//     `body` a JSON string. Same provider → models layout, but each `cost` is
//     in the catalogue's own schema, the same under both keys, which
//     fromCatalogCost converts to models.json's flat shape.
//     A 1.x database has no `kv` table at all: that is the normal case for a
//     device still on OpenCode 1, never an error.
//
// pricing-overrides.json fills table misses and pins rates so historical rows
// do not reprice when the table updates.
//
// Rates in all of these are USD per 1e6 tokens.
//
// --- Semantics (see plans/002-counterfactual-repricing.md) -------------------
//
// Billable output. `output_tokens` EXCLUDES reasoning for every harness — the
//   extractors normalize it out (sources/claude-code.js subtracts
//   thinking_tokens; OpenCode reports reasoning separately already). So billable
//   output is uniformly `output_tokens + reasoning_tokens`, with NO per-provider
//   special case. An earlier version kept an `provider === 'anthropic'` branch
//   here from before that normalization existed, which silently billed Anthropic
//   thinking tokens at $0 — $25.41 across the history measured 2026-09-09.
//
// Cache fallbacks. A rate card that omits `cache_read` is a model with NO prompt
//   caching (156 of 358 OpenRouter models). Its cache-read tokens must bill at
//   the INPUT rate, not free — treating a missing field as 0 understated such a
//   target by ~10x on this cache-heavy workload. Likewise a card with
//   `cache_read` but no `cache_write` (297 of 358) bills cache writes at the
//   input rate rather than an invented multiplier. The resulting classification
//   is reported as `cache_model`: 'full' | 'read-only' | 'none'.
//
// Anthropic 1h writes. Anthropic's 1-hour cache write costs 2x input, while the
//   table carries only the 5-minute rate. That rule is ANTHROPIC-ONLY: when
//   repricing onto any other provider, 1h and 5m writes both use that target's
//   cache-write rate.
//
// Context tiers. Large-context models list `tiers` (and/or `context_over_200k`).
//   Some have MORE THAN ONE tier (e.g. qwen3-coder-plus at 32k and 128k), so we
//   select the HIGHEST tier whose size is exceeded, not `tiers[0]`.

import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { expandHome } from "./config.js";

const DEFAULT_MODELS_JSON = "~/.cache/opencode/models.json";

// The keys OpenCode 2 has kept its catalogue under, newest first: the first
// usable row is read, also when a later one is fresher, since a v3 row beside a
// v4 one is what an older OpenCode left behind. They are listed and not matched
// by pattern: a later version may change the shape of the prices, and a price
// read wrongly is frozen in the events, where a missing one can be repaired.
const CATALOG_KEYS = ["models-dev:v4:catalog", "models-dev:v3:catalog"];

/**
 * Load the price table and the overrides.
 *
 * `catalogDbPath` is OpenCode's database, read for its catalogue; without it
 * only models.json is read. `meta` says which source won: `source`
 * ('models.json' | 'catalog' | null), `modelsPath` (its path; for the
 * catalogue `<db>#kv:<key>`, with the key that was read), `updatedAt` (epoch
 * ms: the file's mtime, or the catalogue's own updatedAt) and `tableError` (set
 * only when neither source loads).
 */
export async function loadPricing({ modelsJsonPath, catalogDbPath, overridesPath } = {}) {
  const modelsPath = expandHome(modelsJsonPath || DEFAULT_MODELS_JSON);
  const ovPath = expandHome(
    overridesPath || new URL("../pricing-overrides.json", import.meta.url).pathname,
  );

  // Only a USABLE source competes on freshness (review findings R1, R4): one
  // that is present but unusable is named in meta.ignored, never chosen for
  // being newer. A missing models.json is silent, as before.
  let table = {};
  let tableError = null;
  let source = null;
  let path = modelsPath;
  let updatedAt = null;
  const ignored = [];
  const json = await readModelsJson(modelsPath);
  if (json.table) {
    ({ table, updatedAt } = json);
    source = "models.json";
  } else {
    tableError = json.error;
    if (json.ignored) ignored.push(json.ignored);
  }

  if (catalogDbPath) {
    const { catalog, ignored: ignoredRows } = readCatalog(expandHome(catalogDbPath));
    ignored.push(...ignoredRows);
    if (catalog && (source === null || catalog.updatedAt > updatedAt)) {
      ({ table, updatedAt, path } = catalog);
      source = "catalog";
      tableError = null;
    }
  }

  let overrides = {};
  try {
    const raw = JSON.parse(await readFile(ovPath, "utf8"));
    overrides = raw.overrides || {};
  } catch {
    // overrides are optional
  }

  return new Pricing(table, overrides, { modelsPath: path, source, updatedAt, tableError, ignored });
}

/**
 * models.json as { table, updatedAt } when usable. Otherwise { error }, plus
 * `ignored` (a reason) when the file is there but does not parse or holds no
 * usable rate card; a missing file is not reported (review finding R4).
 */
async function readModelsJson(modelsPath) {
  let st;
  try {
    st = await stat(modelsPath);
  } catch (error) {
    return { error };
  }
  let table;
  try {
    table = JSON.parse(await readFile(modelsPath, "utf8"));
  } catch (error) {
    return { error, ignored: `${modelsPath}: cannot read it: ${error.message}` };
  }
  if (!usableTable(table)) {
    return { error: new Error("no usable rate card"), ignored: `${modelsPath}: no usable rate card` };
  }
  return { table, updatedAt: st.mtimeMs };
}

/**
 * Whether a table in models.json's shape can price anything: an object of
 * providers, at least one with a `models` OBJECT (not an array) holding an
 * entry whose `cost` is a usable rate card, i.e. has a finite input and output
 * rate. The same rule for both sources, the catalogue after conversion
 * (review finding R4).
 */
export function usableTable(table) {
  if (!isObject(table)) return false;
  for (const provider of Object.values(table)) {
    if (!isObject(provider) || !isObject(provider.models)) continue;
    for (const entry of Object.values(provider.models)) {
      if (isObject(entry) && usableCard(entry.cost)) return true;
    }
  }
  return false;
}

function usableCard(cost) {
  return isObject(cost) && Number.isFinite(cost.input) && Number.isFinite(cost.output);
}

/**
 * OpenCode 2's catalogue from its database, as { catalog, ignored }: the first
 * usable row of CATALOG_KEYS, or null, and the reasons of the unusable rows
 * tried before it.
 *
 * No file, no `kv` table (every 1.x database) and no catalogue row are the
 * catalogue being ABSENT, which gives no reason. The table is looked up before
 * it is queried, so the common 1.x case is a plain answer rather than a caught
 * error. A file that is not a database gives one reason, which names the file
 * alone.
 */
function readCatalog(dbPath) {
  const ignored = [];
  if (!existsSync(dbPath)) return { catalog: null, ignored };
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const hasKv = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kv'")
      .get();
    if (!hasKv) return { catalog: null, ignored };
    for (const key of CATALOG_KEYS) {
      const row = readCatalogRow(db, dbPath, key);
      if (row?.table) return { catalog: row, ignored };
      if (row) ignored.push(row.ignored);
    }
  } catch (err) {
    ignored.push(`${dbPath}: cannot read the catalogue: ${err.message}`);
  } finally {
    try {
      db?.close();
    } catch {}
  }
  return { catalog: null, ignored };
}

/**
 * The catalogue under one key, converted to models.json's shape.
 *
 * - null when there is no such row.
 * - { ignored: reason } when it is there but UNUSABLE (review finding R1): a
 *   value or body that does not parse, no positive `updatedAt` of its own (the
 *   row's time_updated says when the row was written, not how fresh the prices
 *   are), or no usable rate card (usableTable). Such a catalogue must not
 *   displace a working models.json, nor end the reading of the next key, so
 *   its errors are caught here.
 * - { table, updatedAt, path } otherwise.
 */
function readCatalogRow(db, dbPath, key) {
  const path = `${dbPath}#kv:${key}`;
  const ignored = (why) => ({ ignored: `${path}: ${why}` });
  try {
    const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key);
    if (!row) return null;
    if (typeof row.value !== "string") return ignored("the catalogue value is not text");
    const value = JSON.parse(row.value);
    if (!Number.isFinite(value?.updatedAt) || value.updatedAt <= 0) {
      return ignored("the catalogue has no valid updatedAt");
    }
    const body = typeof value.body === "string" ? JSON.parse(value.body) : value.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) return ignored("the catalogue body is not a table");
    const table = fromCatalog(body);
    if (!usableTable(table)) return ignored("no usable rate card");
    return { table, updatedAt: value.updatedAt, path };
  } catch (err) {
    return ignored(`cannot read the catalogue: ${err.message}`);
  }
}

// Converts every entry's cost in place: `body` was parsed for this call alone.
// pricing.js reads nothing of an entry but `cost`.
function fromCatalog(body) {
  for (const provider of Object.values(body)) {
    const models = provider && typeof provider === "object" ? provider.models : null;
    if (!models || typeof models !== "object") continue;
    for (const entry of Object.values(models)) {
      if (!entry || typeof entry !== "object") continue;
      const cost = fromCatalogCost(entry.cost);
      if (cost) entry.cost = cost;
      else delete entry.cost;
    }
  }
  return body;
}

// Cache-write TTLs, shortest first: OpenCode reports one cache-write counter,
// billed at the default (shortest) TTL, as models.json did. Anthropic's 1-hour
// rate is the 2x-input rule in computeCost, which the catalogue agrees with.
const WRITE_TTLS = ["5m", "30m", "1h", "12h"];

/**
 * A models.dev catalogue `cost`, of the same shape under both CATALOG_KEYS, in
 * models.json's flat shape
 * ({input, output, cache_read?, cache_write?, tiers?}), or null when it has no
 * text input and output price or holds a rate that is not a number — a table
 * miss, like an entry without a cost.
 *
 * Kept: `text` rates and the context tiers among its `overrides`. Ignored, as
 * models.json had no equivalent and events carry nothing to apply them to:
 * overrides on any other condition (service tier, time of day, region, ...),
 * `multipliers`, `web_search`, `image`, `audio`, `video`,
 * `text.output.reasoning` (reasoning bills at the output rate, plan 002) and
 * `cache.storage`. These rules reproduce models.json for 9,418 of the 9,420
 * models priced in both (plans/025, finding 12).
 */
export function fromCatalogCost(cost) {
  const input = cost?.text?.input;
  const output = cost?.text?.output;
  if (!isObject(input) || !isObject(output)) return null;
  try {
    const flat = flatRates(input, output, null);
    if (!flat) return null;

    // One tier per context size, from the input and output overrides.
    const bySize = new Map();
    for (const [side, list] of [["input", input.overrides], ["output", output.overrides]]) {
      if (!Array.isArray(list)) continue;
      for (const o of list) {
        const size = contextSize(o?.when);
        if (size == null) continue;
        if (!bySize.has(size)) bySize.set(size, { input: {}, output: {} });
        bySize.get(size)[side] = o;
      }
    }
    const tiers = [...bySize]
      .sort((a, b) => a[0] - b[0])
      .map(([size, o]) => ({ ...flatRates(o.input, o.output, flat), tier: { type: "context", size } }));
    if (tiers.length) flat.tiers = tiers;
    return flat;
  } catch {
    return null;
  }
}

// Rates of one input/output pair. A price the pair leaves out is the base's
// (an override may give only a cache rate); cache rates are the pair's own, as
// in models.json's tiers. Throws on a rate that is present but not a number.
function flatRates(input, output, base) {
  const price = (v, fallback) => (v == null ? fallback : rate(v));
  const out = {
    input: price(input.price, base?.input),
    output: price(output.price, base?.output),
  };
  if (out.input == null || out.output == null) return null;
  const cache = isObject(input.cache) ? input.cache : {};
  const explicit = isObject(cache.explicit) ? cache.explicit : {};
  if (cache.read != null) out.cache_read = rate(cache.read);
  const write = cacheWrite(cache.write) ?? cacheWrite(explicit.write);
  if (write != null) out.cache_write = write;
  return out;
}

function cacheWrite(w) {
  if (w == null) return undefined;
  if (!isObject(w)) return rate(w);
  for (const ttl of WRITE_TTLS) if (w[ttl] != null) return rate(w[ttl]);
  return undefined;
}

// `{context: {gt: N}}` or `{context: {gte: N}}` and nothing else; gte is taken
// as gt, one token apart.
function contextSize(when) {
  if (!isObject(when) || Object.keys(when).length !== 1 || !isObject(when.context)) return null;
  const n = when.context.gt ?? when.context.gte;
  return Number.isFinite(n) ? n : null;
}

function rate(v) {
  if (!Number.isFinite(v)) throw new TypeError("not a rate");
  return v;
}

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export class Pricing {
  constructor(table, overrides, meta = {}) {
    this.table = table || {};
    this.overrides = overrides || {};
    this.meta = meta;
    this._index = buildIndex(this.table);
  }

  /**
   * Look up a rate card. Returns { card, source } where source is
   * 'override' | 'table' | null, and card is
   * { base: Rates, tiers: [{ size, rates: Rates }] } or null.
   * Rates fields are numbers, except cache_read / cache_write which are null
   * when the model does not price them (meaning: no caching of that kind).
   */
  resolve(provider, model) {
    const key = `${provider}/${model}`;
    if (this.overrides[key]) {
      return { card: toCard(this.overrides[key]), source: "override" };
    }
    // Provider-scoped lookups ONLY. A global bare-name fallback used to live
    // here and silently matched across providers: ollama/qwen3.6:27b resolved
    // to an unrelated "pendra" entry that happened to share the bare name,
    // which reclassified 26 local events as billable. In a 7,800-model table,
    // bare names are not unique and must never be trusted on their own.
    const entry =
      this._index.get(key) || this._index.get(`${provider}/${bareOf(model)}`);
    if (entry && entry.cost) {
      return { card: toCard(entry.cost), source: "table" };
    }
    return { card: null, source: null };
  }

  /**
   * Resolve a fully-qualified scenario key such as
   * "openrouter/qwen/qwen3.7-flash" or "tokengo/z-ai/glm-5.2" — the first
   * segment is the provider, the remainder is the model id.
   */
  resolveKey(fullKey) {
    const slash = String(fullKey).indexOf("/");
    if (slash === -1) return { card: null, source: null, provider: null, model: fullKey };
    const provider = fullKey.slice(0, slash);
    const model = fullKey.slice(slash + 1);
    return { ...this.resolve(provider, model), provider, model };
  }

  /**
   * Price an event at its OWN model's rates.
   * @param {string} sourceBilling 'free' | 'api' — how this source is actually
   *   paid for. Unpriced local models always report billing 'local'.
   */
  price(ev, sourceBilling = "free") {
    // Local inference runs on hardware you already own: it is $0 by definition,
    // and that must not depend on whether the price table happens to contain a
    // matching name. Checked BEFORE resolve() so no rate card — coincidental or
    // deliberate — can ever attribute spend to it.
    if (isLocalProvider(ev.provider)) {
      return {
        cost_usd: 0,
        billing: "local",
        priced_by: "none",
        cache_model: "none",
        ...nullRates(),
      };
    }

    const { card, source } = this.resolve(ev.provider, ev.model);

    if (!card) {
      return {
        cost_usd: 0,
        billing: sourceBilling,
        priced_by: "none",
        cache_model: "none",
        ...nullRates(),
      };
    }

    const computed = computeCost(ev, card, ev.provider);
    return { ...computed, billing: sourceBilling, priced_by: source };
  }

  /**
   * Reprice an event at ANOTHER model's rates — the counterfactual.
   * Returns priced_by 'none' with cost 0 when the target has no rate card; the
   * caller must exclude those rather than reporting them as free.
   */
  repriceEvent(ev, targetKey) {
    const { card, source, provider } = this.resolveKey(targetKey);
    if (!card) {
      return {
        cost_usd: 0,
        cache_model: "none",
        priced_by: "none",
        scenario: targetKey,
        ...nullRates(),
      };
    }
    const computed = computeCost(ev, card, provider);
    return { ...computed, priced_by: source, scenario: targetKey };
  }

  /** All provider/model pairs that resolve to no rate card. */
  unpricedModels(pairs) {
    const out = [];
    for (const [provider, model] of pairs) {
      const { card } = this.resolve(provider, model);
      if (!card && !isLocalProvider(provider)) out.push(`${provider}/${model}`);
    }
    return [...new Set(out)].sort();
  }

  /**
   * The TABLE's rate card for a key, deliberately ignoring overrides.
   *
   * Only useful for drift detection: a pinned override never tracks the live
   * table, which is the point, but silent rot is not. Returns null when the
   * table has no entry — which is usually *why* the key is pinned.
   */
  tableCard(fullKey) {
    const slash = String(fullKey).indexOf("/");
    if (slash === -1) return null;
    const provider = fullKey.slice(0, slash);
    const model = fullKey.slice(slash + 1);
    const entry =
      this._index.get(`${provider}/${model}`) ||
      this._index.get(`${provider}/${bareOf(model)}`);
    return entry && entry.cost ? toCard(entry.cost) : null;
  }

  /** Classify a target's caching support without pricing anything. */
  cacheModelOf(targetKey) {
    const { card } = this.resolveKey(targetKey);
    return card ? cacheModelOf(card.base) : null;
  }
}

// --- costing ---------------------------------------------------------------

/** Token fields that carry a price. An event with none of them costs $0 under any rate card. */
const PRICED_TOKEN_FIELDS = [
  "input_tokens",
  "output_tokens",
  "reasoning_tokens",
  "cache_read_tokens",
  "cache_write_5m_tokens",
  "cache_write_1h_tokens",
];

/** True when the event has any token a rate card would charge for (plan 024). */
export function hasTokens(ev) {
  return PRICED_TOKEN_FIELDS.some((f) => (ev[f] ?? 0) !== 0);
}

/**
 * @param {object} ev             canonical token counts
 * @param {object} card           { base, tiers }
 * @param {string} targetProvider provider the rates belong to (governs the
 *                                Anthropic 1h rule)
 */
function computeCost(ev, card, targetProvider) {
  const contextTokens = ev.input_tokens + ev.cache_read_tokens;
  const { rates, tierSize } = selectTier(card, contextTokens);

  const cache_model = cacheModelOf(rates);

  // Fallbacks: a model that does not price cached tokens charges them as input.
  const cacheReadRate = rates.cache_read ?? rates.input;
  const cacheWriteRate = rates.cache_write ?? rates.input;
  const cacheWrite1hRate =
    targetProvider === "anthropic" && rates.cache_write != null
      ? rates.input * 2
      : cacheWriteRate;

  const billableOutput = ev.output_tokens + ev.reasoning_tokens;

  const cost =
    (ev.input_tokens * rates.input +
      billableOutput * rates.output +
      ev.cache_read_tokens * cacheReadRate +
      ev.cache_write_5m_tokens * cacheWriteRate +
      ev.cache_write_1h_tokens * cacheWrite1hRate) /
    1e6;

  // The APPLIED rates are returned, not the card as written: tier selection and
  // the cache fallbacks above mean they routinely differ, and only the applied
  // values can reproduce cost_usd (see plans/003).
  return {
    cost_usd: round6(cost),
    cache_model,
    tier_applied: tierSize,
    rate_input: rates.input,
    rate_output: rates.output,
    rate_cache_read: cacheReadRate,
    rate_cache_write_5m: cacheWriteRate,
    rate_cache_write_1h: cacheWrite1hRate,
    // The moment these rates were captured (plans/004). Stored so a valuation
    // can be dated: an event priced at ingest carries ~= its own ts, whereas a
    // scenario added months later visibly does not.
    priced_at: new Date().toISOString(),
  };
}

/**
 * The "rates unknown" shape. Deliberately null rather than 0 — a row priced
 * with no rate card has UNKNOWN rates, and zeros would be a lie that silently
 * satisfies the usage_cost_audit reconciliation.
 */
function nullRates() {
  return {
    tier_applied: null,
    rate_input: null,
    rate_output: null,
    rate_cache_read: null,
    rate_cache_write_5m: null,
    rate_cache_write_1h: null,
    // Set even with no rates: we DID look, at this moment, and found none.
    // That is a dated fact worth keeping — it is what tells you an unpriced row
    // is a `reprice` candidate rather than something never examined.
    priced_at: new Date().toISOString(),
  };
}

/** Highest tier whose size is exceeded; base rates when none apply. */
function selectTier(card, contextTokens) {
  let best = null;
  for (const t of card.tiers) {
    if (contextTokens > t.size && (!best || t.size > best.size)) best = t;
  }
  return best
    ? { rates: best.rates, tierSize: best.size }
    : { rates: card.base, tierSize: null };
}

function cacheModelOf(rates) {
  if (rates.cache_read == null) return "none";
  if (rates.cache_write == null) return "read-only";
  return "full";
}

// --- table plumbing --------------------------------------------------------

function buildIndex(table) {
  // models.json shape: { <providerId>: { models: { <modelKey>: {cost,...} } } }
  // modelKey is bare ("gpt-5.6-sol") for some providers and namespaced
  // ("qwen/qwen3.7-flash") for aggregators, so index both forms — but ALWAYS
  // scoped to the provider. Unscoped bare names are not unique across 7,800
  // models and caused a cross-provider mismatch when they were indexed.
  const idx = new Map();
  for (const [providerId, provider] of Object.entries(table || {})) {
    const models = provider && provider.models;
    if (!models) continue;
    for (const [modelKey, entry] of Object.entries(models)) {
      const bare = bareOf(modelKey);
      idx.set(`${providerId}/${modelKey}`, entry);
      if (!idx.has(`${providerId}/${bare}`)) idx.set(`${providerId}/${bare}`, entry);
    }
  }
  return idx;
}

function toCard(cost) {
  const tiers = [];
  if (Array.isArray(cost.tiers)) {
    for (const t of cost.tiers) {
      const size = t?.tier?.size;
      if (Number.isFinite(size)) tiers.push({ size, rates: normRates(t) });
    }
  }
  if (!tiers.length && cost.context_over_200k) {
    tiers.push({ size: 200000, rates: normRates(cost.context_over_200k) });
  }
  return { base: normRates(cost), tiers };
}

/**
 * Note the deliberate asymmetry: input/output always coerce to a number, but
 * cache_read / cache_write stay NULL when absent. Absence is meaningful — it
 * says the model has no such cache tier — and collapsing it to 0 would price
 * those tokens as free.
 */
function normRates(c) {
  return {
    input: num(c.input),
    output: num(c.output),
    cache_read: c.cache_read == null ? null : num(c.cache_read),
    cache_write: c.cache_write == null ? null : num(c.cache_write),
  };
}

function bareOf(key) {
  return String(key).includes("/") ? String(key).split("/").pop() : String(key);
}

function num(v) {
  return Number.isFinite(v) ? v : 0;
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

// Local inference runners. Membership here is a claim about WHERE the tokens
// were computed, not about whether the table happens to price the model: these
// run on hardware you already own, so they are $0 by definition and must never
// be attributed spend (see price(), which checks this before resolve()).
// lmstudio was missing until 2026-09-17 — its models fell through to
// priced_by='none' and were reported by `doctor` as a pricing gap to fill,
// which would have been exactly the wrong fix.
const LOCAL_PROVIDERS = new Set(["ollama", "local", "llamacpp", "lmstudio"]);

function isLocalProvider(provider) {
  return LOCAL_PROVIDERS.has(provider);
}

/** The pricing the configuration names: `loadPricing` over the three paths of `config.pricing`. */
export function loadConfiguredPricing(config) {
  return loadPricing({
    modelsJsonPath: config.pricing.modelsJson,
    catalogDbPath: config.pricing.catalogDb,
    overridesPath: config.pricing.overrides,
  });
}
