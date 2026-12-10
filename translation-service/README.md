# Lectura Translation Service

This is a separate Cloudflare Worker project for translation collection and
dictionary-assisted analysis. It has its own deployment identity, D1 database,
secrets, and Git history. The main reader can continue using its direct route;
this service is the cloud-backed path when a shared cache and a larger licensed
dictionary are needed.

## What it provides

- `POST /v1/translate`: checks the D1 read-through cache, performs exact
  dictionary lookup, optionally retrieves up to five Vectorize candidates, and
  calls the Responses API only on a miss. It returns the structured translation
  analysis and usage counters.
- `POST /v1/translation-records`: stores an analysis already produced elsewhere. This path makes no model call.
- `POST /v1/dictionary/import`: protected bulk upsert for a licensed Spanish-English dictionary dataset.
- `POST /v1/dictionary/reindex`: protected embedding/upsert job for the
  optional Vectorize index after dictionary imports.
- `GET /v1/dictionary/lookup?term=...`: reads dictionary matches.
- `GET /health`: deployment health check.

The service stores the submitted source text, bounded context, returned
translation, cache key, model, prompt version, and token usage. It does not
store an account identifier or request headers. Review retention and privacy
requirements before accepting customer text in production.

D1 remains authoritative for exact entries and cached analyses. Vectorize is a
candidate index only: its top five metadata records are compacted before being
given to the model, and the model still resolves the sense using context. This
supports a much larger translation database without putting hundreds of
dictionary rows into every request. A Vectorize index is optional; exact D1
lookup and model translation work without it.

## Local setup

Run `npm run dev:local` from the parent project. It uses
`wrangler.local.jsonc`, applies both migrations locally, and starts this service
and the reader. No cloud database, dictionary dataset, or Vectorize index is
needed. The local database begins empty and persists under the parent's `.local/`
directory. The launcher generates local service tokens without modifying API keys.

See [the dictionary-building workflow](../docs/building-the-local-dictionary.md)
for streaming text ingestion, missing vocabulary exports, reviewed lexical imports
and coverage statistics. Single words use `/v1/words/lookup`; `/v1/translate`
also routes single words to lexical lookup rather than contextual generation.
The legacy dictionary endpoints below supply context references, not the new
word/grammar database.

The dictionary file is intentionally not bundled: its source, format, license,
and update policy still need to be selected. The import endpoint accepts JSON
shaped as `{ "entries": [{ "spanish": "...", "english": "...", "partOfSpeech": "...", "notes": "...", "source": "..." }] }`.
After an import, call `/v1/dictionary/reindex` with the import token to refresh
semantic candidates.

## Deploying separately

Authenticate Wrangler, create the D1 database, apply the migration remotely, set the three secrets, and run `npm run deploy` from this directory. This does not change or deploy the main reader. The existing reader's `.openai/hosting.json` is deliberately untouched.
