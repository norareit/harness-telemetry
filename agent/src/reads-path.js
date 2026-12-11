// Where a read's path is relative to (feature 0012): the run's project
// directory, which is the repository root of the working directory recorded at
// the run's start, the directory itself where there is none or root detection
// is off.

import { isAbsolute, relative, resolve, sep } from "node:path";
import { projectRootOf } from "./project.js";

/** The project directory of a run that started in `start`. */
export function rootOf(start, detectRoot) {
  if (!start) return null;
  return detectRoot ? projectRootOf(start) : start;
}

/**
 * `file` relative to `base` when it lies under it, else absolute. A relative
 * `file` is resolved against `sessionDirectory` first. Symlinks are not followed.
 */
export function relativePath(base, file, sessionDirectory = null) {
  const absolute = isAbsolute(file) ? resolve(file) : resolve(sessionDirectory ?? sep, file);
  if (!base) return absolute;
  const path = relative(resolve(base), absolute);
  const inside = path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  return inside ? path : absolute;
}
