# Multiword selection repair — architecture

Planned December 4, 2026, before implementation. This integrates with the current reader, prepared-passage cache, bounded translation API, local dictionary, and request-generation guards.

## Findings from the current code

- DOM offsets are calculated inside `app/page.tsx`. Element-boundary selections can land on a paragraph or the reader itself; the current closest-token lookup then returns no offset. Pointer release outside the reader and native selection-handle changes are not reliably captured.
- A following click is suppressed whenever any reader selection exists, which can confuse a new word click with an earlier drag. Selection state is also tied to transient browser highlight rather than an explicitly normalized source range.
- Reader rendering silently slices each paragraph's token list at 5,000 items, leaving later source text unavailable to selection.
- `preparedSelection` accepts only a range wholly contained in one prepared chunk. A valid selection across prepared sentences therefore fails even when all translations already exist.
- An inseparable partial idiom or an unavailable alignment produces an error with no selected-span resolution path. The existing API already supports bounded multiword `mode: "selection"` requests, with context-aware cache keys, rate limits and budget controls.
- The local service is launched with model requests off by default. An existing project API key is present, but the service has no `.dev.vars` file. The user authorized reusing the existing key for the working preview and a small live test.

## Planned integration

1. **Selection capture:** extract DOM-to-source mapping into a small module. Support text-node, element, paragraph and reader boundaries, clamp overlapping selections to the reader, and normalize range and selected text together. Capture mouse, keyboard and native selection changes after the browser has updated its range. Preserve a drag through the following click, while allowing a deliberate subsequent word click.
2. **Prepared projection:** project a selected span through each intersecting prepared chunk in source order. Join already-natural English excerpts, preserving English word order within each chunk. Verify that gaps contain no omitted source words. Reuse whole chunks and separable partial alignments without another translation request.
3. **Selected-span resolution:** wait for applicable passage preparation where useful. If projection is unavailable, use the existing bounded selection endpoint for the selected Spanish span only. Supply a context window that includes that occurrence. Keep the 40-word/500-character selection limit and 2,000-character context cap. Never assemble natural translation from dictionary glosses.
4. **State and concurrency:** store the normalized source range as selection identity. Resolve prepared data first, then a context-specific selection cache, then a cancellable request. New selections, text replacement and returning to the passage invalidate previous work and detail responses. Repeated retries keep the selected range.
5. **Availability:** keep explicit offline/unconfigured errors and independent word lookup. Enable live translation only through the explicit online launcher, using the authorized existing credential without logging or committing it. Preserve rate limits, daily spend caps and persistent service caches.
6. **Presentation:** retain the existing pane, word cards and “Understand this grammar.” Distinguish preparation, selected-span translation and unavailable states; keep the selected text visible while resolving it. Render all reading text rather than silently dropping a paragraph suffix.

## Verification plan

- Unit checks: canonical ranges, bounds, repeated occurrences, prepared projection across complete/partial chunks, missing-chunk gaps, English reordering, idioms, limits and cancellation.
- Playwright checks in the requested Cloud environment: forward/backward drag, release outside the reader, paragraph boundaries, repeated phrases, keyboard selection, rapid replacement, delayed responses, retry, word click after drag, long paragraphs, and a narrow viewport.
- Successful controlled responses test concurrency and request counts; a small live test with the authorized key checks the real provider route separately. Do not label controlled fixtures as live translation evidence.
- Run the local regression suite, root/service type checks, lint and production build. Refresh the running site and produce a report with observed results and remaining limitations.

## Environment dependency

This chat currently exposes a local Windows workspace and Windows Playwright browser. The user chose to attach or move to a Cloud environment. Cloud browser execution and verification must wait for that attachment; local browser observations cannot be described as Cloud results. Never copy env files, credentials, reader documents or the local dictionary database into a Cloud workspace as part of a source-code transfer.

## Live-test spending constraint

The user authorized reuse of the existing project credential and set a **$1 total maximum**. No paid test may start before enforcement exists. The online preview must use a persistent, named request-budget account in D1. Before each provider call, reserve a conservative upper bound based on the serialized request size, a protocol allowance, pinned model prices, and a hard output-token limit. Admission is an atomic database update against the remaining budget; concurrent calls share the same account. Settle known usage after a response and conservatively retain/charge the reservation when usage is unknown. A restart must not reset the account. Disable paid embedding retrieval while this task budget is active. Most checks use controlled responses; report recorded live usage separately from fixtures.

Allocate at most **$0.10** to the independent local service-handler check (`multiword-selection-2026-12-04-local`), leaving at most **$0.90** for a separately named Cloud verification account. Their caps sum to $1 even if both databases are running. Never start the Cloud preview with an additional $1 budget or copy a local secret file there. `scripts/check-multiword-provider.mjs` executes three fixed live cases through the service handler, records results and budget state locally, and makes no browser/Cloud verification claim.
