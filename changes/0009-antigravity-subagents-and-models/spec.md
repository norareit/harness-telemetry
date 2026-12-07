# Read Antigravity subagents and models other than Gemini

## Context

Unit 0003 reads Antigravity CLI (`agy`) usage. Every generation its data held used `gemini-4-hydrogen`, and no
conversation ran a subagent, so it leaves both cases as known limits: a subagent's generations are recorded as the
main agent's, and a row of another model that is laid out otherwise fails its `doctor` check. The maintainer will use
Antigravity more once they have a Gemini subscription, and this unit takes the two cases up then.

What is known so far, from the data of unit 0003:

* The `agy` system prompt offers the tools `invoke_subagent`, `define_subagent` and `send_message`, so Antigravity
  can run subagents
* A conversation database has a table `parent_references`, empty in every conversation seen
* Field 20 of a generation holds the entries `cascade_id`, `root_cascade_id`, `used_claude`, `used_non_gemini_model`
  and `trajectory_source`. In every generation seen, `cascade_id` and `root_cascade_id` were both the conversation's
  id, `used_claude` and `used_non_gemini_model` were `false`, and `trajectory_source` was
  `CORTEX_TRAJECTORY_SOURCE_CLI`

## Requirements

1. A generation of a subagent is recorded with an `agent` that names the subagent and `is_sidechain` true, and under
   the `session_id` of the conversation that started it.
2. A generation of a model other than Gemini is recorded with its model name and the provider the name gives, and the
   `doctor` check of unit 0003 passes on it.

## Decisions

* **A unit of its own.** The cases cannot be tested without a Gemini subscription, and unit 0003 can count the usage
  already on disk without them.

## Non-goals

* Everything unit 0003 covers

## Open before approval

To be settled from conversations the maintainer runs, and folded into the requirements above before the spec is
approved:

1. Where a subagent's generations are written: in the parent's database, or in a database of their own that
   `parent_references` or `root_cascade_id` ties to the parent
2. How a subagent is named in the data, for `agent`
3. Whether a model other than Gemini, as `used_claude` suggests Claude is offered, writes the same `ModelUsageStats`,
   with its name in field 19 and the same token counters
4. Whether such a model counts cache reads inside or outside `input_tokens`

## Beyond the request

None
