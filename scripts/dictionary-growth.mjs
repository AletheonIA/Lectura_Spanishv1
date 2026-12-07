import { readFile, writeFile, mkdir, open, unlink, appendFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadDictionarySource } from './dictionary-source.mjs';
import { EXAMPLE_TEXT } from '../app/example-text.ts';

const root = new URL('../', import.meta.url);
const local = new URL('.local/', root);
const policyPath = new URL('data/dictionary-growth-policy.json', root);
const normalize = text => text.normalize('NFC').toLocaleLowerCase('es');
export function wordCounts(text) {
  const counts = new Map();
  for (const word of text.replace(/^— Page \d+ —\s*$/gmu, '').match(/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu) ?? []) {
    const form = normalize(word);
    if (form.length <= 120) counts.set(form, (counts.get(form) ?? 0) + 1);
  }
  return counts;
}
export function weightedCoverage(rows, known) {
  const tokens = rows.reduce((total, row) => total + row.count, 0);
  const covered = rows.reduce((total, row) => total + (known.has(row.form) ? row.count : 0), 0);
  return tokens ? covered / tokens : null;
}
export function coverageTargetsMet(metrics, policy) {
  return metrics.readings.every(reading => reading.coverage !== null && reading.coverage >= policy.requiredReadingCoverage)
    && metrics.corpus.tokenCoverage >= policy.corpusTokenCoverage
    && metrics.referenceCoverage >= policy.referenceTokenCoverage;
}
export function validateGrowthPolicy(policy) {
  for (const key of ['requiredReadingCoverage', 'corpusTokenCoverage', 'referenceTokenCoverage']) {
    if (!Number.isFinite(policy[key]) || policy[key] <= 0 || policy[key] > 1) throw new Error(`Invalid coverage policy: ${key}`);
  }
  if (!Number.isInteger(policy.maxNewFormsPerRun) || policy.maxNewFormsPerRun < 1 || policy.maxNewFormsPerRun > 10000
    || !Number.isInteger(policy.batchSize) || policy.batchSize < 1 || policy.batchSize > 25
    || !Number.isFinite(policy.minimumReferenceGainPer500Forms) || policy.minimumReferenceGainPer500Forms < 0
    || !Number.isInteger(policy.intervalSeconds) || policy.intervalSeconds < 30) throw new Error('Invalid dictionary growth limits.');
}
export async function localDictionaryClient(runtimePath = new URL('runtime.json', local)) {
  const runtime = JSON.parse(await readFile(runtimePath, 'utf8'));
  const url = new URL(runtime.url);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Dictionary growth only connects to a local service.');
  return async (endpoint, body, admin = false) => {
    // All writes used by this client replace a source group or ingest a
    // content-addressed chunk, so an interrupted response is safe to retry.
    for (let attempt = 0; attempt < 3; attempt++) {
      let status = 0;
      try {
        const response = await fetch(`${url.origin}${endpoint}`, {
          method: body ? 'POST' : 'GET',
          headers: { 'content-type': 'application/json', [admin ? 'x-dictionary-import-token' : 'x-service-token']: admin ? runtime.importToken : runtime.serviceToken },
          ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60_000),
        });
        status = response.status;
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `Dictionary request failed (${response.status}).`);
        return payload;
      } catch (error) {
        if (attempt === 2 || (status >= 400 && status < 500)) throw error;
        await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  };
}

export async function importVerifiedBatch(client, batch) {
  await client('/v1/lexicon/import', { entries: batch }, true);
  const result = await client('/v1/words/lookup', { forms: batch.map(entry => entry.form) });
  for (const entry of batch) {
    const found = result.entries.find(item => item.form === entry.form);
    const canonical = analyses => analyses.map(({ lemma, partOfSpeech, grammar, meanings }) => ({ lemma, partOfSpeech, grammar, meanings }));
    if (found?.status !== 'found' || JSON.stringify(canonical(found.analyses.filter(a => a.source === entry.source))) !== JSON.stringify(canonical(entry.analyses))) {
      // A new group that fails its round trip must not stay in normal lookup.
      await client('/v1/lexicon/import', { entries: batch.map(item => ({ ...item, reviewStatus: 'unreviewed' })) }, true);
      throw new Error(`Imported dictionary data failed verification at ${entry.form}; batch quarantined.`);
    }
  }
}

export async function respectSourceQuarantine(client, batch) {
  const result = await client('/v1/lexicon/review-state', { forms: batch.map(entry => entry.form) }, true);
  const blocked = new Set(result.quarantined.map(item => JSON.stringify([item.form, item.source])));
  return { eligible: batch.filter(entry => !blocked.has(JSON.stringify([entry.form, entry.source]))),
    blocked: batch.filter(entry => blocked.has(JSON.stringify([entry.form, entry.source]))) };
}

export async function growDictionary(log = console.log) {
  await mkdir(local, { recursive: true });
  const lockPath = new URL('dictionary-growth.lock', local);
  let lock;
  try { lock = await open(lockPath, 'wx'); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const owner = JSON.parse(await readFile(lockPath, 'utf8'));
    try { process.kill(owner.pid, 0); return { state: 'already-running' }; }
    catch (error) { if (error.code !== 'ESRCH') return { state: 'already-running' }; }
    await unlink(lockPath);
    lock = await open(lockPath, 'wx');
  }
  await lock.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  const reportPath = new URL('dictionary-growth-report.json', local);
  let report = { startedAt: new Date().toISOString(), state: 'checking', imported: [], qualityFlags: [], unresolved: [] };
  const save = async () => {
    const temporary = new URL(`dictionary-growth-report.${process.pid}.tmp`, local);
    await writeFile(temporary, JSON.stringify(report, null, 2) + '\n');
    await rename(temporary, reportPath);
  };
  try {
    const policy = JSON.parse(await readFile(policyPath, 'utf8'));
    validateGrowthPolicy(policy);
    report.policy = policy;
    const client = await localDictionaryClient();
    report.before = await client('/v1/words/status');
    const readings = [{ label: 'built-in example', text: EXAMPLE_TEXT }];
    try {
      const list = await fetch('http://127.0.0.1:3000/api/reader', { signal: AbortSignal.timeout(5_000) }).then(r => r.json());
      if (list.documents?.[0]) {
        const saved = await fetch(`http://127.0.0.1:3000/api/reader?id=${encodeURIComponent(list.documents[0].id)}`, { signal: AbortSignal.timeout(5_000) }).then(r => r.json());
        if (saved.document?.content) readings.push({ label: 'latest saved reading', text: saved.document.content });
      }
    } catch { report.readingNotice = 'Reader was unavailable; required baseline is the built-in example. Observed corpus counts are still used.'; }
    for (const reading of readings) await client('/v1/words/coverage', { text: reading.text, observe: true });
    const manifest = JSON.parse(await readFile(new URL('sources/manifest.json', local), 'utf8'));
    const frequencyBytes = await readFile(new URL('sources/es-frequency.txt', local));
    const frequencyInfo = manifest.find(source => source.name === 'es-frequency.txt');
    if (createHash('sha256').update(frequencyBytes).digest('hex') !== frequencyInfo?.uncompressedSha256) throw new Error('Frequency source checksum failed.');
    const frequency = frequencyBytes.toString('utf8').split(/\r?\n/u).flatMap(line => {
      const [form, count] = line.split(' ');
      return /^[a-záéíóúüñ]+$/u.test(form ?? '') && Number(count) > 0 ? [{ form, count: Number(count) }] : [];
    });
    const known = new Set();
    const pending = [];
    let offset = 0;
    do {
      const page = await client(`/v1/corpus/pending?limit=500&offset=${offset}`, undefined, true);
      pending.push(...page.entries);
      offset = page.nextOffset;
    } while (offset !== null);
    const readingForms = readings.flatMap(reading => [...wordCounts(reading.text).keys()]);
    const forms = [...new Set([...readingForms, ...pending.map(item => item.form), ...frequency.map(item => item.form)])];
    const checked = new Set(forms);
    for (let start = 0; start < forms.length; start += 500) {
      const result = await client('/v1/words/lookup', { forms: forms.slice(start, start + 500) });
      for (const entry of result.entries) if (entry.status === 'found') known.add(entry.form);
    }
    const measure = async () => ({
      readings: readings.map(reading => ({ label: reading.label, coverage: weightedCoverage([...wordCounts(reading.text)].map(([form, count]) => ({ form, count })), known),
        missing: [...wordCounts(reading.text).keys()].filter(form => !known.has(form)) })),
      corpus: await client('/v1/corpus/stats', undefined, true), referenceCoverage: weightedCoverage(frequency, known),
    });
    report.metrics = await measure();
    report.initialMetrics = report.metrics;
    const converterHash = createHash('sha256').update(await readFile(new URL('scripts/kaikki-converter.mjs', root))).digest('hex');
    const fingerprint = inventory => createHash('sha256').update(JSON.stringify({ policy, inventory, converterHash,
      sources: manifest.map(item => item.uncompressedSha256), corpus: { tokens: report.metrics.corpus.tokens, forms: report.metrics.corpus.uniqueForms },
      readings: readings.map(reading => [...wordCounts(reading.text)]) })).digest('hex');
    report.inputFingerprint = fingerprint(report.before);
    let previous;
    try { previous = JSON.parse(await readFile(reportPath, 'utf8')); } catch { /* Initial run. */ }
    if (previous && ['source-exhausted', 'diminishing-returns'].includes(previous.state) && previous.inputFingerprint === report.inputFingerprint) {
      report.state = previous.state;
      report.unresolved = previous.unresolved;
      report.notice = 'Needs, source, policy and dictionary have not changed. Importing remains stopped pending new evidence.';
      return report;
    }
    report.state = coverageTargetsMet(report.metrics, policy) ? 'coverage-targets-met' : 'growing';
    await save();
    if (report.state === 'coverage-targets-met') { log('Dictionary coverage targets met; no imports needed.'); return report; }
    // Existing linguistic regression gates run before promoting source-derived entries.
    await promisify(execFile)(process.execPath, ['--experimental-strip-types', '--test', 'tests/kaikki-converter.test.mjs', 'tests/grammar-guide.test.mjs'], { cwd: fileURLToPath(root), windowsHide: true });
    report.linguisticRegressionGate = 'passed';
    const source = await loadDictionarySource(undefined, log);
    report.sourceFingerprint = source.fingerprint;
    report.sourceIntegrityVerified = true;
    report.importedBaseOnlyForms = 0;
    report.importedAmbiguousForms = 0;
    const queue = [...new Set([...readingForms, ...pending.map(item => item.form), ...frequency.map(item => item.form)])].filter(form => !known.has(form));
    const attempted = new Set();
    let position = 0, windowStart = report.metrics.referenceCoverage, windowForms = 0;
    while (position < queue.length && report.imported.length < policy.maxNewFormsPerRun) {
      let batch = [];
      while (position < queue.length && batch.length < Math.min(policy.batchSize, policy.maxNewFormsPerRun - report.imported.length)) {
        const form = queue[position++];
        if (known.has(form) || attempted.has(form)) continue;
        attempted.add(form);
        if (!checked.has(form)) {
          checked.add(form);
          const existing = await client('/v1/words/lookup', { forms: [form] });
          if (existing.entries[0]?.status === 'found') { known.add(form); continue; }
        }
        const entry = source.entry(form);
        if (!entry) { report.unresolved.push({ form, reason: 'No supported source-backed analysis; needs another source or review.' }); continue; }
        for (const analysis of entry.analyses) if (analysis.meanings.length === 20) report.qualityFlags.push({ form, reason: 'At the 20-meaning import limit; completeness needs review.' });
        batch.push(entry);
        // Attested linked lemmas are useful, but never guess or suffix-strip one.
        for (const lemma of new Set(entry.analyses.map(analysis => analysis.lemma))) if (!known.has(lemma) && !attempted.has(lemma)) queue.splice(position, 0, lemma);
      }
      if (!batch.length) break;
      const review = await respectSourceQuarantine(client, batch);
      for (const entry of review.blocked) report.unresolved.push({ form: entry.form, reason: 'Existing quarantine for this source is preserved; explicit review is required.' });
      batch = review.eligible;
      if (!batch.length) continue;
      await importVerifiedBatch(client, batch);
      for (const entry of batch) {
        known.add(entry.form); report.imported.push(entry.form);
        if (entry.analyses.every(analysis => analysis.meanings.every(meaning => meaning.endsWith(' (base meaning)')))) report.importedBaseOnlyForms++;
        if (entry.analyses.length > 1) report.importedAmbiguousForms++;
      }
      report.metrics = await measure();
      report.after = await client('/v1/words/status');
      await save();
      if (report.imported.length === batch.length || report.imported.length % 250 === 0) log(`Verified ${report.imported.length} new forms; reading coverage ${report.metrics.readings.map(r => `${r.label}: ${(r.coverage * 100).toFixed(2)}%`).join(', ')}; subtitle reference ${(report.metrics.referenceCoverage * 100).toFixed(2)}%`);
      if (coverageTargetsMet(report.metrics, policy)) { report.state = 'coverage-targets-met'; break; }
      windowForms += batch.length;
      if (windowForms >= 500) {
        if (report.metrics.readings.every(r => r.coverage >= policy.requiredReadingCoverage) && report.metrics.corpus.tokenCoverage >= policy.corpusTokenCoverage
          && report.metrics.referenceCoverage - windowStart < policy.minimumReferenceGainPer500Forms) { report.state = 'diminishing-returns'; break; }
        windowForms = 0; windowStart = report.metrics.referenceCoverage;
      }
    }
    if (report.state === 'growing') report.state = report.imported.length >= policy.maxNewFormsPerRun ? 'run-budget-reached' : 'source-exhausted';
    report.inputFingerprint = fingerprint(report.after ?? report.before);
    report.validation = 'Source-backed automatic validation and exact database round-trip checks; not individual human review or semantic accuracy certification.';
    return report;
  } catch (error) {
    report.state = 'error'; report.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    await save();
    await appendFile(new URL('dictionary-growth-runs.jsonl', local), JSON.stringify({
      startedAt: report.startedAt, finishedAt: report.finishedAt, state: report.state, before: report.before, after: report.after,
      importedForms: report.imported.length, metrics: report.metrics, qualityFlags: report.qualityFlags.length, unresolved: report.unresolved.length,
      sourceIntegrityVerified: report.sourceIntegrityVerified ?? false, semanticAccuracyAssessed: false, error: report.error,
    }) + '\n');
    await lock.close();
    await unlink(lockPath);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--status')) {
    const client = await localDictionaryClient();
    let growth = null;
    try { growth = JSON.parse(await readFile(new URL('dictionary-growth-report.json', local), 'utf8')); } catch { /* No growth run yet. */ }
    console.log(JSON.stringify({ dictionary: await client('/v1/words/status'), growth: growth ? {
      state: growth.state, startedAt: growth.startedAt, finishedAt: growth.finishedAt, importedForms: growth.imported?.length,
      metrics: growth.metrics, unresolvedForms: growth.unresolved?.length, qualityFlags: growth.qualityFlags?.length, error: growth.error,
    } : null }, null, 2));
  } else {
    do {
      let state = '';
      try { const report = await growDictionary(); state = report.state; console.log(`Dictionary growth: ${state}`); }
      catch (error) { console.error(`Dictionary growth stopped: ${error.message}`); if (!process.argv.includes('--watch')) { process.exitCode = 1; break; } }
      if (!process.argv.includes('--watch')) break;
      const policy = JSON.parse(await readFile(policyPath, 'utf8'));
      validateGrowthPolicy(policy);
      await new Promise(resolve => setTimeout(resolve, (state === 'run-budget-reached' ? 5 : policy.intervalSeconds) * 1000));
    } while (true);
  }
}
