// features.test.js: the feature flags of the device's configuration (unit 0015), as pure functions and as the
// example configuration holds them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURE_FLAGS, checkFeatureFlags, disabledReason, featureEnabled } from "../src/features.js";

const PATH = "/x/config.json";
const check = (features, expected = ["reads"]) => checkFeatureFlags({ features, expected, path: PATH });

test("featureEnabled is true only for the boolean true", () => {
  assert.equal(featureEnabled({ features: { reads: true } }, "reads"), true);
});

test("featureEnabled is false for false, a missing flag and a value that is not a boolean", () => {
  for (const features of [{ reads: false }, {}, { reads: "true" }, { reads: 1 }, { reads: null }]) {
    assert.equal(featureEnabled({ features }, "reads"), false, JSON.stringify(features));
  }
});

test("featureEnabled is false when features is absent or not an object", () => {
  for (const config of [{}, { features: "yes" }, { features: [true] }, { features: null }, { features: 1 }]) {
    assert.equal(featureEnabled(config, "reads"), false, JSON.stringify(config));
  }
});

test("featureEnabled ignores an inherited property", () => {
  assert.equal(featureEnabled({ features: Object.create({ reads: true }) }, "reads"), false);
});

test("featureEnabled refuses a name that is not an expected flag, whatever the file holds", () => {
  assert.equal(featureEnabled({ features: { readz: true, reads: true } }, "readz"), false);
});

test("the one list holds reads and units", () => {
  assert.deepEqual(FEATURE_FLAGS, ["reads", "units"]);
});

test("checkFeatureFlags passes with every flag a boolean and lists the values", () => {
  assert.deepEqual(check({ reads: true }), { ok: true, detail: "reads=true" });
  assert.deepEqual(check({ reads: false }), { ok: true, detail: "reads=false" });
  assert.deepEqual(check({ a: true, b: false }, ["a", "b"]), { ok: true, detail: "a=true, b=false" });
});

test("checkFeatureFlags fails naming a missing flag, the file and the key", () => {
  for (const features of [{}, undefined, null, "yes", [true]]) {
    const result = check(features);
    assert.equal(result.ok, false, JSON.stringify(features));
    assert.match(result.detail, /features\.reads is missing/);
    assert.ok(result.detail.includes(PATH));
    assert.ok(result.detail.includes('"features"'));
  }
});

test("checkFeatureFlags fails naming a value that is not a boolean, with the value", () => {
  const result = check({ reads: "true" });
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes('features.reads holds "true", not a boolean'));
});

test("checkFeatureFlags names every missing flag of several expected", () => {
  const result = check({}, ["reads", "other"]);
  assert.equal(result.ok, false);
  assert.match(result.detail, /features\.reads is missing/);
  assert.match(result.detail, /features\.other is missing/);
});

test("checkFeatureFlags fails on one or two names that are not flags, beside flags all set, naming each", () => {
  const one = check({ reads: true, readz: true });
  assert.equal(one.ok, false);
  assert.match(one.detail, /features\.readz is not a flag/);
  const two = check({ reads: false, readz: 1, "//reads": "x" });
  assert.equal(two.ok, false);
  assert.match(two.detail, /features\.readz is not a flag/);
  assert.match(two.detail, /features\.\/\/reads is not a flag/);
});

test("checkFeatureFlags names a missing flag and a name that is not a flag in one detail", () => {
  const result = check({ readz: true });
  assert.equal(result.ok, false);
  assert.match(result.detail, /features\.reads is missing/);
  assert.match(result.detail, /features\.readz is not a flag/);
});

test("checkFeatureFlags fails on a comment key under features", () => {
  const result = check({ "//reads": "why", reads: true });
  assert.equal(result.ok, false);
  assert.match(result.detail, /\/\/reads/);
});

test("disabledReason names the key and the file", () => {
  const reason = disabledReason("reads", "/x/config.json");
  assert.match(reason, /features\.reads/);
  assert.ok(reason.includes("/x/config.json"));
  assert.match(reason, /disabled/);
});

test("the example configuration passes the check with reads true and units false, and comments both", () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), "..", "config.example.json");
  const example = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(checkFeatureFlags({ features: example.features, expected: FEATURE_FLAGS, path: PATH }).ok, true);
  assert.deepEqual(example.features, { reads: true, units: false });
  assert.match(example["//features"].join(" "), /units: true/);
});
