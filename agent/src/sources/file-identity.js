// Telling one file from another, for the sources that list files and keep a
// resume point per file: however many paths, through symlinks or hard links,
// lead to a file, it is read once.

import { stat } from "node:fs/promises";

/** Which file a path leads to. bigint, as an inode need not fit in a number. */
export async function fileIdentity(path) {
  const { dev, ino } = await stat(path, { bigint: true });
  return `${dev}:${ino}`;
}

/**
 * Keeps in `byIdentity` one listing per file, of those one reached without a
 * symlink where there is one, so that the path listed does not depend on which
 * links lead to the file. `listed` says with `viaLink` how it was reached.
 */
export function keepUnlinked(byIdentity, identity, listed) {
  const kept = byIdentity.get(identity);
  if (!kept || (kept.viaLink && !listed.viaLink)) byIdentity.set(identity, listed);
}

/** A filter that passes an entry only the first time its `fileId` is seen. */
export function firstPerFile() {
  const claimed = new Set();
  return ({ fileId }) => {
    if (claimed.has(fileId)) return false;
    claimed.add(fileId);
    return true;
  };
}
