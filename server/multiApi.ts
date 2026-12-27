import type { Request } from 'express';
import { cleanArtistName, cleanTrackTitle, normalizeReleaseDate, parseIsoDuration } from '../src/utils/tasteEngine';
import type { AlbumSummary, ApiStatusReport, Track } from '../src/types/music';

export interface RequestApiKeys {
  spotifyClientId: string;
  spotifyClientSecret: string;
  spotifySource: 'env' | 'client' | 'none';
  youtubeApiKey: string;
  youtubeSource: 'env' | 'client' | 'none';
  lastfmApiKey: string;
  lastfmSource: 'env' | 'client' | 'none';
}

const MB_USER_AGENT = 'TyshiMusicExplorer/1.0 (https://tyshi.local)';
const spotifyTokenCache = new Map<string, { token: string; expiresAt: number }>();
const multiApiCache = new Map<string, { ts: number; data: unknown }>();
const MAX_MULTI_CACHE = 400;
let lastMbCallMs = 0;

function getCache<T>(key: string, ttlMs: number): T | null {
  const hit = multiApiCache.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.data as T;
  return null;
}

function setCache(key: string, data: unknown) {
  multiApiCache.set(key, { ts: Date.now(), data });
  if (multiApiCache.size > MAX_MULTI_CACHE) {
    const oldest = multiApiCache.keys().next().value;
    if (oldest) multiApiCache.delete(oldest);
  }
}

export function extractRequestApiKeys(req?: Request): RequestApiKeys {
  const h = (name: string) => {
    const v = req?.headers?.[name];
    return typeof v === 'string' ? v.trim() : '';
  };

  const envSpId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  const envSpSec = (process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  const cliSpId = h('x-tyshi-spotify-id');
  const cliSpSec = h('x-tyshi-spotify-secret');
  const hasCliSp = Boolean(cliSpId && cliSpSec);
  const hasEnvSp = Boolean(envSpId && envSpSec);

  const envYt = (process.env.YOUTUBE_API_KEY || '').trim();
  const cliYt = h('x-tyshi-youtube-key');

  const envLf = (process.env.LASTFM_API_KEY || '').trim();
  const cliLf = h('x-tyshi-lastfm-key');

  return {
    spotifyClientId: hasCliSp ? cliSpId : envSpId,
    spotifyClientSecret: hasCliSp ? cliSpSec : envSpSec,
    spotifySource: hasCliSp ? 'client' : hasEnvSp ? 'env' : 'none',
    youtubeApiKey: cliYt || envYt,
    youtubeSource: cliYt ? 'client' : envYt ? 'env' : 'none',
    lastfmApiKey: cliLf || envLf,
    lastfmSource: cliLf ? 'client' : envLf ? 'env' : 'none',
  };
}

export function buildApiStatusReport(keys: RequestApiKeys): ApiStatusReport {
  return {
    spotify: {
      active: Boolean(keys.spotifyClientId && keys.spotifyClientSecret),
      source: keys.spotifySource,
    },
    youtube: {
      active: Boolean(keys.youtubeApiKey),
      source: keys.youtubeSource,
    },
    lastfm: {
      active: Boolean(keys.lastfmApiKey),
      source: keys.lastfmSource,
    },
    musicbrainz: {
      active: true,
      source: 'builtin',
    },
  };
}

// ---------------------------------------------------------------------------
// Spotify Web API (Client Credentials Flow)
// ---------------------------------------------------------------------------
export async function getSpotifyAccessToken(keys: RequestApiKeys): Promise<string | null> {
  if (!keys.spotifyClientId || !keys.spotifyClientSecret) return null;
  const cacheKey = `${keys.spotifyClientId.slice(0, 8)}:${keys.spotifyClientId.length}`;
  const cached = spotifyTokenCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt - 30_000) return cached.token;

  try {
    const basic = Buffer.from(`${keys.spotifyClientId}:${keys.spotifyClientSecret}`).toString('base64');
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as { access_token?: string; expires_in?: number };
    if (!d.access_token) return null;
    spotifyTokenCache.set(cacheKey, {
      token: d.access_token,
      expiresAt: Date.now() + (d.expires_in || 3600) * 1000,
    });
    return d.access_token;
  } catch {
    return null;
  }
}

interface SpotifyTrackRaw {
  id: string;
  name: string;
  duration_ms?: number;
  popularity?: number;
  artists?: Array<{ id?: string; name?: string }>;
  album?: {
    id?: string;
    name?: string;
    release_date?: string;
    album_type?: string;
    images?: Array<{ url?: string }>;
  };
}

function mapSpotifyTrack(item: SpotifyTrackRaw): Track {
  const images = item.album?.images ?? [];
  const cover = images[0]?.url || '';
  const thumb = images[1]?.url || cover;
  const nd = normalizeReleaseDate(item.album?.release_date);
  return {
    id: `sp_${item.id}`,
    title: cleanTrackTitle(item.name || 'Unknown'),
    channel: (item.artists || []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown',
    album: item.album?.name || '',
    thumb,
    cover,
    duration: Math.round((item.duration_ms || 0) / 1000),
    spotifyPopularity: typeof item.popularity === 'number' ? item.popularity : undefined,
    popularity: typeof item.popularity === 'number' ? item.popularity * 10_000 : undefined,
    releaseDate: nd.label || undefined,
    releaseTimestamp: nd.timestamp || undefined,
    releaseType: item.album?.album_type || undefined,
    source: 'spotify',
  };
}

export async function searchSpotifyTracks(query: string, keys: RequestApiKeys, limit = 15): Promise<Track[]> {
  const token = await getSpotifyAccessToken(keys);
  if (!token) return [];
  const cKey = `sp_search::${query.toLowerCase()}::${limit}`;
  const cached = getCache<Track[]>(cKey, 5 * 60_000);
  if (cached) return cached;

  try {
    const r = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${Math.min(50, limit)}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) }
    );
    if (!r.ok) return [];
    const d = (await r.json()) as { tracks?: { items?: SpotifyTrackRaw[] } };
    const mapped = (d.tracks?.items ?? []).filter((x) => x?.id).map(mapSpotifyTrack);
    setCache(cKey, mapped);
    return mapped;
  } catch {
    return [];
  }
}

export async function fetchSpotifyArtistDiscography(
  artistName: string,
  keys: RequestApiKeys
): Promise<{ albums: AlbumSummary[]; topTracks: Track[]; artistId?: string }> {
  const token = await getSpotifyAccessToken(keys);
  if (!token) return { albums: [], topTracks: [] };
  const cKey = `sp_disco::${artistName.toLowerCase()}`;
  const cached = getCache<{ albums: AlbumSummary[]; topTracks: Track[]; artistId?: string }>(cKey, 15 * 60_000);
  if (cached) return cached;

  try {
    const sr = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(artistName)}&type=artist&limit=1`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) }
    );
    if (!sr.ok) return { albums: [], topTracks: [] };
    const sd = (await sr.json()) as { artists?: { items?: Array<{ id: string; name: string }> } };
    const spArtist = sd.artists?.items?.[0];
    if (!spArtist?.id) return { albums: [], topTracks: [] };

    const albums: AlbumSummary[] = [];
    let nextUrl: string | null =
      `https://api.spotify.com/v1/artists/${spArtist.id}/albums?include_groups=album,single,compilation,appears_on&limit=50`;
    let pages = 0;

    while (nextUrl && pages < 3) {
      const ar = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4500),
      });
      if (!ar.ok) break;
      const ad = (await ar.json()) as {
        items?: Array<{
          id: string;
          name: string;
          release_date?: string;
          album_group?: string;
          album_type?: string;
          total_tracks?: number;
          images?: Array<{ url?: string }>;
        }>;
        next?: string | null;
      };
      for (const it of ad.items ?? []) {
        const nd = normalizeReleaseDate(it.release_date);
        albums.push({
          id: `sp_${it.id}`,
          title: it.name,
          artist: spArtist.name,
          cover: it.images?.[0]?.url || it.images?.[1]?.url || '',
          releaseDate: nd.label,
          releaseTimestamp: nd.timestamp,
          recordType: it.album_group || it.album_type || 'album',
          totalTracks: it.total_tracks,
          source: 'spotify',
        });
      }
      nextUrl = ad.next || null;
      pages++;
    }

    const tr = await fetch(
      `https://api.spotify.com/v1/artists/${spArtist.id}/top-tracks?market=US`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) }
    );
    const topTracks = tr.ok
      ? (((await tr.json()) as { tracks?: SpotifyTrackRaw[] }).tracks ?? []).map(mapSpotifyTrack)
      : [];

    const out = { albums, topTracks, artistId: spArtist.id };
    setCache(cKey, out);
    return out;
  } catch {
    return { albums: [], topTracks: [] };
  }
}

// ---------------------------------------------------------------------------
// YouTube Data API v3 (Exact viewCount, likeCount, publishedAt, duration)
// ---------------------------------------------------------------------------
export async function searchYoutubeDataApi(
  query: string,
  keys: RequestApiKeys,
  options: { order?: 'relevance' | 'viewCount' | 'date'; maxResults?: number } = {}
): Promise<Track[]> {
  if (!keys.youtubeApiKey) return [];
  const order = options.order || 'relevance';
  const maxResults = Math.min(25, Math.max(5, options.maxResults || 20));
  const cKey = `ytv3::${order}::${maxResults}::${query.toLowerCase()}`;
  const cached = getCache<Track[]>(cKey, 15 * 60_000);
  if (cached) return cached;

  try {
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&q=${encodeURIComponent(
      query
    )}&order=${order}&maxResults=${maxResults}&key=${encodeURIComponent(keys.youtubeApiKey)}`;
    const sr = await fetch(searchUrl, { signal: AbortSignal.timeout(5000) });
    if (!sr.ok) return [];
    const sd = (await sr.json()) as {
      items?: Array<{ id?: { videoId?: string } }>;
    };
    const ids = (sd.items ?? []).map((x) => x.id?.videoId).filter((v): v is string => Boolean(v));
    if (!ids.length) return [];

    const vidUrl = `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,contentDetails&id=${ids
      .slice(0, 50)
      .join(',')}&key=${encodeURIComponent(keys.youtubeApiKey)}`;
    const vr = await fetch(vidUrl, { signal: AbortSignal.timeout(5000) });
    if (!vr.ok) return [];
    const vd = (await vr.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: {
            maxres?: { url?: string };
            high?: { url?: string };
            medium?: { url?: string };
          };
        };
        statistics?: { viewCount?: string; likeCount?: string };
        contentDetails?: { duration?: string };
      }>;
    };

    const mapped: Track[] = (vd.items ?? []).map((item) => {
      const nd = normalizeReleaseDate(item.snippet?.publishedAt);
      const thumbs = item.snippet?.thumbnails;
      const cover = thumbs?.maxres?.url || thumbs?.high?.url || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
      return {
        id: item.id,
        yt: item.id,
        url: `https://www.youtube.com/watch?v=${item.id}`,
        title: cleanTrackTitle(item.snippet?.title || 'Unknown'),
        channel: cleanArtistName(item.snippet?.channelTitle || 'YouTube'),
        thumb: thumbs?.high?.url || thumbs?.medium?.url || cover,
        cover,
        duration: parseIsoDuration(item.contentDetails?.duration),
        viewCount: Number(item.statistics?.viewCount || 0) || undefined,
        likeCount: Number(item.statistics?.likeCount || 0) || undefined,
        releaseDate: nd.label || undefined,
        releaseTimestamp: nd.timestamp || undefined,
        source: 'youtube',
      };
    });

    setCache(cKey, mapped);
    return mapped;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Last.fm API (autocorrect, track.getSimilar 100, getTopTags, chart)
// ---------------------------------------------------------------------------
export async function fetchLastfmCorrection(
  artist: string,
  track: string,
  keys: RequestApiKeys
): Promise<{ artist?: string; track?: string; tags?: string[] } | null> {
  if (!keys.lastfmApiKey || !track) return null;
  const cKey = `lf_info::${artist.toLowerCase()}::${track.toLowerCase()}`;
  const cached = getCache<{ artist?: string; track?: string; tags?: string[] }>(cKey, 30 * 60_000);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams({
      method: 'track.getInfo',
      api_key: keys.lastfmApiKey,
      artist: artist || '',
      track,
      autocorrect: '1',
      format: 'json',
    });
    const r = await fetch(`https://ws.audioscrobbler.com/2.0/?${qs.toString()}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as {
      track?: {
        name?: string;
        artist?: { name?: string };
        toptags?: { tag?: Array<{ name?: string }> };
      };
    };
    const out = {
      artist: d.track?.artist?.name,
      track: d.track?.name,
      tags: (d.track?.toptags?.tag ?? []).map((t) => t.name || '').filter(Boolean).slice(0, 8),
    };
    setCache(cKey, out);
    return out;
  } catch {
    return null;
  }
}

export async function fetchLastfmSimilarTracks(
  artist: string,
  title: string,
  keys: RequestApiKeys,
  limit = 100
): Promise<Array<{ title: string; artist: string; match: number }>> {
  if (!keys.lastfmApiKey || !title) return [];
  const cKey = `lf_sim::${artist.toLowerCase()}::${title.toLowerCase()}::${limit}`;
  const cached = getCache<Array<{ title: string; artist: string; match: number }>>(cKey, 30 * 60_000);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams({
      method: 'track.getSimilar',
      api_key: keys.lastfmApiKey,
      artist: artist || '',
      track: title,
      autocorrect: '1',
      limit: String(Math.min(100, limit)),
      format: 'json',
    });
    const r = await fetch(`https://ws.audioscrobbler.com/2.0/?${qs.toString()}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok) return [];
    const d = (await r.json()) as {
      similartracks?: {
        track?: Array<{ name?: string; artist?: { name?: string }; match?: string | number }>;
      };
    };
    const list = (d.similartracks?.track ?? [])
      .filter((t) => t.name && t.artist?.name)
      .map((t) => ({
        title: String(t.name),
        artist: String(t.artist?.name),
        match: Number(t.match || 0.5),
      }));
    setCache(cKey, list);
    return list;
  } catch {
    return [];
  }
}

export async function fetchLastfmTopTags(artist: string, title: string, keys: RequestApiKeys): Promise<string[]> {
  if (!keys.lastfmApiKey || !title) return [];
  const cKey = `lf_tags::${artist.toLowerCase()}::${title.toLowerCase()}`;
  const cached = getCache<string[]>(cKey, 30 * 60_000);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams({
      method: 'track.getTopTags',
      api_key: keys.lastfmApiKey,
      artist,
      track: title,
      autocorrect: '1',
      format: 'json',
    });
    const r = await fetch(`https://ws.audioscrobbler.com/2.0/?${qs.toString()}`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!r.ok) return [];
    const d = (await r.json()) as { toptags?: { tag?: Array<{ name?: string }> } };
    const tags = (d.toptags?.tag ?? []).map((t) => String(t.name || '')).filter(Boolean).slice(0, 6);
    setCache(cKey, tags);
    return tags;
  } catch {
    return [];
  }
}

export async function fetchLastfmChartTracks(keys: RequestApiKeys, limit = 50): Promise<Array<{ title: string; artist: string }>> {
  if (!keys.lastfmApiKey) return [];
  const cKey = `lf_chart::${limit}`;
  const cached = getCache<Array<{ title: string; artist: string }>>(cKey, 30 * 60_000);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams({
      method: 'chart.getTopTracks',
      api_key: keys.lastfmApiKey,
      limit: String(limit),
      format: 'json',
    });
    const r = await fetch(`https://ws.audioscrobbler.com/2.0/?${qs.toString()}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return [];
    const d = (await r.json()) as { tracks?: { track?: Array<{ name?: string; artist?: { name?: string } }> } };
    const list = (d.tracks?.track ?? [])
      .filter((t) => t.name && t.artist?.name)
      .map((t) => ({ title: String(t.name), artist: String(t.artist?.name) }));
    setCache(cKey, list);
    return list;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// MusicBrainz API (No API key required; polite rate-limited User-Agent)
// ---------------------------------------------------------------------------
async function musicBrainzFetch<T>(url: string): Promise<T | null> {
  const cached = getCache<T>(`mb::${url}`, 60 * 60_000);
  if (cached) return cached;
  const now = Date.now();
  const wait = Math.max(0, 950 - (now - lastMbCallMs));
  if (wait > 0 && wait <= 1000) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastMbCallMs = Date.now();
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': MB_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok) return null;
    const data = (await r.json()) as T;
    setCache(`mb::${url}`, data);
    return data;
  } catch {
    return null;
  }
}

export async function searchMusicBrainzArtist(name: string): Promise<{ id: string; name: string } | null> {
  const d = await musicBrainzFetch<{ artists?: Array<{ id: string; name: string }> }>(
    `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(name)}&limit=1&fmt=json`
  );
  return d?.artists?.[0] ?? null;
}

export async function searchMusicBrainzRecordings(query: string): Promise<Array<{ title: string; artist: string; releaseDate?: string }>> {
  const d = await musicBrainzFetch<{
    recordings?: Array<{
      title?: string;
      'first-release-date'?: string;
      'artist-credit'?: Array<{ name?: string }>;
    }>;
  }>(`https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(query)}&limit=6&fmt=json`);
  return (d?.recordings ?? [])
    .filter((r) => r.title)
    .map((r) => ({
      title: String(r.title),
      artist: (r['artist-credit'] ?? []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown',
      releaseDate: r['first-release-date'],
    }));
}
