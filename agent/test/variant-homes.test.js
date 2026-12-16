// variant-homes.test.js: a sync of the homes of AgentRite's variants, listed with the two entries of the README's
// example, in process (unit 0026).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ccSession, ccTurn, inProcessArea, traceLine, writeTrace } from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);

const { runSync } = await import("../src/sync.js");

const data = join(area.root, "agentrite");

const VARIANTS = [
  { project: "alpha", branch: "feature-0001-a--opus", variant: "opus", session: "sess-a", request: "req-a" },
  { project: "beta", branch: "feature-0002-b--sol", variant: "sol", session: "sess-b", request: "req-b" },
];

function fillVariant({ project, branch, variant, session, request }) {
  const home = join(data, project, "variants", branch);
  ccSession(home, [ccTurn(request, { sessionId: session })], session);
  writeTrace(home, [traceLine({ session, variant })]);
}

const byProject = (rows, pick) => rows.map(pick).sort((left, right) => (left.project < right.project ? -1 : 1));

test("a sync files the usage and labels of each variant under its project's directory name", async () => {
  area.writeConfig({ homes: [{ home: join(data, "*") }, { home: join(data, "*", "variants", "*"), project: "*" }] });
  VARIANTS.forEach(fillVariant);
  await runSync({ noShip: true });
  assert.deepEqual(byProject(area.events(), ({ project, session_id }) => ({ project, session_id })), [
    { project: "alpha", session_id: "sess-a" },
    { project: "beta", session_id: "sess-b" },
  ]);
  assert.deepEqual(byProject(area.labels(), ({ project, session_id, variant }) => ({ project, session_id, variant })), [
    { project: "alpha", session_id: "sess-a", variant: "opus" },
    { project: "beta", session_id: "sess-b", variant: "sol" },
  ]);
});
