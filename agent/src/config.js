// Config loading. The real config lives at ~/.config/harness-usage/config.json
// (per-device: DSN, device name, which sources are enabled) and is never
// committed. config.example.json in this repo documents the shape.

import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

export const CONFIG_PATH =
  process.env.HARNESS_USAGE_CONFIG ||
  join(
    process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
    "harness-usage",
    "config.json",
  );

export const DATA_DIR =
  process.env.HARNESS_USAGE_DATA_DIR ||
  join(
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
    "harness-usage",
  );

// `features` has no built-in value on purpose (unit 0015): a flag is on or off because the file says so, and
// `doctor` reports the one the file never decided.
const DEFAULTS = {
  device: hostname().split(".")[0],
  postgres: { dsn: null, passwordFile: null, connectionTimeoutMillis: 10000, statementTimeoutMillis: 30000 },
  sources: {
    "claude-code": {
      enabled: true,
      root: "~/.claude/projects",
      billing: "free",
    },
    opencode: {
      enabled: true,
      db: "~/.local/share/opencode/opencode.db",
      billing: "free",
    },
    junie: {
      enabled: true,
      root: "~/.junie/sessions",
      billing: "free",
    },
    codex: {
      enabled: true,
      root: "~/.codex/sessions",
      billing: "free",
    },
    antigravity: {
      enabled: true,
      root: "~/.gemini/antigravity-cli",
      billing: "free",
    },
  },
  pricing: {
    modelsJson: "~/.cache/opencode/models.json",
    // OpenCode 2 keeps its catalogue in its database (plans/025); the fresher of
    // the two is used. null = models.json only.
    catalogDb: "~/.local/share/opencode/opencode.db",
    overrides: null, // defaults to bundled pricing-overrides.json
  },
  // Extra homes (plans/018): directories laid out like a user's home whose
  // harness files are read as well, e.g. the home of a container. Each entry
  // is { home, project? }; see homes.js. project "*" is the name of the
  // directory the first `*` of home matched.
  homes: [],
  // Project identity (plans/008). true = file each event under the nearest
  // `.git` ancestor of its working directory (so subdirectories of one repo
  // collapse into it); false = the working directory itself (pre-plan-008).
  project: { detectRoot: true },
  // Liveness (plans/007). doctor's "last sync" / "last ship" checks fail once
  // the agent has not run to completion within this many minutes. 60 is
  // generous against the 5-minute timer; a laptop that sleeps overnight
  // wants a larger value (or legitimately fails doctor the next morning).
  sync: { staleAfterMinutes: 60 },
  // Database backups (plans/019). `source` is the rsync source of the
  // server's nightly dumps (e.g. "<server-host>:backups/harness-telemetry/");
  // null means this device doesn't pull them. `dir` null means
  // <DATA_DIR>/db-backups. doctor's "last backup" fails once the newest dump
  // is older than staleAfterHours.
  backup: { source: null, dir: null, keep: 60, staleAfterHours: 48 },
  // Counterfactual targets materialized into Postgres for the dashboard
  // (plans/002). Defaulted rather than left empty so an existing config.json
  // written before this feature still gets scenarios. Set to [] to opt out.
  // `harness-usage compare --as <key>` is not limited to this list.
  scenarios: [
    "openrouter/anthropic/claude-opus-5.6",
    "openrouter/anthropic/claude-opus-5.5",
    "openrouter/anthropic/claude-opus-5",
    "openrouter/anthropic/claude-sonnet-5.6",
    "openrouter/anthropic/claude-sonnet-5.5",
    "openrouter/anthropic/claude-sonnet-5",
    "openrouter/anthropic/claude-fable-5.2",
    "openrouter/openai/gpt-6.2-sol",
    "openrouter/openai/gpt-6.1-sol",
    "openrouter/openai/gpt-6-sol",
    "openrouter/openai/gpt-6-luna",
    "openrouter/openai/gpt-6-astra",
    "openrouter/google/gemini-4-hydrogen",
    "openrouter/google/gemini-4-carbon",
    "openrouter/google/gemini-4-neon",
    "openrouter/qwen/qwen3.7-flash",
    "openrouter/moonshotai/kimi-k3.1-pro",
    "tokengo/z-ai/glm-5.2",
  ],
};

export async function loadConfig() {
  let raw = {};
  let path = CONFIG_PATH;
  try {
    raw = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    path = null; // running on defaults
  }

  // `features` stays out of the merge and is taken as the file holds it: merging would lose a name such as
  // __proto__, or throw on its value, and doctor must still name it.
  const { features, ...rest } = raw || {};
  const cfg = deepMerge(structuredClone(DEFAULTS), rest);
  if (raw && Object.hasOwn(raw, "features")) cfg.features = structuredClone(features);
  cfg._path = path;
  return cfg;
}

/** Expand a leading ~ or ~/ to the user's home directory. */
export function expandHome(p) {
  if (!p) return p;
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

function deepMerge(base, over) {
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      base[k] = deepMerge(base[k] && typeof base[k] === "object" ? base[k] : {}, v);
    } else {
      base[k] = v;
    }
  }
  return base;
}
