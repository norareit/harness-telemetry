// The reads of a Claude Code transcript (feature 0012): pure functions over
// parsed records, shared by the extractor and by `doctor`, so that `doctor`
// judges a call exactly as the extractor does.
//
// A call is a `tool_use` block of an assistant record named `Read`. Its result
// is the `tool_result` block of a later user record, whose `toolUseResult`
// holds the file. The call and its result may arrive in different syncs, so
// the calls still without a result are kept by the caller in `pending`, an
// object from the call's id to whether the call asked for a range.

const READ_TOOL = "Read";
const RANGE_INPUTS = ["offset", "limit", "pages"];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string";

/**
 * What one record says of reads: registers the calls of an assistant record in
 * `pending`, and for a user record returns, for each result that answers a
 * pending call, `{ call_id, outcome }`, with outcome `read` (and the fields of
 * the read: `session_id`, `ts`, `path`, `whole`, `chars`, `cwd`), `failed`,
 * `image`, `pdf` or `unrecognised`. A call answered leaves `pending`.
 *
 * Never throws: a record of another shape says nothing.
 */
export function scanRecord(record, pending) {
  if (!isObject(record) || !Array.isArray(record.message?.content)) return [];
  if (record.type === "assistant") {
    for (const block of record.message.content) {
      if (isObject(block) && block.type === "tool_use" && block.name === READ_TOOL && isText(block.id)) {
        pending[block.id] = isObject(block.input) && RANGE_INPUTS.some((name) => name in block.input);
      }
    }
    return [];
  }
  if (record.type !== "user") return [];
  const outcomes = [];
  for (const block of record.message.content) {
    if (!isObject(block) || block.type !== "tool_result" || !isText(block.tool_use_id)) continue;
    if (!Object.hasOwn(pending, block.tool_use_id)) continue;
    const askedForRange = pending[block.tool_use_id];
    delete pending[block.tool_use_id];
    outcomes.push({ call_id: block.tool_use_id, ...classifyResult(record, block, askedForRange) });
  }
  return outcomes;
}

function classifyResult(record, block, askedForRange) {
  if (block.is_error === true) return { outcome: "failed" };
  const result = record.toolUseResult;
  if (!isObject(result)) return { outcome: "unrecognised" };
  if (result.type === "image") return { outcome: "image" };
  if (result.type === "pdf" || result.type === "parts") return { outcome: "pdf" };
  if (result.type !== "text") return { outcome: "unrecognised" };

  const file = result.file;
  const counts = isObject(file) ? [file.numLines, file.startLine, file.totalLines] : [];
  const shaped = isObject(file) && isText(file.filePath) && isText(file.content) && counts.every(Number.isSafeInteger);
  if (!shaped || !isText(record.sessionId) || !isText(record.timestamp)) return { outcome: "unrecognised" };
  return {
    outcome: "read",
    session_id: record.sessionId,
    ts: record.timestamp,
    cwd: isText(record.cwd) ? record.cwd : null,
    path: file.filePath,
    whole: !askedForRange && file.startLine === 1 && file.numLines === file.totalLines,
    chars: [...file.content].length,
  };
}
