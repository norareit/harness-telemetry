// features-cli.test.js: the feature flags through the command line (unit 0015).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { scratch, ccReadCall, ccReadResult } from "./helpers.js";

test("sync says that reads are not recorded when the flag is disabled, in place of the count", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeConfig({ features: { reads: false } });
  sandbox.writeTranscript([ccReadCall("t1"), ccReadResult("t1")]);
  const result = sandbox.run("sync", "--no-ship");
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /reads not recorded: the feature flag "reads" is disabled/);
  assert.doesNotMatch(result.stdout, /reads recorded new=/);
});

test("sync with the flag enabled prints the count of reads", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([ccReadCall("t1"), ccReadResult("t1")]);
  const result = sandbox.run("sync", "--no-ship");
  assert.match(result.stdout, /reads recorded new=1/);
});

test("reads with the flag disabled refuses with status 1 whatever --since holds, and without a connection",
  (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeConfig({ features: { reads: false }, postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
  const refusals = [
    sandbox.run("reads", "--since", "2026-11-01"),
    sandbox.run("reads", "--since", "2026-02-30"),
    sandbox.run("reads"),
    sandbox.run("reads", "--since", "-bad"),
    sandbox.run("reads", "--since"),
    sandbox.run("reads", "--since", "--since", "2026-11-01"),
  ];
  for (const result of refusals) {
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /features\.reads/);
    assert.ok(result.stderr.includes(sandbox.configPath));
    assert.doesNotMatch(result.stderr, /ECONNREFUSED|connect/i);
  }
  assert.equal(new Set(refusals.map((result) => result.stderr)).size, 1);
});

test("reads with the flag missing is refused as well, and with it enabled a call without --since is a usage error",
  (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  assert.equal(sandbox.run("reads").code, 2);
  const config = JSON.parse(readFileSync(sandbox.configPath, "utf8"));
  delete config.features;
  writeFileSync(sandbox.configPath, JSON.stringify(config));
  const result = sandbox.run("reads", "--since", "2026-11-01");
  assert.equal(result.code, 1);
  assert.match(result.stderr, /features\.reads/);
});

test("doctor fails the feature flags check, naming features.reads, when features is removed from the file",
  (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const config = JSON.parse(readFileSync(sandbox.configPath, "utf8"));
  delete config.features;
  writeFileSync(sandbox.configPath, JSON.stringify(config));
  const result = sandbox.run("doctor", "--only", "feature flags");
  assert.equal(result.code, 1);
  assert.match(result.stdout + result.stderr, /features\.reads/);
});

test("doctor passes the feature flags check with reads set", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const result = sandbox.run("doctor", "--only", "feature flags");
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /reads=true/);
});

test("doctor names a name under features that the merge of the configuration would lose", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const text = readFileSync(sandbox.configPath, "utf8").replace('"reads": true', '"reads": true, "__proto__": false');
  writeFileSync(sandbox.configPath, text);
  const result = sandbox.run("doctor", "--only", "feature flags");
  assert.equal(result.code, 1);
  assert.match(result.stdout + result.stderr, /features\.__proto__ is not a flag/);
});

test("reads with the flag enabled and a time the parser rejects is a usage error with status 2", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  assert.equal(sandbox.run("reads", "--since", "-bad").code, 2);
  assert.equal(sandbox.run("reads", "--since").code, 2);
});

test("doctor names an unknown flag whose value is an object holding __proto__, and does not throw", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const text = readFileSync(sandbox.configPath, "utf8")
    .replace('"reads": true', '"reads": true, "__proto__": {"__proto__": {}}');
  writeFileSync(sandbox.configPath, text);
  const result = sandbox.run("doctor", "--only", "feature flags");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /features\.__proto__ is not a flag/);
  assert.doesNotMatch(result.stderr, /TypeError/);
});

test("a configuration file holding null is read as an empty one", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  writeFileSync(sandbox.configPath, "null");
  const result = sandbox.run("doctor", "--only", "feature flags");
  assert.doesNotMatch(result.stderr, /TypeError/);
  assert.match(result.stdout, /features\.reads is missing/);
});

test("reads with the flag enabled stays strict: a malformed first --since is a usage error", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  assert.equal(sandbox.run("reads", "--since", "-bad", "--since", "2026-11-01").code, 2);
});

test("doctor fails the feature flags check, naming features.units, when the file does not set it", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const config = JSON.parse(readFileSync(sandbox.configPath, "utf8"));
  delete config.features.units;
  writeFileSync(sandbox.configPath, JSON.stringify(config));
  const result = sandbox.run("doctor", "--only", "feature flags");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /features\.units is missing/);
});
