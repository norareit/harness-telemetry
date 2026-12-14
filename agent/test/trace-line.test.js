// trace-line.test.js: one line of the session trace (unit 0022), as a pure function.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LEFT_OUT, parseTraceLine } from "../src/trace-line.js";
import { traceLine } from "./helpers.js";

const parse = (over) => parseTraceLine(JSON.stringify(traceLine(over)));

test("a valid line of each of the five harnesses, under the name the agent stores", () => {
  const names = {
    claude: "claude-code", opencode: "opencode", codex: "codex", agy: "antigravity", junie: "junie",
  };
  for (const [harness, stored] of Object.entries(names)) {
    const { line, leftOut } = parse({ harness });
    assert.equal(leftOut, undefined, harness);
    assert.equal(line.harness, stored);
    assert.equal(line.session, "sess1");
    assert.equal(line.time, "2026-12-02T10:00:00Z");
    assert.equal(line.unit, "0001-export");
    assert.equal(line.variant, null);
    assert.equal(line.role, "implementer");
    assert.equal(line.project, "/p");
  }
  assert.equal(parse({ variant: "opus" }).line.variant, "opus");
});

test("a field the contract does not name is ignored", () => {
  const { line } = parse({ extra: { nested: true } });
  assert.equal(line.unit, "0001-export");
  assert.ok(!("extra" in line));
});

test("the reasons a line is left out for", () => {
  assert.deepEqual(Object.values(LEFT_OUT), [
    "no role", "another version", "unknown harness", "not of the contract's form", "outside the bounds",
  ]);
  assert.equal(parse({ role: null }).leftOut, LEFT_OUT.noRole);
  assert.equal(parse({ version: 2 }).leftOut, LEFT_OUT.version);
  assert.equal(parse({ harness: "copilot" }).leftOut, LEFT_OUT.harness);
  assert.equal(parse({ harness: "constructor" }).leftOut, LEFT_OUT.harness);
  assert.equal(parse({ harness: "__proto__" }).leftOut, LEFT_OUT.harness);
});

test("the version is checked first, then the harness, then the form, then the role", () => {
  assert.equal(parse({ version: 2, harness: "copilot", role: null }).leftOut, LEFT_OUT.version);
  assert.equal(parse({ harness: "copilot", unit: "", role: null }).leftOut, LEFT_OUT.harness);
  assert.equal(parse({ unit: "", role: null }).leftOut, LEFT_OUT.form);
});

test("a line that is not of the contract's form", () => {
  for (const text of ["", "{", "null", "7", '"text"', "[1]", "{}"]) {
    assert.equal(parseTraceLine(text).leftOut, LEFT_OUT.form, text);
  }
  const bad = [
    { harness: 1 }, { time: "2026-12-02T10:00:00.000Z" }, { time: "2026-02-30T10:00:00Z" },
    { time: "2026-12-02T24:00:00Z" }, { time: 1 }, { project: "relative/p" }, { project: null }, { unit: "" },
    { unit: 1 }, { session: "" }, { session: null }, { author: "" }, { variant: "" }, { variant: 1 }, { role: "" },
    { role: 3 }, { unit: "a\u0000b" }, { session: "a\ud800" }, { variant: undefined }, { role: undefined },
  ];
  for (const over of bad) assert.equal(parse(over).leftOut, LEFT_OUT.form, JSON.stringify(over));
});

test("a unit that is not one directory name is not of the contract's form", () => {
  for (const unit of ["0001-a/second", "/0001-a", ".", ".."]) {
    assert.equal(parse({ unit }).leftOut, LEFT_OUT.form, unit);
  }
});

test("the fields of the contract are in its order, with any other field anywhere among them", () => {
  const entries = Object.entries(traceLine());
  const text = (list) => JSON.stringify(Object.fromEntries(list));
  assert.equal(parseTraceLine(text([...entries].reverse())).leftOut, LEFT_OUT.form);
  const swapped = [entries[0], entries[2], entries[1], ...entries.slice(3)];
  assert.equal(parseTraceLine(text(swapped)).leftOut, LEFT_OUT.form);
  const among = [["before", 1], ...entries.slice(0, 3), ["between", 2], ...entries.slice(3)];
  assert.equal(parseTraceLine(text(among)).leftOut, undefined);
});
