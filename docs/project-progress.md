# Lectura project progress

## Major milestone — December 4, 2026

**User assessment: a big improvement and a step in the right direction.**

This marks the current local reader and dictionary-growth work as a meaningful project milestone. The dictionary is accessible through the reader, both example readings have complete lookup coverage, and a bounded, source-backed feedback loop now grows vocabulary coverage as reading needs change. The reader also makes dictionary connectivity and coverage visible.

The preceding implementation verified 22,248 word forms, persistence across restart, browser interaction, and 52 passing local tests. Details and the provisional stopping criteria are recorded in [Dictionary availability and bounded growth](dictionary-growth.md).

## Historical audit — September 10, 2026

The remaining sections preserve the earlier audit and its findings as of that date.

Lectura is a working local dictionary-backed reader, with a partly verified contextual translation path. It is not yet a complete production learning app. This report covers Lectura; `finance/` is a separate project.

## Current status

| Area | Implemented and verified | Remaining limitations |
| --- | --- | --- |
| Front end | Spanish reader, pasted text, PDF extraction, literal meanings, alternate analyses, grammar explanations, collapsible translation panel; rendered HTML check passes | No fresh browser interaction/mobile/accessibility audit. PDF tests use document doubles; real-file browser import remains unverified. |
| Back end | Reader API and local Worker with authenticated lookup/import endpoints, validation, explicit missing words, bounded selections, cache and usage infrastructure | General online translation has not been exercised in this audit. Hosting/authentication and production operation have not been certified. |
| Translation | Single words use stored dictionary facts independently of sentence context; multiword selections use a separate contextual path | Model calls disabled by default. Existing key is in reader `.env.local`, not the service `.dev.vars`. Live verification awaits the credential decision. Older live evaluation fixtures wrongly expect contextual single-word responses and need migration. |
| Linguistic storage | Persistent local D1/SQLite, reviewed-entry filtering, atomic replacement, accent distinctions, multiple analyses, restart regression test, source attribution | Seed has 1,500 forms, 2,623 analyses and 11,159 definitions, automatically validated rather than individually human-reviewed. Inflections can show labeled base meanings instead of inflected English equivalents. |
| Corpus tooling | Streaming ingestion, duplicate-chunk protection, frequency counts, missing-word export, coverage and lexical imports | Current corpus statistics contain zero imported tokens; coverage is not yet a meaningful reading-corpus metric. Dictionary counts are separate from corpus counts. |
| Reader storage | D1-backed reader documents, saved scroll position, and append-only learning events; latest saved document restores on reload | No document library UI, cross-device sync, or backup/restore UI yet. |

## Patches in this audit

- Preserve a dragged passage when the subsequent click lands on a word.
- Show clipboard failures and prevent completion messages from an obsolete selection.
- Release obsolete detail state when changing documents.
- Verify dictionary data using the reusable checked-in seed path rather than a temporary preparation directory; write fresh reports under `.local`.
- Add native local build/lint/dictionary-verification commands and ignore TypeScript incremental build artifacts.
- Confirm the prior interrupted PDF work is present: distinct damaged/password/no-text errors, in-dialog error display, page cleanup and loading-task destruction.
- Add D1 reader persistence for document content/metadata, reading position, and selection learning history, with reload restoration.

## Verification evidence

- All 28 deterministic tests pass, including reader document/position/learning-event restart persistence, storage restart, PDF helper behavior and production HTML rendering.
- Root and translation-service TypeScript checks pass; targeted ESLint passes.
- Direct Vite production build succeeds, with existing Vinext ineffective-dynamic-import warnings.
- Full seed comparison passes for all 1,500 forms; ten reader API samples pass, including `sí/si`, `él/el`, `fui`, `estaban` and `año`.
- Live local API checks: unknown form returns an explicit missing result; oversized selection and unsupported mode return 400; an uncached phrase returns 503 with an offline explanation.
- No paid model requests were made. No deployment was performed.

The Sites build helper failed to locate its npm runtime in this Windows setup; the direct Vite build succeeded. The new `build:local` command uses that verified path. The Linux hosting commands remain intact.

## Next completion gates

1. Apply the new reader migration in local/hosted environments and verify save/restore and event history over a real restart.
2. Resolve reuse of the existing API key and its service-side configuration, update evaluation fixtures to the current literal-word/contextual-phrase contract, and run bounded live contextual checks.
3. Exercise actual browser selection, rapid request replacement, clipboard failure, real PDF import/failure/retry, keyboard navigation and small-screen layout.
4. Expand lexical coverage from actual reading corpora and review questionable definitions/morphology. The established optimal loop is: ingest corpus → rank missing forms by token frequency → import reviewed/licensed JSONL in bounded batches → measure token-weighted coverage; generated entries remain unreviewed.

These are explicit remaining gaps, not claims that every loose end has been resolved.
