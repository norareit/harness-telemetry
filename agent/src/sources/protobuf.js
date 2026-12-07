// A decoder of the protobuf wire format, as far as the Antigravity source needs
// it (feature 0003): varints and length-delimited fields, with the fixed-width
// ones skipped. By hand, because the agent depends only on `pg` and a protobuf
// library would need the .proto files, which Google does not publish. Without a
// schema a field is only its number and wire type, so the caller says what it
// expects, through the accessors, and anything else throws.

const VARINT = 0;
const FIXED64 = 1;
const LENGTH_DELIMITED = 2;
const FIXED32 = 5;
const FIXED_WIDTHS = { [FIXED64]: 8, [FIXED32]: 4 };
const MAX_VARINT_BYTES = 10;
const MAX_FIELD_NUMBER = 2 ** 29 - 1;

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// The varint at `offset`, and the offset after it. One above the safe integers
// comes out rounded: a negative int takes all 64 bits, and in a field nothing
// reads it must not fail the message, so `varintOf` is where it throws.
function readVarint(bytes, offset) {
  let value = 0;
  let scale = 1;
  for (let position = offset; position < offset + MAX_VARINT_BYTES; position++) {
    if (position >= bytes.length) throw new Error("protobuf: truncated varint");
    // The tenth byte has room for the one bit left of 64, and for no further byte.
    if (position === offset + MAX_VARINT_BYTES - 1 && bytes[position] > 1) break;
    value += (bytes[position] & 0x7f) * scale;
    if (bytes[position] < 0x80) return [value, position + 1];
    scale *= 128;
  }
  throw new Error("protobuf: varint above 64 bits");
}

function checkedEnd(bytes, start, width) {
  if (start + width > bytes.length) throw new Error("protobuf: field longer than its message");
  return start + width;
}

// The value of a field whose tag ends at `offset`, undefined for one that is
// skipped, and the offset after it.
function readValue(bytes, offset, wireType) {
  if (wireType === VARINT) return readVarint(bytes, offset);
  if (wireType === LENGTH_DELIMITED) {
    const [length, start] = readVarint(bytes, offset);
    const end = checkedEnd(bytes, start, length);
    return [bytes.subarray(start, end), end];
  }
  if (wireType in FIXED_WIDTHS) return [undefined, checkedEnd(bytes, offset, FIXED_WIDTHS[wireType])];
  throw new Error(`protobuf: unsupported wire type ${wireType}`);
}

/**
 * A message as a map from field number to the list of its values, in order: a
 * number for a varint, inexact above the safe integers, and a view of `bytes` for
 * a length-delimited field. Throws on what is not the wire format.
 */
export function decodeFields(bytes) {
  const fields = new Map();
  let offset = 0;
  while (offset < bytes.length) {
    const [tag, start] = readVarint(bytes, offset);
    const number = Math.floor(tag / 8);
    if (number === 0 || number > MAX_FIELD_NUMBER) throw new Error(`protobuf: field number ${number}`);
    const [value, end] = readValue(bytes, start, tag % 8);
    offset = end;
    if (value === undefined) continue;
    if (!fields.has(number)) fields.set(number, []);
    fields.get(number).push(value);
  }
  return fields;
}

// The last value of a field, as protobuf reads a singular one, or null.
function lastOf(fields, number, isKind) {
  const value = fields.get(number)?.at(-1) ?? null;
  if (value !== null && !isKind(value)) throw new Error(`protobuf: field ${number} has another wire type`);
  return value;
}

const isVarint = (value) => typeof value === "number";
const isDelimited = (value) => typeof value !== "number";

export function varintOf(fields, number) {
  const value = lastOf(fields, number, isVarint);
  if (value > Number.MAX_SAFE_INTEGER) throw new Error(`protobuf: field ${number} is above the safe integers`);
  return value;
}

export function messageOf(fields, number) {
  const bytes = lastOf(fields, number, isDelimited);
  return bytes === null ? null : decodeFields(bytes);
}

export function textOf(fields, number) {
  const bytes = lastOf(fields, number, isDelimited);
  return bytes === null ? null : UTF8.decode(bytes);
}
