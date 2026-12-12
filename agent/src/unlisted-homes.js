// The homes that hold events and are not listed (feature 0019): the directories beside the homes the `homes` entries
// resolve to, and what a sync would record from each if it were listed. It reads and writes nothing else.
//
// The sync's own rules decide what is read: every candidate is appended to the configuration as a further home, so that
// `inputsFor`, each source's listing and each source's parser treat it as a listed one. A directory beside a listed
// home is as untrusted as a listed home.

import { readdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { databaseInHome, expandHomes, inputsFor, listInput } from "./homes.js";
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
  const candidates = unlisted(directories.flatMap(subdirectories), listed);
  const augmented = { ...config, homes: [...config.homes, ...candidates.map((home) => ({ home }))] };

  const found = new Map(candidates.map((home) => [home, {}]));
  for (const harness of harnesses) {
    for (const [home, count] of await countCandidates(harness, augmented, found)) found.get(home)[harness] = count;
  }
  const homes = [...found]
    .filter(([, events]) => Object.keys(events).length)
    .map(([home, events]) => ({ home, events }));
  return { directories, homes };
}

// One harness's events per candidate, only those with any. A file the device's own input or a listed home holds is
// not counted, nor one already counted for a candidate earlier in path order.
async function countCandidates(harness, augmented, candidates) {
  const inputs = inputsFor(harness, augmented);
  const claimed = new Set();
  for (const input of inputs.filter(({ home }) => !candidates.has(home))) {
    for (const { fileId } of await filesOf(harness, input)) claimed.add(fileId);
  }
  const counts = new Map();
  for (const input of inputs.filter(({ home }) => candidates.has(home))) {
    let events = 0;
    for (const file of await filesOf(harness, input)) {
      if (claimed.has(file.fileId)) continue;
      claimed.add(file.fileId);
      events += await countOf(file);
    }
    if (events) counts.set(input.home, events);
  }
  return counts;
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

// As `*` does, this leaves out a symlink to a directory. A directory that cannot be listed gives nothing.
function subdirectories(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(directory, entry.name));
  } catch {
    return [];
  }
}

// The directories no listed home is, by their real paths, in path order.
function unlisted(directories, listed) {
  const known = new Set(listed.map(realOrSame));
  return directories.filter((directory) => !known.has(realOrSame(directory))).sort();
}

function realOrSame(path) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
