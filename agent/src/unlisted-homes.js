// The homes that hold events and are not listed (feature 0019): the directories beside the homes the `homes` entries
// resolve to, and what a sync would record from each if it were listed. It reads and writes nothing else.
//
// The sync's own rules decide what is read: each candidate in turn is appended to the configuration as a further home,
// so that `inputsFor`, each source's listing and each source's parser treat it as a listed one. A directory beside a
// listed home is as untrusted as a listed home.

import nodeFs from "node:fs";
import { dirname, join } from "node:path";
import { databaseInHome, expandHomes, inputsFor, listInput, realOrSame, subdirectories } from "./homes.js";
import { countConversationEvents, conversationsOf } from "./sources/antigravity.js";
import { countHomeEvents, listTranscripts } from "./sources/claude-code.js";
import { listRollouts, summarizeHomeRollout } from "./sources/codex.js";
import { fileIdentity } from "./sources/file-identity.js";
import { readIndex, sessionMeta, sessionsOf, summarizeHomeSession } from "./sources/junie.js";
import { countHomeDatabaseEvents } from "./sources/opencode.js";

// Per harness, the files a sync reads of one input of `inputsFor`, each as `{ fileId, count }`: `fileId` tells one
// file from another whichever path leads to it, and `count()` is the number of events a sync into an empty store
// records from it.
const FILES_OF = {
  "claude-code": async (input) => {
    const paths = await listInput(input, listTranscripts);
    return identified(paths, (path) => () => countHomeEvents(path));
  },

  opencode: async (input) => {
    // The device's own database is no home's, so it takes no check of one.
    if (input.home && !databaseInHome(input.home, input.path)) return [];
    return identified([input.path], (path) => () => countHomeDatabaseEvents(path));
  },

  junie: async (input) => {
    const index = await readIndex(input.path, input.home);
    const sessions = await sessionsOf(input);
    return sessions.map((session) => ({
      fileId: session.fileId,
      count: async () => {
        const meta = await sessionMeta(session, index, input.home);
        return (await summarizeHomeSession(session, meta)).events;
      },
    }));
  },

  codex: async (input) => {
    const rollouts = await listInput(input, listRollouts, (rollout) => rollout.path);
    return rollouts.map(({ fileId, realPath }) => ({
      fileId,
      count: async () => (await summarizeHomeRollout(realPath)).events,
    }));
  },

  antigravity: async (input) => {
    const conversations = await conversationsOf(input);
    return conversations.map((conversation) => ({
      fileId: conversation.fileId,
      count: () => countConversationEvents(conversation),
    }));
  },
};

// Those of `paths` that lead to a file, each with its identity and its count.
async function identified(paths, countOf) {
  const files = [];
  for (const path of paths) {
    try {
      files.push({ fileId: await fileIdentity(path), count: countOf(path) });
    } catch {
      // Not there, or not to be reached: nothing a sync reads.
    }
  }
  return files;
}

/**
 * The unlisted homes of a configuration, counting the events of `harnesses` only.
 *
 * @returns {Promise<{directories: string[], homes: {home: string, events: Object<string, number>}[]}>} `directories`
 *   are those looked in. `homes` are the unlisted ones with at least one event, in path order, each with its count per
 *   harness that has any, in the order of `harnesses`.
 */
export async function findUnlistedHomes(config, harnesses) {
  const listed = expandHomes(config.homes).map(({ home }) => home);
  const directories = [...new Set(listed.map((home) => dirname(home)))].sort();
  const candidates = unlisted(directories.flatMap(directoriesIn), listed);

  const found = new Map(candidates.map((home) => [home, {}]));
  for (const harness of harnesses) {
    // The device's own input and the listed homes' are the same for every candidate, so each is listed once.
    const filesByHome = new Map();
    const filesIn = (input) => {
      if (!filesByHome.has(input.home)) filesByHome.set(input.home, filesOf(harness, input));
      return filesByHome.get(input.home);
    };
    for (const home of candidates) {
      // Alone, so that no candidate hides another.
      const augmented = { ...config, homes: [...config.homes, { home }] };
      const count = await countCandidate(inputsFor(harness, augmented), home, filesIn);
      if (count) found.get(home)[harness] = count;
    }
  }
  const homes = [...found]
    .filter(([, events]) => Object.keys(events).length)
    .map(([home, events]) => ({ home, events }));
  return { directories, homes };
}

// The events a sync would record from a candidate that it does not read already, given the inputs of one harness with
// the candidate listed. Not counted is a file that an earlier input holds, which the sync gives it to, and one that a
// sync reads today from a listed home after it.
async function countCandidate(inputs, candidate, filesIn) {
  const at = inputs.findIndex(({ home }) => home === candidate);
  if (at < 0) return 0;
  const claimed = new Set();
  for (const input of inputs.slice(0, at)) {
    for (const { fileId } of await filesIn(input)) claimed.add(fileId);
  }
  let events = 0;
  for (const file of await filesIn(inputs[at])) {
    if (claimed.has(file.fileId)) continue;
    claimed.add(file.fileId);
    const count = await countOf(file);
    if (count && !(await isRead(file.fileId, inputs.slice(at + 1), filesIn))) events += count;
  }
  return events;
}

// Whether a sync reads the file from one of `inputs`, which follow one another as the sync takes them. The first that
// holds it decides: a source that reads a file once gives it to that input, whether or not it gets an event there.
async function isRead(fileId, inputs, filesIn) {
  for (const input of inputs) {
    const held = (await filesIn(input)).find((file) => file.fileId === fileId);
    if (held) return (await countOf(held)) > 0;
  }
  return false;
}

// An input or a file that cannot be read gives nothing, and the others are still counted.
async function filesOf(harness, input) {
  try {
    return await FILES_OF[harness](input);
  } catch {
    return [];
  }
}

async function countOf(file) {
  try {
    return await file.count();
  } catch {
    return 0;
  }
}

function directoriesIn(directory) {
  return subdirectories(nodeFs, directory).map((name) => join(directory, name));
}

// The directories no listed home is, by their real paths, in path order.
function unlisted(directories, listed) {
  const real = (path) => realOrSame(nodeFs, path);
  const known = new Set(listed.map(real));
  return directories.filter((directory) => !known.has(real(directory))).sort();
}
