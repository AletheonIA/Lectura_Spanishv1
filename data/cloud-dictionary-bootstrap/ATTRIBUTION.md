# Expanded Spanish lexical dataset

Definitions and grammar are adapted from **English Wiktionary contributors**, extracted through **Kaikki.org / Wiktextract**. This derived dataset is licensed **Creative Commons Attribution-ShareAlike 4.0 International**. This dataset notice does not relicense application code.

- [Dictionary source](https://kaikki.org/dictionary/Spanish/index.html)
- [Wiktionary copyright policy](https://en.wiktionary.org/wiki/Wiktionary:Copyrights)
- [CC BY-SA 4.0 license](https://creativecommons.org/licenses/by-sa/4.0/)
- [Full license text](https://creativecommons.org/licenses/by-sa/4.0/legalcode)
- Ranking: [Hermit Dave / FrequencyWords](https://github.com/hermitdave/FrequencyWords), OpenSubtitles 2016 Spanish content, CC BY-SA 4.0.

The batch selects 10,000 supported frequency-ranked spellings and adds attested direct lemma entries linked from those forms. Exact form, lemma, analysis, definition and coverage counts appear in `report.json`; lemmas are not counted as distinct frequency-selected forms. Source download dates, URLs, byte counts and SHA-256 checksums are recorded there. The pinned September 2026 source is historical; it is not a freshly downloaded October dictionary.

Adaptations: Unicode normalization preserves accents; POS and grammar tags are mapped into Lectura's schema; exact same-POS references resolve to dictionary lemmas; inherited meanings are labelled `(base meaning)`; direct pronoun and contraction meanings are preserved; raw hierarchical glosses retain construction restrictions; archaic/obsolete/rare/misspelling and unsupported records are filtered. Examples, quotations, audio and conjugation tables are not distributed here. The converter caps meanings at 20 per analysis; `meaningLimitAnalyses` records potential truncation and is not an exact count of omitted senses.

`source-pages.json` supplies form and lemma attribution links. `selection.json` distinguishes frequency-selected and linked-lemma forms; `excluded.json` records unsupported candidates. The application's `reviewed` flag means admission of this source-backed, automatically validated batch to lookup; these entries were not individually human-reviewed. No generated dictionary definitions are included. Token-weighted coverage describes the pinned subtitle list only, not all Spanish or a CEFR level.
