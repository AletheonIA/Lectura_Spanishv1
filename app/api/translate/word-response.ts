type Analysis = { lemma: string; partOfSpeech: string; meanings: string[]; grammar: Record<string, string | null>; source: string };
export type WordLookup = { kind: 'word'; status: 'found' | 'missing'; form: string; analyses: Analysis[]; version: string };

export function wordResponse(surface: string, entry: WordLookup) {
  const analyses = [...entry.analyses];
  // Preserve dictionary order across parts of speech. Only promote an exact
  // noun before an earlier verb inflection (e.g. banco before bancar).
  const nounIndex = analyses.findIndex(a => a.lemma === entry.form && a.partOfSpeech === 'noun');
  const verbIndex = analyses.findIndex(a => a.lemma !== entry.form && a.partOfSpeech === 'verb');
  if (verbIndex >= 0 && nounIndex > verbIndex) {
    const [noun] = analyses.splice(nounIndex, 1);
    analyses.splice(verbIndex, 0, noun);
  }
  return {
    kind: 'word', selectionType: 'word', status: entry.status,
    full: entry.status === 'found' ? analyses[0]?.meanings[0] ?? surface : 'No dictionary entry yet',
    words: analyses.map(a => ({
      source: surface, translation: a.meanings[0], standaloneMeaning: a.meanings[0],
      meanings: a.meanings, grammar: a.grammar,
      lemma: a.lemma, partOfSpeech: a.partOfSpeech,
      form: Object.values(a.grammar).filter(Boolean).join(' · '), provenance: a.source,
    })),
    note: entry.status === 'missing' ? 'This word has not been added to the local dictionary yet.' : undefined,
    version: entry.version,
  };
}
