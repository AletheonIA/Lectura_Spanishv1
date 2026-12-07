import { grammarGuide, type WordGrammar } from './grammar-guide';

export type LearningWord = {
  source: string; lemma?: string; partOfSpeech?: string; translation: string;
  meanings?: string[]; grammar?: WordGrammar; provenance?: string;
};
export function WordLearningCard({ word }: { word: LearningWord }) {
  const meanings = word.meanings?.length ? word.meanings : [word.translation];
  const inherited = meanings.some(meaning => meaning.endsWith(' (base meaning)'));
  const guides = grammarGuide(word.grammar ?? {});
  const displayMeaning = (meaning: string) => meaning.replace(/ \(base meaning\)$/u, '');
  return <article className="wordCard learningCard">
    <header className="learningHead">
      <div><strong>{word.source}</strong>{word.lemma && word.lemma !== word.source.toLocaleLowerCase('es') && <p>Base word: <b lang="es">{word.lemma}</b></p>}</div>
      <span className="partOfSpeech">{word.partOfSpeech}</span>
    </header>
    {inherited && <p className="baseMeaningNote">These are meanings of <span lang="es">{word.lemma}</span>, the base word. The grammar below describes <span lang="es">{word.source}</span>.</p>}
    <ol className="meaningList">{meanings.slice(0, 3).map((meaning, index) => <li key={index}>{displayMeaning(meaning)}</li>)}</ol>
    {meanings.length > 3 && <details className="learningDisclosure"><summary>{meanings.length - 3} more meanings</summary><ol className="meaningList" start={4}>{meanings.slice(3).map((meaning, index) => <li key={index}>{displayMeaning(meaning)}</li>)}</ol></details>}
    {Object.values(word.grammar ?? {}).some(Boolean) && <dl className="grammarFacts">{Object.entries(word.grammar ?? {}).filter(([, value]) => value).map(([field, value]) => <div key={field}><dt>{field}</dt><dd>{value?.replaceAll('-person', ' person')}</dd></div>)}</dl>}
    {guides.length > 0 && <details className="learningDisclosure"><summary>Understand this grammar</summary>{guides.map(guide => <p key={guide.field}><b>{guide.label}: </b>{guide.explanation}</p>)}
      {Object.values(word.grammar ?? {}).some(value => value?.includes(' / ')) && <p>This spelling permits more than one grammatical analysis. A word lookup retains those possibilities; select a phrase to explore its use in context.</p>}
    </details>}
    {word.provenance && <details className="learningDisclosure provenance"><summary>Dictionary source</summary><p>{word.provenance}</p></details>}
  </article>;
}
