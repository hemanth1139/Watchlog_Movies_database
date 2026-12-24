# Watch Log

A personal watch diary for logging movies, TV series, and anime.

## Features

- **Watch diary dashboard**: Recent viewing history, monthly totals, average rating, and series season progress
- **Separate collections**: Browse movies, series, and anime with search, genre filters, sorting, and grid/list views
- **Library logbook**: Search and filter the full collection, with recently deleted title recovery
- **Watch logging**: Record watched dates, ratings, rewatches, watched seasons, and personal notes
- **Responsive layout**: Dashboard panels and collection controls adapt to mobile and desktop screens

## Design System

- **Primary background**: Warm charcoal (`#12110F`) with solid, layered surfaces
- **Accent**: A single muted gold (`#C7A46A`) for a consistent, personal diary feel
- **Visual style**: Editorial serif headings, restrained borders, and minimal glow or glass effects
- **Typography**: Inter for UI and Fraunces for headings

## Tech Stack

- React 19 with TypeScript
- Vite for build tooling and dev server
- Tailwind CSS 4 for styling (design tokens in `src/index.css`)
- Neon Postgres for persistent storage, accessed through Vercel serverless functions in `api/`
- Deployed on Vercel (SPA rewrite to `index.html`, `/api/*` handled by serverless functions)

## Environment Variables

Create a `.env` file for local development (never commit it — it is gitignored):

- `VITE_TMDB_API_KEY` — TMDB API key used by the client for metadata and posters
- `NEON_DATABASE_URL` — Neon Postgres connection string. Server-side only (no `VITE_` prefix); used by the `/api/*` functions and the `scripts/*.mjs` maintenance scripts. `DATABASE_URL` is accepted as a fallback.
- `API_TOKEN` + `VITE_API_TOKEN` (optional pair) — when **both** are set, the API requires the `x-watchlog-token` header and the client sends the matching `VITE_API_TOKEN`. Set both to the same secret to enable API auth; leave both unset for an open API.

The maintenance scripts in `scripts/` load `.env` automatically via `scripts/lib/env.mjs` (real environment variables take precedence over `.env` values).

## Getting Started

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## Neon database

The app connects to Neon through the `/api/movies` server endpoint. Set `NEON_DATABASE_URL` in `.env` for local development and in the deployment environment. Keep this connection string server-side; it must not use the `VITE_` prefix. The migration script creates the movie table, indexes, and update trigger automatically. For a manual setup, run `neon-schema.sql` in the Neon SQL Editor.

The movie collection, watch log, deleted-title recovery list, and shared TMDB metadata cache are stored in Neon. Existing watch log and recovery data in browser local storage is imported into Neon the next time the app opens. TMDB metadata also remains cached locally for offline use; display preferences stay local to each browser.

## Component Structure

```
src/
├── components/           # Shared UI (navbar, cards, modals, command palette, ...)
├── lib/                  # Data layer: Neon/API client, TMDB, watch-log state, stats, wrapped
├── pages/                # Route pages (home, library, logbook, stats, wrapped, settings)
├── types/                # TypeScript interfaces
├── App.tsx               # Main application component
├── main.tsx              # Entry point
└── index.css             # Global styles and design tokens

api/                      # Vercel serverless functions (/api/movies, /api/state, /api/wrapped)
scripts/                  # Node maintenance scripts (CSV import, dedupe, genre sync, ...)
```

## Usage

The app reads and writes the movie collection, watch log, and shared metadata cache through the `/api/*` serverless endpoints backed by Neon Postgres. See `neon-schema.sql` for the manual schema setup, and `package.json` scripts (`genres:preview`, `genres:sync`, `db:replace-from-csv`) for the CSV/genre maintenance workflows.
