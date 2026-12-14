// Feature flags of the device's configuration (unit 0015): the key `features` of the configuration file, an object
// of flag name to boolean. The agent has no built-in value for a flag, so one that the file does not set to a
// boolean is disabled, and `doctor` says so.

/** The flags the agent expects. A later flag is one entry here, and no other change. */
export const FEATURE_FLAGS = ["reads", "units"];

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// What `features` holds for a flag: its own property, or undefined. The one rule that the reading of a flag and
// doctor's check share.
const flagValue = (features, name) =>
  isPlainObject(features) && Object.hasOwn(features, name) ? features[name] : undefined;

/**
 * True only for a flag of `FEATURE_FLAGS`, and only when `config.features` is an object holding the boolean `true`
 * for it. A name that is not an expected flag is never enabled.
 */
export function featureEnabled(config, name) {
  return FEATURE_FLAGS.includes(name) && flagValue(config.features, name) === true;
}

/**
 * The result of doctor's `feature flags` check: it fails on an expected flag that holds no boolean and on a name
 * under `features` that is not an expected flag, and names each.
 */
export function checkFeatureFlags({ features, expected, path }) {
  const parts = [];
  for (const name of expected) {
    const value = flagValue(features, name);
    if (typeof value === "boolean") continue;
    parts.push(
      value === undefined
        ? `features.${name} is missing`
        : `features.${name} holds ${JSON.stringify(value)}, not a boolean`,
    );
  }
  if (isPlainObject(features)) {
    for (const name of Object.keys(features)) {
      if (!expected.includes(name)) parts.push(`features.${name} is not a flag`);
    }
  }
  if (parts.length) {
    const fix = `set each flag to true or false, and remove each name that is not a flag, under "features" in ${path}`;
    return { ok: false, detail: `${parts.join("; ")}; ${fix}` };
  }
  return { ok: true, detail: expected.map((name) => `${name}=${features[name]}`).join(", ") };
}

/** Why a command that needs a disabled flag refuses. */
export function disabledReason(name, path) {
  return `the feature "${name}" is disabled; set features.${name} to true in ${path} to enable it`;
}
