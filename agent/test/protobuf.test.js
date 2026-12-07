// protobuf.test.js: the decoder of the wire format (feature 0003), on messages
// the tests encode.

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFields, messageOf, textOf, varintOf } from "../src/sources/protobuf.js";
import { pbBytes, pbFixed32, pbFixed64, pbMessage, pbVarint } from "./helpers.js";

const bytes = (...values) => Buffer.from(values);

test("varints of one and of several bytes", () => {
  const fields = decodeFields(pbMessage(pbVarint(1, 5), pbVarint(2, 83321), pbVarint(300, Number.MAX_SAFE_INTEGER)));
  assert.deepEqual(
    [varintOf(fields, 1), varintOf(fields, 2), varintOf(fields, 300)],
    [5, 83321, Number.MAX_SAFE_INTEGER],
  );
});

test("a length-delimited field and a nested message", () => {
  const fields = decodeFields(pbMessage(pbBytes(1, pbMessage(pbBytes(19, "gemini-4-hydrogen"), pbVarint(2, 0)))));
  const inner = messageOf(fields, 1);
  assert.deepEqual([textOf(inner, 19), varintOf(inner, 2)], ["gemini-4-hydrogen", 0]);
});

test("of a repeated field the accessors take the last value, and every value is kept in order", () => {
  const fields = decodeFields(pbMessage(pbVarint(1, 1), pbBytes(2, "a"), pbVarint(1, 2), pbBytes(2, "b")));
  assert.deepEqual([varintOf(fields, 1), textOf(fields, 2)], [2, "b"]);
  assert.deepEqual(fields.get(1), [1, 2]);
});

test("fixed64 and fixed32 fields are skipped", () => {
  const fields = decodeFields(pbMessage(pbFixed64(1), pbVarint(2, 7), pbFixed32(3), pbVarint(4, 8)));
  assert.deepEqual([...fields.keys()], [2, 4]);
});

test("an absent field is null", () => {
  const fields = decodeFields(Buffer.alloc(0));
  assert.deepEqual([varintOf(fields, 1), messageOf(fields, 1), textOf(fields, 1)], [null, null, null]);
});

test("what is not the wire format throws", () => {
  const broken = {
    "a truncated varint": bytes(0x08, 0x80),
    "a truncated tag": bytes(0x80),
    "a length past the end": bytes(0x0a, 0x05, 0x01),
    "a truncated fixed64": bytes(0x09, 0x01),
    "a truncated fixed32": bytes(0x0d, 0x01),
    "a varint longer than ten bytes": bytes(0x08, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x00),
    "a varint above 64 bits": pbVarint(1, 2n ** 64n),
    "field number 0": bytes(0x00, 0x01),
    "wire type 3": bytes(0x0b),
    "wire type 4": bytes(0x0c),
    "wire type 6": bytes(0x0e),
    "wire type 7": bytes(0x0f),
  };
  for (const [what, message] of Object.entries(broken)) assert.throws(() => decodeFields(message), what);
});

test("a varint above the safe integers is passed over, and throws only when it is read", () => {
  const fields = decodeFields(pbMessage(pbVarint(1, 2n ** 64n - 1n), pbVarint(2, 7)));
  assert.equal(varintOf(fields, 2), 7);
  assert.throws(() => varintOf(fields, 1));
  assert.throws(() => decodeFields(pbVarint(2 ** 29, 1)), "a field number beyond the format's");
});

test("text that is not UTF-8, and a field read as another kind, throw", () => {
  const fields = decodeFields(pbMessage(pbBytes(1, bytes(0xff, 0xfe)), pbVarint(2, 7)));
  assert.throws(() => textOf(fields, 1));
  assert.throws(() => messageOf(fields, 2));
  assert.throws(() => textOf(fields, 2));
  assert.throws(() => varintOf(fields, 1));
});
