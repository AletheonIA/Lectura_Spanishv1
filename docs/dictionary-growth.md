# Dictionary availability and bounded growth

Implemented December 2, 2026. This is a feedback loop for **dictionary availability**, with separate safeguards for linguistic quality. It does not declare the dictionary finished or certify every meaning as correct.

## What was missing

The local dictionary service was reachable. Its selected frequency dataset nevertheless lacked four forms in the built-in example (`veranos`, `salíamos`, `enseñaba`, `doblado`) and eight in the latest saved reading. The corpus queue contained zero tokens: opening a reading never recorded its vocabulary needs, and expansion required manually running disconnected commands.

All those forms are attested in the retained bilingual source. They now return through both the dictionary service and the reader's `/api/translate` word path. The reader distinguishes dictionary availability from disabled contextual model translation.

## The loop

1. Opening or importing a reading records accent-sensitive vocabulary counts through `/api/dictionary` and `/v1/words/coverage`. Generated PDF page labels are excluded. Content-addressed ingestion prevents repeated openings from multiplying the same reading's counts. Raw reading text is not retained in the linguistic corpus; existing reader-document storage remains separate.
2. A local worker prioritizes missing forms in the built-in example and latest saved reading, then observed corpus misses by occurrence count, then missing frequent forms in the pinned subtitle reference. It also follows attested linked lemmas.
3. Definitions come from the retained English Wiktionary/Kaikki snapshot, not from the passage's contextual translation. Both retained source files must pass their SHA-256 checks. The existing conservative converter preserves alternate analyses, accents, source links, qualifiers, and labeled base meanings. Unsupported records stay unresolved rather than receiving guesses.
4. Linguistic regression tests run before source-derived entries are promoted. Imports use batches of at most 25 forms. Every batch is read back and compared exactly, including grammatical alternatives and definition order. A mismatch quarantines that batch from normal lookup.
5. Coverage is measured again after each batch. The worker stops importing on target attainment, exhausted supported source evidence, diminishing returns, an error, or its per-run budget. It checks again when new reading needs arrive. Unknown-source and diminishing-return pauses are retained while needs, policy, source, converter, and dictionary remain unchanged.

All growth remains local and makes **zero model calls**. Generated entries are not silently promoted. Source-backed automatic validation uses the existing reviewed-entry serving path; it is explicitly not individual human review. Independent source groups and existing quarantines for a form/source are preserved; the worker cannot silently re-promote an entry that was withheld from normal lookup.

## Provisional stopping criteria

Configuration lives in [dictionary-growth-policy.json](../data/dictionary-growth-policy.json):

| Factor | Current checkpoint | Reason / limitation |
| --- | --- | --- |
| Required examples | 100% lookup coverage of the built-in example and latest saved reading | The immediately visible reading must be a useful baseline. A source gap blocks this target and is reported. |
| Observed reading corpus | At least 98% token-weighted availability | Prioritizes words the learner actually encounters, including repeat occurrences. This is an engineering target, not a comprehension or accuracy score. |
| Broader frequency reference | At least 95% token-weighted availability on the retained subtitle list | Prevents stopping after memorizing only the example. Subtitles are a separate, domain-biased benchmark, not a balanced Spanish corpus. |
| Source and linguistic gates | Pinned integrity checks, structural validation, passing linguistic regressions, exact database round trips | Covers known failure modes, not all semantic errors. |
| Completeness warnings | Report analyses at the 20-meaning cap, ambiguous forms, base-only forms, and unresolved candidates | A successful lookup can still need better sense ordering, form-specific translations, or human review. |
| Bounded work | 2,000 new forms per pass; at most 25 per import | Each pass is reviewable and restartable. Budget-limited passes resume after five seconds; other checks use a five-minute interval. |
| Diminishing returns | Pause when 500 new forms add less than 0.05 percentage points to the reference and reading requirements already pass | Avoids growing indefinitely for a negligible measured benefit. New evidence or a policy change can reopen the work. |

The 98% reading checkpoint is informed by vocabulary-coverage literature, including [Schmitt, Jiang and Grabe (2011)](https://www.lextutor.ca/cover/papers/schmitt_etal_2011.pdf) and [Nation (2006)](https://doi.org/10.26686/wgtn.12552221.v1). Those studies concern learners' word knowledge and largely English-language materials. **Dictionary lookup availability is a different measure.** They do not establish that 98% dictionary coverage produces comprehension, nor that these thresholds are a Spanish standard. The separate 95% subtitle checkpoint is a provisional project choice.

Before treating a later dictionary release as high quality, add representative held-out Spanish readings across intended genres and a manually judged, form-specific accuracy set. Existing tests particularly protect accents, pronouns, contractions, grammatical ambiguity, reference resolution, sense qualifiers, and inherited-versus-direct meanings. More forms alone cannot close that remaining evaluation gap.

## Operation and visibility

`npm run dev:local` starts the dictionary worker with the reader. `--no-dictionary-growth` leaves the dictionary readable without starting growth. Stopping the local launcher stops its worker. The worker requires the retained source files under `.local/sources`; it does not download a replacement source or create API keys.

```sh
npm run dictionary:grow    # one bounded pass
npm run dictionary:watch   # monitor and repeat until the criteria stop imports
npm run dictionary:status  # live inventory and the latest growth checkpoint
npm run test:local-service # distinguishes disconnected, empty, and populated
```

The reader shows whether the dictionary is connected, its word-form count, current reading coverage, and missing-form count. It rechecks every 30 seconds, so new imports become visible without a restart. Selecting a word always fetches current dictionary data.

Ignored local evidence:

- `.local/dictionary-growth-report.json`: latest metrics, policy, imported forms, review flags, unresolved candidates, and errors. Checkpoints are written atomically.
- `.local/dictionary-growth-runs.jsonl`: summaries across passes, including whether semantic accuracy was assessed (currently false).
- `.local/example-dictionary-audit.json`: full reader-API lookup checks for both examples.
- `.local/dictionary-growth.lock`: single-writer guard; an exited worker's lock is recovered after checking its process identity.

Transient local connection/server/JSON-response failures receive up to three bounded retries. Imports and corpus observations are idempotent. A persistent failure pauses growth and records an error; it does not disable existing dictionary lookups. The app's dictionary endpoints use the service token; administrative import credentials remain confined to the local worker.

## Verification

Regression tests use isolated SQLite storage and cover observed-count deduplication, immediate coverage improvement after import, reviewed-entry filtering, status authentication, size limits, token-weighted stopping criteria, quarantine on a failed round trip, checksum failure, local-only growth targets, and empty-versus-populated health reporting. Live checks confirmed every unique form in both example readings returns a word result through the actual reader API. These checks establish availability and the controlled growth mechanism; semantic quality is still reported separately.

The initial run grew the dictionary from **11,048 to 22,248 forms**, with **31,304 analyses and 102,387 definitions**. It stopped at **95.0018%** weighted availability on the retained subtitle list. Both required readings and the observed 252-token/157-form corpus reached 100% availability. All 62 unique built-in-example forms and all 111 unique saved-reading forms passed the reader API audit; local p95 lookup times in that check were 56 ms and 41 ms respectively. Timings are observations on this machine, not a performance guarantee.

The 52-test local suite, root/service type checks and production build pass. Lint has no errors and one existing reader-save effect dependency warning. Source-backed imports survived a local-service restart. No paid model requests were used for dictionary growth.
