# Lectura Spanish Reader

Private development project for reading Spanish with dictionary definitions, grammar details, and optional contextual translations. Paste Spanish text or import a text-based PDF, then select words or passages in the reader.

The app uses React, TypeScript, Vinext/Vite, and a Cloudflare Worker translation service. Local development uses persistent D1/SQLite databases. Node **24** is the recommended runtime; the local tests use Node's built-in SQLite support.

## Quick start

From the repository root:

```sh
npm ci
npm run dev:local -- --no-dictionary-growth
```

Open http://127.0.0.1:3000. The launcher applies reader and translation-service migrations, creates local service tokens, and starts the reader plus its internal service at `127.0.0.1:8787`. Stop both with Ctrl+C.

A fresh environment has an **empty dictionary**. With the launcher still running, open a second terminal and import the bundled, attributed dataset:

```sh
node scripts/corpus.mjs import data/spanish-expanded-10000/lexicon.jsonl
npm run test:local-service
npm run verify:dictionary
```

No OpenAI key or paid request is required for this setup. Unknown words return a missing-entry result. Contextual passage translation reports that it is unavailable until online mode is explicitly enabled.

`--no-dictionary-growth` makes fresh environments reproducible using the bundled dataset. The default `npm run dev:local` also starts the growth watcher; that workflow requires the source files retained under `.local/sources/`. Those files are deliberately excluded from Git. See [dictionary growth](docs/dictionary-growth.md) before enabling it in a fresh environment.

## Private cloud development

The included `.devcontainer/devcontainer.json` supplies Node 24 and runs `npm ci` when a GitHub Codespace or compatible development container is created. It forwards reader port **3000**; translation-service port **8787** stays internal.

1. Keep the GitHub repository **Private**. The `private` field in `package.json` prevents npm publication; it does not control GitHub visibility.
2. Grant the cloud environment's GitHub integration access to this private repository. A private repository does not need to be made public for an authorized cloud environment to clone it.
3. Create the environment from the branch containing the current Lectura source and this configuration.
4. Run the quick-start launcher and dictionary import above. In Codespaces, open the forwarded port 3000 from the Ports panel and verify its visibility is **Private**.
5. For a generic Linux cloud checkout, select Node 24, run `npm ci` as the setup command, and run `npm run dev:local -- --no-dictionary-growth` in a persistent terminal. Use an authenticated port tunnel to reach loopback port 3000.

The cloud environment needs outbound access to the npm registry for installation. Optional model requests need OpenAI API access. Dictionary source downloads need the source hosts documented in the dictionary workflow; bundled imports do not download a dictionary.

Local state under `.local/` and `.wrangler/` survives restarts in the same workspace, but is not transferred by Git or restored into a new cloud environment. Import the bundled dataset again in each fresh workspace. Use the cloud provider's persistent workspace storage or a deliberate backup for documents and learning history.

This configuration creates a development environment; it does not deploy the application. Repository privacy and hosted-app access are separate settings. The reader APIs currently have no application-level user isolation, so keep development previews accessible only to you.

## Optional online translation

Keep API credentials on the server. Copy the blank template to `.env.local` and fill it using your editor:

```sh
# Linux / cloud terminal
cp .env.example .env.local
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env.local
```

Stop the offline launcher, then explicitly start online mode:

```sh
npm run dev:local -- --online --budget 1 --budget-id lectura-cloud-preview --no-dictionary-growth
```

The launcher loads an existing `.env.local` into the translation service without copying the API key into command arguments or browser variables. Online mode can send selected text and bounded context to OpenAI. The persistent named preview budget allows a cap greater than zero and at most $1; restarting with the same ID retains its accounting. Live evaluation also requires online configuration and can incur costs.

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Server-side credential for optional model translation |
| `OPENAI_TRANSLATION_MODEL` | Summary/passage model; template default is `gpt-5.4-mini` |
| `OPENAI_TRANSLATION_DETAIL_MODEL` | Optional detail-model override |
| `OPENAI_TRANSLATION_TIMEOUT_MS` | Model timeout; default 60000 ms |
| `LECTURA_TRANSLATION_SERVICE_URL` | Hosted service URL when configuring a separate service; generated locally by the launcher |
| `LECTURA_TRANSLATION_SERVICE_TOKEN` | Server-to-service authentication; generated locally by the launcher |
| `LECTURA_RATE_LIMIT_REQUESTS` | Best-effort route limit; default 30 |
| `LECTURA_RATE_LIMIT_WINDOW_MS` | Limit window; default 300000 ms |
| `LECTURA_DAILY_SPEND_CAP_USD` | In-process route budget; default $1 per user/IP |

Never commit `.env.local`, `.dev.vars`, runtime tokens, or local databases. Do not use `NEXT_PUBLIC_` for keys. `.env.example` contains blank credentials and is safe to commit. Route-level in-memory budgets are not a shared production billing limit across replicas; the service's persistent preview budget is a separate control.

## Development commands

Run commands from the repository root. Install dependencies once with `npm ci`; the root dependencies also supply the translation-service tooling.

| Command | Purpose |
| --- | --- |
| `npm run dev:local -- --no-dictionary-growth` | Integrated offline reader and persistent local service |
| `npm run db:local` | Apply local reader and translation-service migrations without starting servers |
| `npm run test:local` | Deterministic reader/service tests, without paid model calls |
| `npm run lint:local` | Check Lectura code, excluding the separate finance project |
| `npx --no-install tsc --noEmit` | Check application types |
| `npx --no-install tsc -p translation-service/tsconfig.json` | Check service types |
| `npm run build:local` | Build directly with Vite on Windows or Linux |
| `node --experimental-strip-types --test tests/rendered-html.test.mjs` | Check rendered HTML after a build |
| `npm run test:local-service` | Check the running service and nonempty dictionary |
| `npm run verify:dictionary` | Compare the running dictionary against the bundled expanded dataset |
| `npm run dictionary:status` | Inspect dictionary/growth status with the service running |
| `npm run corpus -- ingest PATH.txt` | Ingest Spanish vocabulary counts without model calls |
| `npm run eval:translations` | Live model evaluation; configure the online service first |

`.github/workflows/ci.yml` runs deterministic tests, lint, both type checks, a build, and the rendered-HTML check on pushes and pull requests. It requires no API secrets and does not deploy.

The original Sites commands remain available: `npm run install:ci`, `npm run build`, and `npm test` use Linux Bash helpers requiring GNU `timeout` (plus `flock` and `curl` for installation). Use the `:local` commands above for ordinary development and native Windows verification. `npm run dev` starts only the reader, not the integrated translation service.

## Project structure

| Path | Contents |
| --- | --- |
| `app/` | Reader UI, PDF import, selection handling, and API routes |
| `app/api/translate/` | Bounded requests, prompt/schema validation, caching and translation routing |
| `translation-service/src/` | Worker endpoints, lexical storage, corpus tools and persistent request budgets |
| `translation-service/migrations/` | Translation-service D1 schema migrations |
| `db/`, `drizzle/` | Reader D1 schema and migrations for hosted bindings |
| `data/` | Reusable lexical datasets, source attribution and growth policy |
| `scripts/` | Local launcher, import, growth, verification and evaluation tools |
| `tests/`, `translation-service/tests/` | Reader and service regression tests |
| `eval/` | Translation evaluation fixtures; check their review status before treating them as gold data |
| `docs/` | Architecture, workflow notes and progress records |
| `.openai/hosting.json`, `build/`, `worker/` | Existing ChatGPT Sites / Cloudflare integration |

The `finance/` directory is a separate local project and is outside Lectura's development checks. The translation-service directory is required for integrated development; a cloud checkout must include its source, migrations, configs and tests, not an empty nested repository reference.

## Hosting and persistence

The checked-in `.openai/hosting.json` identifies the existing Sites project and its reader `DB` binding. It is project metadata, not a credential. Do not reuse its project identity to create an unrelated deployment. `vite.config.ts` simulates declared bindings locally. Hosted reader persistence needs the migrations in `drizzle/` applied to the reader database; the integrated launcher applies reader migrations to `.wrangler/state/` and service migrations to `.local/state/`. `wrangler.reader.local.jsonc` describes only the local reader binding and uses the same placeholder identity as Vite.

The optional separate hosted translation Worker needs its own Cloudflare D1 configuration and secrets. See [translation-service setup](translation-service/README.md). Vectorize is optional. Production authentication, user isolation, retention, backups and shared spending controls remain separate deployment work.

## Dictionary sources and further reading

The expanded dataset is adapted from Wiktionary via Kaikki/Wiktextract and uses the frequency source documented in its [attribution and license](data/spanish-expanded-10000/ATTRIBUTION.md). Its CC BY-SA 4.0 notice applies to the derived dataset, not automatically to application code. Preserve dataset attribution and source records when redistributing it. Automated validation is not individual human review or a guarantee that every definition fits every context.

- [Local dictionary workflow](docs/building-the-local-dictionary.md)
- [Dictionary growth policy and evidence](docs/dictionary-growth.md)
- [Storage implementation plan](docs/local-storage-implementation-plan.md)
- [Contextual selection design](docs/contextual-word-selection-brief.md)
- [Project progress and known limitations](docs/project-progress.md)
