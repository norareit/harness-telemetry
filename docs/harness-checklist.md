# Checklist for harness sources

A unit that adds or changes a harness source answers every item below in its spec, or says why an item does not apply
to that source. The specifier writing such a unit and the reviewer reviewing it hold it against this list. An item
that the spec neither answers nor declares not to apply is a gap in the spec.

The list asks what a spec answers and does not say what the answer is. Each item names the history plans and units it
was learned from, as `history-NNN` for `changes/history-NNN-*` and `NNNN` for a unit.

1. **Where the usage lives.** Which files or tables hold usage, nested ones included, such as the transcripts of
   subagents, and how they are listed. Does `doctor` list them with the same function as the extractor?
   (history-001, history-006, 0004)
2. **What one event is.** What is the grain of the records, does usage repeat across records, and what is the dedupe
   key? (history-001, 0004)
3. **Records that differ for one request.** Can records of one request carry different usage, as while a response
   streams, and which one gives the event? What happens to an event already stored from an earlier, smaller one?
   (0004)
4. **Identity.** Where do `session_id` and `message_id` come from? Do they stay the same across a re-read, a
   `backfill` and a conversion of the harness's format? The key holds neither project nor device, so what happens
   when two homes hold the same message? (history-018, history-025)
5. **Token mapping.** What maps to input, output without reasoning, reasoning (separate from output or folded into
   it), cache read, and cache write per TTL? What does a missing counter mean? (history-001, history-002)
6. **Records that are not usage.** How are pseudo-models, requests the provider rejected with zero tokens, compaction
   calls and rows of other roles treated? (history-001, history-024, history-025)
7. **Provider and model.** Which provider and model ids does the price table key on, how do model names that carry a
   tier or variant map to it, and is the harness's own cost figure usable? (history-001, history-022, history-023,
   history-025)
8. **Billing and price.** What is the `billing` of the source, which price table prices it, is it priced once at
   ingest, and what is the override where the table has no entry? (history-001, history-002, history-004,
   history-022)
9. **Timestamp.** Which field gives `ts`, and does a re-read give the same value, so that the event is not reported
   as changed? (history-025)
10. **Project.** How is the recorded working directory resolved to a repository root under the rule of the other
    sources, including a directory gone by the time of the sync and a worktree? (history-008, history-014,
    history-015, history-017)
11. **Agent and sidechain.** Where do `agent` and `is_sidechain` come from? (history-001, 0004)
12. **Incremental reading.** What is the cursor or watermark per file or database? Are the files only appended to,
    and what happens to a line not yet complete? Is there one cursor per physical file when more than one path
    reaches it? Does the first sync after the change read what is already on disk? (history-001, history-005,
    history-018, 0004)
13. **Retention.** Does the harness delete its own files, and after how long? (history-001, 0004)
14. **Versions of the format.** How is a change of the harness's format or schema detected, how are both read during
    a conversion, and how is nothing counted twice? (history-025)
15. **Reading while the harness writes.** Is the read safe against a running harness, as a read-only open?
    (history-001, history-018)
16. **Extra homes and untrusted input.** Is the source read in every extra home? Is a file read only when its real
    path lies in the home and it is a regular file? Does a record pass the shape check before it takes part in the
    dedupe? Which project do a home's events get, and is the same input reached twice read once? (history-018, 0004)
17. **Credentials in the data.** Do the harness's files hold logins, so that a copy of a home must stay private?
    (history-025)
18. **`doctor`.** Which check does the source get, and is there a reconciliation against a rollup where the harness
    keeps one? (history-001, history-006, history-025)
19. **Configuration.** What is the source's entry under `sources`, with `enabled`, its path and `billing`, and do they
    apply to the homes too? (history-018)
20. **Tests and verification.** Are there unit tests that touch no real home and pass with an empty `HOME`, a
    regression test that fails before the change, and a check against a copy of real data rather than the live
    installation? (history-005, history-025, 0004)
21. **README.** What does the README state about the source: where it reads, the key, the mapping and its limits?
    (history-018, history-025)
