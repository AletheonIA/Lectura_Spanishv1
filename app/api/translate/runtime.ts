type Usage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
};

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

type RateEntry = {
  startedAt: number;
  count: number;
};

type BudgetEntry = {
  day: string;
  costUsd: number;
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 2_000;
const responseCache = new Map<string, CacheEntry<unknown>>();
const rateState = new Map<string, RateEntry>();
const budgetState = new Map<string, BudgetEntry>();

function numberFromEnvironment(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function currentDay() {
  return new Date().toISOString().slice(0, 10);
}

function hash(value: string) {
  let result = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16_777_619);
  }
  return (result >>> 0).toString(16).padStart(8, "0");
}

export function normalizeCacheText(value: string) {
  return value
    .toLocaleLowerCase("es")
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim();
}

export function makeCacheKey(parts: {
  text: string;
  context: string;
  selectionType: string;
  mode: string;
  model: string;
  promptVersion: string;
}) {
  return JSON.stringify({
    text: normalizeCacheText(parts.text),
    context: normalizeCacheText(parts.context),
    selectionType: parts.selectionType,
    mode: parts.mode,
    model: parts.model,
    promptVersion: parts.promptVersion,
  });
}

export function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCached<T>(key: string, value: T) {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  responseCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function clientKeyFromRequest(request: Request) {
  return (
    request.headers.get("oai-authenticated-user-email")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "anonymous"
  );
}

export function checkRequestLimits(clientKey: string) {
  const now = Date.now();
  const windowMs = numberFromEnvironment(
    "LECTURA_RATE_LIMIT_WINDOW_MS",
    5 * 60 * 1_000,
  );
  const maxRequests = numberFromEnvironment("LECTURA_RATE_LIMIT_REQUESTS", 30);
  const existing = rateState.get(clientKey);
  const window =
    !existing || now - existing.startedAt >= windowMs
      ? { startedAt: now, count: 0 }
      : existing;

  if (maxRequests > 0 && window.count >= maxRequests) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((window.startedAt + windowMs - now) / 1_000)),
      reason: "rate_limit",
    } as const;
  }
  window.count += 1;
  rateState.set(clientKey, window);

  const capUsd = numberFromEnvironment("LECTURA_DAILY_SPEND_CAP_USD", 1);
  const budget = budgetState.get(clientKey);
  const current = budget?.day === currentDay() ? budget.costUsd : 0;
  if (capUsd > 0 && current >= capUsd) {
    return { allowed: false, retryAfter: 60, reason: "daily_budget" } as const;
  }
  return { allowed: true, retryAfter: 0, reason: null } as const;
}

function ratesForModel(model: string) {
  if (model.includes("gpt-5.5")) return { input: 5, cachedInput: 0.5, output: 30 };
  if (model.includes("gpt-5.4-mini")) return { input: 0.75, cachedInput: 0.075, output: 4.5 };
  if (model.includes("gpt-5-mini")) return { input: 0.25, cachedInput: 0.025, output: 2 };
  if (model.includes("gpt-5.4-nano")) return { input: 0.2, cachedInput: 0.02, output: 1.25 };
  return { input: 0.75, cachedInput: 0.075, output: 4.5 };
}

export function estimatedCostUsd(model: string, usage: Usage) {
  const rates = ratesForModel(model);
  const uncachedInput = Math.max(0, usage.inputTokens - usage.cachedTokens);
  return (
    (uncachedInput * rates.input + usage.cachedTokens * rates.cachedInput + usage.outputTokens * rates.output) /
    1_000_000
  );
}

export function recordUsage(
  clientKey: string,
  mode: string,
  model: string,
  usage: Usage,
) {
  const costUsd = estimatedCostUsd(model, usage);
  const day = currentDay();
  const previous = budgetState.get(clientKey);
  budgetState.set(clientKey, {
    day,
    costUsd: (previous?.day === day ? previous.costUsd : 0) + costUsd,
  });
  console.info("[translate] usage", {
    client: hash(clientKey),
    mode,
    model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cachedTokens: usage.cachedTokens,
    estimatedCostUsd: Number(costUsd.toFixed(8)),
  });
  return { ...usage, estimatedCostUsd: costUsd };
}

export function recordCacheHit(clientKey: string, mode: string, source: string) {
  console.info("[translate] cache-hit", {
    client: hash(clientKey),
    mode,
    source,
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    estimatedCostUsd: 0,
  });
}
