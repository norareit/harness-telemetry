// The lines added to an append-only file since the previous run, resumed from a
// stored (inode, byte offset) cursor. Shared by the sources that read JSONL.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createInterface } from "node:readline";

/**
 * Each new line of `path`, as `{ line, offset, complete }`: `offset` is the byte
 * offset of the line's first byte, and `complete` is false only for a last line
 * that the file, as `stat` saw it, does not end in a newline. `full` ignores the
 * stored cursor. The file is read no further than the size `stat` saw: what a
 * harness appends meanwhile is the next run's.
 *
 * The cursor is stored once the generator has run to the end, and never advances
 * past such an unterminated line, so the next run reads it again.
 */
export async function* readAppendedLines({ store, path, full }) {
  const st = await stat(path);
  const cursor = full ? null : store.getFileCursor(path);

  let startOffset = 0;
  if (cursor && cursor.inode === st.ino && cursor.offset <= st.size) {
    startOffset = cursor.offset;
  }
  if (startOffset === st.size) return; // nothing new

  const endsWithNewline = await fileEndsWithNewline(path, st.size);
  const stream = createReadStream(path, { start: startOffset, end: st.size - 1, encoding: "utf8" });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  // A line is held back until the next one is read: only then is it known not to
  // be the last, which is the only one that can be incomplete.
  let consumed = startOffset;
  let held = null;

  for await (const line of rl) {
    if (held) yield { ...held, complete: true };
    held = { line, offset: consumed };
    // +1 for the newline that readline stripped.
    consumed += Buffer.byteLength(line, "utf8") + 1;
  }
  if (held) yield { ...held, complete: endsWithNewline };

  // If the file does not end in a newline, the last "line" may be a partial
  // record still being written. Roll the cursor back to before it.
  // `consumed` counts a newline the last line may not have had.
  const finalOffset = held && !endsWithNewline ? held.offset : Math.min(consumed, st.size);

  store.setFileCursor(path, {
    inode: st.ino,
    offset: finalOffset,
    size: st.size,
  });
}

async function fileEndsWithNewline(path, size) {
  if (size === 0) return true;
  return new Promise((resolve, reject) => {
    const s = createReadStream(path, { start: size - 1, end: size - 1 });
    let byte = null;
    s.on("data", (c) => (byte = c[0]));
    s.on("end", () => resolve(byte === 0x0a));
    s.on("error", reject);
  });
}
