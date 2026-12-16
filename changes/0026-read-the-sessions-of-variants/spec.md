# 0026 Read the sessions of AgentRite's variants

## Context

AgentRite's unit 0181 gives each variant of a unit that runs in its sandbox a directory of its own,
`<data>/agentrite/<project>/variants/<branch>/`, each `/` of the branch written as `~`. It is laid out like a home and
holds the variant's sessions and its session trace. Runs that are not variants keep writing to
`<data>/agentrite/<project>/`, as before.

The entry `{ "home": "~/.local/share/agentrite/*" }` that "Extra homes" of the README gives reads the second and not the
first, so from the release of AgentRite that holds its unit 0181 the usage and labels of variants are missing. An entry
for one project, `{ "home": "~/.local/share/agentrite/finrite/variants/*", "project": "finrite" }`, reaches its
variants today, but has to be added for every project. An entry `~/.local/share/agentrite/*/variants/*` reaches every
variant, but files each under the name of its home directory, the variant's branch, since no one `project` names every
project. `doctor`'s "unlisted homes" check names none of them, since they are below the listed homes and not beside one.

## Requirements

- R1: The `project` of a `homes` entry may be `*`, which stands for the name of the directory that the first `*` of the
  entry's `home` matched. With `{ "home": "~/.local/share/agentrite/*/variants/*", "project": "*" }`, the usage of each
  variant, and with `features.units` the labels of its trace, are filed under the name of its project's directory, the
  project that `{ "home": "~/.local/share/agentrite/*" }` files that project's other usage under
- R2: "Extra homes" of the README gives the entry for variants beside `~/.local/share/agentrite/*` in its example, says
  what `project` `*` does, and says that the second entry is where an AgentRite sandbox writes the sessions of a
  variant, from the release that holds its unit 0181. It also says that on each device the installation is updated to
  a version that holds this unit before the entry is added to `config.json`, since an older version files the usage of
  every variant under the project `*`, and a later sync does not move it
- R3: Unit tests that touch no real home and pass with an empty `HOME` cover: two projects with a variant each, whose
  usage and labels are filed under their projects, with the variant the trace names; and a `project` that is not `*`,
  which is used as before

## Decisions

- The supported usage is a device that runs AgentRite's sandbox from the release that holds its unit 0181, with the
  homes listed as the README's example lists them. A variant's directory is untrusted, as every extra home is, and the
  rules of "Extra homes" on reading it hold unchanged
- `project` `*` is a rule of the `homes` entries, and the reading of a home still knows nothing about AgentRite, so it
  needs no feature flag. Rejected: reading `variants/*` under every listed home behind `features.units`, which teaches
  the homes AgentRite's layout; and an entry per project, which works today and is forgotten for the next project
- This unit is approved only once AgentRite's unit 0181 is implemented, and its layout is checked against "Where things
  are kept on the host" of that release's `SANDBOX.md` first, since the plan and the review of unit 0181 may still
  change it
- An entry whose `project` is `*` and whose `home` holds no `*` is outside the supported usage: what it files its usage
  under is not stated, and no test covers it. No device needs it, and the README gives no such entry
- Usage of variants run before that release is in the project's directory, and stays filed as it was

## Non-goals

- Telling the usage of a variant from that of its project's other runs by its home. Every event records its home, and
  the label of a variant names it
- Changing the configuration of a device, which the human does on every device that runs AgentRite's sandbox, once
  the release is in use and that device's installation holds this unit

## Beyond the request

1. `doctor`'s "unlisted homes" check also names a directory under `variants/` of a listed home that holds events and is
   not listed. Cost: the check learns AgentRite's layout, behind `features.units`, and its tests. Without it, a device
   whose configuration has no entry for variants misses their usage until someone notices, as the homes that unit 0019
   was made for were missed
