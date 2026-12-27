import type { Express, Request, Response } from 'express';
import { ClientType } from 'youtubei.js';
import {
  getInnertube,
  getScraperHealth,
  isValidYoutubeId,
  prefetchTrack,
  resolveActiveScraperUrl,
  setExternalScraperUrl,
  streamAudio,
} from './scraperEngine';
import {
  canonicalTrackKey,
  cleanArtistName,
  cleanTrackTitle,
  computeTasteMatch,
  interleaveQueue,
  isCompilationAlbum,
  isPhonkOrFunkNoise,
  normalizeReleaseDate,
  parseViewCountText,
  parseYoutubeInput,
  rankSearchResults,
  sortTracks,
  splitAndCleanYoutubeTitle,
  type LrclibCandidate,
} from '../src/utils/tasteEngine';
import {
  buildApiStatusReport,
  extractRequestApiKeys,
  fetchLastfmCorrection,
  fetchLastfmSimilarTracks,
  fetchLastfmTopTags,
  fetchSpotifyArtistDiscography,
  getSpotifyAccessToken,
  searchMusicBrainzRecordings,
  searchSpotifyTracks,
  searchYoutubeDataApi,
  type RequestApiKeys,
} from './multiApi';
import type { AlbumSummary, HomeShelf, SearchSortMode, TasteProfile, Track } from '../src/types/music';

const proxyCache = new Map<string, { ts: number; status: number; contentType: string; body: Buffer }>();
const PROXY_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PROXY_CACHE = 300;

const ALLOWED_PROXY_HOSTS = [
  'api.deezer.com',
  'ytimg.com',
  'theaudiodb.com',
  'audioscrobbler.com',
  'deezer.com',
  'dzcdn.net',
  'googleusercontent.com',
  'ggpht.com',
  'lrclib.net',
  'mzstatic.com',
  'itunes.apple.com',
  'spotifycdn.com',
  'scdn.co',
  'api.spotify.com',
  'musicbrainz.org',
  'ws.audioscrobbler.com',
];

const artworkCache = new Map<string, { thumb: string; cover: string; album?: string; aid?: number; ts: number }>();
const ARTWORK_TTL_MS = 24 * 3600 * 1000;
const recsCache = new Map<string, { ts: number; data: unknown }>();
const RECS_CACHE_TTL_MS = 5 * 60 * 1000;
const searchCache = new Map<string, { ts: number; data: Track[] }>();
const SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const relatedCache = new Map<string, { ts: number; data: Track[] }>();
const RELATED_CACHE_TTL_MS = 10 * 60 * 1000;

function isAllowedHost(hostname: string): boolean {
  return ALLOWED_PROXY_HOSTS.some((d) => hostname === d || hostname.endsWith('.' + d));
}

function cleanTitleForArtLookup(title: string): string {
  return (title || '')
    .replace(/\((?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|audio)\)/gi, '')
    .replace(/\[(?:official\s*(?:music\s*)?video|official\s*audio|lyrics|hd|4k)\]/gi, '')
    .replace(/\s+ft\.?\s+.*$/i, '')
    .replace(/\s+feat\.?\s+.*$/i, '')
    .trim();
}

interface SpotifyImageResponse {
  tracks?: {
    items?: Array<{
      album?: {
        images?: Array<{ url?: string }>;
      };
    }>;
  };
}

/**
 * Silent backend-only image lookup via Spotify Web API.
 * Strictly extracts track.album.images[0].url and images[1].url — no branding, links, or external URLs.
 */
async function fetchSpotifyAlbumImage(
  cleanTitle: string,
  cleanArt: string,
  keys?: RequestApiKeys
): Promise<{ cover: string; thumb: string } | null> {
  try {
    const effectiveKeys = keys ?? extractRequestApiKeys();
    const token = await getSpotifyAccessToken(effectiveKeys);
    if (!token) return null;
    const spQuery =
      cleanArt && cleanArt.toLowerCase() !== 'youtube'
        ? `track:${cleanTitle} artist:${cleanArt}`
        : cleanTitle;
    const sp = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(spQuery)}&type=track&limit=1`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(2200),
      }
    );
    if (!sp.ok) return null;
    const json = (await sp.json()) as SpotifyImageResponse;
    const images = json?.tracks?.items?.[0]?.album?.images ?? [];
    const cover = images[0]?.url || '';
    const thumb = images[1]?.url || cover;
    return cover ? { cover, thumb } : null;
  } catch {
    return null;
  }
}

async function resolveOfficialArtwork(
  title: string,
  artist: string,
  keys?: RequestApiKeys
): Promise<{ thumb: string; cover: string; album?: string; aid?: number } | null> {
  const split = splitAndCleanYoutubeTitle(title, artist);
  const cleanTitle = cleanTitleForArtLookup(split.title);
  const cleanArt = cleanArtistName(split.artist).split(',')[0].trim();
  if (!cleanTitle) return null;

  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArt.toLowerCase()}`;
  const cached = artworkCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ARTWORK_TTL_MS) {
    return cached.thumb ? cached : null;
  }

  const query =
    cleanArt && cleanArt.toLowerCase() !== 'youtube'
      ? `${cleanTitle} ${cleanArt}`.trim()
      : cleanTitle;

  // 0. Silent Spotify Web API backend image provider (if credentials configured via .env or request header)
  const spImg = await fetchSpotifyAlbumImage(cleanTitle, cleanArt, keys);
  if (spImg?.cover) {
    const entry = {
      thumb: spImg.thumb,
      cover: spImg.cover,
      ts: Date.now(),
    };
    artworkCache.set(cacheKey, entry);
    return entry;
  }

  // 1. Strict Deezer studio catalog cover (limit=10, strongly penalizes compilations like "Summer R&B" / "Hits 2026")
  try {
    const dz = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&order=RANKING&limit=10`,
      { signal: AbortSignal.timeout(2200) }
    );
    if (dz.ok) {
      const json = (await dz.json()) as {
        data?: Array<{
          title?: string;
          rank?: number;
          artist?: { id?: number; name?: string };
          album?: { title?: string; cover_medium?: string; cover_big?: string; cover_xl?: string };
        }>;
      };
      const candidates = json?.data ?? [];
      const tLow = cleanTitle.toLowerCase();
      const aLow = cleanArt.toLowerCase();
      let best: { item: (typeof candidates)[number]; score: number } | null = null;
      for (const item of candidates) {
        const cover = item?.album?.cover_xl || item?.album?.cover_big || item?.album?.cover_medium || '';
        if (!cover) continue;
        const ct = cleanTitleForArtLookup(item.title || '').toLowerCase();
        const ca = cleanArtistName(item.artist?.name || '').toLowerCase();
        const alb = item.album?.title || '';
        const artistMatches =
          !aLow ||
          aLow === 'youtube' ||
          ca === aLow ||
          ca.includes(aLow) ||
          aLow.includes(ca);
        if (!artistMatches) continue;
        let score = 0;
        if (ct === tLow) score += 45;
        else if (ct.startsWith(tLow) || tLow.startsWith(ct)) score += 26;
        if (aLow && ca === aLow) score += 40;
        else if (aLow) score += 22;
        if (isCompilationAlbum(alb)) score -= 55;
        if (/\b(cover|tribute|karaoke|instrumental|piano|originally performed)\b/i.test(`${item.title || ''} ${alb}`)) {
          score -= 40;
        }
        score += Math.min(20, Math.log10(Math.max(10, item.rank || 10)) * 3.2);
        if (!best || score > best.score) best = { item, score };
      }
      if (best && best.score >= 35) {
        const picked = best.item;
        const cover = picked.album?.cover_xl || picked.album?.cover_big || picked.album?.cover_medium || '';
        const thumb = picked.album?.cover_xl || picked.album?.cover_big || picked.album?.cover_medium || cover;
        const entry = {
          thumb,
          cover,
          album: picked.album?.title || '',
          aid: picked.artist?.id,
          ts: Date.now(),
        };
        artworkCache.set(cacheKey, entry);
        return entry;
      }
    }
  } catch {
    // try iTunes fallback
  }

  // 2. iTunes official square album/single art (1000x1000), rejecting compilation/tribute/karaoke art and wrong artists
  try {
    const it = await fetch(
      `https://itunes.apple.com/search?media=music&entity=song&limit=8&term=${encodeURIComponent(query)}`,
      { signal: AbortSignal.timeout(2200) }
    );
    if (it.ok) {
      const json = (await it.json()) as {
        results?: Array<{
          trackName?: string;
          artistName?: string;
          artworkUrl100?: string;
          collectionName?: string;
        }>;
      };
      const tLow = cleanTitle.toLowerCase();
      const aLow = cleanArt.toLowerCase();
      let bestIt: { art100: string; col: string; score: number } | null = null;
      for (const r of json?.results ?? []) {
        if (!r.artworkUrl100) continue;
        const ct = cleanTitleForArtLookup(r.trackName || '').toLowerCase();
        const ca = cleanArtistName(r.artistName || '').toLowerCase();
        const col = r.collectionName || '';
        const artistMatches =
          !aLow ||
          aLow === 'youtube' ||
          ca === aLow ||
          ca.includes(aLow) ||
          aLow.includes(ca);
        if (!artistMatches) continue;
        let score = 0;
        if (ct === tLow) score += 45;
        else if (ct.includes(tLow)) score += 20;
        if (aLow && ca === aLow) score += 40;
        else if (aLow) score += 20;
        if (isCompilationAlbum(col)) score -= 50;
        if (/\b(cover|tribute|karaoke|instrumental)\b/i.test(`${r.trackName || ''} ${col}`)) score -= 40;
        if (!bestIt || score > bestIt.score) bestIt = { art100: r.artworkUrl100, col, score };
      }
      if (bestIt && bestIt.score >= 35) {
        const cover = bestIt.art100.replace(/100x100bb\.(jpg|png)/i, '1000x1000bb.$1');
        const thumb = bestIt.art100.replace(/100x100bb\.(jpg|png)/i, '1000x1000bb.$1');
        const entry = {
          thumb,
          cover,
          album: bestIt.col,
          ts: Date.now(),
        };
        artworkCache.set(cacheKey, entry);
        return entry;
      }
    }
  } catch {
    // leave YouTube thumbnail intact
  }

  artworkCache.set(cacheKey, { thumb: '', cover: '', ts: Date.now() });
  return null;
}

async function enrichTracksArtwork(tracks: Track[], maxEnrich = 14, keys?: RequestApiKeys): Promise<Track[]> {
  if (!tracks.length) return tracks;
  const spotifyActive = Boolean(
    (keys?.spotifyClientId || process.env.SPOTIFY_CLIENT_ID) &&
      (keys?.spotifyClientSecret || process.env.SPOTIFY_CLIENT_SECRET)
  );
  const targets = tracks
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) =>
      spotifyActive
        ? !t.cover || !/(scdn\.co|spotifycdn\.com)/.test(t.cover)
        : !t.cover || /ytimg\.com/.test(t.cover) || isCompilationAlbum(t.album)
    )
    .slice(0, maxEnrich);

  if (!targets.length) return tracks;
  const out = tracks.map((t) => ({ ...t }));
  await Promise.allSettled(
    targets.map(async ({ t, idx }) => {
      const art = await resolveOfficialArtwork(t.title, t.channel, keys);
      if (art?.cover) {
        out[idx].cover = art.cover;
        out[idx].thumb = art.thumb || art.cover;
        if (art.album && (!out[idx].album || isCompilationAlbum(out[idx].album))) {
          out[idx].album = art.album;
        }
        if (!out[idx].aid && art.aid) out[idx].aid = art.aid;
      }
    })
  );
  return out;
}

interface RawYtNode {
  video_id?: string;
  id?: string;
  content_id?: string;
  thumbnails?: Array<{ url?: string; width?: number }>;
  thumbnail?: { contents?: Array<{ url?: string; width?: number }> } | Array<{ url?: string; width?: number }>;
  artists?: Array<{ name?: string; channel_id?: string }>;
  flex_columns?: Array<{ title?: { text?: string } }>;
  author?: { name?: string; id?: string } | string;
  title?: { text?: string; toString?: () => string } | string;
  album?: { name?: string; id?: string };
  duration?: { seconds?: number };
  view_count?: { text?: string; toString?: () => string } | string | number;
  short_view_count?: { text?: string; toString?: () => string } | string | number;
  views?: { text?: string; toString?: () => string } | string | number;
  published?: { text?: string } | string;
}

function mapYoutubeNode(raw: unknown): Track | null {
  const x = raw as RawYtNode;
  if (!x) return null;
  const id = x.video_id ?? x.id ?? x.content_id ?? '';
  if (!isValidYoutubeId(id)) return null;

  const rawPics = Array.isArray(x.thumbnails)
    ? x.thumbnails
    : Array.isArray(x.thumbnail)
      ? x.thumbnail
      : x.thumbnail?.contents ?? [];

  const sortedPics = [...rawPics].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const bestUrl = sortedPics[0]?.url;
  const cover =
    bestUrl?.replace(/=w\d+-h\d+/, '=w1000-h1000') ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  const thumb =
    bestUrl?.replace(/=w\d+-h\d+/, '=w600-h600') ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  const flexArtist = x.flex_columns?.[1]?.title?.text?.split('•')?.[0]?.trim();
  const rawAuthor =
    x.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
    (typeof x.author === 'string' ? x.author : x.author?.name) ||
    flexArtist ||
    'YouTube';

  const rawTitle =
    typeof x.title === 'string'
      ? x.title
      : x.title?.text ?? x.title?.toString?.() ?? 'Unknown Title';

  // Split "Artist - Title" / "Title - Artist" cleanly and strip duplicate artist prefixes
  const parsed = splitAndCleanYoutubeTitle(rawTitle, rawAuthor);

  const rawViews =
    typeof x.view_count === 'object' ? x.view_count?.text ?? x.view_count?.toString?.() : x.view_count;
  const rawShortViews =
    typeof x.short_view_count === 'object'
      ? x.short_view_count?.text ?? x.short_view_count?.toString?.()
      : x.short_view_count;
  const rawAltViews =
    typeof x.views === 'object' ? x.views?.text ?? x.views?.toString?.() : x.views;
  const viewCount =
    parseViewCountText(rawViews) ??
    parseViewCountText(rawShortViews) ??
    parseViewCountText(rawAltViews);

  return {
    id,
    yt: id,
    url: `https://www.youtube.com/watch?v=${id}`,
    title: parsed.title,
    channel: parsed.artist,
    album: x.album?.name ?? '',
    duration: x.duration?.seconds ?? 0,
    thumb,
    cover,
    viewCount,
    source: 'youtube',
  };
}

function uniqueTracks(list: Array<Track | null>): Track[] {
  const map = new Map<string, Track>();
  for (const item of list) {
    if (item && !map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return [...map.values()];
}

async function resolveExactYoutubeVideo(vid: string): Promise<Track | null> {
  if (!isValidYoutubeId(vid)) return null;

  // 1. Ask connected Python scraper first
  const activeScraper = await resolveActiveScraperUrl();
  if (activeScraper) {
    try {
      const r = await fetch(`${activeScraper}/info/${vid}`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const tr = (await r.json()) as Track;
        if (tr?.id) return tr;
      }
    } catch {
      // fall through
    }
  }

  // 2. Ask Innertube WEB metadata
  try {
    const yt = await getInnertube(ClientType.WEB);
    const info = await yt.getBasicInfo(vid);
    const title = info.basic_info?.title || '';
    const author = info.basic_info?.author || 'YouTube';
    const duration = info.basic_info?.duration || 0;
    if (title) {
      return {
        id: vid,
        yt: vid,
        url: `https://www.youtube.com/watch?v=${vid}`,
        title,
        channel: cleanArtistName(author),
        album: '',
        duration,
        thumb: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
        cover: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        source: 'youtube',
      };
    }
  } catch {
    // fall through to oEmbed
  }

  // 3. Official YouTube oEmbed fallback (works even from datacenter IPs!)
  try {
    const oembed = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${vid}`)}&format=json`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (oembed.ok) {
      const d = (await oembed.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
      return {
        id: vid,
        yt: vid,
        url: `https://www.youtube.com/watch?v=${vid}`,
        title: d.title || `YouTube Video (${vid})`,
        channel: cleanArtistName(d.author_name || 'YouTube'),
        album: '',
        duration: 0,
        thumb: d.thumbnail_url || `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
        cover: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        source: 'youtube',
      };
    }
  } catch {
    // fall through
  }

  return {
    id: vid,
    yt: vid,
    url: `https://www.youtube.com/watch?v=${vid}`,
    title: `YouTube Track (${vid})`,
    channel: 'YouTube',
    album: '',
    duration: 0,
    thumb: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
    cover: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    source: 'youtube',
  };
}

async function searchYoutubeAndMusic(
  query: string,
  mode: 'all' | 'yt' | 'podcast' | 'most-viewed' = 'all',
  keys?: RequestApiKeys,
  sortMode: SearchSortMode = 'accuracy'
): Promise<Track[]> {
  const directVid = parseYoutubeInput(query);
  if (directVid) {
    const exact = await resolveExactYoutubeVideo(directVid);
    return exact ? [{ ...exact, accuracyScore: 100 }] : [];
  }

  const effectiveKeys = keys ?? extractRequestApiKeys();
  const includePodcast = mode === 'podcast';
  const rawVideoMode = mode === 'yt' || includePodcast;
  const yt = await getInnertube(ClientType.WEB);
  let q = includePodcast ? `${query} podcast` : query;

  // Optional Last.fm autocorrect for misspelled / partial music queries
  if (mode === 'all' && effectiveKeys.lastfmApiKey && q.split(/\s+/).length >= 2) {
    const corrected = await fetchLastfmCorrection('', q, effectiveKeys).catch(() => null);
    if (corrected?.track && corrected.artist) {
      const normalized = `${corrected.artist} ${corrected.track}`.trim();
      if (normalized && normalized.toLowerCase() !== q.toLowerCase()) {
        q = normalized;
      }
    }
  }

  const isNonMusicNoise = (t: Track): boolean => {
    const text = `${t.title || ''} ${t.channel || ''}`;
    if (/\b(karaoke|sing king|mmsub|reaction|reacts|review|interview|podcast|unboxing|gameplay|walkthrough|tutorial|how to|explained|documentary|trailer|teaser|full episode|top\s*10|top\s*20|ranking|tier list|news|press conference|q&a|vlog|compilation\s*fails?|funny moments)\b/i.test(text)) {
      return true;
    }
    return false;
  };

  if (mode === 'most-viewed') {
    const [ytv3, ytWeb, ytmSongs, dzRank] = await Promise.allSettled([
      searchYoutubeDataApi(q, effectiveKeys, { order: 'viewCount', maxResults: 25 }),
      yt.search(q, { type: 'video' }),
      yt.music.search(q, { type: 'song' }),
      cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&order=RANKING&limit=15`),
    ]);
    const pool: Track[] = [];
    if (ytv3.status === 'fulfilled' && ytv3.value.length) pool.push(...ytv3.value);
    if (ytWeb.status === 'fulfilled') {
      const mapped = (ytWeb.value?.videos ?? [])
        .map(mapYoutubeNode)
        .filter((t): t is Track => Boolean(t && t.duration > 0 && t.duration <= 900));
      pool.push(...mapped);
    }
    if (ytmSongs.status === 'fulfilled') {
      const mapped = (ytmSongs.value?.songs?.contents ?? [])
        .map(mapYoutubeNode)
        .filter((t): t is Track => Boolean(t));
      pool.push(...mapped);
    }
    if (dzRank.status === 'fulfilled' && dzRank.value?.data) {
      pool.push(...dzRank.value.data.map(mapDzTrack));
    }
    const wantsKaraoke = /\b(karaoke|instrumental|mmsub|interview|reaction|podcast)\b/i.test(q);
    const ranked = rankSearchResults(
      q,
      uniqueTracks(pool).filter((t) => (wantsKaraoke ? true : !isNonMusicNoise(t)))
    );
    return sortTracks(ranked, 'views');
  }

  if (rawVideoMode) {
    const [ytv3, videoRes] = await Promise.allSettled([
      searchYoutubeDataApi(q, effectiveKeys, {
        order: sortMode === 'views' ? 'viewCount' : sortMode === 'newest' ? 'date' : 'relevance',
        maxResults: 25,
      }),
      yt.search(q, { type: 'video' }).catch(() => null),
    ]);
    const out: Track[] = [];
    if (ytv3.status === 'fulfilled') out.push(...ytv3.value);
    if (videoRes.status === 'fulfilled') {
      out.push(
        ...(videoRes.value?.videos ?? [])
          .map(mapYoutubeNode)
          .filter(
            (t): t is Track =>
              Boolean(
                t &&
                  t.duration > 0 &&
                  t.duration <= (includePodcast ? 10800 : 1200) &&
                  !/\b(10 hours?|2 hours?|1 hour|3 hours?)\b/i.test(t.title)
              )
          )
      );
    }
    return sortTracks(uniqueTracks(out), sortMode);
  }

  // Multi-source music fusion: Spotify + Deezer RANKING + YTM songs + YouTube Video views + YouTube Data v3 + Scraper
  const [spRes, dzRankRes, dzDefRes, musicRes, ytVidRes, ytv3Res, scraperRes] = await Promise.allSettled([
    searchSpotifyTracks(q, effectiveKeys, 20),
    cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&order=RANKING&limit=25`),
    cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=20`),
    yt.music.search(q, { type: 'song' }),
    yt.search(q, { type: 'video' }),
    searchYoutubeDataApi(q, effectiveKeys, {
      order: sortMode === 'views' ? 'viewCount' : sortMode === 'newest' ? 'date' : 'relevance',
      maxResults: 15,
    }),
    resolveActiveScraperUrl().then(async (activeScraper) => {
      if (!activeScraper) return [] as Track[];
      const r = await fetch(
        `${activeScraper}/search?q=${encodeURIComponent(q)}&limit=12&type=all`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (!r.ok) return [] as Track[];
      const d = (await r.json()) as { results?: Track[] };
      return Array.isArray(d.results) ? d.results : [];
    }),
  ]);

  const spTracks = spRes.status === 'fulfilled' ? spRes.value : [];
  const dzRankTracks = dzRankRes.status === 'fulfilled' && dzRankRes.value?.data ? dzRankRes.value.data.map(mapDzTrack) : [];
  const dzDefTracks = dzDefRes.status === 'fulfilled' && dzDefRes.value?.data ? dzDefRes.value.data.map(mapDzTrack) : [];
  const dzTracks = uniqueTracks([...dzRankTracks, ...dzDefTracks]);
  const ytmTracks =
    musicRes.status === 'fulfilled'
      ? (musicRes.value.songs?.contents ?? []).map(mapYoutubeNode).filter((t): t is Track => Boolean(t))
      : [];
  const ytVidTracks =
    ytVidRes.status === 'fulfilled'
      ? (ytVidRes.value.videos ?? [])
          .map(mapYoutubeNode)
          .filter((t): t is Track => Boolean(t && t.duration > 0 && t.duration <= 660))
      : [];
  const ytv3Tracks = ytv3Res.status === 'fulfilled' ? ytv3Res.value : [];
  const scraperTracks = scraperRes.status === 'fulfilled' ? scraperRes.value : [];

  // Fallback to MusicBrainz canonical recordings only if primary sources returned empty
  let mbFallback: Track[] = [];
  if (!spTracks.length && !dzTracks.length && !ytmTracks.length && !ytVidTracks.length) {
    const mbRecs = await searchMusicBrainzRecordings(q).catch(() => []);
    mbFallback = mbRecs.map((rec, i) => {
      const nd = normalizeReleaseDate(rec.releaseDate);
      return {
        id: `mb_${i}_${rec.title.slice(0, 8)}`,
        title: cleanTrackTitle(rec.title),
        channel: rec.artist,
        thumb: '',
        cover: '',
        duration: 0,
        releaseDate: nd.label || undefined,
        releaseTimestamp: nd.timestamp || undefined,
        source: 'musicbrainz',
      };
    });
  }

  // Cross-link playable YouTube IDs & exact viewCounts onto matching Spotify/Deezer/YTM tracks
  const ytLookup = new Map<string, Track>();
  const allYtSources = [...ytv3Tracks, ...ytVidTracks, ...ytmTracks, ...scraperTracks];
  allYtSources.forEach((ytTr) => {
    const tKey = cleanTrackTitle(ytTr.title).toLowerCase();
    const fullA = cleanArtistName(ytTr.channel).toLowerCase();
    const firstA = fullA.split(',')[0].trim();
    const keyFull = `${tKey}::${fullA}`;
    const keyFirst = `${tKey}::${firstA}`;
    const prevFull = ytLookup.get(keyFull);
    if (!prevFull || (ytTr.viewCount || 0) > (prevFull.viewCount || 0)) {
      ytLookup.set(keyFull, ytTr);
    }
    if (firstA) {
      const prevFirst = ytLookup.get(keyFirst);
      if (!prevFirst || (ytTr.viewCount || 0) > (prevFirst.viewCount || 0)) {
        ytLookup.set(keyFirst, ytTr);
      }
    }
  });

  const enrichCatalog = (list: Track[]) =>
    list.map((item) => {
      const itemTitle = cleanTrackTitle(item.title).toLowerCase();
      const fullArtist = cleanArtistName(item.channel).toLowerCase();
      const firstArtist = fullArtist.split(',')[0].trim();
      let exactMatch =
        ytLookup.get(`${itemTitle}::${fullArtist}`) ||
        ytLookup.get(`${itemTitle}::${firstArtist}`);
      if (!exactMatch && firstArtist && itemTitle.length >= 3) {
        // Fuzzy fallback for "(Official Music Video)" or minor punctuation differences
        for (const ytTr of allYtSources) {
          const ytArtist = cleanArtistName(ytTr.channel).toLowerCase();
          const ytTitle = cleanTrackTitle(ytTr.title).toLowerCase();
          if (ytArtist.includes(firstArtist) && (ytTitle === itemTitle || ytTitle.startsWith(itemTitle))) {
            if (!exactMatch || (ytTr.viewCount || 0) > (exactMatch.viewCount || 0)) {
              exactMatch = ytTr;
            }
          }
        }
      }
      if (exactMatch?.yt) {
        return {
          ...item,
          title: cleanTrackTitle(item.title),
          yt: exactMatch.yt,
          url: exactMatch.url,
          viewCount: Math.max(item.viewCount || 0, exactMatch.viewCount || 0) || undefined,
          releaseDate: item.releaseDate || exactMatch.releaseDate,
          releaseTimestamp: item.releaseTimestamp || exactMatch.releaseTimestamp,
        };
      }
      return { ...item, title: cleanTrackTitle(item.title) };
    });

  const mergedPool = [
    ...enrichCatalog(spTracks),
    ...enrichCatalog(dzTracks),
    ...enrichCatalog(ytmTracks),
    ...ytVidTracks,
    ...ytv3Tracks,
    ...scraperTracks,
    ...mbFallback,
  ];

  const wantsNonMusic = /\b(karaoke|instrumental|mmsub|interview|reaction|podcast|tutorial|review)\b/i.test(q);
  const filteredPool = wantsNonMusic
    ? mergedPool
    : mergedPool.filter((t) => !isNonMusicNoise(t));

  const ranked = rankSearchResults(q, filteredPool);
  return sortTracks(ranked, sortMode);
}

async function fetchRelatedTracks(
  vid: string,
  title = '',
  artist = '',
  limit = 55,
  keys?: RequestApiKeys
): Promise<Track[]> {
  const effectiveKeys = keys ?? extractRequestApiKeys();
  const targetLimit = Math.max(20, Math.min(110, limit));
  const cacheKey = `${vid}::${artist.toLowerCase()}::${title.toLowerCase()}::${targetLimit}`;
  const hit = relatedCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < RELATED_CACHE_TTL_MS) {
    return hit.data;
  }

  const primaryArtist = cleanArtistName(artist).split(',')[0].trim();
  const collected: Track[] = [];
  const tasks: Array<Promise<Track[]>> = [];

  if (isValidYoutubeId(vid)) {
    tasks.push(
      resolveActiveScraperUrl().then(async (activeScraper) => {
        if (!activeScraper) return [];
        try {
          const r = await fetch(`${activeScraper}/related/${vid}`, { signal: AbortSignal.timeout(5000) });
          if (r.ok) {
            const d = (await r.json()) as { results?: Track[] };
            return (Array.isArray(d.results) ? d.results : []).map((t) => ({ ...t, reason: 'Similar vibe' }));
          }
        } catch {
          // ignore
        }
        return [];
      })
    );

    tasks.push(
      getInnertube(ClientType.WEB)
        .then(async (yt) => {
          const panel = await yt.music.getUpNext(vid, true);
          return uniqueTracks(
            (panel?.contents ?? []).map((x: unknown) => {
              const item = x as { primary?: unknown };
              return mapYoutubeNode(item.primary ?? item);
            })
          )
            .filter((s) => s.id !== vid)
            .map((t) => ({ ...t, reason: 'Up next match' }));
        })
        .catch(() => [])
    );
  }

  // Last.fm track.getSimilar (up to 100 tracks!)
  if (effectiveKeys.lastfmApiKey && title) {
    tasks.push(
      (async () => {
        const sims = await fetchLastfmSimilarTracks(primaryArtist, title, effectiveKeys, 100);
        if (!sims.length) return [];
        // Hydrate top 20 with Deezer covers/IDs in parallel batches
        const hydrated: Track[] = [];
        await Promise.allSettled(
          sims.slice(0, 20).map(async (s) => {
            const dz = await cachedJsonFetch<{ data?: DzTrack[] }>(
              `https://api.deezer.com/search?q=${encodeURIComponent(`${s.artist} ${s.title}`)}&limit=1`
            );
            const first = dz?.data?.[0];
            if (first) {
              hydrated.push({
                ...mapDzTrack(first),
                reason: `Similar · ${Math.round(s.match * 100)}%`,
              });
            }
          })
        );
        return hydrated;
      })()
    );
  }

  // Deezer artist radio + top + related artists' top tracks for guaranteed 50-100+ rich pool
  if (primaryArtist || title) {
    tasks.push(
      (async () => {
        try {
          const pool: Track[] = [];
          if (primaryArtist) {
            const artSearch = await cachedJsonFetch<{ data?: Array<{ id: number; name: string }> }>(
              `https://api.deezer.com/search/artist?q=${encodeURIComponent(primaryArtist)}&limit=2`
            );
            const matched =
              artSearch?.data?.find((a) => a.name.toLowerCase() === primaryArtist.toLowerCase()) ??
              artSearch?.data?.[0];
            if (matched?.id) {
              const [radio, top, relatedArts] = await Promise.allSettled([
                cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/artist/${matched.id}/radio?limit=40`),
                cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/artist/${matched.id}/top?limit=25`),
                cachedJsonFetch<{ data?: Array<{ id: number; name: string }> }>(
                  `https://api.deezer.com/artist/${matched.id}/related?limit=6`
                ),
              ]);
              if (radio.status === 'fulfilled' && radio.value?.data) {
                pool.push(...radio.value.data.map((t) => ({ ...mapDzTrack(t), reason: `Radio · ${matched.name}` })));
              }
              if (top.status === 'fulfilled' && top.value?.data) {
                pool.push(...top.value.data.map((t) => ({ ...mapDzTrack(t), reason: `Same artist` })));
              }
              // Pull top tracks from related artists so we easily hit 70-100+ unique tracks
              if (relatedArts.status === 'fulfilled' && relatedArts.value?.data?.length) {
                const relJobs = await Promise.allSettled(
                  relatedArts.value.data.slice(0, 5).map((ra) =>
                    cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/artist/${ra.id}/top?limit=10`).then(
                      (r) => (r?.data ?? []).map((t) => ({ ...mapDzTrack(t), reason: `Fans also play` }))
                    )
                  )
                );
                for (const rj of relJobs) {
                  if (rj.status === 'fulfilled') pool.push(...rj.value);
                }
              }
              return pool;
            }
          }
          const dz = await cachedJsonFetch<{ data?: DzTrack[] }>(
            `https://api.deezer.com/search?q=${encodeURIComponent(`${primaryArtist} ${title}`.trim())}&order=RANKING&limit=35`
          );
          return (dz?.data ?? []).map((t) => ({ ...mapDzTrack(t), reason: 'Similar vibe' }));
        } catch {
          return [];
        }
      })()
    );
  }

  // Last.fm top tags signal search fallback (expands pool to 100+)
  if (effectiveKeys.lastfmApiKey && primaryArtist && title) {
    tasks.push(
      fetchLastfmTopTags(primaryArtist, title, effectiveKeys).then(async (tags) => {
        if (!tags.length) return [];
        const dz = await cachedJsonFetch<{ data?: DzTrack[] }>(
          `https://api.deezer.com/search?q=${encodeURIComponent(tags[0])}&order=RANKING&limit=20`
        );
        return (dz?.data ?? []).map((t) => ({ ...mapDzTrack(t), reason: `Tag · ${tags[0]}` }));
      })
    );
  }

  const settled = await Promise.allSettled(tasks);
  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value.length) {
      collected.push(...res.value);
    }
  }

  const titleLow = cleanTrackTitle(title).toLowerCase();
  const dedupedByKey = new Map<string, Track>();
  for (const tr of collected) {
    if (tr.id === vid) continue;
    const tNorm = cleanTrackTitle(tr.title).toLowerCase();
    const aNorm = cleanArtistName(tr.channel).split(',')[0].trim().toLowerCase();
    if (titleLow && tNorm === titleLow && primaryArtist && aNorm === primaryArtist.toLowerCase()) continue;
    const k = `${tNorm}::${aNorm}`;
    if (!dedupedByKey.has(k)) {
      dedupedByKey.set(k, { ...tr, title: cleanTrackTitle(tr.title) });
    }
  }

  const finalList = interleaveQueue([...dedupedByKey.values()], targetLimit);
  if (finalList.length > 0) {
    relatedCache.set(cacheKey, { ts: Date.now(), data: finalList });
  }
  return finalList;
}

async function cachedJsonFetch<T>(url: string): Promise<T | null> {
  const hit = proxyCache.get(url);
  if (hit && Date.now() - hit.ts < PROXY_CACHE_TTL_MS) {
    return JSON.parse(hit.body.toString('utf8')) as T;
  }
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    proxyCache.set(url, {
      ts: Date.now(),
      status: r.status,
      contentType: r.headers.get('content-type') || 'application/json',
      body: buf,
    });
    if (proxyCache.size > MAX_PROXY_CACHE) {
      const oldest = proxyCache.keys().next().value;
      if (oldest) proxyCache.delete(oldest);
    }
    return JSON.parse(buf.toString('utf8')) as T;
  } catch {
    return null;
  }
}

interface DzTrack {
  id: number;
  title?: string;
  title_short?: string;
  duration?: number;
  rank?: number;
  artist?: { id?: number; name?: string; picture_medium?: string; picture_big?: string };
  album?: { id?: number; title?: string; cover_medium?: string; cover_big?: string; cover_xl?: string };
}

function mapDzTrack(t: DzTrack): Track {
  const alb = t.album ?? {};
  return {
    id: `d${t.id}`,
    title: cleanTrackTitle(t.title || t.title_short || 'Unknown'),
    channel: t.artist?.name || 'Unknown',
    aid: t.artist?.id,
    album: alb.title || '',
    alid: alb.id,
    thumb: alb.cover_big || alb.cover_xl || alb.cover_medium || '',
    cover: alb.cover_xl || alb.cover_big || alb.cover_medium || '',
    duration: t.duration || 0,
    popularity: typeof t.rank === 'number' ? t.rank : undefined,
    source: 'deezer',
  };
}

const ALT_VERSION = /\b(karaoke|slowed|reverb|sped ?up|nightcore|8d|cover|instrumental|reaction|tutorial|1 ?hour|loop|bass boosted)\b/i;

/** Best text match first; remixed or altered copies sink unless the search asks for them. */
function rankForQuery(tracks: Track[], query: string): Track[] {
  const norm = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const q = norm(query);
  const words = q.split(' ').filter(Boolean);
  const wantsAlt = ALT_VERSION.test(query);
  const score = (t: Track, i: number) => {
    const title = norm(t.title.replace(/[([].*?[)\]]/g, ''));
    const all = `${norm(t.title)} ${norm(t.channel)}`;
    let n = words.length ? (words.filter((w) => all.includes(w)).length / words.length) * 50 : 0;
    if (title === q) n += 40;
    else if (title && (q.includes(title) || title.startsWith(q))) n += 20;
    if (!wantsAlt && ALT_VERSION.test(t.title)) n -= 45;
    return n - i * 0.5; // keeps the source's own order between close matches
  };
  return tracks
    .map((t, i) => ({ t, n: score(t, i) }))
    .sort((a, b) => b.n - a.n)
    .map((x) => x.t);
}

export function registerCatalogRoutes(app: Express) {
  // Multi-API Keys Status & Validation (never echoes secrets!)
  app.get('/api/keys/status', (req: Request, res: Response) => {
    const keys = extractRequestApiKeys(req);
    res.json(buildApiStatusReport(keys));
  });

  app.post('/api/keys/validate', async (req: Request, res: Response) => {
    const keys = extractRequestApiKeys(req);
    const [spToken, ytOk, lfOk] = await Promise.all([
      keys.spotifyClientId && keys.spotifyClientSecret ? getSpotifyAccessToken(keys) : Promise.resolve(null),
      keys.youtubeApiKey
        ? fetch(
            `https://www.googleapis.com/youtube/v3/search?part=id&type=video&q=music&maxResults=1&key=${encodeURIComponent(
              keys.youtubeApiKey
            )}`,
            { signal: AbortSignal.timeout(4000) }
          )
            .then((r) => r.ok)
            .catch(() => false)
        : Promise.resolve(false),
      keys.lastfmApiKey
        ? fetch(
            `https://ws.audioscrobbler.com/2.0/?method=chart.getTopTracks&limit=1&format=json&api_key=${encodeURIComponent(
              keys.lastfmApiKey
            )}`,
            { signal: AbortSignal.timeout(4000) }
          )
            .then((r) => r.ok)
            .catch(() => false)
        : Promise.resolve(false),
    ]);
    res.json({
      spotify: { active: Boolean(spToken), source: keys.spotifySource },
      youtube: { active: Boolean(ytOk), source: keys.youtubeSource },
      lastfm: { active: Boolean(lfOk), source: keys.lastfmSource },
      musicbrainz: { active: true, source: 'builtin' },
    });
  });

  // One-click YouTube viewCount match lookup (used in Artist Master Tracks table)
  app.get('/api/youtube/match', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ results: [] });
      return;
    }
    const keys = extractRequestApiKeys(req);
    const results = await searchYoutubeAndMusic(q, 'most-viewed', keys, 'views');
    res.json({ results: results.slice(0, 6) });
  });

  // Categorized Artist Discography Explorer (Albums, Singles & EPs, Compilations, Appears On, All Tracks)
  app.get('/api/artist/discography', async (req: Request, res: Response) => {
    const name = String(req.query.name ?? '').trim();
    const dzId = String(req.query.id ?? '').trim();
    if (!name && !dzId) {
      res.status(400).json({ detail: 'Missing artist name or id' });
      return;
    }
    const keys = extractRequestApiKeys(req);

    try {
      const spDisco =
        keys.spotifyClientId && keys.spotifyClientSecret && name
          ? await fetchSpotifyArtistDiscography(name, keys)
          : { albums: [] as AlbumSummary[], topTracks: [] as Track[] };

      let resolvedDzId = /^\d+$/.test(dzId) ? dzId : '';
      if (!resolvedDzId && name) {
        const sr = await cachedJsonFetch<{ data?: Array<{ id: number; name: string }> }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=1`
        );
        if (sr?.data?.[0]?.id) resolvedDzId = String(sr.data[0].id);
      }

      const [dzAlbumsRes, dzTopRes] = resolvedDzId
        ? await Promise.allSettled([
            cachedJsonFetch<{
              data?: Array<{
                id: number;
                title: string;
                cover_xl?: string;
                cover_big?: string;
                cover_medium?: string;
                release_date?: string;
                record_type?: string;
              }>;
            }>(`https://api.deezer.com/artist/${resolvedDzId}/albums?limit=100`),
            cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/artist/${resolvedDzId}/top?limit=50`),
          ])
        : [null, null];

      const dzAlbums: AlbumSummary[] =
        dzAlbumsRes && dzAlbumsRes.status === 'fulfilled' && dzAlbumsRes.value?.data
          ? dzAlbumsRes.value.data.map((a) => {
              const nd = normalizeReleaseDate(a.release_date);
              return {
                id: a.id,
                title: a.title,
                artist: name,
                cover: a.cover_xl || a.cover_big || a.cover_medium || '',
                releaseDate: nd.label,
                releaseTimestamp: nd.timestamp,
                recordType: a.record_type || 'album',
                source: 'deezer',
              };
            })
          : [];

      const mergedAlbumsMap = new Map<string, AlbumSummary>();
      for (const a of [...spDisco.albums, ...dzAlbums]) {
        const k = a.title.toLowerCase().trim();
        if (!mergedAlbumsMap.has(k)) mergedAlbumsMap.set(k, a);
      }
      const allAlbums = [...mergedAlbumsMap.values()].sort(
        (a, b) => (b.releaseTimestamp || 0) - (a.releaseTimestamp || 0)
      );

      const dzTop: Track[] =
        dzTopRes && dzTopRes.status === 'fulfilled' && dzTopRes.value?.data
          ? dzTopRes.value.data.map((t) => mapDzTrack(t))
          : [];

      let ytmFallback: Track[] = [];
      if (name && dzTop.length < 5 && spDisco.topTracks.length < 5) {
        try {
          const yt = await getInnertube(ClientType.WEB);
          const m = await yt.music.search(name, { type: 'song' });
          ytmFallback = (m.songs?.contents ?? [])
            .map(mapYoutubeNode)
            .filter((t): t is Track => Boolean(t));
        } catch {
          // ignore fallback errors
        }
      }

      const allTracks = rankSearchResults(name, [...spDisco.topTracks, ...dzTop, ...ytmFallback]).slice(0, 60);

      res.json({
        albums: allAlbums.filter((a) => (a.recordType || 'album').toLowerCase() === 'album'),
        singles: allAlbums.filter((a) => ['single', 'ep'].includes((a.recordType || '').toLowerCase())),
        compilations: allAlbums.filter((a) => (a.recordType || '').toLowerCase() === 'compilation'),
        appearsOn: allAlbums.filter((a) => (a.recordType || '').toLowerCase() === 'appears_on'),
        allTracks,
      });
    } catch {
      res.status(502).json({ detail: 'Failed to load discography' });
    }
  });

  // Health & Scraper Config
  app.get('/api/scraper/status', async (_req: Request, res: Response) => {
    res.json(await getScraperHealth());
  });

  app.post('/api/scraper/config', async (req: Request, res: Response) => {
    const url = String(req.body?.externalScraperUrl ?? '');
    setExternalScraperUrl(url);
    res.json(await getScraperHealth());
  });

  // High-Speed Audio Streaming & Prefetching
  app.get('/api/audio/:vid', streamAudio);

  app.get('/api/prefetch/:vid', async (req: Request, res: Response) => {
    const vid = String(req.params.vid || '');
    const title = String(req.query.title || '');
    const artist = String(req.query.artist || '');
    const result = await prefetchTrack(vid, title, artist);
    res.json(result);
  });

  app.post('/api/prefetch-batch', async (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 10) : [];
    await Promise.allSettled(
      items.map((it: { id?: string; title?: string; artist?: string }, idx: number) =>
        it?.id ? prefetchTrack(String(it.id), String(it.title || ''), String(it.artist || ''), idx) : Promise.resolve()
      )
    );
    res.json({ ok: true });
  });

  // Instant YouTube-caliber Autocomplete Suggestions + Top Instant Track / Direct Link Match
  app.get('/api/suggest', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ suggestions: [], topMatch: null });
      return;
    }

    const directVid = parseYoutubeInput(q);
    if (directVid) {
      const exact = await resolveExactYoutubeVideo(directVid);
      res.json({
        suggestions: exact ? [{ text: `${exact.title} — ${exact.channel}`, source: 'youtube' as const }] : [],
        topMatch: exact,
      });
      return;
    }

    try {
      const yt = await getInnertube(ClientType.WEB);
      const [musicSug, ytSug, instantTracks] = await Promise.allSettled([
        yt.music.getSearchSuggestions(q),
        yt.getSearchSuggestions(q),
        q.length >= 3 ? yt.music.search(q, { type: 'song' }) : Promise.resolve(null),
      ]);

      const suggestions: Array<{ text: string; boldPrefix?: string; source: 'youtube' }> = [];
      const seen = new Set<string>();

      if (musicSug.status === 'fulfilled' && Array.isArray(musicSug.value)) {
        for (const section of musicSug.value) {
          const contents = (section as { contents?: Array<{ suggestion?: { text?: string } }> }).contents ?? [];
          for (const item of contents) {
            const text = item?.suggestion?.text?.trim();
            if (text && !seen.has(text.toLowerCase())) {
              seen.add(text.toLowerCase());
              suggestions.push({ text, boldPrefix: q, source: 'youtube' });
            }
          }
        }
      }

      if (ytSug.status === 'fulfilled' && Array.isArray(ytSug.value)) {
        for (const text of ytSug.value) {
          if (typeof text === 'string' && text.trim() && !seen.has(text.trim().toLowerCase())) {
            seen.add(text.trim().toLowerCase());
            suggestions.push({ text: text.trim(), boldPrefix: q, source: 'youtube' });
          }
        }
      }

      let topMatch: Track | null = null;
      const dzSug = await cachedJsonFetch<{ data?: DzTrack[] }>(
        `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=6`
      ).catch(() => null);
      const candPool: Track[] = [];
      if (dzSug?.data) candPool.push(...dzSug.data.map(mapDzTrack));
      if (instantTracks.status === 'fulfilled' && instantTracks.value) {
        const mapped = (instantTracks.value.songs?.contents ?? []).map(mapYoutubeNode).filter(Boolean) as Track[];
        candPool.push(...mapped);
      }
      if (candPool.length > 0) {
        const picked = rankSearchResults(q, candPool)[0] ?? null;
        if (picked) {
          topMatch = (await enrichTracksArtwork([picked], 1))[0] ?? picked;
        }
      }

      res.json({
        suggestions: suggestions.slice(0, 8),
        topMatch,
      });
    } catch {
      res.json({ suggestions: [], topMatch: null });
    }
  });

  // Exact Video Info Endpoint
  app.get('/api/info/:vid', async (req: Request, res: Response) => {
    const vid = String(req.params.vid || '');
    if (!isValidYoutubeId(vid)) {
      res.status(400).json({ detail: 'Invalid video ID' });
      return;
    }
    const info = await resolveExactYoutubeVideo(vid);
    if (!info) {
      res.status(404).json({ detail: 'Video not found' });
      return;
    }
    const enriched = (await enrichTracksArtwork([info], 1))[0] ?? info;
    res.json(enriched);
  });

  // Search (Multi-API Fusion: Spotify + Deezer RANKING + YTM + YouTube Data v3 + Last.fm + MusicBrainz)
  app.get('/api/search', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    const rawType = String(req.query.type ?? 'all');
    const mode =
      rawType === 'podcast'
        ? 'podcast'
        : rawType === 'yt'
          ? 'yt'
          : rawType === 'most-viewed'
            ? 'most-viewed'
            : 'all';
    const rawSort = String(req.query.sort ?? 'accuracy');
    const sortMode: SearchSortMode = ['accuracy', 'views', 'newest', 'oldest', 'popularity'].includes(rawSort)
      ? (rawSort as SearchSortMode)
      : 'accuracy';
    if (!q) {
      res.json({ results: [] });
      return;
    }
    const keys = extractRequestApiKeys(req);
    const cacheKey = `${mode}::${sortMode}::${keys.spotifySource}::${keys.youtubeSource}::${q.toLowerCase()}`;
    const hit = searchCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL_MS) {
      res.json({ results: hit.data });
      return;
    }
    try {
      const rawResults = await searchYoutubeAndMusic(q, mode, keys, sortMode);
      const ranked = sortMode === 'accuracy' && mode === 'all' ? rankForQuery(rawResults, q) : rawResults;
      const results = await Promise.race([
        enrichTracksArtwork(ranked, 14, keys).catch(() => ranked),
        new Promise<Track[]>((resolve) => setTimeout(() => resolve(ranked), 3500)),
      ]);
      searchCache.set(cacheKey, { ts: Date.now(), data: results });
      res.json({ results });
    } catch (err) {
      res.status(502).json({ detail: err instanceof Error ? err.message : 'Search failed' });
    }
  });

  app.get('/api/resolve', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.status(400).json({ detail: 'Missing query' });
      return;
    }
    try {
      const directVid = parseYoutubeInput(q);
      if (directVid) {
        const exact = await resolveExactYoutubeVideo(directVid);
        if (exact) {
          res.json(exact);
          return;
        }
      }

      // Ask active Python scraper /resolve first (searches YouTube & warms stream immediately)
      const activeScraper = await resolveActiveScraperUrl();
      if (activeScraper) {
        try {
          const sr = await fetch(`${activeScraper}/resolve?q=${encodeURIComponent(q)}`, {
            signal: AbortSignal.timeout(8000),
          });
          if (sr.ok) {
            const track = (await sr.json()) as Track;
            if (track?.id) {
              res.json(track);
              return;
            }
          }
        } catch {
          // fall through
        }
      }

      const results = await searchYoutubeAndMusic(q);
      if (!results.length) {
        res.status(404).json({ detail: 'No matching YouTube track found' });
        return;
      }
      res.json(results[0]);
    } catch (err) {
      res.status(502).json({ detail: err instanceof Error ? err.message : 'Resolve failed' });
    }
  });

  app.get('/api/related', async (req: Request, res: Response) => {
    const id = String(req.query.id ?? '').trim();
    const title = String(req.query.title ?? '').trim();
    const artist = String(req.query.artist ?? '').trim();
    const limit = Math.max(25, Math.min(110, Number(req.query.limit || 55)));
    const keys = extractRequestApiKeys(req);
    const rawResults = await fetchRelatedTracks(id, title, artist, limit, keys);
    const results = await enrichTracksArtwork(rawResults, 28, keys);
    res.json({ results });
  });

  /**
   * Taste-Calibrated Home Recommendations.
   * Dynamically scores every track with Taste Match %, excludes phonk/funk spam completely,
   * and deduplicates tracks & covers cleanly across every shelf.
   */
  app.post('/api/recommendations', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const keys = extractRequestApiKeys(req);
    const rawTopArtists: Array<{ name: string; aid?: string | number; score?: number }> = Array.isArray(body.topArtists)
      ? body.topArtists.slice(0, 8)
      : [];
    // Never seed Home recommendations with phonk/funk artists
    const topArtists = rawTopArtists.filter((a) => !isPhonkOrFunkNoise(a.name)).slice(0, 6);
    const recentIds: string[] = Array.isArray(body.recentYoutubeIds) ? body.recentYoutubeIds.slice(0, 4) : [];
    const recentQueries: string[] = Array.isArray(body.recentTracks)
      ? body.recentTracks.filter((q: unknown) => !isPhonkOrFunkNoise(String(q || ''))).slice(0, 4)
      : [];
    const mood: string = String(body.mood || 'all');

    const effectiveArtists =
      topArtists.length > 0
        ? topArtists
        : [
            { name: 'The Weeknd', aid: '4050205' },
            { name: 'Ravyn Lenae', aid: '10435252' },
            { name: 'Daft Punk', aid: '27' },
            { name: 'Arctic Monkeys', aid: '246791' },
          ];

    const syntheticProfile: TasteProfile = {
      topArtists: effectiveArtists.map((a, i) => ({
        name: a.name,
        aid: a.aid,
        score: a.score ?? Math.max(1, 10 - i * 1.5),
        plays: 1,
        likes: 0,
        skips: 0,
      })),
      dominantMoods: ['Melodic', 'Energize', 'Chill'],
      discoverySeeds: effectiveArtists.map((a) => a.name),
      tagWeights: {},
      totalPlays: effectiveArtists.length * 4,
      totalLikes: 0,
      timeContext: 'evening',
      isColdStart: topArtists.length === 0,
    };

    const cacheKey = `v4::${effectiveArtists.map((a) => a.name).join('|')}::${recentIds.join(',')}::${mood}::${keys.spotifySource}`;
    const cachedRecs = recsCache.get(cacheKey);
    if (cachedRecs && Date.now() - cachedRecs.ts < RECS_CACHE_TTL_MS) {
      res.json(cachedRecs.data);
      return;
    }

    const cleanAndDedupeShelf = (list: Track[], maxPerArtist = 0, uniqueCovers = false): Track[] => {
      const seenKeys = new Set<string>();
      const seenCovers = new Set<string>();
      const artistCounts = new Map<string, number>();
      const out: Track[] = [];
      for (const raw of list) {
        if (!raw) continue;
        if (isPhonkOrFunkNoise(`${raw.title} ${raw.channel} ${raw.album || ''}`)) continue;
        const k = canonicalTrackKey(raw.title, raw.channel);
        if (seenKeys.has(k)) continue;
        const artKey = cleanArtistName(raw.channel).split(',')[0].trim().toLowerCase();
        if (maxPerArtist > 0 && artKey) {
          const cnt = artistCounts.get(artKey) ?? 0;
          if (cnt >= maxPerArtist) continue;
          artistCounts.set(artKey, cnt + 1);
        }
        if (uniqueCovers && raw.cover) {
          if (seenCovers.has(raw.cover)) continue;
          seenCovers.add(raw.cover);
        }
        seenKeys.add(k);
        out.push(raw);
      }
      return out;
    };

    const scoreAndTag = (list: Track[], fallbackReason: string): Track[] =>
      list.map((t) => {
        const m = computeTasteMatch(t, syntheticProfile);
        return {
          ...t,
          matchScore: m.score,
          reason: t.reason || fallbackReason || m.reason,
        };
      });

    try {
      const shelves: HomeShelf[] = [];
      const tastePool: Track[] = [];
      const tasteAlbums: AlbumSummary[] = [];
      const tasteArtists: Array<{ id: number; name: string; pic: string }> = [];
      const seenAlbumIds = new Set<number>();
      const seenArtistIds = new Set<number>();

      const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
        Promise.race([
          promise.catch(() => fallback),
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
        ]);

      const artistJobs = effectiveArtists.slice(0, 3).map(async (art, idx) => {
        const tracks: Track[] = [];
        const matchedArtistPromise = art.aid
          ? Promise.resolve({ id: art.aid, name: art.name })
          : withTimeout(
              cachedJsonFetch<{ data?: Array<{ id: number; name: string; picture_medium: string }> }>(
                `https://api.deezer.com/search/artist?q=${encodeURIComponent(art.name)}&limit=3`
              ).then((dzSearch) => {
                const hit =
                  dzSearch?.data?.find((d) => d.name.toLowerCase() === art.name.toLowerCase()) ??
                  dzSearch?.data?.[0];
                return hit ? { id: hit.id, name: hit.name } : null;
              }),
              2500,
              null
            );

        const ytQuery = mood !== 'all' && mood !== 'repeat' ? `${art.name} ${mood}` : art.name;
        const ytPromise = withTimeout(
          getInnertube(ClientType.WEB).then((yt) => yt.music.search(ytQuery, { type: 'song' })),
          3000,
          null
        );

        const matchedArtist = await matchedArtistPromise;
        const resolvedAid = matchedArtist?.id ?? art.aid;

        const [ytMusicRes, dzRadio, dzAlbums, dzRelated] = await Promise.allSettled([
          ytPromise,
          resolvedAid
            ? withTimeout(
                cachedJsonFetch<{ data?: DzTrack[] }>(`https://api.deezer.com/artist/${resolvedAid}/radio?limit=18`),
                3000,
                null
              )
            : Promise.resolve(null),
          resolvedAid
            ? withTimeout(
                cachedJsonFetch<{
                  data?: Array<{ id: number; title: string; cover_medium?: string; cover_big?: string; cover_xl?: string; release_date?: string }>;
                }>(`https://api.deezer.com/artist/${resolvedAid}/albums?limit=8`),
                3000,
                null
              )
            : Promise.resolve(null),
          resolvedAid
            ? withTimeout(
                cachedJsonFetch<{ data?: Array<{ id: number; name: string; picture_medium?: string; picture_big?: string }> }>(
                  `https://api.deezer.com/artist/${resolvedAid}/related?limit=6`
                ),
                3000,
                null
              )
            : Promise.resolve(null),
        ]);

        if (ytMusicRes.status === 'fulfilled' && ytMusicRes.value) {
          const ytSongs = (ytMusicRes.value.songs?.contents ?? [])
            .map(mapYoutubeNode)
            .filter((t): t is Track => Boolean(t && !/\b(top 10|ranking|reaction|review|interview|explained)\b/i.test(t.title)));
          tracks.push(...ytSongs.slice(0, 12));
        }
        if (dzRadio.status === 'fulfilled' && dzRadio.value?.data) {
          tracks.push(...dzRadio.value.data.map(mapDzTrack));
        }
        if (dzAlbums.status === 'fulfilled' && dzAlbums.value?.data) {
          for (const alb of dzAlbums.value.data) {
            if (!seenAlbumIds.has(alb.id) && !isCompilationAlbum(alb.title)) {
              seenAlbumIds.add(alb.id);
              const nd = normalizeReleaseDate(alb.release_date);
              tasteAlbums.push({
                id: alb.id,
                title: alb.title,
                artist: matchedArtist?.name || art.name,
                cover: alb.cover_xl || alb.cover_big || alb.cover_medium || '',
                releaseDate: nd.label,
                releaseTimestamp: nd.timestamp,
              });
            }
          }
        }
        if (dzRelated.status === 'fulfilled' && dzRelated.value?.data) {
          for (const rel of dzRelated.value.data) {
            const pic = rel.picture_big || rel.picture_medium || '';
            if (!seenArtistIds.has(rel.id) && pic && !isPhonkOrFunkNoise(rel.name)) {
              seenArtistIds.add(rel.id);
              tasteArtists.push({ id: rel.id, name: rel.name, pic });
            }
          }
        }

        const baseTracks = cleanAndDedupeShelf(uniqueTracks(tracks), 3, true).slice(0, 16);
        const deduped = scoreAndTag(
          await withTimeout(enrichTracksArtwork(baseTracks, 6, keys), 2500, baseTracks),
          `Because you played ${art.name}`
        );
        tastePool.push(...deduped);

        if (deduped.length > 0 && idx < 2) {
          const avgMatch = Math.round(
            deduped.reduce((sum, t) => sum + (t.matchScore || 75), 0) / deduped.length
          );
          shelves.push({
            id: `artist-taste-${idx}`,
            title: topArtists.length ? `Because you listened to ${art.name}` : `${art.name} & Similar`,
            subtitle: `Calibrated from your listening affinity`,
            matchScore: avgMatch,
            reason: `Artist affinity`,
            tracks: deduped,
          });
        }
      });

      const radioJob = (async () => {
        const upNextPool: Track[] = [];
        const relResults = await Promise.allSettled(
          recentIds
            .slice(0, 2)
            .filter(isValidYoutubeId)
            .map((vid) => withTimeout(fetchRelatedTracks(vid, '', '', 24, keys), 3000, []))
        );
        for (const r of relResults) {
          if (r.status === 'fulfilled') upNextPool.push(...r.value.slice(0, 14));
        }
        if (upNextPool.length === 0 && recentQueries.length > 0) {
          const fallback = await withTimeout(searchYoutubeAndMusic(recentQueries[0], 'all', keys), 3000, []);
          upNextPool.push(...fallback.slice(0, 16));
        }
        const baseRadio = cleanAndDedupeShelf(uniqueTracks(upNextPool), 2, true);
        const unique = scoreAndTag(
          await withTimeout(enrichTracksArtwork(baseRadio, 6, keys), 2500, baseRadio),
          'Quick pick for right now'
        );
        tastePool.push(...unique);
        if (unique.length > 0) {
          shelves.unshift({
            id: 'taste-radio',
            title: 'Quick picks',
            subtitle: '',
            layout: 'quick-picks',
            tracks: unique.slice(0, 20),
          });
        }
      })();

      await Promise.allSettled([...artistJobs, radioJob]);

      // Build clean derived shelves: Top Viewed in Your Vibe & Deep Cuts (no phonk, no duplicate tracks/covers)
      const dedupedPool = cleanAndDedupeShelf(uniqueTracks(tastePool), 0, false);
      const topViewed = cleanAndDedupeShelf(
        [...dedupedPool].sort((a, b) => (b.viewCount || b.popularity || 0) - (a.viewCount || a.popularity || 0)),
        2,
        true
      ).slice(0, 12);
      if (topViewed.length >= 4) {
        shelves.push({
          id: 'top-viewed-vibe',
          title: 'Top Viewed in Your Vibe',
          subtitle: 'Biggest tracks overlapping your taste profile',
          matchScore: 89,
          reason: 'Popular in your vibe',
          tracks: topViewed,
        });
      }

      const deepCuts = cleanAndDedupeShelf(
        [...dedupedPool].sort((a, b) => (a.popularity || 500_000) - (b.popularity || 500_000)),
        2,
        true
      ).slice(0, 12);
      if (deepCuts.length >= 4) {
        shelves.push({
          id: 'deep-cuts',
          title: 'Deep Cuts & Hidden Gems',
          subtitle: 'Under-the-radar tracks with strong similarity scores',
          matchScore: 84,
          reason: 'Discovery pick',
          tracks: deepCuts,
        });
      }

      const toWarm = dedupedPool.filter((t) => isValidYoutubeId(t.id)).slice(0, 4);
      toWarm.forEach((t, idx) => {
        void prefetchTrack(t.id, t.title, t.channel, idx);
      });

      const sortedAlbums = [...tasteAlbums].sort((a, b) => (b.releaseTimestamp || 0) - (a.releaseTimestamp || 0));

      const payload = {
        shelves,
        tastePool: dedupedPool.slice(0, 50),
        tasteAlbums: sortedAlbums.slice(0, 16),
        tasteArtists: tasteArtists.slice(0, 16),
      };
      recsCache.set(cacheKey, { ts: Date.now(), data: payload });
      res.json(payload);
    } catch (err) {
      res.status(502).json({ detail: err instanceof Error ? err.message : 'Recommendation error' });
    }
  });

  // Synced & Plain Lyrics via lrclib.net (strictly matched by clean title, artist, variant & duration)
  app.get('/api/lyrics', async (req: Request, res: Response) => {
    const rawTitle = String(req.query.title ?? '').trim();
    const rawArtist = String(req.query.artist ?? '').trim();
    const duration = Number(req.query.duration || 0);
    if (!rawTitle) {
      res.json({ syncedLyrics: '', plainLyrics: '' });
      return;
    }

    const split = splitAndCleanYoutubeTitle(rawTitle, rawArtist);
    const title = cleanTitleForArtLookup(split.title) || split.title;
    const artist = cleanArtistName(split.artist).split(',')[0].trim();

    try {
      const params = new URLSearchParams({ track_name: title });
      if (artist && artist.toLowerCase() !== 'youtube') params.set('artist_name', artist);
      if (duration > 0) params.set('duration', String(Math.round(duration)));
      const getUrl = `https://lrclib.net/api/get?${params.toString()}`;
      const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${artist} ${title}`.trim())}`;

      const [directHit, searchList] = await Promise.all([
        cachedJsonFetch<LrclibCandidate>(getUrl),
        cachedJsonFetch<LrclibCandidate[]>(searchUrl),
      ]);

      const extra = await cachedJsonFetch<LrclibCandidate[]>(
        `https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`
      ).catch(() => null);
      const n = (v: string) => v.normalize('NFKD').toLowerCase().replace(/\(.*?\)|\[.*?\]|\b(feat|ft)\b.*$/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
      const gap = (c: LrclibCandidate) => (duration > 0 && c.duration ? Math.abs(c.duration - duration) : 99);
      const all = [directHit, ...(extra || []), ...(searchList || [])].filter(
        (c): c is LrclibCandidate => !!c && !!(c.syncedLyrics || c.plainLyrics) && n(c.trackName || '') === n(title)
      );
      let pool = all.filter((c) => n(c.artistName || '').includes(n(artist)));
      // Unknown uploader name: trust only an almost exact length
      if (!pool.length) pool = all.filter((c) => gap(c) <= 2);
      pool.sort((a, b) => Number(gap(a) > 3) - Number(gap(b) > 3) || Number(!a.syncedLyrics) - Number(!b.syncedLyrics) || gap(a) - gap(b));
      const hit = pool[0];
      // Timed lines only when the song length matches, else they drift
      const best = hit && { plainLyrics: hit.plainLyrics || (hit.syncedLyrics || '').replace(/\[[\d:.]+\] ?/g, ''), syncedLyrics: duration > 0 && gap(hit) > 45 ? '' : hit.syncedLyrics };

      res.json({
        syncedLyrics: best?.syncedLyrics || '',
        plainLyrics: best?.plainLyrics || '',
      });
    } catch {
      res.json({ syncedLyrics: '', plainLyrics: '' });
    }
  });

  // Safe cached proxy for Deezer / AudioDB / artwork
  app.get('/api/proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url ?? '');
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }

    if (!isAllowedHost(parsed.hostname)) {
      res.status(403).end();
      return;
    }

    const hit = proxyCache.get(rawUrl);
    if (hit && Date.now() - hit.ts < PROXY_CACHE_TTL_MS) {
      res.status(hit.status).type(hit.contentType).send(hit.body);
      return;
    }

    const buildHeaders = (host: string): Record<string, string> => {
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,application/json;q=0.9,*/*;q=0.8',
      };
      if (host.endsWith('googleusercontent.com') || host.endsWith('ggpht.com') || host.endsWith('ytimg.com')) {
        headers.Referer = 'https://music.youtube.com/';
      }
      return headers;
    };

    const candidateUrls = [rawUrl];
    if (
      (parsed.hostname.endsWith('googleusercontent.com') || parsed.hostname.endsWith('ggpht.com')) &&
      /=w600-h600/.test(rawUrl)
    ) {
      candidateUrls.push(rawUrl.replace(/=w600-h600/, '=w544-h544'));
      candidateUrls.push(rawUrl.replace(/=w600-h600[^&]*/, '=s512'));
    }

    let lastStatus = 502;
    let lastContentType = 'application/octet-stream';
    let lastBuf: Buffer | null = null;

    for (const targetUrl of candidateUrls) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const targetHost = new URL(targetUrl).hostname;
          const r = await fetch(targetUrl, {
            headers: buildHeaders(targetHost),
            signal: AbortSignal.timeout(10_000),
          });
          const buf = Buffer.from(await r.arrayBuffer());
          const contentType = r.headers.get('content-type') || 'application/octet-stream';
          lastStatus = r.status;
          lastContentType = contentType;
          lastBuf = buf;

          if (r.ok && buf.length > 0) {
            if (buf.length < 2 * 1024 * 1024) {
              proxyCache.set(rawUrl, { ts: Date.now(), status: r.status, contentType, body: buf });
              if (proxyCache.size > MAX_PROXY_CACHE) {
                const oldest = proxyCache.keys().next().value;
                if (oldest) proxyCache.delete(oldest);
              }
            }
            res.status(r.status).type(contentType).send(buf);
            return;
          }
          if (r.status >= 400 && r.status < 500 && r.status !== 429) {
            break; // try next candidate URL rather than retrying same 404/403
          }
        } catch {
          // retry transient timeout / socket error
        }
      }
    }

    if (lastBuf) {
      res.status(lastStatus).type(lastContentType).send(lastBuf);
      return;
    }
    res.status(502).end();
  });
}
