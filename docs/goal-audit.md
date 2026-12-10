# Lectura completion audit

Latest verification and remaining gaps: [September 10 progress report](project-progress.md).

The preceding population work was progress: it changed the local database and verified 1,500 stored forms. It did not establish that the complete learning app is finished.

## Requirements and present evidence

| Requirement | Evidence / next verification | Status |
| --- | --- | --- |
| Local persistent linguistic storage | SQLite migration/restart tests; 1,500-form import verification | Implemented; retain regression coverage |
| Literal single-word lookup, separate from context | Word-specific response and service path; reader API sample checks | Implemented for known forms |
| Relevant metadata and grammatical alternatives | Stored lemma, POS and morphology; `fui` has both `ser` and `ir` | Implemented, presentation needs improvement |
| Literal meaning of inflected words | Current imported entries explicitly use base glosses with morphology | Partial: avoid presenting infinitive gloss as a fully inflected English translation |
| Structured, rule-forward learning | Numbered senses, expandable additional meanings, labeled grammar facts and deterministic grammar explanations | Implemented for supplied metadata; interaction verification remains |
| Sentence/fragment contextual translation | Provider path exists; default local mode disables model calls | Live behavior not verified against full goal |
| Fast, lightweight retrieval | Indexed batched queries; full seed comparison preserves 11,159 definitions with 68% smaller database results | Verified for current seed; word responses also avoid repeating full sense lists |
| Handling vocabulary outside the seed | Explicit missing state and import queue | Graceful missing state exists; coverage/enrichment experience remains limited |
| Complete user flow | Previous render/API checks, no recent end-to-end interaction audit | Not proven |

Do not mark the goal complete until the remaining functional and verification gaps are resolved. The original local storage plan remains authoritative for storage invariants; this audit extends beyond that initial increment to the full app objective.

## Local verification, September 9, 2026

Rechecked all 1,500 stored forms against the seed, preserving every analysis and meaning, plus ten reader API samples covering accents and ambiguous lemmas. All passed without model calls. Browser selection of `niño` displayed `child, boy`, noun and masculine metadata; expanding the grammar explanation displayed the agreement rule. Rapid selection requests now abort superseded work and ignore stale detail responses. Contextual word cards retain their translation when dictionary details load.

All 24 local tests, TypeScript, targeted ESLint and the Vite production build passed. The build retains Vinext dynamic-import warnings. Live model translation and the complete PDF/contextual interaction flow remain unverified; these checks establish the populated local dictionary increment, not completion of the entire app.

Selection-limit follow-up: removed silent truncation to 40 words. Client and reader API share a validator that rejects the entire oversized selection with an actionable 40-word/500-character message. Boundary regression coverage brings the local suite to 25 passing tests; TypeScript and targeted lint also pass. This preserves the user's selected passage rather than presenting an incomplete translation.
