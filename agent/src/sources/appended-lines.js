// The lines added to an append-only file since the previous run, resumed from a
// stored (inode, byte offset) cursor. Shared by the sources that read JSONL.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

const NEWLINE = 0x0a;

/** For reading a file in full without touching any stored cursor. */
export const NO_CURSORS = { getFileCursor: () => null, setFileCursor: () => {} };

/**
 * Each new line of `path`, as `{ line, offset, complete }`: `offset` is the byte
 * offset of the line's first byte, and `complete` is false only for a last line
 * that the file, as `stat` saw it, does not end in a newline. `full` ignores the
 * stored cursor. The file is read no further than the size `stat` saw: what a
 * harness appends meanwhile is the next run's.
 *
 * A store that has `startedFrom(offset)` is told where reading starts, 0 when the cursor was discarded.
 *
 * The cursor is stored once the generator has run to the end, and never advances
 * past such an unterminated line, so the next run reads it again.
 */
export async function* readAppendedLines({ store, path, full }) {
  const st = await stat(path);
  const cursor = full ? null : store.getFileCursor(path);

  let offset = 0;
  if (cursor && cursor.inode === st.ino && cursor.offset <= st.size) {
    offset = cursor.offset;
  }
  // The one decision on where reading starts, which a store that keeps more than the cursor follows.
  store.startedFrom?.(offset);
  if (offset === st.size) return; // nothing new

  // Split on the bytes, so that offsets are those in the file. node:readline
  // would also end a line at U+2028 and U+2029, which JSON may hold unescaped.
  let pieces = []; // of the line being read
  for await (const chunk of createReadStream(path, { start: offset, end: st.size - 1 })) {
    let start = 0;
    for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
      const bytes = Buffer.concat([...pieces, chunk.subarray(start, end)]);
      yield { line: textOf(bytes), offset, complete: true };
      offset += bytes.length + 1;
      pieces = [];
      start = end + 1;
    }
    pieces.push(chunk.subarray(start));
  }
  const unterminated = Buffer.concat(pieces);
  if (unterminated.length) yield { line: textOf(unterminated), offset, complete: false };

  store.setFileCursor(path, { inode: st.ino, offset, size: st.size });
}

function textOf(bytes) {
  return bytes.toString("utf8").replace(/\r$/, "");
}
