import { cleanArtistName, cleanTrackTitle, extractYoutubeId, parseLrc, parseYoutubeInput, splitAndCleanYoutubeTitle } from './tasteEngine';
import { getBrowserDirectScraperUrls, raceScraperJson } from './scraperBridge';
import { sameLength } from './searchFusion';
import { loadApiKeys } from './storage';
import type {
  AlbumSummary,
  ApiStatusReport,
  ArtistSummary,
  HomeShelf,
  LyricsResult,
  SearchSortMode,
  SearchSuggestion,
  TasteProfile,
  Track,
} from '../types/music';

const dzCache = new Map<string, unknown>();
const searchCache = new Map<string, { ts: number; data: Track[] }>();
const SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const RECS_LS_KEY = 'tyshi_recs_cache_v4';

export interface HomeRecommendationsPayload {
  shelves: HomeShelf[];
  tastePool: Track[];
  tasteAlbums: AlbumSummary[];
  tasteArtists: ArtistSummary[];
}

export interface DiscographyPayload {
  albums: AlbumSummary[];
  singles: AlbumSummary[];
  compilations: AlbumSummary[];
  appearsOn: AlbumSummary[];
  allTracks: Track[];
}

const recsMemCache = new Map<string, { ts: number; data: HomeRecommendationsPayload }>();

export function getApiKeyHeaders(): Record<string, string> {
  const keys = loadApiKeys();
  const headers: Record<string, string> = {};
  if (keys.spotifyClientId) headers['x-tyshi-spotify-id'] = keys.spotifyClientId;
  if (keys.spotifyClientSecret) headers['x-tyshi-spotify-secret'] = keys.spotifyClientSecret;
  if (keys.youtubeApiKey) headers['x-tyshi-youtube-key'] = keys.youtubeApiKey;
  if (keys.lastfmApiKey) headers['x-tyshi-lastfm-key'] = keys.lastfmApiKey;
  return headers;
}

export function clearApiCaches() {
  searchCache.clear();
  recsMemCache.clear();
}

export function getCachedRecommendations(cacheKey: string): HomeRecommendationsPayload | null {
  const mem = recsMemCache.get(cacheKey);
  if (mem && Date.now() - mem.ts < 10 * 60 * 1000) return mem.data;
  try {
    const raw = localStorage.getItem(RECS_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, { ts: number; data: HomeRecommendationsPayload }>;
    const entry = parsed?.[cacheKey];
    if (entry && Date.now() - entry.ts < 30 * 60 * 1000) {
      recsMemCache.set(cacheKey, entry);
      return entry.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedRecommendations(cacheKey: string, data: HomeRecommendationsPayload) {
  const entry = { ts: Date.now(), data };
  recsMemCache.set(cacheKey, entry);
  try {
    const raw = localStorage.getItem(RECS_LS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, { ts: number; data: HomeRecommendationsPayload }>) : {};
    const keys = Object.keys(parsed);
    if (keys.length >= 4) {
      delete parsed[keys[0]];
    }
    parsed[cacheKey] = entry;
    localStorage.setItem(RECS_LS_KEY, JSON.stringify(parsed));
  } catch {
    // ignore quota errors
  }
}

export function proxyImageUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return url;
  return `/api/proxy?url=${encodeURIComponent(url)}`;
}

export async function fetchApiStatus(): Promise<ApiStatusReport | null> {
  try {
    const r = await fetch('/api/keys/status', { headers: getApiKeyHeaders() });
    if (!r.ok) return null;
    return (await r.json()) as ApiStatusReport;
  } catch {
    return null;
  }
}

export async function validateApiKeys(): Promise<ApiStatusReport | null> {
  try {
    const r = await fetch('/api/keys/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getApiKeyHeaders() },
    });
    if (!r.ok) return null;
    return (await r.json()) as ApiStatusReport;
  } catch {
    return null;
  }
}

export async function fetchDeezer<T = any>(path: string): Promise<T> {
  if (dzCache.has(path)) return dzCache.get(path) as T;
  const r = await fetch(`/api/proxy?url=${encodeURIComponent(`https://api.deezer.com${path}`)}`);
  if (!r.ok) throw new Error('Music catalog could not be reached');
  const data = (await r.json()) as T & { error?: { message?: string } };
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(data.error.message || 'Catalog error');
  }
  dzCache.set(path, data);
  return data;
}

export function mapDeezerTrack(t: any, albumOverride?: any): Track {
  const alb = t.album || albumOverride || {};
  const highRes = alb.cover_xl || alb.cover_big || alb.cover_medium || '';
  const crispThumb = alb.cover_big || alb.cover_xl || alb.cover_medium || '';
  return {
    id: `d${t.id}`,
    title: cleanTrackTitle(t.title_short || t.title || 'Unknown Title'),
    channel: t.artist?.name || 'Unknown Artist',
    aid: t.artist?.id,
    album: alb.title || '',
    alid: alb.id,
    thumb: crispThumb,
    cover: highRes,
    duration: t.duration || 0,
    popularity: typeof t.rank === 'number' ? t.rank : undefined,
    releaseDate: alb.release_date || undefined,
    source: 'deezer',
  };
}

export async function fetchSearchSuggestions(
  query: string
): Promise<{ suggestions: SearchSuggestion[]; topMatch: Track | null }> {
  if (!query.trim()) return { suggestions: [], topMatch: null };
  try {
    const r = await fetch(`/api/suggest?q=${encodeURIComponent(query.trim())}`, {
      headers: getApiKeyHeaders(),
    });
    if (!r.ok) return { suggestions: [], topMatch: null };
    return (await r.json()) as { suggestions: SearchSuggestion[]; topMatch: Track | null };
  } catch {
    return { suggestions: [], topMatch: null };
  }
}

export async function searchYoutubeTracks(
  query: string,
  type: 'all' | 'yt' | 'podcast' | 'most-viewed' = 'all',
  sort: SearchSortMode = 'accuracy'
): Promise<Track[]> {
  const cacheKey = `${type}::${sort}::${query.trim().toLowerCase()}`;
  const hit = searchCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL_MS) {
    return hit.data;
  }
  if (type === 'yt' || type === 'podcast') {
    const directUrls = getBrowserDirectScraperUrls();
    if (directUrls.length) {
      const d = await raceScraperJson<{ results?: Track[] }>(
        directUrls,
        `/search?q=${encodeURIComponent(query)}&type=${type}`,
        700,
        6500
      );
      if (d?.results?.length) {
        const mapped = d.results.map((tr) => ({ ...tr, title: cleanTrackTitle(tr.title) }));
        searchCache.set(cacheKey, { ts: Date.now(), data: mapped });
        return mapped;
      }
    }
  }
  const r = await fetch(
    `/api/search?q=${encodeURIComponent(query)}&type=${type}&sort=${sort}`,
    { headers: getApiKeyHeaders() }
  );
  if (!r.ok) throw new Error('Search failed');
  const d = (await r.json()) as { results?: Track[] };
  const mapped = (d.results || []).map((tr) => {
    const cleaned = splitAndCleanYoutubeTitle(tr.title, tr.channel);
    return { ...tr, title: cleaned.title, channel: cleaned.artist || tr.channel };
  });
  searchCache.set(cacheKey, { ts: Date.now(), data: mapped });
  return mapped;
}

export async function fetchYoutubeMatches(query: string): Promise<Track[]> {
  try {
    const r = await fetch(`/api/youtube/match?q=${encodeURIComponent(query)}`, {
      headers: getApiKeyHeaders(),
    });
    if (!r.ok) return [];
    const d = (await r.json()) as { results?: Track[] };
    return d.results || [];
  } catch {
    return [];
  }
}

export async function fetchArtistDiscography(id: string, name: string): Promise<DiscographyPayload | null> {
  try {
    const qs = new URLSearchParams({ id, name });
    const r = await fetch(`/api/artist/discography?${qs.toString()}`, {
      headers: getApiKeyHeaders(),
    });
    if (!r.ok) return null;
    return (await r.json()) as DiscographyPayload;
  } catch {
    return null;
  }
}

export async function resolveTrackYoutubeId(track: Track): Promise<string | null> {
  const existing = extractYoutubeId(track);
  if (existing) return existing;
  const q = `${cleanArtistName(track.channel)} ${cleanTrackTitle(track.title)}`.trim();
  const directUrls = getBrowserDirectScraperUrls();
  if (directUrls.length) {
    const d = await raceScraperJson<{ id?: string; duration?: number }>(
      directUrls,
      `/resolve?q=${encodeURIComponent(q)}`,
      650,
      6000
    );
    if (d?.id && sameLength(track.duration, d.duration)) return d.id;
  }
  const r = await fetch(`/api/resolve?q=${encodeURIComponent(q)}&duration=${track.duration || 0}`, {
    headers: getApiKeyHeaders(),
  });
  if (!r.ok) return null;
  const d = (await r.json()) as { id?: string };
  return d.id || null;
}

export async function fetchRelatedTracks(track: Track, limit = 55): Promise<Track[]> {
  const vid = extractYoutubeId(track) || parseYoutubeInput(track.url || '') || '';
  const directUrls = getBrowserDirectScraperUrls();
  if (directUrls.length && vid && limit <= 40) {
    const d = await raceScraperJson<{ results?: Track[] }>(
      directUrls,
      `/related/${vid}`,
      900,
      6000
    );
    if (d?.results?.length) return d.results;
  }
  const qs = new URLSearchParams({
    id: vid,
    title: track.title,
    artist: cleanArtistName(track.channel),
    limit: String(limit),
  });
  try {
    const r = await fetch(`/api/related?${qs.toString()}`, {
      headers: getApiKeyHeaders(),
    });
    if (!r.ok) return [];
    const d = (await r.json()) as { results?: Track[] };
    return d.results || [];
  } catch {
    return [];
  }
}

export async function fetchPersonalizedRecommendations(
  profile: TasteProfile,
  recentYoutubeIds: string[],
  recentTrackQueries: string[],
  mood: string,
  cacheKey?: string
): Promise<HomeRecommendationsPayload> {
  const r = await fetch('/api/recommendations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getApiKeyHeaders() },
    body: JSON.stringify({
      topArtists: profile.topArtists.map((a) => ({ name: a.name, aid: a.aid, score: a.score })),
      recentYoutubeIds,
      recentTracks: recentTrackQueries,
      mood,
    }),
  });
  if (!r.ok) throw new Error('Could not load recommendations');
  const data = (await r.json()) as HomeRecommendationsPayload;
  if (cacheKey) saveCachedRecommendations(cacheKey, data);
  return data;
}

export async function fetchLyrics(track: Track): Promise<LyricsResult> {
  try {
    const cleaned = splitAndCleanYoutubeTitle(track.title, track.channel);
    const qs = new URLSearchParams({
      title: cleaned.title,
      artist: cleanArtistName(cleaned.artist),
      duration: String(track.duration || 0),
    });
    const r = await fetch(`/api/lyrics?${qs.toString()}`);
    if (!r.ok) return { synced: [], plain: '', source: '' };
    const d = (await r.json()) as { syncedLyrics?: string; plainLyrics?: string };
    return {
      synced: parseLrc(d.syncedLyrics || ''),
      plain: d.plainLyrics || '',
      source: d.syncedLyrics ? 'Synced' : d.plainLyrics ? 'Lyrics' : '',
    };
  } catch {
    return { synced: [], plain: '', source: '' };
  }
}

export async function prefetchBatchTracks(items: Array<{ id: string; title?: string; artist?: string }>) {
  if (!items.length) return;
  const sliced = items.slice(0, 10);
  const directUrls = getBrowserDirectScraperUrls();

  if (directUrls.length >= 2) {
    const bucketA = sliced.filter((_, idx) => idx % 2 === 0);
    const bucketB = sliced.filter((_, idx) => idx % 2 === 1);
    await Promise.allSettled([
      bucketA.length
        ? fetch(`${directUrls[0]}/prefetch-batch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: bucketA }),
          })
        : Promise.resolve(),
      bucketB.length
        ? fetch(`${directUrls[1]}/prefetch-batch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: bucketB }),
          })
        : Promise.resolve(),
    ]);
    return;
  }

  const target = directUrls[0] ? `${directUrls[0]}/prefetch-batch` : '/api/prefetch-batch';
  try {
    await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: sliced }),
    });
  } catch {
    // ignore background prefetch errors
  }
}

export async function fetchArtistBio(name: string): Promise<{
  banner?: string;
  logo?: string;
  bio?: string;
} | null> {
  try {
    const clean = cleanArtistName(name);
    const url = `https://www.theaudiodb.com/api/v1/json/123/search.php?s=${encodeURIComponent(clean)}`;
    const r = await fetch(`/api/proxy?url=${encodeURIComponent(url)}`);
    if (!r.ok) return null;
    const d = (await r.json()) as { artists?: Array<Record<string, string>> };
    const a = d.artists?.[0];
    if (!a) return null;
    return {
      banner: a.strArtistBanner || a.strArtistFanart || a.strArtistThumb || '',
      logo: a.strArtistLogo || '',
      bio: a.strBiographyEN || '',
    };
  } catch {
    return null;
  }
}
