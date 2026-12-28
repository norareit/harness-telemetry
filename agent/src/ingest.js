// What a re-read stores. The valuation of an event is that of plans/004 and the
// `project` of an event or a read is the stored one: it is filed under a project
// once, when it is first stored, and a re-read never moves it.
//
// The sources derive the project from the state of the device as it is now (the
// repository root of the recorded directory, the `homes` entry), which changes
// when a repository is renamed or deleted. The repair scripts change it on
// purpose, in the store and the archive, and cannot change what the harness's
// files record. Keeping the stored one here, where every source's events meet,
// means no source repeats the rule and a source added later gets it for free.

import { makeEvent } from "./record.js";
import { valueAtIngest } from "./valuation.js";

/**
 * @param {object} args
 * @param {object} args.raw      the event as a source yielded it
 * @param {object|null} args.stored  the stored event of the same key, or null
 * @returns {{ event: object, frozen: boolean }}
 */
export function ingestEvent({ raw, stored, pricing, billing, device }) {
  const { priced, frozen } = valueAtIngest({ stored, pricing, raw, billing });
  const project = stored ? stored.project : raw.project;
  // The stored home stays too, also where there is none: a sandbox that repeats the ids of another home's event would
  // otherwise move it into its own, where the labels of its trace apply to it. Only the pass of event-homes.js, which
  // reads the user's own home first, gives a stored event a home.
  const home = stored ? stored.home : raw.home;
  return { event: makeEvent({ ...raw, device, project, home, ...priced }), frozen };
}

/**
 * The read a re-read stores: under the project of the stored one, where there is one.
 *
 * @param {object} args
 * @param {object} args.raw      the read as a source yielded it
 * @param {object|null} args.stored  the stored read of the same key, or null
 */
export function ingestRead({ raw, stored, device }) {
  return { ...raw, device, project: stored ? stored.project : raw.project };
}
