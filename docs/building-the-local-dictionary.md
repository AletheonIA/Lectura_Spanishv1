# Build Lectura's local dictionary

The implementation plan is in [local-storage-implementation-plan.md](local-storage-implementation-plan.md).

## Automatic coverage-driven growth

The current local launcher records reading vocabulary gaps and runs a bounded source-backed growth loop. Its criteria, quality gates, operational commands, and evidence are documented in [dictionary-growth.md](dictionary-growth.md). The example readings now have complete lookup coverage. Use `npm run dictionary:status` for current counts and measured progress; a dictionary entry is not itself proof of a context-correct or form-specific English translation.

## Expanded and corrected dataset

Prefer [data/spanish-expanded-10000](../data/spanish-expanded-10000/ATTRIBUTION.md)
over the historical starter below. It includes 10,000 frequency-selected forms
plus attested linked lemma entries, source integrity checks, corrected pronoun
and contraction handling, and preserved construction qualifiers. Exact counts,
subtitle frequency coverage, exclusions and potential meaning limits are in its
`report.json`. The [research notes](lexical-data-research.md) explain the source
and remaining limitations. This is source-backed automated validation, not
individual human review or complete coverage of Spanish.

Start `npm run dev:local` to apply the definition-order migration, then run:

```sh
node scripts/quarantine-superseded-seed.mjs
node scripts/corpus.mjs import data/spanish-expanded-10000/quarantined-starter.jsonl
node scripts/corpus.mjs import data/spanish-expanded-10000/lexicon.jsonl
node scripts/verify-lexical-dataset.mjs
```

Quarantine removes superseded starter records from normal lookup without deleting
them or changing independently sourced entries. Reimport restores source sense
and analysis order that older database imports did not retain. Verification compares every
imported analysis and definition, including order, and checks reader API samples.
It makes no model calls.

To reproduce the expansion from the retained, checksum-verified sources:

```sh
node scripts/prepare-spanish-seed.mjs --target 10000 --output data/spanish-expanded-10000
```

## Historical starter

This workspace has been populated with 1,500 distinct common Spanish word forms,
2,623 grammatical analyses and 11,159 definition rows. The reusable dataset and
its source/license information are in
[data/spanish-seed-1500](../data/spanish-seed-1500/ATTRIBUTION.md).
For a fresh database, start the local service and run:

```sh
node scripts/corpus.mjs import data/spanish-seed-1500/lexicon.jsonl
```

The batch is dictionary-backed and automatically validated with sample checks;
it is not an individually human-reviewed dictionary. Inflected entries label
inherited definitions as base meanings. Subsequent corpus ingestion still helps
identify gaps beyond this starter vocabulary.

## Start locally

Use Node 24 (the storage tests use its bundled SQLite support) and the installed project dependencies:

```sh
npm run dev:local
```

This applies local migrations, starts the translation service at `http://127.0.0.1:8787`, and starts the reader at `http://127.0.0.1:3000`. All database state lives under the ignored `.local/state` directory. Local service tokens are generated once in the ignored `.local/runtime.json`; the tools read them without printing them. Stop the launcher with Ctrl+C. Restarting retains the database. No cloud database, Vectorize index, dictionary download, or deployment is required.

Word lookups only read reviewed local entries. A fresh database starts empty and can be populated by the source-backed growth worker. Unknown words display a missing-entry message; the app does not silently invent a definition. Opening a document now starts bounded contextual passage preparation according to the later [Translation and Selection Brief](contextual-word-selection-brief.md), and separately records dictionary needs. Corpus ingestion and word lookup remain model-free.

Contextual model requests are disabled by default. Once an existing service-side key is configured in `translation-service/.dev.vars`, the explicit online option is:

```sh
npm run dev:local -- --online
```

Online mode still runs the app and database locally; selected passages can be sent to the existing OpenAI provider. The ingestion and word lookup paths never call a model. No keys are created or copied by the launcher. Existing rate and daily budget controls apply to model requests. The optional legacy `npm run dev` path is not the integrated local launcher.

## 1. Ingest Spanish text

Supply UTF-8 plain text that you are entitled to use:

```sh
npm run corpus -- ingest "C:/Spanish/corpus.txt"
```

Run the same command for additional files. The importer streams large files in bounded chunks, preserving words at chunk boundaries. It records accent-sensitive word frequencies; it does not store the full text or produce English translations. A content hash identifies each file, so rerunning an unchanged file safely completes an interrupted import without doubling counts. Editing a file creates a new corpus source; there is no replacement/removal operation in this increment. Process corpus imports serially when exporting a stable priority list.

Text should be Spanish: this increment does not detect languages, lemmatize unknown words, correct OCR, or exclude proper names. Review source quality before ingestion. Inflected forms are deliberately counted separately until lexical data links them to lemmas.

## 2. Inspect coverage and export missing words

```sh
npm run corpus -- stats
node scripts/corpus.mjs pending > missing-words.jsonl
```

The export is frequency-ranked JSONL, one `{ "form": "...", "occurrences": 123 }` per line. Use the direct Node command for redirection so npm's command banner is not included. Statistics distinguish unique-form coverage from token-weighted coverage: learning one frequent word can cover many more occurrences than learning a rare word.

## 3. Prepare reviewed lexical entries

Spanish text supplies usage counts, not bilingual definitions. Match the priority list to a licensed dictionary or review entries manually. Save one entry per line in a UTF-8 JSONL file. Each entry needs a form, provenance, explicit review status, and one or more analyses:

```json
{"form":"banco","source":"Your reviewed dictionary, edition/version","reviewStatus":"reviewed","analyses":[{"lemma":"banco","partOfSpeech":"noun","grammar":{"gender":"masculine","number":"singular","tense":null,"mood":null,"person":null},"meanings":["bank","bench"]}]}
```

For an ambiguous form such as `fui`, include separate analyses for `ser` and `ir`, with literal meanings and morphology for each. Meanings describe the selected form, while `lemma` names its base word. Use null for unavailable/inapplicable grammar; don't infer one sense from a sentence and save it as the only dictionary meaning.

Use `reviewStatus: "unreviewed"` for generated or unchecked records. They are stored, but excluded from normal lookup and coverage. After review, reimport the same form/source with `reviewStatus: "reviewed"`. An entry atomically replaces that form's analyses from the same source; records from other sources remain. Correcting a source name creates a different provenance group.

## 4. Import and verify

```sh
npm run corpus -- import "C:/Spanish/reviewed-lexicon.jsonl"
npm run corpus -- lookup banco
npm run corpus -- stats
```

The importer submits bounded batches and validates each batch before writing. Completed entries remain if a later batch fails; correct the input and rerun safely. Newly imported entries are available on the next word selection without restarting the reader. Corpus records and dictionary data are independent, so importing or correcting definitions updates coverage without reingesting text.

## API surfaces

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/words/lookup` | Up to 500 input forms, deduplicated, queried in batches of 50; explicit hits/misses |
| `POST /v1/lexicon/import` | Up to 25 reviewed or unreviewed entries per request |
| `POST /v1/corpus/ingest` | Up to 32,000 characters with source/chunk identity |
| `GET /v1/corpus/pending?limit=500&offset=0` | Frequency-ranked missing forms |
| `GET /v1/corpus/stats` | Unique forms, occurrences and reviewed coverage |

Word lookup uses `x-service-token`; all corpus and lexical-import endpoints use `x-dictionary-import-token`. The CLI handles these locally. The older flat dictionary import remains a legacy context-reference path; use the new lexical import for single-word definitions and grammatical alternatives.

## Testing and later enrichment

```sh
npm run test:local
```

Tests use isolated temporary SQLite databases; fixture words are not installed into your development database. They verify migrations, accents, alternative analyses, reviewed-entry filtering, replacement, corpus retry behavior, real restart persistence, validation and streaming.

Later, a separately authorized enrichment job can consume `missing-words.jsonl` and emit the same lexical format with unreviewed status. Add an explicit request/cost budget, resumable checkpoints and review before promotion. No automatic bulk AI job is enabled here. Keep sentence interpretations in the context cache and reusable dictionary facts in the lexical tables.
