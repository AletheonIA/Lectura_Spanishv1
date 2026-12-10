# Lectura: Translation and Selection Brief

**Purpose:** A living handoff for a stronger model to plan and implement Lectura's translation and word-selection behavior. Add new ideas and decisions here as the work evolves.

**Current status (2026-12-02):** The translation flow now follows the latest direction below: opening/restoring text, pasting text, or importing a PDF starts bounded passage preparation. Single-word selections use standalone dictionary lookup; multiword selections reuse prepared natural translation and alignment. General contextual generation still requires enabled model access or a matching cached passage result. No visual redesign was performed.

**Repair in progress (2026-12-04):** [Multiword selection architecture](multiword-selection-architecture.md) records the planned integration and implementation. DOM range capture now handles element/paragraph boundaries; prepared projection spans consecutive sections; unsupported aligned spans have a bounded selected-span translation fallback. The user authorized the existing key and a $1 total test ceiling. Unit/service checks are underway; requested Cloud browser verification is pending Cloud attachment. Do not describe this repair as browser-verified until that check is recorded.

## Latest product direction

1. **Generate contextual translation when text is entered.** When a learner adds or imports Spanish text, Lectura should generate the passage's in-context translation then, so the context is already available when the learner starts selecting words or sentences.
2. **A selected individual word is an out-of-context lookup.** Its meanings and grammar should show standalone dictionary information. Do not use the sentence to replace the standalone meanings in that lookup.
3. **A multiword or sentence selection should use the contextual translation already generated for the passage.** Provide the natural translation for the selected span and, where available, aligned contextual meanings for its words. Do not try to construct a sentence translation by concatenating separate dictionary glosses.
4. Keep passage-level context translation distinct from individual-word meanings and grammar. Preserve the learner's ability to select text to explore words.
5. The right-side translation area is useful and should remain. Visual redesign is deferred while translation behavior is being resolved.

## What the current code does

- `app/page.tsx` starts passage preparation after the saved document has restored, and again when text changes. Requests are aborted and old results invalidated when the text changes.
- `app/passage-translation.ts` splits text by sentence/paragraph, then by word boundaries as necessary. Each request retains the 40-word/500-character selection limit and at most 2,000 characters of context. Generated PDF page labels are skipped while source offsets remain intact.
- Preparation currently supports up to **24 sections per passage**, processed sequentially. Longer input stays readable with dictionary lookup, but contextual preparation asks for a shorter excerpt rather than silently truncating it. Existing rate limits and daily budgets still apply and may stop preparation earlier.
- `mode: "passage"` requests natural English plus English-ordered segments aligned to Spanish token indices. Alignment is validated before caching. Complete sections and separable spans reuse this result without another model call; translations are never built from dictionary gloss chains.
- Cross-section selections and inseparable partial idioms show an explicit limit. The learner can view the complete prepared passage or choose a supported span. No extra on-demand contextual request is made for such selections.
- Every single-word lookup, including one with supplied sentence context, uses standalone dictionary meanings and grammar. Contextual model results never populate the lexical dictionary.
- Prepared results live in the current reader state and the existing persistent translation-service cache, separated by text, context, model, and passage prompt version. Reloading reuses matching cached sections. Failures are not cached as translations.
- Local model requests remain disabled by default. The pane shows loading/progress, partial prepared sections, or an explicit unavailable message with retry; word lookup remains usable. There is no automatic change to credentials or model availability.
- The translation pane, dictionary cards, and **“Understand this grammar”** remain. A small “Show passage translation” action returns from a selection to the prepared passage; card styling/layout is unchanged.

## Directions for the implementation model

1. Inspect the current working tree before editing. It may contain changes from another model; preserve unrelated work and reconcile the current contextual-word-selection implementation with the latest direction rather than blindly layering on top of it.
2. Design the document translation flow so text entry/import triggers contextual translation and stores the result, including enough token alignment to support later word and span selection. Cover pasted/typed text and imported text such as PDFs as supported by the existing app.
3. Keep individual-word selection on the standalone dictionary/grammar path. A word selected in a passage should still show out-of-context meanings; sentence context should not silently replace those meanings.
4. Make multiword or sentence selections read from the already generated passage translation and aligned token data when possible. A selection should not require a second model call merely to retrieve context already generated for that document.
5. Preserve request cancellation, stale-response protection, document/version identity, cache correctness, rate limits, request-size limits, and existing storage behavior. Ensure edits or switching documents cannot show translation results from an older text version.
6. Account for model-disabled local mode. Do not leave the translation area blank or imply that a dictionary gloss is a contextual sentence translation. Make it clear when contextual generation is unavailable, and keep standalone dictionary lookup usable offline. The desired offline strategy is still an open product decision.
7. Preserve the current translation pane and keep this pass focused on translation data flow and selection behavior. Do not redesign the card or other visuals in this phase.
8. Summarize the proposed data flow and unresolved decisions before broad changes. Keep the implementation narrow and report practical constraints such as long-document limits or required model access.

## Expected behavior to review

- Entering or importing text starts contextual translation for that text before the learner selects a span.
- Selecting a single word returns standalone dictionary meanings and grammar, even when the word appears in a sentence.
- Selecting multiple words or a sentence can show the corresponding contextual translation and word alignment from the existing passage result.
- Natural sentence translation comes from the contextual translation process; it is not inferred by concatenating standalone word meanings.
- Model-disabled mode communicates that contextual translation is unavailable instead of appearing to fail silently.
- Changing text or documents cannot reuse stale passage translations or selection results.
- The right-side translation pane remains available; no visual redesign is part of this phase.

## Future UX direction: meanings and grammar

The meanings-and-grammar section currently feels crowded and repetitive, especially for a word with many dictionary senses. This is a later presentation phase; preserve the existing **“Understand this grammar”** section.

- Keep the initial word view compact: show the selected form and useful standalone meaning information without dumping every sense at once.
- Make the base lemma easy to open. For example, a learner could open `pasar` from `paso` and then browse its many dictionary senses, such as “to pass” or “to happen.” Treat these as standalone possibilities for the base word, not as the contextual translation of the passage.
- Put additional meanings and base-word detail behind clear click/tap disclosures. Long entries such as the many additional senses listed for `pasar` should be browsable, grouped, or progressively disclosed; exact grouping remains open.
- Preserve **“Understand this grammar”** as learners explore meanings and grammar.
- The user mentioned an additional outline around the pasted-text box as a possible improvement, but said it is not necessary. Keep it optional and out of the current translation-behavior scope.

## Open decisions

The current implementation uses the bounded defaults described above. The following remain longer-term product choices rather than blockers for this increment.

- How should local offline mode handle passage input when contextual model requests are disabled: enable a model-backed path, use a local translation engine, rely on cached results, or clearly offer no contextual translation?
- What feedback should appear while a passage translation is being generated, and when generation fails or a passage exceeds service limits?
- How should long passages be split while retaining sentence context and alignment for later selections?
- If a highlighted range crosses the precomputed sentence or chunk boundary, should Lectura translate that selected range on demand or show a clear limit?

## Change log

| Date | Change | Status | Notes |
| --- | --- | --- | --- |
| 2026-11-16 | Created the initial word-selection handoff. | Superseded by the latest product direction. | No application code changed when created. |
| 2026-11-16 | Recorded compact meanings/base-lemma exploration and preservation of “Understand this grammar.” | Future UX phase. | Base-word senses remain distinct from contextual passage translation. |
| 2026-11-16 | Recorded multiword selection and offline-mode concerns. | Current behavior needs review. | Distinguish highlight capture from missing/unavailable translation. |
| 2026-11-16 | Implemented contextual routing for a word selected in a passage. | Existing code; review against latest direction. | Latest direction says individual-word lookups should be out of context. |
| 2026-11-16 | Clarified that passage context translation should be generated when text is entered. | Authoritative product direction; not implemented. | Word selection and passage translation serve separate learning needs. |
| 2026-12-02 | Implemented bounded passage preparation and aligned selection reuse; restored standalone word lookup. | Implemented. | Automatic preparation on restore, paste and PDF import; source/version cancellation; existing persistent service cache; explicit offline and span-limit states. |

## Verification — 2026-12-02

- Playwright browser checks covered real dictionary lookup, expanding “Understand this grammar,” automatic preparation after paste and a real text PDF upload, dragging `casa roja` to obtain the natural English `red house` without another translation request, and ignoring a delayed obsolete response after text replacement.
- Successful model-backed responses in browser/regression checks were controlled fixtures; no paid model calls were made. The real default local configuration was verified to show an explicit unavailable message and retain dictionary lookup.
- Regression checks cover service/API word-versus-passage routing, persistent context-aware cache reuse, English reordering, inseparable-span limits, chunk bounds/source offsets, PDF page-label handling, offline stop behavior, and ignoring aborted responses. Live model translation/alignment quality remains unverified.
- Validation: 46 local tests pass, root and translation-service type checks pass, and the production build succeeds. Lint reports no errors and two pre-existing warnings (reader-save effect dependency and an unused local-launcher variable). Existing Vinext dynamic-import build warnings remain.
