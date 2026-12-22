# Area53

Plan and engineer building developments: projects, floor plans turned into vector walls by AI, and wiring design.

## Run

```
npm install
npm run dev
```

Open http://localhost:5173. The API runs on port 3053.

## Configuration (`server/.env`, see `server/.env.example`)

- `DATABASE_URL` — Postgres connection string. When empty, an embedded Postgres (PGlite) in `server/.pgdata` is used.
- `GEMINI_API_KEY` — key for AI wall detection. The model is chosen in the app: Projects page → Settings.

## Layout

- `server/` — Fastify API: projects, floors, uploads, wall detection (`src/ai.ts`).
- `web/` — Vue 3 editor. Wiring rules, routing and cable lengths live in `src/lib/wiring.ts`; the SVG editor is `src/components/PlanCanvas.vue`.
