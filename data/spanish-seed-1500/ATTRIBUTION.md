# Spanish starter dictionary — 1,500 distinct word forms

## Attribution and license

Definitions and grammatical analyses are adapted from **English Wiktionary contributors**, extracted by **Kaikki.org / Wiktextract**. Individual word-page links appear in each entry and in `source-pages.json`, including the base-lemma pages used to resolve inflections.

- Dictionary source: https://kaikki.org/dictionary/Spanish/index.html
- Wiktionary copyright information: https://en.wiktionary.org/wiki/Wiktionary:Copyrights
- Content license: **Creative Commons Attribution-ShareAlike 4.0 International**, https://creativecommons.org/licenses/by-sa/4.0/
- License text: https://creativecommons.org/licenses/by-sa/4.0/legalcode
- Ranking: **Hermit Dave, FrequencyWords**, Spanish OpenSubtitles 2016 frequency list, https://github.com/hermitdave/FrequencyWords — content CC-BY-SA-4.0.

The derived data in this directory is distributed under CC-BY-SA-4.0. This attribution concerns the dataset; it does not relicense the application code. Source download timestamps, URLs and SHA-256 checksums are in `report.json`.

## Adaptations and selection

The converter normalizes Unicode without removing accents; maps part-of-speech and morphology labels; resolves inflected forms against same-part-of-speech base entries; keeps the most specific gloss in each sense hierarchy; preserves selected register/region labels; and filters obsolete/archaic senses, unsupported entries and unresolved references. Meanings inherited from base lemmas are explicitly marked **(base meaning)** rather than being presented as generated English conjugations. At most 20 meanings are retained per grammatical analysis. The first 1,500 supported, validated distinct spellings from the frequency list were selected; conjugations count as distinct word forms. This is a conversation-frequency starter set, not a claim of balanced coverage of all genres or 1,500 distinct lemmas.

The records passed structural checks and sample linguistic checks. They are dictionary-backed, automatically validated records, **not 1,500 individually human-reviewed entries**. The current application's `reviewed` status admits this source-backed batch to lookup; see the recorded policy in `report.json`. Sentence translations and AI-generated definitions were not used.

For this bounded pilot we used Kaikki's still-published Spanish-only postprocessed snapshot, retained with its checksum. That download format is deprecated upstream. The compact converter also accepts the lexical fields shared by raw Wiktextract records, but the downloader must be updated before this source disappears. The compressed source snapshot is retained locally under `.local/sources/` and is not part of this directory.

## Reuse

With `npm run dev:local` running:

```sh
node scripts/corpus.mjs import data/spanish-seed-1500/lexicon.jsonl
```

This is an idempotent import for the same form/source. It does not overwrite other provenance groups. `verification.json` records a full 1,500-word round-trip lookup check plus ten reader API checks. `selection.json` records frequency ranks; `excluded.json` records skipped candidates. The licensed words and definitions are in `lexicon.jsonl`.
