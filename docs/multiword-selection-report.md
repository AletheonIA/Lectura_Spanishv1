# Multiword selection repair — work report

December 4, 2026. **Implementation and local checks are complete; requested Cloud browser verification is pending Cloud attachment.** The architecture was recorded before implementation in [multiword-selection-architecture.md](multiword-selection-architecture.md).

## Implemented

- Extracted DOM range mapping into `app/reader-selection.ts`, including element, paragraph, reader and nested-text boundaries. Selections overlapping the reader are clipped to its source text.
- Added mouse/touch/keyboard selection handling in `app/use-reader-selection.ts`. Pointer release outside the reader is captured; the click following a drag is consumed without blocking a deliberate subsequent word click. Canonical source range and selected text are normalized together.
- Removed the 5,000-token paragraph truncation and memoized tokenization. The reading suffix remains rendered and selectable.
- Extended prepared translation projection across consecutive sentences and paragraphs, while rejecting gaps containing unprepared words. Natural English order, sentence separators and paragraph breaks are preserved. No dictionary-gloss concatenation is used.
- Added `app/use-span-translation.ts` and `app/selection-translation.ts`: reuse prepared translation first, then a context-specific span cache, then the existing bounded selection API when an inseparable/unsupported alignment requires an exact-span translation. Retried requests keep the selection; cancellation and source identity guard against stale results.
- Kept single-word lookup, dictionary growth, dictionary cards, and “Understand this grammar” separate. Offline, missing-configuration and spending-limit states remain explicit.
- Improved the shared alignment prompt after a live check exposed unnatural adjective order. Alignment must follow a natural translation, with English reordering demonstrated explicitly. Updated cache revisions prevent reuse of earlier aligned results under the new instructions.

## Spending control

The user authorized the existing key and a **$1 total maximum**. Migration `0005_request_budget.sql` adds persistent named accounts. Each provider call reserves a conservative input/output upper bound with an atomic database update, then settles known usage. Unknown usage consumes its maximum allowance; a crashed process leaves its reservation held. Concurrent requests and restarts cannot reset the account. Budgeted requests reject unpriced models and excessive output, and paid embedding retrieval is disabled.

The independent local service phase has a **$0.10** cap (`multiword-selection-2026-12-04-local`). A future Cloud phase is limited to **$0.90** under `multiword-selection-2026-12-04-cloud`. These caps sum to $1 across separate machines. The online launcher reads an authorized existing env file without copying its key into arguments, logs, browser variables, or another env file.

Prices used by the guard were checked against the [official GPT-5.4 mini model page](https://developers.openai.com/api/docs/models/gpt-5.4-mini). The ledger is a conservative usage estimate, not an invoice.

## Verified locally

- **60 regression tests passed.** They cover source-range normalization, repeat occurrences, context bounds, prepared projection across sentences/paragraphs, missing chunks, English reordering, inseparable spans, selected-span response validation, cancellation, dictionary behavior, and budget admission/settlement/persistence.
- Root and translation-service type checks passed. Lint has no errors and one existing reader-save effect dependency warning. Production build passed with existing Vinext dynamic-import warnings.
- Live provider/service-handler checks returned “The red house is big,” “The bank is closed,” and “to study” for the bounded contextual selection `que estudiar`. Prepared results projected across paragraphs successfully. A repeat check used persistent cached results with zero additional provider cost.
- **Cumulative recorded live usage: $0.010275; outstanding reservations: $0.** This includes the earlier two-call check that exposed unnatural word order. Full evidence is in the ignored `.local/multiword-live-test-report.json` and persistent request-budget account.
- The running local site has the updated source/build. The default local launcher remains offline unless explicitly started with `--online`; this report does not claim every uncached phrase can translate offline.

These are service/unit/build checks. They do **not** establish that the new DOM event handling has passed the requested real Cloud browser interaction matrix.

## Required Cloud completion

The user chose to attach or move to a Cloud environment. This chat still exposes only the local Windows workspace/browser and no Cloud executor. No Cloud site, Cloud browser result, or Cloud screenshot has been fabricated.

After the Cloud environment is attached:

1. Restore the prepared source snapshot if the checkout lacks the local changes. It excludes credentials, reader documents, learning events and local database files. It includes a source-only export of the 22,248 licensed dictionary forms and attribution so the existing dictionary coverage can be restored separately.
2. Configure the authorized credential securely in that environment; do not transfer a local env file through the source snapshot. Start the integrated preview with `--online --budget 0.90 --budget-id multiword-selection-2026-12-04-cloud`. Import `data/cloud-dictionary-bootstrap/lexicon.jsonl` through the existing local corpus CLI if the new dictionary is empty.
3. Use the requested Playwright workflow to verify forward/backward drag, pointer release outside the reader, element/paragraph boundaries, keyboard/touch selection changes, word click after drag, repeated phrases, rapid replacement and stale responses, retry, long paragraphs, narrow viewport and cross-section prepared reuse. Use controlled responses for most cases and keep live checks within the remaining Cloud cap.
4. Refresh the Cloud preview, capture actual browser evidence, and append the Cloud URL, results and combined cost here before marking the task fully complete.
