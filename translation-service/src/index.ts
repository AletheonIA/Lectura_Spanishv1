import { TRANSLATION_INSTRUCTIONS, TRANSLATION_PROMPT_VERSION, buildTranslationInput, normalizeSpanish } from "./prompt.ts";
import { lexicalEndpoint, lookupWords } from './lexical.ts';
import { hasPassageAlignment, PASSAGE_ALIGNMENT_INSTRUCTIONS, TRANSLATION_SEGMENTS_SCHEMA } from './passage.ts';
import { reserveRequestBudget, requestBudgetStatus, RequestBudgetError } from './request-budget.ts';
import type {
  DictionaryEntry,
  ServiceEnv,
  TranslationAnalysis,
} from "./types.ts";

const WORD_PATTERN = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const MAX_TEXT_LENGTH = 500;
const MAX_CONTEXT_LENGTH = 2_000;
const MAX_TOKENS = 40;
const MAX_DICTIONARY_ENTRIES_PER_IMPORT = 10_000;
const MAX_DICTIONARY_REFERENCE = 5;
const MAX_VECTOR_REINDEX_ENTRIES = 50_000;
const VECTOR_BATCH_SIZE = 100;
const rateState = new Map<string, { startedAt: number; count: number }>();

type ModelUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
};

type RecordedUsage = ModelUsage & { estimatedCostUsd: number };

function numberFromEnvironment(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function currentDay() {
  return new Date().toISOString().slice(0, 10);
}

function modelRates(model: string) {
  if (model.includes("text-embedding-3-small")) return { input: 0.02, cachedInput: 0.02, output: 0 };
  if (model.includes("gpt-5.5")) return { input: 5, cachedInput: 0.5, output: 30 };
  if (model.includes("gpt-5.4-mini")) return { input: 0.75, cachedInput: 0.075, output: 4.5 };
  if (model.includes("gpt-5-mini")) return { input: 0.25, cachedInput: 0.025, output: 2 };
  return { input: 0.75, cachedInput: 0.075, output: 4.5 };
}

function estimatedCost(model: string, usage: ModelUsage) {
  const rates = modelRates(model);
  const uncachedInput = Math.max(0, usage.inputTokens - usage.cachedTokens);
  return (
    (uncachedInput * rates.input + usage.cachedTokens * rates.cachedInput + usage.outputTokens * rates.output) /
    1_000_000
  );
}

function serviceClientKey(request: Request) {
  return request.headers.get("cf-connecting-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "anonymous";
}

function allowRate(request: Request, env: ServiceEnv) {
  const now = Date.now();
  const windowMs = numberFromEnvironment(env.LECTURA_RATE_LIMIT_WINDOW_MS, 5 * 60_000);
  const maxRequests = numberFromEnvironment(env.LECTURA_RATE_LIMIT_REQUESTS, 30);
  const key = serviceClientKey(request);
  const existing = rateState.get(key);
  const current = !existing || now - existing.startedAt >= windowMs
    ? { startedAt: now, count: 0 }
    : existing;
  if (maxRequests > 0 && current.count >= maxRequests) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.startedAt + windowMs - now) / 1_000)) };
  }
  current.count += 1;
  rateState.set(key, current);
  return { allowed: true, retryAfter: 0 };
}

export function extractTokens(text: string) {
  return text.match(WORD_PATTERN) ?? [];
}

export function isTranslationAnalysis(value: unknown): value is TranslationAnalysis {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const nullableString = (item: unknown) => item === null || typeof item === "string";
  const grammarIsValid = (item: unknown) => {
    if (!item || typeof item !== "object") return false;
    const grammar = item as Record<string, unknown>;
    return ["gender", "number", "tense", "mood", "person"].every((key) => nullableString(grammar[key]));
  };
  const tokenIsValid = (item: unknown) => {
    if (!item || typeof item !== "object") return false;
    const token = item as Record<string, unknown>;
    return (
      typeof token.surface === "string" &&
      nullableString(token.lemma) &&
      nullableString(token.standaloneMeaning) &&
      nullableString(token.contextualMeaning) &&
      nullableString(token.partOfSpeech) &&
      grammarIsValid(token.grammar)
    );
  };
  return (
    ["word", "phrase", "sentence"].includes(String(record.selectionType)) &&
    typeof record.contextualTranslation === "string" &&
    nullableString(record.literalTranslation) &&
    typeof record.isIdiom === "boolean" &&
    nullableString(record.phraseExplanation) &&
    Array.isArray(record.tokens) &&
    record.tokens.every(tokenIsValid) &&
    nullableString(record.teachingExplanation) &&
    ["high", "medium", "low"].includes(String(record.confidence))
    && nullableString(record.uncertaintyNote)
  );
}

export function buildSelectionType(tokens: string[], text: string, context = text) {
  if (tokens.length === 1) return "word" as const;
  return normalizeSpanish(text).replace(/\s+/gu, " ").trim() === normalizeSpanish(context).replace(/\s+/gu, " ").trim()
    ? "sentence" as const
    : "phrase" as const;
}

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type, x-service-token, x-dictionary-import-token",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    },
  });
}

function requireToken(request: Request, env: ServiceEnv, name: "SERVICE_TOKEN" | "DICTIONARY_IMPORT_TOKEN") {
  const expected = env[name]?.trim();
  if (!expected) throw new Error(`${name} is not configured.`);
  const header = name === "SERVICE_TOKEN" ? "x-service-token" : "x-dictionary-import-token";
  if (request.headers.get(header) !== expected) throw new Error("Unauthorized.");
}

function requireDatabase(env: ServiceEnv) {
  if (!env.DB) throw new Error("D1 binding DB is not configured.");
  return env.DB;
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function compactDictionaryEntry(entry: DictionaryEntry): DictionaryEntry {
  return {
    spanish: entry.spanish.slice(0, 120),
    english: entry.english.slice(0, 160),
    partOfSpeech: entry.partOfSpeech?.slice(0, 80) || "",
    notes: entry.notes?.slice(0, 160) || "",
    source: entry.source?.slice(0, 80) || "",
  };
}

async function embedding(
  env: ServiceEnv,
  text: string,
): Promise<{ vector: number[]; usage: ModelUsage } | null> {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey || !env.VECTOR_INDEX) return null;
  const model = env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small";
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model, input: text.slice(0, MAX_CONTEXT_LENGTH) }),
  });
  if (!response.ok) return null;
  const payload = await response.json() as {
    data?: Array<{ embedding?: number[] }>;
    usage?: { prompt_tokens?: number };
  };
  const vector = payload.data?.[0]?.embedding;
  if (!vector?.length) return null;
  return {
    vector,
    usage: {
      inputTokens: payload.usage?.prompt_tokens ?? 0,
      outputTokens: 0,
      cachedTokens: 0,
    },
  };
}

function entryFromMetadata(metadata: Record<string, unknown> | undefined): DictionaryEntry | null {
  if (!metadata || typeof metadata.spanish !== "string" || typeof metadata.english !== "string") {
    return null;
  }
  return compactDictionaryEntry({
    spanish: metadata.spanish,
    english: metadata.english,
    partOfSpeech: typeof metadata.partOfSpeech === "string" ? metadata.partOfSpeech : "",
    notes: typeof metadata.notes === "string" ? metadata.notes : "",
    source: typeof metadata.source === "string" ? metadata.source : "vectorize",
  });
}

async function dictionaryReference(
  db: D1Database,
  env: ServiceEnv,
  text: string,
  tokens: string[],
  allowVector = true,
) {
  const noEmbedding = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 } satisfies ModelUsage;
  const normalizedTokens = tokens.map(normalizeSpanish);
  const terms = [normalizeSpanish(text), ...normalizedTokens.flatMap((_, index) => [
    normalizedTokens[index],
    normalizedTokens.slice(index, index + 2).join(" "),
    normalizedTokens.slice(index, index + 3).join(" "),
  ])];
  const unique = [...new Set(terms.filter(Boolean))].slice(0, MAX_DICTIONARY_REFERENCE);
  if (!unique.length) return { entries: [], usage: noEmbedding };
  const placeholders = unique.map(() => "?").join(",");
  const result = await db.prepare(
    `SELECT spanish, english, part_of_speech AS partOfSpeech, notes, source
     FROM dictionary_entries WHERE spanish IN (${placeholders}) LIMIT ${MAX_DICTIONARY_REFERENCE * 4}`,
  ).bind(...unique).all<DictionaryEntry>();
  const exact = (result.results ?? [])
    .sort((left, right) => unique.indexOf(left.spanish) - unique.indexOf(right.spanish))
    .slice(0, MAX_DICTIONARY_REFERENCE)
    .map(compactDictionaryEntry);
  if (exact.length || !allowVector || !env.VECTOR_INDEX) return { entries: exact, usage: noEmbedding };

  try {
    const embedded = await embedding(env, text);
    if (!embedded) return { entries: [], usage: noEmbedding };
    const matches = await env.VECTOR_INDEX.query(embedded.vector, {
      topK: MAX_DICTIONARY_REFERENCE,
      returnMetadata: "all",
    });
    const entries = (matches.matches ?? [])
      .sort((left, right) => right.score - left.score)
      .map((match) => entryFromMetadata(match.metadata))
      .filter((entry): entry is DictionaryEntry => Boolean(entry));
    return { entries, usage: embedded.usage };
  } catch {
    return { entries: [], usage: noEmbedding };
  }
}

async function callTranslationModel(env: ServiceEnv, text: string, context: string, tokens: string[], dictionary: DictionaryEntry[], passage = false, signal?: AbortSignal) {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");
  const model = env.OPENAI_TRANSLATION_MODEL?.trim() || "gpt-5.4-mini";
  const input = buildTranslationInput(text, context, tokens, dictionary, buildSelectionType(tokens, text, context));
  const maxOutputTokens = passage ? 4_000 : 2_800;
  const requestBody = JSON.stringify({
      model,
      max_output_tokens: maxOutputTokens,
      instructions: TRANSLATION_INSTRUCTIONS + (passage ? PASSAGE_ALIGNMENT_INSTRUCTIONS : ''),
      input,
      reasoning: { effort: "none" },
      text: {
        verbosity: "low",
        format: {
          type: "json_schema",
          name: "lectura_translation_analysis",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              ...(passage ? { translationSegments: TRANSLATION_SEGMENTS_SCHEMA } : {}),
              selectionType: { type: "string", enum: ["word", "phrase", "sentence"] },
              contextualTranslation: { type: "string" },
              literalTranslation: { type: ["string", "null"] },
              isIdiom: { type: "boolean" },
              phraseExplanation: { type: ["string", "null"] },
              tokens: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    surface: { type: "string" },
                    lemma: { type: ["string", "null"] },
                    standaloneMeaning: { type: ["string", "null"] },
                    contextualMeaning: { type: ["string", "null"] },
                    partOfSpeech: { type: ["string", "null"] },
                    grammar: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        gender: { type: ["string", "null"] },
                        number: { type: ["string", "null"] },
                        tense: { type: ["string", "null"] },
                        mood: { type: ["string", "null"] },
                        person: { type: ["string", "null"] },
                      },
                      required: ["gender", "number", "tense", "mood", "person"],
                    },
                  },
                  required: ["surface", "lemma", "standaloneMeaning", "contextualMeaning", "partOfSpeech", "grammar"],
                },
              },
              teachingExplanation: { type: ["string", "null"] },
              confidence: { type: "string", enum: ["high", "medium", "low"] },
              uncertaintyNote: { type: ["string", "null"] },
            },
            required: ["selectionType", "contextualTranslation", "literalTranslation", "isIdiom", "phraseExplanation", "tokens", "teachingExplanation", "confidence", "uncertaintyNote", ...(passage ? ['translationSegments'] : [])],
          },
        },
      },
      store: false,
      ...(TRANSLATION_INSTRUCTIONS.length >= 8_192
        ? { prompt_cache_key: "lectura-translation-service-v1", prompt_cache_retention: "24h" }
        : {}),
    });
  const reservation = await reserveRequestBudget(env, model, requestBody, maxOutputTokens);
  let accountedUsage: ModelUsage | undefined;
  try {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: requestBody,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Translation model request failed (${response.status}).`);
  const payload = await response.json() as {
    status?: string;
    output_text?: string;
    output?: Array<{ content?: Array<{ text?: string }> }>;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      input_tokens_details?: { cached_tokens?: number };
    };
  };
  const outputText = payload.output_text || payload.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("");
  if (payload.usage && typeof payload.usage.input_tokens === 'number' && typeof payload.usage.output_tokens === 'number') accountedUsage = {
    inputTokens: payload.usage.input_tokens, outputTokens: payload.usage.output_tokens, cachedTokens: payload.usage.input_tokens_details?.cached_tokens ?? 0,
  };
  if (payload.status !== "completed" || !outputText?.trim()) throw new Error("The translation model returned no completed analysis.");
  const analysis: unknown = JSON.parse(outputText);
  if (!isTranslationAnalysis(analysis) || !analysis.contextualTranslation.trim()) throw new Error("The translation model returned an invalid analysis.");
  if (passage && !hasPassageAlignment(analysis, tokens)) throw new Error('The translation model returned invalid passage alignment.');
  return {
    analysis,
    model,
    usage: {
      inputTokens: payload.usage?.input_tokens ?? 0,
      outputTokens: payload.usage?.output_tokens ?? 0,
      cachedTokens: payload.usage?.input_tokens_details?.cached_tokens ?? 0,
    } satisfies ModelUsage,
  };
  } finally { await reservation?.settle(accountedUsage); }
}

async function makeCacheKey(
  text: string,
  context: string,
  selectionType: string,
  model: string,
  promptVersion: string,
) {
  return digest(JSON.stringify({
    text: normalizeSpanish(text).replace(/\s+/gu, " ").trim(),
    context: normalizeSpanish(context).replace(/\s+/gu, " ").trim(),
    selectionType,
    model,
    promptVersion,
  }));
}

async function readCache(db: D1Database, cacheKey: string) {
  const result = await db.prepare(
    `SELECT analysis_json AS analysisJson
     FROM translation_cache WHERE cache_key = ?`,
  ).bind(cacheKey).all<{ analysisJson: string }>();
  const row = result.results?.[0];
  if (!row) return null;
  try {
    const analysis: unknown = JSON.parse(row.analysisJson);
    if (!isTranslationAnalysis(analysis)) return null;
    await db.prepare(
      `UPDATE translation_cache
       SET hit_count = hit_count + 1, last_hit_at = CURRENT_TIMESTAMP
       WHERE cache_key = ?`,
    ).bind(cacheKey).run();
    return analysis;
  } catch {
    return null;
  }
}

async function writeCache(
  db: D1Database,
  cacheKey: string,
  text: string,
  context: string,
  selectionType: string,
  analysis: TranslationAnalysis,
  model: string,
  promptVersion: string,
) {
  await db.prepare(
    `INSERT INTO translation_cache
      (cache_key, source_text, context_text, selection_type, analysis_json, model, prompt_version)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET analysis_json = excluded.analysis_json,
       model = excluded.model, prompt_version = excluded.prompt_version`,
  ).bind(
    cacheKey,
    text,
    context,
    selectionType,
    JSON.stringify(analysis),
    model,
    promptVersion,
  ).run();
}

function exactDictionaryAnalysis(
  text: string,
  tokens: string[],
  selectionType: "word" | "phrase" | "sentence",
  dictionary: DictionaryEntry[],
) {
  const exact = dictionary.filter((entry) => normalizeSpanish(entry.spanish) === normalizeSpanish(text));
  if (exact.length !== 1) return null;
  const entry = exact[0];
  return {
    selectionType,
    contextualTranslation: entry.english,
    literalTranslation: null,
    isIdiom: tokens.length > 1,
    phraseExplanation: null,
    tokens: tokens.map((surface) => ({
      surface,
      lemma: null,
      standaloneMeaning: tokens.length === 1 ? entry.english : null,
      contextualMeaning: tokens.length === 1 ? entry.english : null,
      partOfSpeech: tokens.length === 1 ? entry.partOfSpeech || null : null,
      grammar: { gender: null, number: null, tense: null, mood: null, person: null },
    })),
    teachingExplanation: null,
    confidence: "medium" as const,
    uncertaintyNote: null,
  } satisfies TranslationAnalysis;
}

async function budgetAvailable(db: D1Database, env: ServiceEnv) {
  const cap = numberFromEnvironment(env.LECTURA_DAILY_SPEND_CAP_USD, 1);
  if (cap <= 0) return true;
  const result = await db.prepare(
    `SELECT cost_usd AS costUsd FROM translation_daily_usage WHERE usage_day = ?`,
  ).bind(currentDay()).all<{ costUsd: number }>();
  const row = result.results?.[0];
  return Number(row?.costUsd ?? 0) < cap;
}

async function recordUsage(
  db: D1Database,
  cacheKey: string,
  model: string,
  usage: ModelUsage,
  cacheHit: boolean,
  dictionaryHit: boolean,
): Promise<RecordedUsage> {
  const costUsd = estimatedCost(model, usage);
  await db.batch([
    db.prepare(
      `INSERT INTO translation_usage
        (id, cache_key, model, input_tokens, output_tokens, cached_tokens, estimated_cost_usd, cache_hit, dictionary_hit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      cacheKey,
      model,
      usage.inputTokens,
      usage.outputTokens,
      usage.cachedTokens,
      costUsd,
      cacheHit ? 1 : 0,
      dictionaryHit ? 1 : 0,
    ),
    db.prepare(
      `INSERT INTO translation_daily_usage (usage_day, request_count, cost_usd)
       VALUES (?, 1, ?)
       ON CONFLICT(usage_day) DO UPDATE SET request_count = request_count + 1,
         cost_usd = cost_usd + excluded.cost_usd, updated_at = CURRENT_TIMESTAMP`,
    ).bind(currentDay(), costUsd),
  ]);
  return { ...usage, estimatedCostUsd: costUsd };
}

async function saveTranslation(db: D1Database, text: string, analysis: TranslationAnalysis, model: string, promptVersion: string) {
  await db.prepare(
    `INSERT INTO translations
      (id, source_hash, source_text, contextual_translation, literal_translation, model, prompt_version, token_count, analysis_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(),
    await digest(text),
    text,
    analysis.contextualTranslation,
    analysis.literalTranslation,
    model,
    promptVersion,
    analysis.tokens.length,
    JSON.stringify(analysis),
  ).run();
}

async function translate(request: Request, env: ServiceEnv) {
  requireToken(request, env, "SERVICE_TOKEN");
  const rate = allowRate(request, env);
  if (!rate.allowed) {
    const response = json({ error: "Too many translation requests. Please wait a moment and try again." }, 429);
    response.headers.set("retry-after", String(rate.retryAfter));
    return response;
  }
  const body = await request.json() as { text?: unknown; context?: unknown; detail?: unknown; passage?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (body.context != null && typeof body.context !== 'string') return json({ error: 'Invalid context' }, 400);
  const context = typeof body.context === "string" && body.context.trim() ? body.context.trim() : text;
  if (context.length > MAX_CONTEXT_LENGTH) return json({ error: `context must be ${MAX_CONTEXT_LENGTH} characters or fewer` }, 413);
  if (!text) return json({ error: "text is required" }, 400);
  if (text.length > MAX_TEXT_LENGTH) return json({ error: `text must be ${MAX_TEXT_LENGTH} characters or fewer` }, 413);
  const tokens = extractTokens(text);
  if (!tokens.length) return json({ error: "text must contain Spanish words" }, 400);
  if (tokens.length > MAX_TOKENS) return json({ error: `text must contain ${MAX_TOKENS} tokens or fewer` }, 413);
  const db = requireDatabase(env);
  const passage = body.passage === true;
  const promptVersion = (env.TRANSLATION_PROMPT_VERSION?.trim() || TRANSLATION_PROMPT_VERSION) + (passage ? ':aligned-passage-v2-natural' : ':span-resolution-v1');
  const model = env.OPENAI_TRANSLATION_MODEL?.trim() || "gpt-5.4-mini";
  const selectionType = buildSelectionType(tokens, text, context);
  if (selectionType === 'word' && (!passage || body.detail === true)) {
    const [lexical] = await lookupWords(db, tokens);
    return json({ lexical }, lexical.status === 'found' ? 200 : 404);
  }
  const cacheKey = await makeCacheKey(text, context, selectionType, model, promptVersion);
  const cached = await readCache(db, cacheKey);
  if (cached && (!passage || hasPassageAlignment(cached, tokens))) {
    const usage = await recordUsage(db, cacheKey, "cache", { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, true, false);
    return json({ analysis: cached, stored: true, cacheHit: true, dictionaryHit: false, dictionaryMatches: 0, model, usage });
  }

  const canSpend = env.LECTURA_ALLOW_MODEL_REQUESTS !== 'false' && await budgetAvailable(db, env);
  const dictionaryResult = await dictionaryReference(db, env, text, tokens, canSpend && !env.LECTURA_REQUEST_BUDGET_ID);
  const dictionary = dictionaryResult.entries;
  const embeddingUsage = dictionaryResult.usage;
  const embeddingUsageRecord = embeddingUsage.inputTokens > 0
    ? await recordUsage(
        db,
        cacheKey,
        env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small",
        embeddingUsage,
        false,
        false,
      )
    : null;
  const exact = passage ? null : exactDictionaryAnalysis(text, tokens, selectionType, dictionary);
  if (exact) {
    await writeCache(db, cacheKey, text, context, selectionType, exact, "dictionary", promptVersion);
    const exactUsage = await recordUsage(db, cacheKey, "dictionary", { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, true, true);
    const usage = {
      inputTokens: (embeddingUsageRecord?.inputTokens ?? 0) + exactUsage.inputTokens,
      outputTokens: exactUsage.outputTokens,
      cachedTokens: exactUsage.cachedTokens,
      estimatedCostUsd: (embeddingUsageRecord?.estimatedCostUsd ?? 0) + exactUsage.estimatedCostUsd,
    };
    return json({ analysis: exact, stored: true, cacheHit: true, dictionaryHit: true, dictionaryMatches: dictionary.length, model: "dictionary", usage });
  }
  if (!canSpend || !(await budgetAvailable(db, env))) {
    if (env.LECTURA_ALLOW_MODEL_REQUESTS === 'false') return json({ error: 'Context translation is disabled in local offline mode. Enable model requests in the local service configuration when ready.', errorCode: 'model_disabled' }, 503);
    return json({ error: "Daily translation budget reached. Please try again tomorrow." }, 429);
  }

  const modelResult = await callTranslationModel(env, text, context, tokens, dictionary, passage, request.signal);
  const analysis = modelResult.analysis;
  await saveTranslation(db, text, analysis, model, promptVersion);
  await writeCache(db, cacheKey, text, context, selectionType, analysis, model, promptVersion);
  const modelUsage = await recordUsage(db, cacheKey, modelResult.model, modelResult.usage, false, dictionary.length > 0);
  const usage = {
    inputTokens: (embeddingUsageRecord?.inputTokens ?? 0) + modelUsage.inputTokens,
    outputTokens: modelUsage.outputTokens,
    cachedTokens: modelUsage.cachedTokens,
    estimatedCostUsd: (embeddingUsageRecord?.estimatedCostUsd ?? 0) + modelUsage.estimatedCostUsd,
  };
  return json({ analysis, stored: true, cacheHit: false, dictionaryHit: dictionary.length > 0, dictionaryMatches: dictionary.length, model: modelResult.model, usage });
}

async function recordTranslation(request: Request, env: ServiceEnv) {
  requireToken(request, env, "SERVICE_TOKEN");
  const body = await request.json() as { text?: unknown; analysis?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || !isTranslationAnalysis(body.analysis)) return json({ error: "text and a valid analysis are required" }, 400);
  const db = requireDatabase(env);
  const model = env.OPENAI_TRANSLATION_MODEL?.trim() || "external";
  const promptVersion = env.TRANSLATION_PROMPT_VERSION?.trim() || TRANSLATION_PROMPT_VERSION;
  await saveTranslation(db, text, body.analysis, model, promptVersion);
  return json({ stored: true }, 201);
}

async function importDictionary(request: Request, env: ServiceEnv) {
  requireToken(request, env, "DICTIONARY_IMPORT_TOKEN");
  const body = await request.json() as { entries?: unknown };
  if (!Array.isArray(body.entries) || body.entries.length > MAX_DICTIONARY_ENTRIES_PER_IMPORT) return json({ error: `entries must be an array of at most ${MAX_DICTIONARY_ENTRIES_PER_IMPORT} items` }, 400);
  const entries = body.entries.filter((entry): entry is DictionaryEntry => {
    if (!entry || typeof entry !== "object") return false;
    const value = entry as Record<string, unknown>;
    return typeof value.spanish === "string" && Boolean(value.spanish.trim()) && typeof value.english === "string" && Boolean(value.english.trim());
  }).map((entry) => ({
    spanish: normalizeSpanish(entry.spanish.trim()),
    english: entry.english.trim(),
    partOfSpeech: entry.partOfSpeech?.trim() || "",
    notes: entry.notes?.trim() || "",
    source: entry.source?.trim() || "",
  }));
  if (entries.length !== body.entries.length) return json({ error: "Every entry must include non-empty spanish and english strings" }, 400);
  const db = requireDatabase(env);
  const statements = entries.map((entry) => db.prepare(
    `INSERT INTO dictionary_entries (id, spanish, english, part_of_speech, notes, source)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(spanish, english, part_of_speech) DO UPDATE SET notes = excluded.notes, source = excluded.source`,
  ).bind(crypto.randomUUID(), entry.spanish, entry.english, entry.partOfSpeech, entry.notes, entry.source));
  for (let index = 0; index < statements.length; index += 100) await db.batch(statements.slice(index, index + 100));
  return json({ imported: entries.length }, 201);
}

async function lookupDictionary(request: Request, env: ServiceEnv) {
  const term = new URL(request.url).searchParams.get("term")?.trim() || "";
  if (!term) return json({ error: "term is required" }, 400);
  const db = requireDatabase(env);
  const result = await db.prepare(
    `SELECT spanish, english, part_of_speech AS partOfSpeech, notes, source
     FROM dictionary_entries WHERE spanish = ? LIMIT 100`,
  ).bind(normalizeSpanish(term)).all<DictionaryEntry>();
  return json({ entries: result.results ?? [] });
}

async function reindexDictionary(request: Request, env: ServiceEnv) {
  requireToken(request, env, "DICTIONARY_IMPORT_TOKEN");
  if (!env.VECTOR_INDEX) return json({ error: "VECTOR_INDEX is not configured." }, 503);
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) return json({ error: "OPENAI_API_KEY is not configured." }, 503);
  const db = requireDatabase(env);
  const result = await db.prepare(
    `SELECT id, spanish, english, part_of_speech AS partOfSpeech, notes, source
     FROM dictionary_entries LIMIT ?`,
  ).bind(MAX_VECTOR_REINDEX_ENTRIES).all<DictionaryEntry & { id: string }>();
  const entries = result.results ?? [];
  const model = env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small";
  let indexed = 0;
  for (let start = 0; start < entries.length; start += VECTOR_BATCH_SIZE) {
    const batch = entries.slice(start, start + VECTOR_BATCH_SIZE);
    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        input: batch.map((entry) => `${entry.spanish} — ${entry.english}`.slice(0, 300)),
      }),
    });
    if (!response.ok) throw new Error(`Embedding request failed (${response.status}).`);
    const payload = await response.json() as { data?: Array<{ index: number; embedding: number[] }> };
    const records = (payload.data ?? [])
      .sort((left, right) => left.index - right.index)
      .map((item, index) => {
        const entry = batch[index];
        return {
          id: entry.id,
          values: item.embedding,
          metadata: {
            spanish: entry.spanish.slice(0, 120),
            english: entry.english.slice(0, 160),
            partOfSpeech: entry.partOfSpeech?.slice(0, 80) || "",
            notes: entry.notes?.slice(0, 160) || "",
            source: entry.source?.slice(0, 80) || "",
          },
        };
      });
    if (records.length) {
      await env.VECTOR_INDEX.upsert(records);
      indexed += records.length;
    }
  }
  return json({ indexed, model, dictionarySize: entries.length });
}

const worker = {
  async fetch(request: Request, env: ServiceEnv) {
    if (request.method === "OPTIONS") return json(null, 204);
    const url = new URL(request.url);
    try {
      const lexical = await lexicalEndpoint(request, env);
      if (lexical) return lexical;
      if (request.method === "GET" && url.pathname === "/health") return json({ service: "lectura-translation-service", storageConfigured: Boolean(env.DB), vectorConfigured: Boolean(env.VECTOR_INDEX) });
      if (request.method === 'GET' && url.pathname === '/v1/budget') { requireToken(request, env, 'SERVICE_TOKEN'); return json({ budget: await requestBudgetStatus(env) }); }
      if (request.method === "GET" && url.pathname === "/v1/dictionary/lookup") return await lookupDictionary(request, env);
      if (request.method === "POST" && url.pathname === "/v1/translate") return await translate(request, env);
      if (request.method === "POST" && url.pathname === "/v1/translation-records") return await recordTranslation(request, env);
      if (request.method === "POST" && url.pathname === "/v1/dictionary/import") return await importDictionary(request, env);
      if (request.method === "POST" && url.pathname === "/v1/dictionary/reindex") return await reindexDictionary(request, env);
      return json({ error: "Not found" }, 404);
    } catch (error) {
      if (error instanceof RequestBudgetError) return json({ error: error.message, errorCode: error.code }, error.status);
      const message = error instanceof Error ? error.message : "Unexpected service error";
      const status = message === "Unauthorized." ? 401 : message.includes("not configured") ? 503 : 500;
      return json({ error: message, ...(status === 503 ? { errorCode: 'not_configured' } : {}) }, status);
    }
  },
};

export default worker;
