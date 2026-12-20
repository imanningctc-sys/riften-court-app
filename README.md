# Court of the Rift — Riften Hold Management

Multi-user chancery for the Hold of the Rift: holdings, court roster, treasury, lawbook, Guard Codex, oaths, honours, letters, and notices.

Jarl, Head Steward, and Admin roles can customize court tiers, offices, holders, Guard Ranks, chancery identity, custom notices, Lawbook articles, Guard Codex sections, oaths, and honours from the UI.

## Run locally

```bash
npm install
npm run build
npm start
```

The app listens on `http://127.0.0.1:8787`.

## Render

Use the root `render.yaml` Blueprint, or create a Node web service with:

- Build: `npm install && npm run build`
- Start: `npm start`
- Health check: `/healthz`

The build compiles the Vite client into `dist/`. `npm start` launches Express on `0.0.0.0:$PORT` without rebuilding, so cold starts stay fast. Set `DATA_DIR` to a persistent disk mount if you want SQLite and letter uploads to survive deploys.

## First-run seals

Change these passwords after first entry (Account page).

- Head Steward Kelrune: `kelrune` / `KeepOath-Kelrune-2026`
- Jarl Yulius Fairir: `yulius` / `KeepOath-Yulius-2026`

## Seeded sources

- Holdings from `seed/Riften_Holdings_Ledger.xlsx` (named properties only)
- Lawbook: The Code of the Rift and Lex Imperii
- Guard Codex, official oaths, and the Roll of Honours from the Riften Guard documents
