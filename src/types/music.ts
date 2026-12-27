export type PlaySource = 'youtube' | 'deezer' | 'spotify' | 'lastfm' | 'musicbrainz' | 'mix' | 'history' | 'library';

export type SearchSortMode = 'accuracy' | 'views' | 'newest' | 'oldest' | 'popularity';

export interface Track {
  id: string;
  yt?: string;
  url?: string;
  title: string;
  channel: string;
  aid?: string | number;
  album?: string;
  alid?: string | number;
  thumb: string;
  cover: string;
  duration: number;
  source?: PlaySource;
  matchScore?: number; // Taste Match 0..99
  accuracyScore?: number; // Search Accuracy 0..100
  popularity?: number; // Raw catalog rank (Deezer) or normalized popularity
  spotifyPopularity?: number; // Spotify Popularity 0..100
  viewCount?: number; // Exact YouTube viewCount
  likeCount?: number;
  releaseDate?: string; // Normalized YYYY, YYYY-MM, or YYYY-MM-DD
  releaseTimestamp?: number; // Epoch ms for safe sorting (0 if unknown)
  releaseType?: string; // album | single | ep | compilation | appears_on
  reason?: string; // Concise recommendation / queue reason tag
  pinned?: boolean; // Pinned/locked ahead of auto-generated queue items
  tags?: string[];
  playedAt?: number;
  playCount?: number;
}

export interface HistoryEntry extends Track {
  playedAt: number;
  playCount: number;
  completionRate: number; // 0..1
  skippedEarly?: boolean;
}

export interface ArtistSummary {
  id: string | number;
  name: string;
  pic: string;
  source?: PlaySource;
}

export interface AlbumSummary {
  id: string | number;
  title: string;
  artist: string;
  cover: string;
  releaseDate?: string;
  releaseTimestamp?: number;
  recordType?: string; // album | single | ep | compilation | appears_on
  totalTracks?: number;
  source?: PlaySource;
}

export interface PlaylistSummary {
  id: string | number;
  title: string;
  creator: string;
  cover: string;
}

export type PlaylistMap = Record<string, Track[]>;

export type MoodFilter = 'all' | 'repeat' | 'chill' | 'energize' | 'focus' | 'discover';

export interface ArtistAffinity {
  name: string;
  aid?: string | number;
  score: number;
  plays: number;
  likes: number;
  skips: number;
}

export interface TasteProfile {
  topArtists: ArtistAffinity[];
  dominantMoods: string[];
  discoverySeeds: string[];
  tagWeights: Record<string, number>;
  totalPlays: number;
  totalLikes: number;
  timeContext: 'morning' | 'afternoon' | 'evening' | 'night';
  isColdStart: boolean;
}

export interface PersonalizedMix {
  id: string;
  title: string;
  subtitle: string;
  cover: string;
  accentColor: string;
  mood: MoodFilter;
  tracks: Track[];
}

export interface SearchSuggestion {
  text: string;
  boldPrefix?: string;
  source: 'youtube' | 'history';
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string;
  source: string;
}

export type EqPresetName = 'Flat' | 'Bass Boost' | 'Vocal' | 'Acoustic' | 'Late Night' | 'Electronic';

export interface PlayerSettings {
  coverTint: boolean;
  autoNext: boolean;
  playbackRate: number;
  eqPreset: EqPresetName;
  eqGains: [number, number, number, number, number]; // 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz in dB (-12..12)
  sleepTimerEnd: number | null; // epoch ms
  externalScraperUrl: string;
}

export interface ApiKeyPrefs {
  spotifyClientId: string;
  spotifyClientSecret: string;
  youtubeApiKey: string;
  lastfmApiKey: string;
}

export interface ApiStatusReport {
  spotify: { active: boolean; source: 'env' | 'client' | 'none' };
  youtube: { active: boolean; source: 'env' | 'client' | 'none' };
  lastfm: { active: boolean; source: 'env' | 'client' | 'none' };
  musicbrainz: { active: boolean; source: 'builtin' };
}

export interface HomeShelf {
  id: string;
  title: string;
  subtitle: string;
  matchScore?: number;
  reason?: string;
  layout?: 'quick-picks' | 'shelf';
  tracks: Track[];
}

export type RouteView =
  | { type: 'home' }
  | {
      type: 'search';
      query: string;
      tab?: 'all' | 'songs' | 'artists' | 'albums' | 'playlists' | 'most-viewed' | 'yt' | 'pod';
    }
  | { type: 'artist'; id: string; name?: string }
  | { type: 'album'; id: string; source?: PlaySource }
  | { type: 'playlist'; id: string }
  | { type: 'liked' }
  | { type: 'history' }
  | { type: 'myplaylist'; name: string }
  | { type: 'mix'; id: string }
  | { type: 'library' };
