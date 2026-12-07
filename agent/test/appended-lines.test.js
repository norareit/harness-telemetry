// appended-lines.test.js: the incremental line reader the JSONL sources share.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAppendedLines } from "../src/sources/appended-lines.js";

const TMP = mkdtempSync(join(tmpdir(), "harness-usage-lines-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

function memoryStore() {
  const cursors = new Map();
  return {
    getFileCursor: (path) => cursors.get(path) ?? null,
    setFileCursor: (path, cursor) => cursors.set(path, cursor),
  };
}

let files = 0;
function fileWith(content) {
  const path = join(TMP, `f${files++}.jsonl`);
  writeFileSync(path, content);
  return path;
}

async function read(store, path, full = false) {
  const out = [];
  for await (const entry of readAppendedLines({ store, path, full })) out.push(entry);
  return out;
}

test("offsets count bytes, from the start and from the cursor", async () => {
  const store = memoryStore();
  const path = fileWith("é\nbb\n");
  assert.deepEqual(await read(store, path), [
    { line: "é", offset: 0, complete: true },
    { line: "bb", offset: 3, complete: true },
  ]);
  appendFileSync(path, "c\n");
  assert.deepEqual(await read(store, path), [{ line: "c", offset: 6, complete: true }]);
  assert.deepEqual(await read(store, path), []);
});

test("an unterminated last line is not complete, and the cursor stays before it", async () => {
  const store = memoryStore();
  const path = fileWith("a\nbb");
  assert.deepEqual(await read(store, path), [
    { line: "a", offset: 0, complete: true },
    { line: "bb", offset: 2, complete: false },
  ]);
  assert.equal(store.getFileCursor(path).offset, 2);
  appendFileSync(path, "b\n");
  assert.deepEqual(await read(store, path), [{ line: "bbb", offset: 2, complete: true }]);
});

test("a changed inode is read from the start, and full ignores the cursor", async () => {
  const store = memoryStore();
  const path = fileWith("a\n");
  await read(store, path);
  assert.deepEqual(await read(store, path, true), [{ line: "a", offset: 0, complete: true }]);
  // Written beside and renamed over, so the new file cannot reuse the inode.
  renameSync(fileWith("b\nc\n"), path);
  assert.deepEqual((await read(store, path)).map((entry) => entry.line), ["b", "c"]);
});

test("no cursor is stored for a read that is not run to the end", async () => {
  const store = memoryStore();
  const path = fileWith("a\nb\n");
  for await (const entry of readAppendedLines({ store, path, full: false })) {
    assert.equal(entry.line, "a");
    break;
  }
  assert.equal(store.getFileCursor(path), null);
});

// A harness writes while the sync reads. Enough lines that the reader has not
// reached the end of the file when it hands out the first one.
test("what is appended during a read is left for the next run", async () => {
  const store = memoryStore();
  const lines = Array.from({ length: 50_000 }, (_, index) => `line ${index}`);
  const path = fileWith(lines.join("\n") + "\nhalf");
  const seen = [];
  for await (const entry of readAppendedLines({ store, path, full: false })) {
    if (!seen.length) appendFileSync(path, " done\nlater\n");
    seen.push(entry);
  }
  assert.equal(seen.length, lines.length + 1);
  assert.deepEqual([seen.at(-1).line, seen.at(-1).complete], ["half", false]);
  assert.deepEqual((await read(store, path)).map((entry) => entry.line), ["half done", "later"]);
});

// JSON.stringify writes U+2028 and U+2029 as they are, and they end no line.
test("only a newline byte ends a line, and offsets count the bytes in the file", async () => {
  const store = memoryStore();
  const path = fileWith("a\u2028b\u2029c\r\nd\r\n");
  assert.deepEqual(await read(store, path), [
    { line: "a\u2028b\u2029c", offset: 0, complete: true },
    { line: "d", offset: 11, complete: true },
  ]);
  appendFileSync(path, "e\n");
  assert.deepEqual(await read(store, path), [{ line: "e", offset: 14, complete: true }]);
});
