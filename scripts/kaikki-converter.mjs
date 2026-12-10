export const normalize = value => value.normalize('NFC').toLocaleLowerCase('es').trim();
const posNames = { noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb', pron: 'pronoun', det: 'determiner', article: 'article', prep: 'preposition', conj: 'conjunction', intj: 'interjection', num: 'numeral', particle: 'particle', contraction: 'contraction' };
const excludedTags = new Set(['obsolete', 'archaic', 'rare', 'dated', 'misspelling', 'error-unrecognized-form', 'romanization']);
const acceptedForm = /^[a-záéíóúüñ]+$/u;
export const isSpanishWord = value => typeof value === 'string' && acceptedForm.test(value.normalize('NFC'));
const unique = values => [...new Set(values)];
export function grammarFromTags(tags = []) {
  const pick = choices => { const found = choices.filter(tag => tags.includes(tag)); return found.length ? found.join(' / ') : null; };
  return {
    gender: pick(['masculine', 'feminine', 'neuter']),
    number: pick(['singular', 'plural']),
    tense: pick(['present', 'preterite', 'imperfect', 'past', 'pluperfect', 'future']),
    mood: pick(['indicative', 'subjunctive', 'imperative', 'conditional', 'infinitive', 'gerund', 'participle']),
    person: pick(['first-person', 'second-person', 'third-person']),
  };
}
export function cleanGloss(gloss) {
  if (typeof gloss !== 'string') return null;
  const clean = gloss.replace(/\s+/gu, ' ').trim();
  if (!clean || clean.length > 240 || /(?:^|\b)(?:inflection|plural|feminine|masculine|alternative (?:form|spelling)|misspelling|conjugation) of\b/iu.test(clean)) return null;
  if (/\{\{|\}\}|\[\[|\]\]|<[^>]+>|^#|^\(please/iu.test(clean)) return null;
  return clean;
}
function usableSense(sense) {
  return !(sense.tags ?? []).some(tag => excludedTags.has(tag));
}
function glosses(sense) {
  // Each element is a level in a sense hierarchy, not an independent meaning.
  // Raw glosses preserve construction restrictions removed from parsed glosses.
  const hierarchy = sense.raw_glosses?.length ? sense.raw_glosses : (sense.glosses ?? []);
  const parts = unique(hierarchy.map(cleanGloss).filter(Boolean));
  const combined = parts.join(' — ');
  const result = combined && combined.length <= 240 ? [combined] : [];
  const labels = sense.raw_glosses?.length ? [] : (sense.tags ?? []).filter(tag => ['slang', 'colloquial', 'vulgar', 'offensive', 'derogatory', 'formal', 'informal', 'figuratively', 'Spain', 'Mexico', 'Argentina', 'Chile', 'Latin-America', 'Uruguay'].includes(tag));
  return result.map(gloss => labels.length ? `(${labels.join(', ')}) ${gloss}` : gloss).filter(gloss => gloss.length <= 270);
}
// Resolve references by exact lemma and part of speech, never from sentence context.
function resolveBase(records, word, pos, visited = new Set()) {
  const key = `${word}:${pos}`;
  if (visited.has(key) || visited.size >= 4) return [];
  const next = new Set([...visited, key]);
  const found = [];
  for (const record of records.get(normalize(word)) ?? []) {
    if (record.pos !== pos || record.word !== normalize(word)) continue;
    for (const sense of record.senses ?? []) {
      if (!usableSense(sense)) continue;
      const references = sense.form_of ?? sense.alt_of;
      if (references?.length) {
        for (const reference of references) found.push(...resolveBase(records, reference.word, pos, next));
      } else if (!(sense.tags ?? []).includes('form-of')) {
        for (const gloss of glosses(sense)) found.push({ lemma: normalize(word), gloss });
      }
    }
  }
  return found;
}
export function convertWord(form, records, source) {
  if (!isSpanishWord(form)) return null;
  const grouped = new Map();
  const append = (lemma, pos, tags, meaning) => {
    const grammar = grammarFromTags(tags);
    if (pos === 'verb' && lemma === form && !grammar.mood && /(?:ar|er|ir)$/u.test(form)) grammar.mood = 'infinitive';
    const key = JSON.stringify([lemma, pos, grammar]);
    if (!grouped.has(key)) grouped.set(key, { lemma, partOfSpeech: posNames[pos], grammar, meanings: [] });
    grouped.get(key).meanings.push(meaning);
  };
  for (const record of records.get(form) ?? []) {
    if (!posNames[record.pos] || record.word !== form) continue;
    for (const sense of record.senses ?? []) {
      if (!usableSense(sense)) continue;
      const tags = [...(record.tags ?? []), ...(sense.tags ?? [])];
      // Some function words express morphology in an explicit gloss prefix, not tags.
      const prefix = (sense.glosses?.[0] ?? '').match(/^(?:(?:first-person|second-person|third-person|masculine|feminine|singular|plural)\s+)+/u)?.[0] ?? '';
      tags.push(...prefix.trim().split(/\s+/u).filter(Boolean));
      const references = sense.form_of ?? sense.alt_of;
      // Object/reflexive pronouns have their own literal meanings. Inheriting the
      // nominative base gloss changes "me" into "I" and loses "to me/myself".
      // Contractions likewise cannot be resolved to a component's POS.
      if (record.pos === 'contraction' || (record.pos === 'pron' && references?.length)) {
        const lemma = record.pos === 'pron' && references.length === 1 && isSpanishWord(references[0].word)
          ? normalize(references[0].word) : form;
        let meanings = glosses(sense);
        // A form-of gloss can be entirely structural while its reference.extra
        // supplies an explicit translation, e.g. ellos: plural of él (they, them).
        // Use only that source translation, never the base's singular gloss.
        if (!meanings.length && record.pos === 'pron') meanings = references.map(r => cleanGloss(r.extra)).filter(Boolean);
        for (const meaning of meanings) append(lemma, record.pos, tags, meaning);
      } else if (references?.length) {
        for (const reference of references) {
          for (const base of resolveBase(records, reference.word, record.pos)) {
            append(base.lemma, record.pos, tags, `${base.gloss} (base meaning)`);
          }
        }
      } else if (!tags.includes('form-of') && !(record.pos === 'verb' && record.senses.some(s => s.form_of?.length))) {
        for (const meaning of glosses(sense)) append(form, record.pos, tags, meaning);
      }
    }
  }
  const candidates = [...grouped.values()].map(a => ({ ...a, meanings: unique(a.meanings).slice(0, 20) })).filter(a => a.meanings.length);
  // Wiktextract emits an empty parent inflection plus its detailed children.
  const analyses = candidates.filter(a => !(a.partOfSpeech === 'verb' && Object.values(a.grammar).every(v => v === null)
    && candidates.some(b => b !== a && b.lemma === a.lemma && b.partOfSpeech === a.partOfSpeech
      && Object.values(b.grammar).some(v => v !== null) && a.meanings.every(m => b.meanings.includes(m)))));
  // Quarantine overflow rather than silently losing grammatical alternatives.
  if (!analyses.length || analyses.length > 20) return null;
  return { form, source, reviewStatus: 'reviewed', analyses };
}
