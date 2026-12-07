# Spanish lexical data: research and expansion policy

Research checked 10 October 2026. The starter dataset covers 1,500 spellings, not 1,500 lemmas. Frequency ranking comes from subtitles and should not be described as balanced literary or technical coverage.

## Sources selected

- [English Wiktionary via Kaikki](https://kaikki.org/dictionary/Spanish/index.html) supplies English glosses, Spanish lemmas, senses and inflection tags. The current Spanish postprocessed download is deprecated. The already downloaded local snapshot remains usable when its uncompressed SHA-256 and byte length match the recorded manifest. Preserve download dates and hashes rather than describing this historical snapshot as current.
- [Wiktextract format documentation](https://github.com/tatuylonen/wiktextract) documents `forms`, sense `form_of`/`alt_of`, gloss hierarchies and grammatical tags. Forms are evidence of morphology, not invented English conjugations. Keep raw glosses because parent glosses can constrain a nested meaning (for example, negative or construction-specific senses).
- [Wiktionary copyright policy](https://en.wiktionary.org/wiki/Wiktionary:Copyrights) licenses original dictionary text under CC BY-SA 4.0 and GFDL. The derived lexical dataset retains CC BY-SA 4.0 attribution, source page links and an adaptations statement. Examples/quotations/audio can have separate rights and are excluded from this batch.
- [FrequencyWords primary README](https://github.com/hermitdave/FrequencyWords/blob/master/README.md) states MIT for code and CC BY-SA 4.0 for content. Its Spanish 2016 list ranks attested subtitle spellings and occurrence counts; it supplies no dictionary definitions or CEFR levels.
- [Universal Dependencies Spanish documentation](https://universaldependencies.org/es/) provides a useful morphology and tokenization cross-check, including `al`/`del`, attached clitics, participles and formal pronouns. It is validation guidance here, not a bilingual definition source.

## Feasible acquisition workflow

For this expansion reuse `.local/sources/kaikki-spanish.jsonl.gz` and `es-frequency.txt`, verify both against `.local/sources/manifest.json`, stream lexical records, and select 10,000 supported frequency forms plus their attested direct lemma entries. Keep unsupported records in the exclusion report. Do not fill gaps with language-model guesses.

For a future refresh use the [supported raw download page](https://kaikki.org/dictionary/rawdata.html). Its English-edition extract currently covers all languages (approximately 2.8 GB compressed); stream and filter `lang_code === 'es'` into a pinned Spanish snapshot. Record the dump date, extraction version, URL, download date and checksums. The smaller Spanish-edition `es-extract` has Spanish glosses and must not replace the English-gloss source without a separate, explicitly labelled monolingual data path. Download sizes and dates vary between refreshes.

## Accuracy and sufficiency safeguards

Preserve accents and separate homographs (`se`/`sé`, `como`/`cómo`). Keep alternate lemmas for forms such as `fui`, alternate grammatical uses such as `vaya`, and register/region/construction qualifiers. Pronoun inflections must retain their direct meanings: nominative meanings inherited from `él` are not an adequate definition of `lo` or `le`. Contracted `al` and `del` require explicit contraction analyses.

Use separate lemma meanings and form morphology, with inherited meanings visibly labelled. No suffix-based guess should override source evidence. Preserve null for missing metadata. Maintain deterministic linguistic regression checks, structural validation, source integrity checks, exclusion records, potential 20-meaning-cap reports, and complete database round-trip comparison. Automatic source-backed validation is not individual human review.

Report forms, analyses, definitions and distinct lemmas separately. Calculate token-weighted coverage against the pinned subtitle list and describe that scope explicitly. Real reading coverage must additionally be measured against user-authorized corpus counts; adding 10,000 forms alone does not prove universal sufficiency.
