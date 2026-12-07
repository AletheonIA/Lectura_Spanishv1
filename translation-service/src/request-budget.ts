import type { ServiceEnv } from './types.ts';

// Standard GPT-5.4-mini prices verified 2026-12-04 against
// https://developers.openai.com/api/docs/models/gpt-5.4-mini
// USD per million tokens; no tools, background mode or paid retrieval is used.
const PRICE = { input: 0.75, cachedInput: 0.075, output: 4.5 };
type Usage = { inputTokens: number; outputTokens: number; cachedTokens: number };
export class RequestBudgetError extends Error {
  readonly status = 429;
  readonly code = 'request_budget_exceeded';
}

export function worstCaseMicroUsd(model: string, requestBody: string, maxOutputTokens: number) {
  if (model !== 'gpt-5.4-mini' && !/^gpt-5\.4-mini-\d{4}-\d{2}-\d{2}$/u.test(model)) throw new RequestBudgetError('This budgeted preview requires the priced GPT-5.4 mini model.');
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 4_000) throw new RequestBudgetError('The request exceeds its output-token budget.');
  // A byte upper bound deliberately overestimates input tokenization. Include
  // the complete JSON/schema plus a protocol allowance, never an average chars/token.
  const inputBound = new TextEncoder().encode(requestBody).length + 4_096;
  return Math.ceil(inputBound * PRICE.input + maxOutputTokens * PRICE.output);
}

export async function requestBudgetStatus(env: ServiceEnv) {
  if (!env.LECTURA_REQUEST_BUDGET_ID) return null;
  const result = await env.DB.prepare('SELECT id,cap_micro AS cap,spent_micro AS spent,reserved_micro AS reserved FROM translation_request_budgets WHERE id=?').bind(env.LECTURA_REQUEST_BUDGET_ID).all<{ id: string; cap: number; spent: number; reserved: number }>();
  const row = result.results[0];
  return row ? { id: row.id, capUsd: row.cap / 1_000_000, recordedUsd: row.spent / 1_000_000,
    reservedUsd: row.reserved / 1_000_000, remainingUsd: Math.max(0, row.cap - row.spent - row.reserved) / 1_000_000 } : {
    id: env.LECTURA_REQUEST_BUDGET_ID, capUsd: Number(env.LECTURA_REQUEST_BUDGET_USD ?? '1'), recordedUsd: 0, reservedUsd: 0,
    remainingUsd: Number(env.LECTURA_REQUEST_BUDGET_USD ?? '1'),
  };
}

export async function reserveRequestBudget(env: ServiceEnv, model: string, requestBody: string, maxOutputTokens: number) {
  const id = env.LECTURA_REQUEST_BUDGET_ID;
  if (!id) return null;
  const cap = Number(env.LECTURA_REQUEST_BUDGET_USD ?? '1');
  if (!/^[\w:-]{1,120}$/u.test(id) || !Number.isFinite(cap) || cap <= 0 || cap > 1) throw new RequestBudgetError('The preview budget must be a positive amount no greater than $1.');
  const amount = worstCaseMicroUsd(model, requestBody, maxOutputTokens);
  await env.DB.prepare(`INSERT INTO translation_request_budgets(id,cap_micro) VALUES(?,?)
    ON CONFLICT(id) DO UPDATE SET cap_micro=MIN(cap_micro,excluded.cap_micro)`).bind(id, Math.floor(cap * 1_000_000)).run();
  const reservation = await env.DB.prepare(`UPDATE translation_request_budgets SET reserved_micro=reserved_micro+?,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND spent_micro+reserved_micro+?<=cap_micro RETURNING id`).bind(amount, id, amount).all();
  if (!reservation.results.length) throw new RequestBudgetError('The $1 live-test budget has insufficient remaining funds for this request. Cached translations and word lookups still work.');
  let settled = false;
  return {
    async settle(usage?: Usage) {
      if (settled) return;
      settled = true;
      // Unknown usage (disconnect, cancellation or unreadable response) consumes
      // the reserved maximum. A process crash leaves the reservation in place.
      // Both choices preserve the ceiling across retries and restarts.
      const valid = usage && [usage.inputTokens, usage.outputTokens, usage.cachedTokens].every(n => Number.isSafeInteger(n) && n >= 0)
        && usage.cachedTokens <= usage.inputTokens;
      const charge = valid ? Math.ceil((usage.inputTokens - usage.cachedTokens) * PRICE.input + usage.cachedTokens * PRICE.cachedInput + usage.outputTokens * PRICE.output) : amount;
      await env.DB.prepare(`UPDATE translation_request_budgets SET reserved_micro=reserved_micro-?,spent_micro=spent_micro+?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(amount, Math.max(0, charge), id).run();
    },
  };
}
