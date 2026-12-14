# A pricing test that depends on the clock

## Context

A run of the agent's tests now and then fails on one test that has nothing wrong with it. Whoever sees it has to find
out
each time that the change under test is not the cause.

## Observed behavior

The test `fromCatalogCost: a converted cost prices an event exactly like the flat one, tier included` of
`pricing.test.js` fails at random. Run by itself it failed 13 of 60 times on the desktop client. The two valuations it
compares differed only in `priced_at`, by one millisecond.

## Expected behavior

The test passes whenever both valuations are the same but for the moment they were made.

## Steps to reproduce

Run the test by itself 60 times, with `node --test --test-name-pattern="a converted cost prices an event exactly"` and
its file. To make it fail on every run, preload a module that replaces `Date` by one whose every reading is at least a
millisecond later than the one before.

## Root cause

`Pricing.price` stamps each valuation with the time it was made, as it should. The test makes two valuations one after
the other and compares them whole, `priced_at` included, so it fails when a millisecond passes between the two.

## Fix

The clock stands still in that test, by the mock timers of Node's test runner, for `Date` alone. Both valuations then
hold the same time. In a copy with that fix, the test passed 60 of 60 times.

## Requirements

1. The test passes also where every reading of the real clock is later than the one before.
2. It still compares the two valuations whole, every field included.
3. No other test and no code of the agent changes.

## Decisions

* **Supported usage**: the agent's suite, run by a developer, an agent or the orchestrator, on a Node version the agent
  supports. The mock timers for `Date` are in all of them.
* **The clock is stopped rather than `priced_at` left out of the comparison.** Leaving it out would need a list of what
  is not compared, and the test would no longer see a valuation without the field.
* **The corrected test is the regression test.** A test of its own would test a test. That it no longer depends on the
  clock is shown once, with the preloaded module of the steps to reproduce, and logged in the record.
* **It is the only such test.** With that module preloaded, the whole suite failed on this test alone, 1 of 741, in two
  runs.

## Non-goals

* Changing when or how a valuation is stamped

## Beyond the request

None.
