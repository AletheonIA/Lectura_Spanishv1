import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { hasPassageAlignment, TRANSLATION_SEGMENTS_SCHEMA, PASSAGE_ALIGNMENT_INSTRUCTIONS } from '../../../translation-service/src/passage.ts';
import { selectionLimitError } from '../../selection.mjs';
import { wordResponse, type WordLookup } from './word-response';
import {
  buildTranslationInput,
  DETAIL_INSTRUCTIONS,
  TRANSLATION_INSTRUCTIONS,
  TRANSLATION_PROMPT_VERSION,
} from "./prompt";
import {
  isTranslationAnalysis,
  isTranslationSummary,
  TRANSLATION_ANALYSIS_SCHEMA,
  TRANSLATION_SUMMARY_SCHEMA,
  type SelectionType,
  type TranslationAnalysis,
  type TranslationSummary,
  type TranslationToken,
} from "./schema";
import { exactPartOfSpeech, exactSummary } from "./lexicon";
import {
  checkRequestLimits,
  clientKeyFromRequest,
  getCached,
  makeCacheKey,
  recordCacheHit,
  recordUsage,
  setCached,
} from "./runtime";

type Conjugation = { tense: string; forms: string[] };
type Grammar = { lemma?: string; form?: string; partOfSpeech?: string; conjugations?: Conjugation[] };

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

const labels: Record<string, Grammar> = {
  el: { form: "Masculine singular", partOfSpeech: "Definite article" }, la: { form: "Feminine singular", partOfSpeech: "Definite article" }, los: { form: "Masculine plural", partOfSpeech: "Definite article" }, las: { form: "Feminine plural", partOfSpeech: "Definite article" }, un: { form: "Masculine singular", partOfSpeech: "Indefinite article" }, una: { form: "Feminine singular", partOfSpeech: "Indefinite article" }, todo: { form: "Masculine singular", partOfSpeech: "Determiner" }, todos: { form: "Masculine plural", partOfSpeech: "Determiner" }, con: { form: "Invariable", partOfSpeech: "Preposition" }, de: { form: "Invariable", partOfSpeech: "Preposition" }, en: { form: "Invariable", partOfSpeech: "Preposition" }, por: { form: "Invariable", partOfSpeech: "Preposition" }, para: { form: "Invariable", partOfSpeech: "Preposition" }, y: { form: "Invariable", partOfSpeech: "Conjunction" }, pero: { form: "Invariable", partOfSpeech: "Conjunction" }, mi: { form: "Singular possessive", partOfSpeech: "Determiner" }, mis: { form: "Plural possessive", partOfSpeech: "Determiner" }, me: { form: "First-person singular", partOfSpeech: "Object pronoun" }, se: { form: "Third-person/reflexive", partOfSpeech: "Pronoun" }, no: { form: "Negative", partOfSpeech: "Adverb" }, pregunta: { form: "Feminine singular", partOfSpeech: "Noun" }, viaje: { form: "Masculine singular", partOfSpeech: "Noun" },
};

const irregular: Record<string, Record<string, string[]>> = {
  ser: { Present: ["soy", "eres", "es", "somos", "son"], Preterite: ["fui", "fuiste", "fue", "fuimos", "fueron"], Imperfect: ["era", "eras", "era", "éramos", "eran"], Future: ["seré", "serás", "será", "seremos", "serán"] },
  estar: { Present: ["estoy", "estás", "está", "estamos", "están"], Preterite: ["estuve", "estuviste", "estuvo", "estuvimos", "estuvieron"], Imperfect: ["estaba", "estabas", "estaba", "estábamos", "estaban"], Future: ["estaré", "estarás", "estará", "estaremos", "estarán"] },
  tener: { Present: ["tengo", "tienes", "tiene", "tenemos", "tienen"], Preterite: ["tuve", "tuviste", "tuvo", "tuvimos", "tuvieron"], Imperfect: ["tenía", "tenías", "tenía", "teníamos", "tenían"], Future: ["tendré", "tendrás", "tendrá", "tendremos", "tendrán"] },
  poder: { Present: ["puedo", "puedes", "puede", "podemos", "pueden"], Preterite: ["pude", "pudiste", "pudo", "pudimos", "pudieron"], Imperfect: ["podía", "podías", "podía", "podíamos", "podían"], Future: ["podré", "podrás", "podrá", "podremos", "podrán"] },
  haber: { Present: ["he", "has", "ha", "hemos", "han"], Preterite: ["hube", "hubiste", "hubo", "hubimos", "hubieron"], Imperfect: ["había", "habías", "había", "habíamos", "habían"], Future: ["habré", "habrás", "habrá", "habremos", "habrán"] },
};

function regularConjugations(lemma: string): Conjugation[] {
  const ending = lemma.slice(-2), stem = lemma.slice(0, -2);
  if (!["ar", "er", "ir"].includes(ending)) return [];
  const present = ending === "ar" ? ["o", "as", "a", "amos", "an"] : ending === "er" ? ["o", "es", "e", "emos", "en"] : ["o", "es", "e", "imos", "en"];
  const preterite = ending === "ar" ? ["é", "aste", "ó", "amos", "aron"] : ["í", "iste", "ió", "imos", "ieron"];
  const imperfect = ending === "ar" ? ["aba", "abas", "aba", "ábamos", "aban"] : ["ía", "ías", "ía", "íamos", "ían"];
  return [{ tense: "Present", forms: present.map(x => stem + x) }, { tense: "Preterite", forms: preterite.map(x => stem + x) }, { tense: "Imperfect", forms: imperfect.map(x => stem + x) }, { tense: "Future", forms: ["é", "ás", "á", "emos", "án"].map(x => lemma + x) }];
}

function analyze(source: string): Grammar {
  const word = source.toLocaleLowerCase("es");
  const base = explicit[word] || labels[word] || (/^(.*(?:ar|er|ir))$/u.test(word) ? { lemma: word, form: "Infinitive", partOfSpeech: "Verb" } : {});
  if (!base.lemma || !base.partOfSpeech?.includes("Verb")) return base;
  const rows = irregular[base.lemma]
    ? Object.entries(irregular[base.lemma]).map(([tense, forms]) => ({ tense, forms }))
    : regularConjugations(base.lemma);
  return { ...base, conjugations: rows.length ? rows : undefined };
}

const WORD_PATTERN = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const MAX_CONTEXT_LENGTH = 2_000;
const MAX_OUTPUT_TOKENS = 1_800;
const PROMPT_CACHE_MIN_CHARS = 8_192;

class TranslationRequestError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "TranslationRequestError";
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeComparableText(value: string) {
  return value
    .toLocaleLowerCase("es")
    .replace(/[^\p{L}\p{M}]+/gu, " ")
    .trim();
}

function selectionTypeFor(text: string, context: string, tokens: string[]): SelectionType {
  if (tokens.length === 1) return "word";
  return normalizeComparableText(text) === normalizeComparableText(context)
    ? "sentence"
    : "phrase";
}

function timeoutFromEnvironment() {
  const configured = Number(process.env.OPENAI_TRANSLATION_TIMEOUT_MS);
  return Number.isFinite(configured) && configured >= 5_000 && configured <= 60_000
    ? configured
    : 60_000;
}

function modelNameFromEnvironment(detail = false) {
  return (
    (detail && process.env.OPENAI_TRANSLATION_DETAIL_MODEL?.trim()) ||
    process.env.OPENAI_TRANSLATION_MODEL?.trim() ||
    "gpt-5.4-mini"
  );
}

function emptyToken(surface: string): TranslationToken {
  return {
    surface,
    lemma: null,
    standaloneMeaning: null,
    contextualMeaning: null,
    partOfSpeech: null,
    grammar: {
      gender: null,
      number: null,
      tense: null,
      mood: null,
      person: null,
    },
  };
}

function alignModelTokens(
  expectedTokens: string[],
  modelTokens: TranslationToken[],
) {
  if (expectedTokens.length === modelTokens.length) {
    return modelTokens.map((token, index) => ({
      ...token,
      surface: expectedTokens[index],
    }));
  }

  let modelIndex = 0;
  return expectedTokens.map((surface) => {
    const expected = normalizeComparableText(surface);
    while (
      modelIndex < modelTokens.length &&
      normalizeComparableText(modelTokens[modelIndex].surface) !== expected
    ) {
      modelIndex += 1;
    }

    if (modelIndex >= modelTokens.length) return emptyToken(surface);
    const token = { ...modelTokens[modelIndex], surface };
    modelIndex += 1;
    return token;
  });
}

type ModelToken = {
  surface: string;
  standaloneMeaning: string | null;
  contextualMeaning: string | null;
  lemma?: string | null;
  partOfSpeech?: string | null;
  grammar?: TranslationToken["grammar"];
};

type ModelUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
};

function modelInput(selectedText: string, context: string, selectionType: SelectionType, tokens: string[]) {
  return [
    {
      role: "user" as const,
      content: [
        {
          type: "input_text" as const,
          text: buildTranslationInput({
            selectedText,
            context,
            selectionType,
            tokens,
          }),
        },
      ],
    },
  ];
}

function promptCacheOptions(instructions: string) {
  // The selected text and context are dynamic. Only the stable instruction
  // prefix can benefit from prompt caching, so do not opt in for short prompts.
  if (instructions.length < PROMPT_CACHE_MIN_CHARS) return {};
  return {
    prompt_cache_key: "lectura-translation-v4",
    prompt_cache_retention: "24h" as const,
  };
}

type ValidModelResponse = {
  contextualTranslation: string;
  tokens: Array<{ surface: string }>;
};

async function requestModel<T extends ValidModelResponse>(options: {
  selectedText: string;
  context: string;
  selectionType: SelectionType;
  tokens: string[];
  detail: boolean;
  schema: unknown;
  isValid: (value: unknown) => value is T;
  passage?: boolean;
  signal?: AbortSignal;
}): Promise<{ analysis: T; model: string; usage: ModelUsage }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new TranslationRequestError(
      "Translation service is not configured.",
      503,
    );
  }

  const instructions = (options.detail ? DETAIL_INSTRUCTIONS : TRANSLATION_INSTRUCTIONS) + (options.passage ? PASSAGE_ALIGNMENT_INSTRUCTIONS : '');
  const input = modelInput(
    options.selectedText,
    options.context,
    options.selectionType,
    options.tokens,
  );
  const model = modelNameFromEnvironment(options.detail);
  const client = new OpenAI({ apiKey, timeout: timeoutFromEnvironment() });
  const response = await client.responses.create({
    model,
    instructions,
    input,
    reasoning: { effort: "none" },
    max_output_tokens: Math.min(
      MAX_OUTPUT_TOKENS,
      240 + options.tokens.length * (options.passage ? 60 : options.detail ? 40 : 24),
    ),
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: options.detail
          ? "lectura_translation_detail"
          : "lectura_translation_summary",
        strict: true,
        schema: options.schema as Record<string, unknown>,
      },
    },
    store: false,
    ...promptCacheOptions(instructions),
  }, { signal: options.signal });

  if (
    response.status !== "completed" ||
    !response.output_text ||
    !response.output_text.trim()
  ) {
    throw new Error("The translation model returned no completed analysis.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(response.output_text);
  } catch {
    throw new Error("The translation model returned invalid JSON.");
  }

  if (!options.isValid(parsed)) {
    throw new Error("The translation model returned an invalid analysis.");
  }

  if (!parsed.contextualTranslation.trim() || parsed.tokens.some((token) => !token.surface.trim())) {
    throw new Error("The translation model returned incomplete analysis.");
  }

  return {
    analysis: parsed,
    model,
    usage: {
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
      cachedTokens: response.usage?.input_tokens_details?.cached_tokens ?? 0,
    },
  };
}

async function requestSummary(
  selectedText: string,
  context: string,
  selectionType: SelectionType,
  tokens: string[],
  passage = false,
  signal?: AbortSignal,
) {
  const result = await requestModel<TranslationSummary>({
    selectedText,
    context,
    selectionType,
    tokens,
    detail: false,
    schema: passage ? {
      ...TRANSLATION_SUMMARY_SCHEMA,
      properties: { ...TRANSLATION_SUMMARY_SCHEMA.properties, translationSegments: TRANSLATION_SEGMENTS_SCHEMA },
      required: [...TRANSLATION_SUMMARY_SCHEMA.required, 'translationSegments'],
    } : TRANSLATION_SUMMARY_SCHEMA,
    isValid: (value): value is TranslationSummary => isTranslationSummary(value) && (!passage || hasPassageAlignment(value, tokens)),
    passage,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutFromEnvironment())]) : AbortSignal.timeout(timeoutFromEnvironment()),
  });
  const normalizedTokens = alignSummaryTokens(tokens, result.analysis.tokens);
  return {
    ...result,
    analysis: {
      ...result.analysis,
      selectionType,
      tokens: normalizedTokens,
    },
  };
}

async function requestAnalysis(
  selectedText: string,
  context: string,
  selectionType: SelectionType,
  tokens: string[],
) {
  const result = await requestModel<TranslationAnalysis>({
    selectedText,
    context,
    selectionType,
    tokens,
    detail: true,
    schema: TRANSLATION_ANALYSIS_SCHEMA,
    isValid: isTranslationAnalysis,
  });
  const normalizedTokens = alignModelTokens(tokens, result.analysis.tokens);
  return {
    ...result,
    analysis: {
      ...result.analysis,
      selectionType,
      tokens: normalizedTokens,
    },
  };
}

async function requestCloudTranslation(
  selectedText: string,
  context: string,
  detail: boolean,
  selectionType: SelectionType,
  tokens: string[],
  passage = false,
  signal?: AbortSignal,
): Promise<{
  analysis: TranslationAnalysis | TranslationSummary;
  model: string;
  usage: ModelUsage;
  dictionaryHit: boolean;
} | null> {
  const baseUrl = process.env.LECTURA_TRANSLATION_SERVICE_URL?.trim();
  const serviceToken = process.env.LECTURA_TRANSLATION_SERVICE_TOKEN?.trim();
  if (!baseUrl || !serviceToken) return null;

  const response = await fetch(`${baseUrl.replace(/\/+$/u, "")}/v1/translate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-service-token": serviceToken,
    },
    body: JSON.stringify({ text: selectedText, context, detail, passage }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutFromEnvironment())]) : AbortSignal.timeout(timeoutFromEnvironment()),
  });
  const payload = (await response.json()) as {
    analysis?: unknown;
    model?: string;
    dictionaryHit?: boolean;
    usage?: Partial<ModelUsage>;
    error?: string;
    errorCode?: string;
  };
  if (!response.ok) {
    throw new TranslationRequestError(payload.error || `Translation service failed (${response.status}).`, response.status, payload.errorCode);
  }
  if (!isTranslationAnalysis(payload.analysis)) {
    throw new Error("Cloud translation service returned an invalid analysis.");
  }
  if (passage && !hasPassageAlignment(payload.analysis, tokens)) throw new Error('Cloud translation service returned invalid passage alignment.');

  const alignedTokens = detail
    ? alignModelTokens(tokens, payload.analysis.tokens)
    : alignSummaryTokens(
        tokens,
        payload.analysis.tokens.map((token) => ({
          surface: token.surface,
          standaloneMeaning: token.standaloneMeaning,
          contextualMeaning: token.contextualMeaning,
        })),
      );
  const analysis: TranslationAnalysis | TranslationSummary = detail
    ? { ...payload.analysis, selectionType, tokens: alignedTokens }
    : {
        selectionType,
        contextualTranslation: payload.analysis.contextualTranslation,
        literalTranslation: payload.analysis.literalTranslation,
        isIdiom: payload.analysis.isIdiom,
        phraseExplanation: payload.analysis.phraseExplanation,
        tokens: alignedTokens,
        confidence: payload.analysis.confidence,
        uncertaintyNote: payload.analysis.uncertaintyNote,
        ...(passage && hasPassageAlignment(payload.analysis, tokens) ? { translationSegments: payload.analysis.translationSegments } : {}),
      };

  return {
    analysis,
    model: payload.model || modelNameFromEnvironment(detail),
    usage: {
      inputTokens: payload.usage?.inputTokens ?? 0,
      outputTokens: payload.usage?.outputTokens ?? 0,
      cachedTokens: payload.usage?.cachedTokens ?? 0,
    },
    dictionaryHit: payload.dictionaryHit === true,
  };
}

function alignSummaryTokens(
  expectedTokens: string[],
  modelTokens: TranslationSummary["tokens"],
) {
  if (expectedTokens.length === modelTokens.length) {
    return modelTokens.map((token, index) => ({
      ...token,
      surface: expectedTokens[index],
    }));
  }

  let modelIndex = 0;
  return expectedTokens.map((surface) => {
    const expected = normalizeComparableText(surface);
    while (
      modelIndex < modelTokens.length &&
      normalizeComparableText(modelTokens[modelIndex].surface) !== expected
    ) {
      modelIndex += 1;
    }
    if (modelIndex >= modelTokens.length) {
      return {
        surface,
        standaloneMeaning: null,
        contextualMeaning: null,
      };
    }
    const token = { ...modelTokens[modelIndex], surface };
    modelIndex += 1;
    return token;
  });
}

function formatGrammar(grammar: TranslationToken["grammar"] | undefined): string | undefined {
  if (!grammar) return undefined;
  const values = [
    grammar.gender,
    grammar.number,
    grammar.tense,
    grammar.mood,
    grammar.person,
  ].filter((value): value is string => Boolean(value));
  return values.length ? values.join(" · ") : undefined;
}

function buildWords(tokens: string[], analysis: { tokens: ModelToken[] }) {
  return tokens.map((source, index) => {
    const token = analysis.tokens[index];
    const existing = analyze(source);
    const lemmaAnalysis = token.lemma ? analyze(token.lemma) : existing;
    const translation =
      token.contextualMeaning || token.standaloneMeaning || source;
    const form = formatGrammar(token.grammar) || existing.form;

    return {
      source,
      translation,
      standaloneMeaning: token.standaloneMeaning,
      contextualMeaning: token.contextualMeaning,
      lemma: token.lemma || lemmaAnalysis.lemma || undefined,
      form,
      partOfSpeech:
        token.partOfSpeech ||
        existing.partOfSpeech ||
        exactPartOfSpeech(source),
      ...(existing.conjugations || lemmaAnalysis.conjugations
        ? { conjugations: existing.conjugations || lemmaAnalysis.conjugations }
        : {}),
    };
  });
}

function getErrorStatus(error: unknown) {
  if (isRecord(error) && typeof error.status === "number") {
    if (error.status === 429) return 429;
    if (error.status >= 400 && error.status < 500) return 502;
  }
  if (error instanceof Error && /timeout|timed out/i.test(error.message)) {
    return 504;
  }
  return 502;
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!isRecord(body) || typeof body.text !== "string") {
    return NextResponse.json({ error: "Invalid selection" }, { status: 400 });
  }

  if (
    "context" in body &&
    body.context !== undefined &&
    body.context !== null &&
    typeof body.context !== "string"
  ) {
    return NextResponse.json({ error: "Invalid context" }, { status: 400 });
  }

  const legacyRequest = body.mode === undefined;
  const detailRequest = body.mode === "details" || legacyRequest;
  const passageRequest = body.mode === 'passage';
  const supportedMode = body.mode === "selection" || body.mode === "details" || passageRequest || legacyRequest;
  if (!supportedMode) {
    return NextResponse.json(
      { error: "Use a word lookup or a bounded passage translation section." },
      { status: 400 },
    );
  }

  const text = body.text.trim();
  const context =
    typeof body.context === "string" && body.context.trim()
      ? body.context.trim()
      : text;

  if (
    !text ||
    context.length > MAX_CONTEXT_LENGTH
  ) {
    return NextResponse.json({ error: "Invalid selection" }, { status: 400 });
  }

  const tokens = text.match(WORD_PATTERN) || [];
  const limitError = selectionLimitError(text);
  if (limitError) {
    return NextResponse.json({ error: limitError }, { status: 400 });
  }
  if (!tokens.length) {
    return NextResponse.json({ error: "Invalid selection" }, { status: 400 });
  }

  const selectionType = selectionTypeFor(text, context, tokens);
  // Every individual-word lookup is standalone, regardless of supplied context.
  // Passage preparation is explicit and cannot overwrite dictionary facts.
  if (selectionType === 'word' && !passageRequest) {
    const baseUrl = process.env.LECTURA_TRANSLATION_SERVICE_URL?.trim();
    const serviceToken = process.env.LECTURA_TRANSLATION_SERVICE_TOKEN?.trim();
    if (!baseUrl || !serviceToken) return NextResponse.json({ error: 'Start the local translation service to use the word dictionary.' }, { status: 503 });
    try {
      const response = await fetch(`${baseUrl.replace(/\/+$/u, '')}/v1/words/lookup`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': serviceToken },
        body: JSON.stringify({ forms: [tokens[0]] }), signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error('Dictionary lookup failed.');
      const payload = await response.json() as { entries: WordLookup[] };
      return NextResponse.json(wordResponse(tokens[0]!, payload.entries[0]));
    } catch {
      return NextResponse.json({ error: 'The local word dictionary is unavailable.' }, { status: 503 });
    }
  }
  const clientKey = clientKeyFromRequest(request);
  const model = modelNameFromEnvironment(detailRequest);
  const mode = passageRequest ? 'passage' : legacyRequest ? "legacy" : detailRequest ? "details" : "selection";
  const cacheKey = makeCacheKey({
    text,
    context,
    selectionType,
    mode,
    model,
    promptVersion: TRANSLATION_PROMPT_VERSION,
  });

  try {
    const cached = getCached<TranslationAnalysis | TranslationSummary>(cacheKey);
    if (cached) {
      recordCacheHit(clientKey, mode, "memory");
      const words = buildWords(tokens, cached);
      return NextResponse.json(buildResponse(cached, words, selectionType, {
        cacheHit: true,
        model,
      }));
    }

    if (!detailRequest && !passageRequest) {
      const exact = exactSummary(text, tokens, selectionType);
      if (exact) {
        setCached(cacheKey, exact);
        recordCacheHit(clientKey, mode, "exact");
        return NextResponse.json(buildResponse(exact, buildWords(tokens, exact), selectionType, {
          cacheHit: true,
          dictionaryHit: true,
          model,
        }));
      }
    }

    const limits = checkRequestLimits(clientKey);
    if (!limits.allowed) {
      const response = NextResponse.json(
        {
          error:
            limits.reason === "daily_budget"
              ? "Daily translation budget reached. Please try again tomorrow."
              : "Too many translation requests. Please wait a moment and try again.",
        },
        { status: 429 },
      );
      response.headers.set("retry-after", String(limits.retryAfter));
      return response;
    }

    const result =
      (await requestCloudTranslation(text, context, detailRequest, selectionType, tokens, passageRequest, request.signal)) ||
      (detailRequest
        ? await requestAnalysis(text, context, selectionType, tokens)
        : await requestSummary(text, context, selectionType, tokens, passageRequest, request.signal));
    setCached(cacheKey, result.analysis);
    const usage = recordUsage(clientKey, mode, result.model, result.usage);
    const words = buildWords(tokens, result.analysis);
    return NextResponse.json(
      buildResponse(result.analysis, words, selectionType, {
        cacheHit: false,
        dictionaryHit: "dictionaryHit" in result ? result.dictionaryHit : false,
        model: result.model,
        usage,
      }),
    );
  } catch (error) {
    if (error instanceof TranslationRequestError) {
      return NextResponse.json({ error: error.message, ...(error.code ? { errorCode: error.code } : {}) }, { status: error.status });
    }

    console.error("[translate] model request failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      status: getErrorStatus(error),
    });
    return NextResponse.json(
      { error: "Translation service is temporarily unavailable." },
      { status: getErrorStatus(error) },
    );
  }
}

function buildResponse(
  analysis: TranslationAnalysis | TranslationSummary,
  words: ReturnType<typeof buildWords>,
  selectionType: SelectionType,
  metadata: Record<string, unknown>,
) {
  const note = [analysis.phraseExplanation]
    .filter((value): value is string => Boolean(value))
    .join(" ") || undefined;

  return {
    full: analysis.contextualTranslation,
    words,
    note,
    contextualTranslation: analysis.contextualTranslation,
    literalTranslation: analysis.literalTranslation,
    isIdiom: analysis.isIdiom,
    tokens: analysis.tokens,
    phraseExplanation: analysis.phraseExplanation,
    confidence: analysis.confidence,
    uncertaintyNote: analysis.uncertaintyNote,
    promptVersion: TRANSLATION_PROMPT_VERSION,
    selectionType,
    ...('translationSegments' in analysis ? { translationSegments: analysis.translationSegments } : {}),
    ...metadata,
  };
}
