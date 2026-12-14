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

- React 18 with TypeScript
- Vite for build tooling
- CSS-in-JS styling with inline styles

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
├── components/
│   ├── Navbar.tsx          # Sticky navigation with search
│   ├── HeroBillboard.tsx   # Full-bleed hero section
│   ├── SwimlaneCarousel.tsx # Horizontal content carousels
│   └── DetailModal.tsx     # Lightbox detail modal
├── data/
│   └── mockData.ts         # Sample media data
├── types/
│   └── index.ts            # TypeScript interfaces
├── App.tsx                 # Main application component
├── main.tsx               # Entry point
└── index.css              # Global styles
```

## Usage

The app currently displays mock data. To integrate with a real backend:

1. Replace `mockData.ts` with API calls
2. Add state management (Context API, Redux, etc.)
3. Implement authentication
4. Connect to a database for persistent storage
