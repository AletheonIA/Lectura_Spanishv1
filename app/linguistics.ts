import type { Grammar } from "./types";

const explicit: Record<string, Grammar> = {
  era: { lemma: "ser", form: "Imperfect indicative · first/third-person singular", partOfSpeech: "Verb" },
  pasaba: { lemma: "pasar", form: "Imperfect indicative · first/third-person singular", partOfSpeech: "Verb" },
  estaba: { lemma: "estar", form: "Imperfect indicative · first/third-person singular", partOfSpeech: "Verb" },
  salíamos: { lemma: "salir", form: "Imperfect indicative · first-person plural", partOfSpeech: "Verb" },
  conocía: { lemma: "conocer", form: "Imperfect indicative · first/third-person singular", partOfSpeech: "Verb" },
  enseñaba: { lemma: "enseñar", form: "Imperfect indicative · first/third-person singular", partOfSpeech: "Verb" },
  encontramos: { lemma: "encontrar", form: "Preterite or present indicative · first-person plural", partOfSpeech: "Verb" },
  había: { lemma: "haber", form: "Imperfect indicative · first/third-person singular", partOfSpeech: "Auxiliary verb" },
  desaparecido: { lemma: "desaparecer", form: "Past participle", partOfSpeech: "Verb" },
  pudimos: { lemma: "poder", form: "Preterite indicative · first-person plural", partOfSpeech: "Verb" },
  comienza: { lemma: "comenzar", form: "Present indicative · third-person singular", partOfSpeech: "Verb" },
  tengo: { lemma: "tener", form: "Present indicative · first-person singular", partOfSpeech: "Verb" },
  estudiar: { lemma: "estudiar", form: "Infinitive", partOfSpeech: "Verb" },
};

const irregular: Record<string, Record<string, string[]>> = {
  ser: { Present: ["soy", "eres", "es", "somos", "son"], Preterite: ["fui", "fuiste", "fue", "fuimos", "fueron"], Imperfect: ["era", "eras", "era", "éramos", "eran"], Future: ["seré", "serás", "será", "seremos", "serán"] },
  estar: { Present: ["estoy", "estás", "está", "estamos", "están"], Preterite: ["estuve", "estuviste", "estuvo", "estuvimos", "estuvieron"], Imperfect: ["estaba", "estabas", "estaba", "estábamos", "estaban"], Future: ["estaré", "estarás", "estará", "estaremos", "estarán"] },
  tener: { Present: ["tengo", "tienes", "tiene", "tenemos", "tienen"], Preterite: ["tuve", "tuviste", "tuvo", "tuvimos", "tuvieron"], Imperfect: ["tenía", "tenías", "tenía", "teníamos", "tenían"], Future: ["tendré", "tendrás", "tendrá", "tendremos", "tendrán"] },
  poder: { Present: ["puedo", "puedes", "puede", "podemos", "pueden"], Preterite: ["pude", "pudiste", "pudo", "pudimos", "pudieron"], Imperfect: ["podía", "podías", "podía", "podíamos", "podían"], Future: ["podré", "podrás", "podrá", "podremos", "podrán"] },
  haber: { Present: ["he", "has", "ha", "hemos", "han"], Preterite: ["hube", "hubiste", "hubo", "hubimos", "hubieron"], Imperfect: ["había", "habías", "había", "habíamos", "habían"], Future: ["habré", "habrás", "habrá", "habremos", "habrán"] },
};

function regularConjugations(lemma: string) {
  const ending = lemma.slice(-2), stem = lemma.slice(0, -2);
  if (!("ar" === ending || "er" === ending || "ir" === ending)) return [];
  const present = ending === "ar" ? ["o", "as", "a", "amos", "an"] : ending === "er" ? ["o", "es", "e", "emos", "en"] : ["o", "es", "e", "imos", "en"];
  const preterite = ending === "ar" ? ["é", "aste", "ó", "amos", "aron"] : ["í", "iste", "ió", "imos", "ieron"];
  const imperfect = ending === "ar" ? ["aba", "abas", "aba", "ábamos", "aban"] : ["ía", "ías", "ía", "íamos", "ían"];
  return [{ tense: "Present", forms: present.map((x) => stem + x) }, { tense: "Preterite", forms: preterite.map((x) => stem + x) }, { tense: "Imperfect", forms: imperfect.map((x) => stem + x) }, { tense: "Future", forms: ["é", "ás", "á", "emos", "án"].map((x) => lemma + x) }];
}

export function analyzeSpanish(source: string): Grammar {
  const word = source.toLocaleLowerCase("es");
  const base = explicit[word] ?? (/^(.*(?:ar|er|ir))$/u.test(word) ? { lemma: word, form: "Infinitive", partOfSpeech: "Verb" } : {});
  if (!base.lemma || !base.partOfSpeech?.includes("Verb")) return base;
  const rows = irregular[base.lemma] ? Object.entries(irregular[base.lemma]).map(([tense, forms]) => ({ tense, forms })) : regularConjugations(base.lemma);
  return { ...base, conjugations: rows.length ? rows : undefined };
}
