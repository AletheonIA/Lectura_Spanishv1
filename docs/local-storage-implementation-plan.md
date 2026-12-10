# Local storage and corpus implementation plan

> Translation-flow update (2026-12-02): the later [Translation and Selection Brief](contextual-word-selection-brief.md) supersedes this plan's original restriction on passage preparation when a reader document opens. Reader text now starts bounded contextual preparation when model access is enabled or a matching cache exists. Corpus ingestion and standalone dictionary lookup remain model-free; contextual results never become dictionary facts. Storage invariants below remain in force.

## Goal and constraints

Keep Lectura and its database local during development. Start with an empty linguistic database. A word selection returns reusable literal meanings and grammar; a multiword selection uses bounded context. Importing Spanish text must never trigger model calls or turn contextual interpretations into dictionary facts.

## Implementation sequence

1. Add an additive SQLite/D1 migration for word forms, lemmas, alternative grammatical analyses, definitions, provenance, and corpus frequency counts. Preserve the existing service tables.
2. Add validated lexical import and batch lookup endpoints to the existing translation service. Preserve accents and multiple interpretations. Keep unreviewed data out of normal dictionary lookups.
3. Add streaming UTF-8 corpus ingestion, retry-safe chunk contributions, frequency-ranked missing-word exports, and coverage statistics. Text ingestion records counts, not translations. Supply an import format for reviewed/licensed lexical data so this closes the loop without requiring AI.
4. Route single-word selections through literal lookup, with an explicit empty-database response. Contextual requests keep the existing translation path. Include metadata immediately for known words. Remove automatic translation on document open.
5. Add a local-only launcher and configuration: one database owner, persistent local state, migrations before startup, localhost binding, no Vectorize or deployment requirement. Default model calls off; preserve existing credential files.
6. Verify with real SQLite migrations and API behavior: empty storage, accents, ambiguity, import validation, idempotent corpus retries, batch lookup, coverage improvement, and restart persistence. Run TypeScript and existing relevant tests, then local HTTP smoke checks.

## Database-building workflow

Spanish UTF-8 text files -> streamed chunks -> unique word frequencies -> missing vocabulary ranked by frequency -> reviewed lexical JSONL import -> literal lookups served locally.

Reimporting the same corpus chunk is safe. Provenance is required for lexical imports. Generated entries must be marked unreviewed until checked. Corpus text is not retained: source identifiers, chunk hashes, and word counts are sufficient for prioritization. Full document/history persistence and cloud hosting are outside this increment.

## Acceptance criteria

- Single words never display sentence-context translations.
- Known words show all stored alternative analyses; unknown words clearly report missing dictionary data.
- Multiword selections only translate on explicit selection and retain bounded context.
- Corpus ingestion and dictionary lookup make zero model calls.
- Importing reviewed entries increases measured corpus coverage.
- Local records survive service restarts; all data-management commands default to loopback endpoints.
- Large text is processed in bounded chunks, with retry-safe writes and bounded database batches.

## Later enrichment

Use the exported missing vocabulary as a work queue for licensed dictionary matching or explicitly budgeted AI enrichment. AI results use the same import contract with `reviewStatus: "unreviewed"`; reviewed imports make them available. Do not automatically derive dictionary meanings from sentence translations. Review high-frequency words first and measure token-weighted coverage before expanding the dataset.

## Implemented outcome

The local D1 service now owns lexical records and corpus counts. The reader routes word requests to reviewed lexical lookup, including alternative meanings/grammar and explicit misses, and preserves the contextual path for multiword selections. The streaming CLI completes the ingestion -> priority export -> reviewed import -> coverage loop without model calls. The integrated local launcher migrates persistent state and starts both services on loopback; context model requests require its explicit online option.

Verification includes isolated real SQLite migrations and reopen persistence, retry-safe counts, review promotion, corrected definitions, accents, ambiguity, 500-form lookup in ten queries, and streamed UTF-8 boundaries. Local HTTP checks confirm the reader renders and the initially empty database returns a word-specific missing-entry response. No dictionary corpus or model-generated entries are preloaded into development storage.
