# Lectura Cloud setup

Use the `codex/cloud-ready-project` branch of `AletheonIA/Lectura_Spanishv1` until its import pull request is merged. This checkout includes the reader, translation service, migrations, tests, and attributed dictionary data. Node 24 is recommended.

## Install and start without paid requests

```sh
npm ci
npm run dev:local -- --no-dictionary-growth
```

The launcher applies migrations and starts the reader on port 3000 and the internal service on port 8787. Keep it running. In a second terminal:

```sh
node scripts/corpus.mjs import data/cloud-dictionary-bootstrap/lexicon.jsonl
npm run test:local-service
```

The bootstrap contains 22,248 licensed dictionary forms, not reader documents or learning history. Attribution and export metadata are beside the data. Keep the reader preview private and expose only port 3000. The dictionary works offline; contextual translations require the optional configuration below.

## Optional live translation checks

The user authorized reuse of the existing OpenAI key and a $1 total translation-testing cap. The earlier local phase recorded $0.010275. The Cloud phase has a separate conservative cap of $0.90. Keep the same budget ID across restarts and do not create another account to bypass its cap.

Configure the approved key securely for the server in an ignored `.env.local` file, following the blank `.env.example`. Do not put its value in the chat, Git, command arguments, or browser code. Stop the offline launcher before starting online mode:

```sh
npm run dev:local -- --online --budget 0.90 --budget-id multiword-selection-2026-12-04-cloud --no-dictionary-growth
```

## Remaining verification

Run the Playwright interaction matrix in [the work report](multiword-selection-report.md). The local regression tests and build do not establish real browser acceptance. Record the actual Cloud preview URL, browser results, and combined translation cost before marking that work complete.

The repository is ready to be selected for Cloud setup; uploading it does not itself create or publish a Codex Cloud environment.
