// The reads of an OpenCode database (feature 0012): the classification of one
// tool part of the read tool, shared by the extractor and by `doctor`.
//
//   1.x: a row of `part` whose `data` is { type: "tool", tool: "read", callID,
//        state: { status, input: { filePath, offset?, limit? }, output,
//        attachments?, metadata: { truncated }, time: { end } } }. The output
//        starts `<path>…</path>` and `<type>file</type>`.
//   2.x: a row of `session_part` whose `data` is { type: "tool", name: "read",
//        time: { completed }, state: { status, input: { path, offset?, limit? },
//        content: [{ type: "text", text }, …], metadata: { truncated } } }. The
//        text starts `Read file ` or `Read directory `.
//
// These are the shapes of OpenCode 2.4.5. A changed format shows as
// `unrecognised`, which `doctor` names.

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string";

/**
 * `{ outcome, read? }` for one part: outcome `pending`, `failed`, `directory`,
 * `image`, `pdf`, `unrecognised` or `read`, with `read` holding `call_id`,
 * `ts` (epoch milliseconds), `path`, `whole` and `chars`. `part` is "v1" or
 * "v2", `data` the parsed `data` of the row and `callId` the call's id.
 */
export function classifyReadPart(part, data, callId) {
  const state = data?.state;
  if (!isObject(state)) return { outcome: "unrecognised" };
  if (state.status === "error") return { outcome: "failed" };
  // Only the statuses OpenCode uses for a call in flight say that it is incomplete.
  if (state.status === "pending" || state.status === "running") return { outcome: "pending" };
  if (state.status !== "completed") return { outcome: "unrecognised" };
  return part === "v1" ? classifyV1(state, callId) : classifyV2(state, data, callId);
}

function classifyV1(state, callId) {
  if (Array.isArray(state.attachments) && state.attachments.length) return { outcome: "image" };
  const output = state.output;
  if (!isText(output)) return { outcome: "unrecognised" };
  if (output === "Image read successfully") return { outcome: "image" };
  if (output === "PDF read successfully") return { outcome: "pdf" };
  const header = /^<path>[^\n]*<\/path>\n<type>(\w+)<\/type>/.exec(output);
  if (header?.[1] === "directory") return { outcome: "directory" };
  if (header?.[1] !== "file") return { outcome: "unrecognised" };
  return result(state, callId, { path: state.input?.filePath, chars: output, ts: state.time?.end });
}

function classifyV2(state, data, callId) {
  const content = Array.isArray(state.content) ? state.content : null;
  if (!content) return { outcome: "unrecognised" };
  if (content.some((item) => isObject(item) && item.type === "file")) return { outcome: "image" };
  const text = content
    .filter((item) => isObject(item) && item.type === "text" && isText(item.text))
    .map((item) => item.text)
    .join("");
  if (text.startsWith("Read directory ")) return { outcome: "directory" };
  if (!text.startsWith("Read file ")) return { outcome: "unrecognised" };
  return result(state, callId, { path: state.input?.path, chars: text, ts: data.time?.completed });
}

function result(state, callId, { path, chars, ts }) {
  if (!isText(path) || !path || !Number.isSafeInteger(ts) || !isObject(state.input)) return { outcome: "unrecognised" };
  const askedForRange = "offset" in state.input || "limit" in state.input;
  return {
    outcome: "read",
    read: {
      call_id: callId,
      ts,
      path,
      whole: !askedForRange && state.metadata?.truncated === false,
      chars: [...chars].length,
    },
  };
}
