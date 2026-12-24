import type {
  AlbumSummary,
  ApiKeyPrefs,
  ArtistSummary,
  EqPresetName,
  HistoryEntry,
  PlayerSettings,
  PlaylistMap,
  Track,
} from '../types/music';

export const EQ_PRESETS: Record<EqPresetName, [number, number, number, number, number]> = {
  Flat: [0, 0, 0, 0, 0],
  'Bass Boost': [6, 4.5, 0, 1, 2],
  Vocal: [-2, 0, 4.5, 4, 1.5],
  Acoustic: [3, 1.5, 1, 2.5, 3.5],
  'Late Night': [3.5, 2, -1, 1.5, -2],
  Electronic: [5.5, 3, -1.5, 3, 5],
};

export const DEFAULT_SETTINGS: PlayerSettings = {
  coverTint: true,
  autoNext: true,
  playbackRate: 1,
  eqPreset: 'Flat',
  eqGains: [0, 0, 0, 0, 0],
  sleepTimerEnd: null,
  externalScraperUrl: '',
};

export const DEFAULT_API_KEYS: ApiKeyPrefs = {
  spotifyClientId: '',
  spotifyClientSecret: '',
  youtubeApiKey: '',
  lastfmApiKey: '',
};

export function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStorage<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export const STORAGE_KEYS = {
  liked: 'tyshi_liked_v2',
  playlists: 'tyshi_playlists_v2',
  history: 'tyshi_history_v2',
  followed: 'tyshi_followed_v2',
  albums: 'tyshi_albums_v2',
  resolved: 'tyshi_resolved_v2',
  recentSearches: 'tyshi_searches_v2',
  settings: 'tyshi_settings_v2',
  volume: 'tyshi_volume_v2',
  apiKeys: 'tyshi_api_keys_v1',
  hidden: 'tyshi_hidden_v1',
} as const;

export function loadApiKeys(): ApiKeyPrefs {
  return { ...DEFAULT_API_KEYS, ...readStorage<Partial<ApiKeyPrefs>>(STORAGE_KEYS.apiKeys, {}) };
}

export function saveApiKeys(keys: ApiKeyPrefs): void {
  writeStorage(STORAGE_KEYS.apiKeys, keys);
}

export function loadInitialState() {
  return {
    liked: readStorage<Track[]>(STORAGE_KEYS.liked, []),
    playlists: readStorage<PlaylistMap>(STORAGE_KEYS.playlists, {}),
    history: readStorage<HistoryEntry[]>(STORAGE_KEYS.history, []),
    followed: readStorage<ArtistSummary[]>(STORAGE_KEYS.followed, []),
    albums: readStorage<AlbumSummary[]>(STORAGE_KEYS.albums, []),
    resolvedIds: readStorage<Record<string, string>>(STORAGE_KEYS.resolved, {}),
    recentSearches: readStorage<string[]>(STORAGE_KEYS.recentSearches, []),
    hiddenIds: readStorage<string[]>(STORAGE_KEYS.hidden, []),
    settings: { ...DEFAULT_SETTINGS, ...readStorage<Partial<PlayerSettings>>(STORAGE_KEYS.settings, {}) },
    volume: readStorage<number>(STORAGE_KEYS.volume, 0.9),
    apiKeys: loadApiKeys(),
  };
}
