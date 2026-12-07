export type WordGrammar = Record<string, string | null>;
const explanations: Record<string, string> = {
  masculine: 'Masculine is a grammatical gender. Articles and adjectives normally agree with the noun.',
  feminine: 'Feminine is a grammatical gender. Articles and adjectives normally agree with the noun.',
  singular: 'Singular refers to one person or thing.',
  plural: 'Plural refers to more than one person or thing.',
  present: 'The present can describe what happens now, habits, or general truths.',
  preterite: 'The preterite presents a past event as completed or bounded.',
  imperfect: 'The imperfect describes past habits, ongoing situations, or background without focusing on their endpoints.',
  future: 'The future can refer to what will happen or express a prediction or conjecture.',
  indicative: 'The indicative presents something as a statement or question about reality.',
  subjunctive: 'The subjunctive commonly appears with wishes, doubt, emotion, or situations not asserted as fact. Its use depends on the construction.',
  imperative: 'The imperative gives a command, instruction, or request.',
  conditional: 'The conditional often corresponds to “would” and can express hypothetical situations or polite requests.',
  infinitive: 'The infinitive is the base form of a verb, such as hablar (“to speak”). It does not identify a subject.',
  gerund: 'A Spanish gerund often ends in -ando or -iendo. With estar it can describe an action in progress.',
  participle: 'A participle can combine with haber in perfect tenses. When used as an adjective, it can agree with a noun.',
  'first-person': 'First person refers to the speaker: yo (“I”) or nosotros/nosotras (“we”).',
  'second-person': 'Second person addresses the listener. Spanish distinguishes tú, vos, usted, vosotros/vosotras, and ustedes; these do not all take the same verb forms.',
  'third-person': 'Third-person verb forms are used with él/ella, ellos/ellas, and also with the formal address usted/ustedes.',
};
export function grammarGuide(grammar: WordGrammar) {
  return Object.entries(grammar).flatMap(([field, value]) => {
    if (!value) return [];
    const alternatives = value.split(' / ');
    const descriptions = alternatives.map(tag => explanations[tag]).filter(Boolean);
    return descriptions.length ? [{ field, label: value.replaceAll('-person', ' person'), explanation: descriptions.join(' ') }] : [];
  });
}
