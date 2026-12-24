export interface EpisodeLogEntry {
  watched: boolean;
  watchedAt?: string;
  rating?: number;
  note?: string;
}

export type SeriesStatusOverride = 'dropped';

export interface WatchLogEntry {
  rating: number;
  watchedDate: string;
  /** True when the title was watched earlier on an unknown date (excluded from monthly charts & streaks). */
  unknownDate?: boolean;
  loggedAt?: string;
  review: string;
  watchedEpisodes: number[];
  totalSeasons: number;
  watchedSeasons: number[];
  /** Per-episode state, keyed `${season}:${episode}`. Materialized from watchedSeasons on first episode-level edit. */
  episodes?: Record<string, EpisodeLogEntry>;
  /** Manual status override; otherwise status is derived automatically. */
  statusOverride?: SeriesStatusOverride;
  /** True when the user explicitly removed a title from watched history. */
  unwatched?: boolean;
  universe?: string;
  universeOrder?: number;
}

export type WatchLogMap = Record<string, WatchLogEntry>;

export const episodeKey = (season: number, episode: number): string => `${season}:${episode}`;

export const emptyWatchLogEntry = (): WatchLogEntry => {
  const now = new Date();
  return {
    rating: 0,
    watchedDate: now.toISOString().slice(0, 10),
    loggedAt: now.toISOString(),
    review: '',
    watchedEpisodes: [],
    totalSeasons: 0,
    watchedSeasons: [],
    episodes: undefined,
    statusOverride: undefined,
    universe: '',
    universeOrder: undefined,
  };
};
