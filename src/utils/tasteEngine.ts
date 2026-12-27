import type {
  ArtistAffinity,
  AlbumSummary,
  ArtistSummary,
  HistoryEntry,
  LyricLine,
  MoodFilter,
  PersonalizedMix,
  PlaylistMap,
  SearchSortMode,
  TasteProfile,
  Track,
} from '../types/music';

export function cleanArtistName(name: string): string {
  return (name || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim();
}

export function cleanTrackTitle(title: string): string {
  const raw = (title || '').trim();
  if (!raw) return 'Unknown Title';
  const cleaned = raw
    .replace(
      /\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|official\s*lyric\s*video|official\s*visualizer|lyric\s*video|lyrics|visualizer|hd|4k|audio\s*only|music\s*video|full\s*(?:song|video|audio)|mv)[\)\]]/gi,
      ''
    )
    .replace(/\s*\|\s*.*$/i, '')
    .replace(/\s*#[\w-]+/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s*[-–]\s*(?:official\s*(?:music\s*)?video|official\s*audio|lyrics?)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || raw;
}

/**
 * Splits "Artist - Title" / "Title - Artist" YouTube titles accurately,
 * swaps backwards pairs when channel matches the right side, and strips redundant
 * leading "Artist – " prefixes (e.g. "Billie Eilish – BIRDS OF A FEATHER").
 */
export function splitAndCleanYoutubeTitle(
  rawTitle: string,
  rawArtist: string
): { title: string; artist: string } {
  const cleanedArt = cleanArtistName(rawArtist || '');
  const title0 = cleanTrackTitle(rawTitle || '');
  if (!title0 || title0 === 'Unknown Title') {
    return { title: title0 || 'Unknown Title', artist: cleanedArt || 'Unknown' };
  }

  const artNorm = normalizeText(cleanedArt).split(/\s+/).filter(Boolean);
  const firstArtNorm = normalizeText(cleanedArt.split(',')[0] || '');

  // Case 1: Leading redundant artist prefix separated by dash/colon/bullet
  const dashSplit = title0.match(/^([^–—\-:]{2,52}?)\s+(?:[-–—]|:)\s+(.{2,})$/);
  if (dashSplit) {
    const leftRaw = dashSplit[1].trim();
    const rightRaw = dashSplit[2].trim();
    const leftClean = cleanArtistName(leftRaw).replace(/^\((?:mmsub|sub|eng|hd|4k)\)\s*/i, '').trim();
    const rightClean = cleanTrackTitle(rightRaw).replace(/^\((?:mmsub|sub|eng|hd|4k)\)\s*/i, '').trim();
    const leftNorm = normalizeText(leftClean);
    const rightNorm = normalizeText(rightClean);

    const leftMatchesChannel =
      firstArtNorm.length >= 2 &&
      (leftNorm === firstArtNorm || leftNorm.includes(firstArtNorm) || firstArtNorm.includes(leftNorm));
    const rightMatchesChannel =
      firstArtNorm.length >= 2 &&
      (rightNorm === firstArtNorm || rightNorm.includes(firstArtNorm) || firstArtNorm.includes(rightNorm));

    // If right side matches channel (e.g. title="Love Me Not - Ravyn Lenae", channel="Ravyn Lenae") -> swap!
    if (rightMatchesChannel && !leftMatchesChannel) {
      return {
        title: cleanTrackTitle(leftRaw) || leftRaw,
        artist: cleanArtistName(rightClean) || cleanedArt || rightClean,
      };
    }

    // If left side matches channel (e.g. "Billie Eilish – BIRDS OF A FEATHER") -> keep right as title!
    if (leftMatchesChannel && !rightMatchesChannel) {
      return {
        title: rightClean || title0,
        artist: cleanedArt || leftClean,
      };
    }

    // Generic/re-uploader YouTube channel (e.g. "BBCRadio1VEVO", "Minimal Sounds", "LatinHype", "NewMelody")
    const isGenericChannel =
      !cleanedArt ||
      /^(youtube|vevo|colors|bbc|npr|kexp|genius|lyrical|worldstar|trap nation|mrsuicidesheep|cloudkid|proximity|xkite|r&bhype|sub|lyrics?|minimal|latin|newmelody|sing king|slowed)/i.test(
        cleanedArt
      ) ||
      artNorm.some((w) =>
        ['vevo', 'music', 'records', 'entertainment', 'lyrics', 'sounds', 'hype', 'melody', 'songs', 'audio', 'vibes', 'edits', 'slowed', 'channel', 'radio', 'studio', 'king', 'tv', 'fm'].includes(w)
      ) ||
      (!leftMatchesChannel && !rightMatchesChannel && leftClean.length >= 2 && leftClean.length <= 34 && !/\b(part|pt|ep|episode|vol|season|chapter)\b/i.test(leftClean));

    if (isGenericChannel && leftClean.length >= 2 && leftClean.length <= 42) {
      return {
        title: rightClean || title0,
        artist: leftClean,
      };
    }
  }

  // Case 2: Remove leading "@handle" or "(Mmsub)" prefixes left by fan re-uploads
  const stripped = title0
    .replace(/^\((?:mmsub|mm\s*sub|eng\s*sub|lyrics?)\)\s*/i, '')
    .replace(/\s*@[a-z0-9_.-]+\s*$/i, '')
    .trim();

  return {
    title: stripped || title0,
    artist: cleanedArt || 'Unknown',
  };
}

const COMPILATION_ALBUM_REGEX =
  /\b(summer\s+r&b|r&b\s+hits|pop\s+internacional|hits\s+20\d{2}|top\s+\d+|best\s+of|greatest\s+hits|workout\s+hits|running\s+hits|gym\s+hits|party\s+hits|chill\s+hits|viral\s+hits|tiktok\s+hits|now\s+that'?s\s+what\s+i\s+call|various\s+artists|compilation|essentials|mood\s+booster|tribute\s+to|karaoke|lofi\s+covers?|acoustic\s+covers?|songs\s+we\s+forgot|playlist|mixtape\s+vol|pop\s+rising|today'?s\s+top|global\s+hits|chart\s+hits|radio\s+hits|mega\s+hits|feel\s+good\s+hits|summer\s+hits|winter\s+hits|love\s+songs\s+20\d{2}|throwback\s+hits|club\s+hits|dance\s+hits|edm\s+hits|brazilian\s+phonk|phonk\s+hits)\b/i;

export function isCompilationAlbum(albumTitle?: string | null): boolean {
  if (!albumTitle) return false;
  return COMPILATION_ALBUM_REGEX.test(albumTitle);
}

const PHONK_FUNK_NOISE_REGEX =
  /\b(phonk|brazilian\s*funk|drift\s*phonk|funk\s*brasil|montagem|automotivo|phonk\s*808|dj\s*ossx|aura\s*x\s*pho|krush\s*funk|sigma\s*phonk|cowbell\s*phonk|lonown|kordhell|dvrst|sxmpra|playamane|interworld|funk\s*do|ritmo\s*brabo|noire\s*brabo|fogo\s*fogo)\b/i;

export function isPhonkOrFunkNoise(text?: string | null): boolean {
  if (!text) return false;
  return PHONK_FUNK_NOISE_REGEX.test(text);
}

/**
 * Produces a strict canonical key for deduplicating identical songs across catalogs
 * (strips "(feat. ...)", "[official ...]", punctuation, handles, and casing).
 */
export function canonicalTrackKey(title: string, artist: string): string {
  const split = splitAndCleanYoutubeTitle(title, artist);
  const tBase = split.title
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|with)\s+[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, '')
    .replace(/\s*[\(\[](?:explicit|clean|radio\s*edit|single\s*version|album\s*version|deluxe|remaster(?:ed)?(?:\s+\d{4})?|official\s*(?:music\s*)?video|audio|lyrics?|visualizer|hq|hd|4k)[\)\]]/gi, '')
    .replace(/\s*@[a-z0-9_.-]+/gi, '')
    .trim();
  const aBase = split.artist
    .split(/,|&|\bx\b|\bfeat\.?\b|\bft\.?\b/i)[0]
    .trim();
  return `${normalizeText(tBase)}::${normalizeText(aBase)}`;
}

export interface LrclibCandidate {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string;
  plainLyrics?: string;
}

/**
 * Selects the single most accurate lrclib.net match using clean title/artist matching,
 * variant protection (no remix/slowed/live/cover mismatch), and duration proximity.
 */
export function pickBestLyricsCandidate(
  rawTitle: string,
  rawArtist: string,
  targetDuration: number,
  candidates: LrclibCandidate[]
): LrclibCandidate | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const { title: cleanT, artist: cleanA } = splitAndCleanYoutubeTitle(rawTitle, rawArtist);
  const targetTitle = normalizeText(
    cleanT
      .replace(/\s*[\(\[](?:feat\.?|ft\.?)\s+[^\)\]]*[\)\]]/gi, '')
      .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, '')
  );
  const targetArtist = normalizeText(cleanA.split(',')[0].trim());
  const targetWantsVariant = /\b(slowed|sped up|nightcore|remix|acoustic|live|cover|instrumental|karaoke)\b/i.test(
    cleanT
  );
  const targetTokens = targetTitle.split(/\s+/).filter(Boolean);

  let best: { cand: LrclibCandidate; score: number } | null = null;

  for (const cand of candidates) {
    if (!cand || (!cand.syncedLyrics && !cand.plainLyrics)) continue;

    // Some lrclib entries put "Artist - Title" inside trackName
    const candSplit = splitAndCleanYoutubeTitle(cand.trackName || '', cand.artistName || '');
    const cTitle = normalizeText(
      candSplit.title
        .replace(/\s*[\(\[](?:feat\.?|ft\.?)\s+[^\)\]]*[\)\]]/gi, '')
        .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, '')
    );
    const cArtist = normalizeText(candSplit.artist.split(',')[0].trim());
    const cArtistRaw = normalizeText(cand.artistName || '');

    let score = 0;

    // Title similarity
    if (cTitle === targetTitle) {
      score += 55;
    } else if (cTitle && targetTitle && (cTitle.startsWith(targetTitle) || targetTitle.startsWith(cTitle))) {
      score += 36;
    } else if (cTitle && targetTitle && (cTitle.includes(targetTitle) || targetTitle.includes(cTitle))) {
      score += 22;
    } else {
      const hits = targetTokens.filter((tok) => cTitle.includes(tok)).length;
      score += (hits / Math.max(1, targetTokens.length)) * 20;
    }

    // Artist similarity
    const artistExact =
      targetArtist && (cArtist === targetArtist || cArtistRaw === targetArtist);
    const artistContains =
      targetArtist &&
      (cArtist.includes(targetArtist) ||
        targetArtist.includes(cArtist) ||
        cArtistRaw.includes(targetArtist));
    if (artistExact) {
      score += 42;
    } else if (artistContains && cArtist.length >= 2) {
      score += 26;
    } else if (targetArtist) {
      score -= 35;
    }

    // Variant protection: never grab Remix / Slowed / Live / Cover for the original studio song
    const candRawLower = `${cand.trackName || ''} ${cand.albumName || ''}`.toLowerCase();
    const candIsVariant = /\b(slowed|sped up|nightcore|remix|karaoke|instrumental|tribute|cover|live lounge|live at|reverb)\b/i.test(
      candRawLower
    );
    if (!targetWantsVariant && candIsVariant) {
      score -= 38;
    } else if (targetWantsVariant && candIsVariant) {
      score += 12;
    }

    // Duration proximity
    const cDur = Number(cand.duration || 0);
    if (targetDuration > 0 && cDur > 0) {
      const diff = Math.abs(cDur - targetDuration);
      if (diff <= 3) score += 28;
      else if (diff <= 8) score += 16;
      else if (diff <= 15) score += 4;
      else if (diff <= 30) score -= 18;
      else score -= 45;
    }

    // Prefer genuine synced lyrics over plain text (when everything else fits)
    if (cand.syncedLyrics && cand.syncedLyrics.trim().length > 20) {
      score += 12;
    }

    // Prefer official artist metadata without compilation/fan-channel noise
    if (/lyrics?|hype|vevo|topic|channel/i.test(cand.artistName || '')) {
      score -= 8;
    }

    if (!best || score > best.score) {
      best = { cand, score };
    }
  }

  // Require a sensible minimum confidence so we never display unrelated song lyrics
  if (!best || best.score < 32) return null;
  return best.cand;
}

/**
 * Normalizes a string for robust fuzzy/alias search comparison.
 */
export function normalizeText(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`"“”.,!?;:()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safely parses partial dates (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, ISO timestamps) with zero NaN.
 */
export function normalizeReleaseDate(raw?: string | null): {
  label: string;
  year: number;
  timestamp: number;
} {
  if (!raw) return { label: '', year: 0, timestamp: 0 };
  const s = String(raw).trim();
  if (!s) return { label: '', year: 0, timestamp: 0 };

  const ymdd = s.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  if (ymdd) {
    const year = Number(ymdd[1]);
    const month = ymdd[2] ? Math.max(1, Math.min(12, Number(ymdd[2]))) : 1;
    const day = ymdd[3] ? Math.max(1, Math.min(31, Number(ymdd[3]))) : 1;
    if (Number.isFinite(year) && year >= 1900 && year <= 2100) {
      const ts = Date.UTC(year, month - 1, day);
      const label = ymdd[3]
        ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
        : ymdd[2]
          ? `${year}-${String(month).padStart(2, '0')}`
          : String(year);
      return { label, year, timestamp: Number.isFinite(ts) ? ts : 0 };
    }
  }

  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    const d = new Date(parsed);
    return {
      label: d.toISOString().slice(0, 10),
      year: d.getUTCFullYear(),
      timestamp: parsed,
    };
  }
  return { label: '', year: 0, timestamp: 0 };
}

/**
 * Parses ISO-8601 YouTube Data API v3 durations like `PT3M33S` or `PT1H2M5S`.
 */
export function parseIsoDuration(iso?: string | null): number {
  if (!iso) return 0;
  const m = String(iso).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

/**
 * Formats large exact view counts cleanly (`128M`, `4.2M`, `320K`, `842`).
 */
export function formatViewCount(count?: number): string {
  if (!count || !Number.isFinite(count) || count <= 0) return '';
  if (count >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(count >= 10_000_000_000 ? 0 : 1)}B`;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(count >= 10_000_000 ? 0 : 1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 10_000 ? 0 : 1)}K`;
  return String(Math.round(count));
}

/**
 * Parses view count text from YouTube Innertube ("119,984,623 views", "119M views", "4.2K", "1.1B")
 * into an exact numeric count.
 */
export function parseViewCountText(raw?: string | number | null): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : undefined;
  const s = String(raw).trim();
  if (!s) return undefined;

  const compact = s.match(/([\d]+(?:[.,]\d+)?)\s*([KMB])\b/i);
  if (compact) {
    const num = Number(compact[1].replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return undefined;
    const mult =
      compact[2].toUpperCase() === 'B'
        ? 1_000_000_000
        : compact[2].toUpperCase() === 'M'
          ? 1_000_000
          : 1_000;
    return Math.round(num * mult);
  }

  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return undefined;
  const val = Number(digits);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

/**
 * Upgrades known low-res thumbnail URLs (Deezer 500/250px, YTM 300/600px, ytimg mqdefault, iTunes 100/300px)
 * to crisp high-resolution square studio artwork.
 */
export function upgradeImageQuality(url: string | undefined | null): string {
  if (!url) return '';
  const s = String(url).trim();
  if (!s) return '';
  if (s.includes('dzcdn.net')) {
    return s.replace(/\/(500x500|250x250|120x120|56x56)-/, '/1000x1000-');
  }
  if (s.includes('googleusercontent.com') || s.includes('ggpht.com')) {
    return s.replace(/=w\d+-h\d+([^&]*)/, '=w1000-h1000$1');
  }
  if (s.includes('mzstatic.com')) {
    return s.replace(/\b(100|200|300|600)x\1bb\.(jpg|png|webp)/i, '1000x1000bb.$2');
  }
  if (s.includes('i.ytimg.com/vi/')) {
    return s.replace(/\/(mqdefault|default|hqdefault)\.jpg(\?.*)?$/i, '/sddefault.jpg$2');
  }
  return s;
}

export function formatDuration(seconds: number): string {
  if (!seconds || Number.isNaN(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return (hh ? `${hh}:${String(mm).padStart(2, '0')}` : String(mm)) + `:${String(ss).padStart(2, '0')}`;
}

export function formatTotalDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function getTimeContext(hour: number = new Date().getHours()): TasteProfile['timeContext'] {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export function getGreeting(hour: number = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Late night listening';
}

const YT_INPUT_REGEX =
  /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/;

export function parseYoutubeInput(input: string | null | undefined): string | null {
  const s = (input || '').trim();
  if (!s) return null;
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(YT_INPUT_REGEX);
  return m ? m[1] : null;
}

export function extractYoutubeId(track: Pick<Track, 'id' | 'yt' | 'url'> | null | undefined): string | null {
  if (!track) return null;
  if (track.yt && /^[\w-]{11}$/.test(track.yt)) return track.yt;
  if (track.url) {
    const parsed = parseYoutubeInput(track.url);
    if (parsed) return parsed;
  }
  if (!track.id.startsWith('d') && !track.id.startsWith('sp_') && /^[\w-]{11}$/.test(track.id)) return track.id;
  return null;
}

const MOOD_KEYWORDS: Record<string, string[]> = {
  Chill: ['lofi', 'chill', 'acoustic', 'soft', 'ambient', 'reverb', 'unplugged', 'rain', 'night', 'dream'],
  Energize: ['remix', 'rock', 'dance', 'workout', 'hip hop', 'rap', 'edm', 'pop', 'bass', 'live', 'trap', 'drill'],
  Focus: ['instrumental', 'piano', 'study', 'soundtrack', 'score', 'classical', 'synthwave', 'beats', 'ost', 'anime'],
  Melodic: ['ballad', 'love', 'soul', 'r&b', 'indie', 'folk', 'melody', 'romance', 'duet'],
};

const BASE_TAG_WEIGHTS: Record<string, number> = {};

/**
 * Analyzes user listening history, likes, followed artists, saved albums, and playlists
 * to build a weighted mathematical taste profile (artist affinities + tag weights).
 */
export function analyzeTaste(
  history: HistoryEntry[],
  liked: Track[],
  followed: ArtistSummary[],
  albums: AlbumSummary[],
  playlists: PlaylistMap,
  nowMs: number = Date.now(),
  hour: number = new Date(nowMs).getHours()
): TasteProfile {
  const artistMap = new Map<string, ArtistAffinity>();
  const moodScores = new Map<string, number>();
  const tagWeights: Record<string, number> = { ...BASE_TAG_WEIGHTS };

  const bumpArtist = (
    rawName: string,
    aid: string | number | undefined,
    delta: { score: number; plays?: number; likes?: number; skips?: number }
  ) => {
    const name = cleanArtistName(rawName).split(',')[0].trim();
    if (!name || name.toLowerCase() === 'unknown') return;
    const key = name.toLowerCase();
    const cur = artistMap.get(key) ?? { name, aid, score: 0, plays: 0, likes: 0, skips: 0 };
    if (!cur.aid && aid) cur.aid = aid;
    cur.score += delta.score;
    cur.plays += delta.plays ?? 0;
    cur.likes += delta.likes ?? 0;
    cur.skips += delta.skips ?? 0;
    artistMap.set(key, cur);
  };

  const scanSignals = (text: string, weight: number, extraTags?: string[]) => {
    const low = text.toLowerCase();
    for (const [mood, words] of Object.entries(MOOD_KEYWORDS)) {
      if (words.some((w) => low.includes(w))) {
        moodScores.set(mood, (moodScores.get(mood) ?? 0) + weight);
        const tKey = mood.toLowerCase();
        tagWeights[tKey] = (tagWeights[tKey] ?? 0) + Math.max(0.2, weight * 0.25);
      }
    }
    if (extraTags?.length) {
      for (const tg of extraTags) {
        const k = tg.toLowerCase().trim();
        if (k) tagWeights[k] = (tagWeights[k] ?? 0) + Math.max(0.15, weight * 0.3);
      }
    }
  };

  for (const entry of history) {
    const ageDays = Math.max(0, (nowMs - (entry.playedAt || nowMs)) / 86_400_000);
    // Exponential recency decay (half-life ~10 days, Spotify-like session weighting)
    const recencyWeight = Math.exp(-ageDays / 14);
    const completionMultiplier = entry.skippedEarly ? -0.85 : 0.6 + (entry.completionRate ?? 0.8) * 1.4;
    const playMultiplier = Math.min(5, Math.max(1, Math.log2((entry.playCount || 1) + 1) * 1.5));
    const weight = recencyWeight * completionMultiplier * playMultiplier * 3;

    bumpArtist(entry.channel, entry.aid, {
      score: weight,
      plays: entry.playCount || 1,
      skips: entry.skippedEarly ? 1 : 0,
    });
    scanSignals(`${entry.title} ${entry.album ?? ''}`, Math.max(0.1, weight), entry.tags);
  }

  for (const track of liked) {
    bumpArtist(track.channel, track.aid, { score: 7, likes: 1 });
    scanSignals(`${track.title} ${track.album ?? ''}`, 2.8, track.tags);
  }

  for (const artist of followed) {
    bumpArtist(artist.name, artist.id, { score: 8.5 });
  }

  for (const album of albums) {
    bumpArtist(album.artist, undefined, { score: 4 });
    scanSignals(album.title, 1.3);
  }

  for (const tracks of Object.values(playlists)) {
    for (const track of tracks) {
      bumpArtist(track.channel, track.aid, { score: 3 });
      scanSignals(track.title, 1.2, track.tags);
    }
  }

  const topArtists = [...artistMap.values()]
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 15);

  const dominantMoods = [...moodScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([m]) => m)
    .slice(0, 4);

  if (dominantMoods.length === 0) {
    const tc = getTimeContext(hour);
    dominantMoods.push(
      tc === 'morning' ? 'Focus' : tc === 'afternoon' ? 'Energize' : tc === 'evening' ? 'Melodic' : 'Chill'
    );
  }

  const discoverySeeds = topArtists.slice(0, 4).map((a) => a.name);
  const totalPlays = history.reduce((acc, item) => acc + (item.playCount || 1), 0);

  return {
    topArtists,
    dominantMoods,
    discoverySeeds,
    tagWeights,
    totalPlays,
    totalLikes: liked.length,
    timeContext: getTimeContext(hour),
    isColdStart: topArtists.length === 0 && liked.length === 0 && history.length === 0,
  };
}

/**
 * Mathematical Taste Match Score (52–99%) blending artist affinity, tag/mood vector dot product,
 * and normalized popularity/view signal.
 */
export function computeTasteMatch(track: Track, profile: TasteProfile): { score: number; reason: string } {
  const artistLow = cleanArtistName(track.channel).split(',')[0].trim().toLowerCase();
  const textLow = `${track.title} ${track.album ?? ''} ${(track.tags || []).join(' ')}`.toLowerCase();

  let score = 54;
  let reason = 'Matches your vibe';

  // Artist affinity boost (up to +26)
  const maxArtistScore = Math.max(1, profile.topArtists[0]?.score ?? 1);
  const matchedArt = profile.topArtists.find(
    (a) => a.name.toLowerCase() === artistLow || artistLow.includes(a.name.toLowerCase())
  );
  if (matchedArt) {
    const normAff = Math.min(1, matchedArt.score / maxArtistScore);
    score += 12 + normAff * 16;
    reason = matchedArt.likes > 0 ? `Because you liked ${matchedArt.name}` : `From ${matchedArt.name}`;
  }

  // Genre/tag vector overlap (up to +14)
  let tagHitWeight = 0;
  let topTag = '';
  for (const [mood, words] of Object.entries(MOOD_KEYWORDS)) {
    if (words.some((w) => textLow.includes(w))) {
      const w = profile.tagWeights[mood.toLowerCase()] ?? 0.8;
      if (w > tagHitWeight) {
        tagHitWeight = w;
        topTag = mood;
      }
      score += Math.min(5, w * 1.4);
    }
  }
  if (!matchedArt && topTag) {
    reason = `${topTag} vibe match`;
  }

  // Popularity / view signal (up to +8)
  if (track.spotifyPopularity && track.spotifyPopularity > 0) {
    score += (track.spotifyPopularity / 100) * 8;
  } else if (track.viewCount && track.viewCount > 0) {
    score += Math.min(8, Math.log10(Math.max(10, track.viewCount)) * 0.9);
  } else if (track.popularity && track.popularity > 0) {
    score += Math.min(8, Math.log10(Math.max(10, track.popularity)) * 1.25);
  }

  // Slight boost if official studio metadata present
  if (track.source === 'spotify' || track.source === 'deezer') score += 2;

  return {
    score: Math.max(52, Math.min(99, Math.round(score))),
    reason,
  };
}

/**
 * Interleaves tracks so the exact same primary artist does not appear back-to-back
 * unless no other artists remain in the pool.
 */
export function interleaveQueue(tracks: Track[], maxCount = 100): Track[] {
  const remaining = tracks.slice(0, maxCount * 2);
  const result: Track[] = [];
  let lastArtist = '';

  while (remaining.length > 0 && result.length < maxCount) {
    let pickIdx = remaining.findIndex(
      (t) => cleanArtistName(t.channel).split(',')[0].trim().toLowerCase() !== lastArtist
    );
    if (pickIdx === -1) pickIdx = 0;
    const [picked] = remaining.splice(pickIdx, 1);
    result.push(picked);
    lastArtist = cleanArtistName(picked.channel).split(',')[0].trim().toLowerCase();
  }
  return result;
}

/**
 * Composite Search Accuracy & Popularity Ranking Engine (0–100%).
 * Ensures massive canonical hits (e.g. Ravyn Lenae - "Love Me Not") ALWAYS beat obscure exact-title matches!
 */
export function rankSearchResults(query: string, tracks: Track[]): Track[] {
  const directVid = parseYoutubeInput(query);
  if (directVid) {
    const matched = tracks.find((t) => extractYoutubeId(t) === directVid);
    if (matched) {
      return [
        { ...matched, accuracyScore: 100 },
        ...tracks.filter((t) => t.id !== matched.id),
      ];
    }
  }

  const qNorm = normalizeText(query);
  if (!qNorm) return tracks;
  const tokens = qNorm.split(/\s+/).filter(Boolean);
  const queryWantsVariant = /\b(slowed|sped up|nightcore|8d|reverb|cover|remix|karaoke|instrumental|live)\b/i.test(qNorm);

  // Normalize popularity & real YouTube views across the pool so dominant viral hits always win ties
  const maxPop = Math.max(
    1,
    ...tracks.map((t) => t.popularity || 0)
  );
  const maxViews = Math.max(
    1,
    ...tracks.map((t) => t.viewCount || 0)
  );

  const scoreTrack = (t: Track, originalIndex: number): { raw: number; accuracy: number } => {
    const rawTitle = t.title.toLowerCase();
    const title = normalizeText(cleanTrackTitle(t.title));
    const artist = normalizeText(cleanArtistName(t.channel));
    const combined = `${title} ${artist}`;
    let score = 0;
    let matchPart = 0;

    if (title === qNorm) matchPart += 55;
    else if (title.startsWith(qNorm)) matchPart += 40;
    else if (title.includes(qNorm)) matchPart += 28;

    if (artist === qNorm) matchPart += 30;
    else if (artist.includes(qNorm)) matchPart += 18;

    let tokenHits = 0;
    for (const tok of tokens) {
      if (combined.includes(tok)) tokenHits++;
    }
    matchPart += (tokenHits / Math.max(1, tokens.length)) * 22;
    score += matchPart;

    // Demote educational talks, documentaries, reaction spam
    const isNonMusicTalk =
      /\b(ted-ed|tedx|ted talk|a&e|intervention|what causes|explained|documentary|lecture|restart your life|podcast|full movie|interview|reaction|tutorial|karaoke|8d audio|10 hours?|1 hour|ringtone|parody|tiktok compilation|spoken word|audiobook)\b/i.test(
        `${rawTitle} ${artist}`
      ) ||
      (/^(what|why|how)\s+/i.test(title) && t.duration > 300 && t.source === 'youtube');

    if (isNonMusicTalk) {
      score -= 120;
    }

    // Source credibility bonus
    if (t.source === 'spotify') {
      score += 24;
      score += Math.max(0, 8 - originalIndex * 0.4);
    } else if (t.source === 'deezer') {
      score += 18;
      score += Math.max(0, 6 - originalIndex * 0.35);
    } else if (t.source === 'youtube' && !isNonMusicTalk) {
      score += 12;
      score += Math.max(0, 10 - originalIndex * 0.8);
    }

    // STRONG YouTube viewCount + global popularity dominance!
    // Guarantees massive real hits (e.g. Ravyn Lenae 120M) ALWAYS beat obscure matches (e.g. Emei 3.4M)
    // and brings viral YouTube performances (e.g. Olivia Dean 19M) right to the top.
    if (!isNonMusicTalk) {
      if (t.spotifyPopularity && t.spotifyPopularity > 0) {
        score += (t.spotifyPopularity / 100) * 54;
      }
      if (t.viewCount && t.viewCount > 0) {
        const logV = Math.log10(Math.max(10, t.viewCount));
        const absViews = Math.min(48, Math.max(0, (logV - 3) * 9.2));
        const relViews = (t.viewCount / maxViews) * 44;
        score += absViews + relViews;
      } else if (t.popularity && t.popularity > 0) {
        // Fallback when viewCount is absent (kept modest so viral YT hits stay above obscure studio matches)
        const absPop = Math.min(16, Math.log10(Math.max(10, t.popularity)) * 2.5);
        const relPop = (t.popularity / maxPop) * 12;
        score += absPop + relPop;
      }
    }

    if (/\b(official audio|official music video|topic|vevo)\b/i.test(`${t.title} ${t.channel}`)) {
      score += 8;
    }
    const isVariant = /\b(slowed|sped up|nightcore|8d|reverb|karaoke|instrumental)\b/i.test(title);
    if (!queryWantsVariant && !isVariant) {
      score += 7;
    } else if (!queryWantsVariant && isVariant) {
      score -= 8;
    }
    if (t.duration >= 60 && t.duration <= 480) {
      score += 5;
    } else if (t.duration > 600) {
      score -= 28;
    } else if (t.duration > 0 && t.duration < 35) {
      score -= 15;
    }

    // Normalize composite accuracy score to clean 12..99 integer without penalizing tracks for having viewCount
    const ceiling = 215 + (t.spotifyPopularity && t.spotifyPopularity > 0 ? 50 : 0);
    const normScore = Math.max(0, score) / ceiling;
    const accuracy = Math.max(12, Math.min(99, Math.round(normScore * 99)));
    return { raw: score, accuracy };
  };

  const dedup = new Map<string, { track: Track; raw: number; accuracy: number }>();
  tracks.forEach((t, idx) => {
    const cleaned = splitAndCleanYoutubeTitle(t.title, t.channel);
    const normTrack: Track = {
      ...t,
      title: cleaned.title,
      channel: cleaned.artist || t.channel,
    };
    const scored = scoreTrack(normTrack, idx);
    // Slightly penalize compilation album covers so Bird's Eye / original single beats "Summer R&B"
    const compPenalty = isCompilationAlbum(normTrack.album) ? -14 : 0;
    const adjustedRaw = scored.raw + compPenalty;
    const dedupKey = queryWantsVariant
      ? `${normalizeText(normTrack.title)}::${normalizeText(cleanArtistName(normTrack.channel)).split(',')[0].trim()}`
      : canonicalTrackKey(normTrack.title, normTrack.channel);
    const existing = dedup.get(dedupKey);
    if (!existing) {
      dedup.set(dedupKey, {
        track: { ...normTrack, accuracyScore: scored.accuracy },
        raw: adjustedRaw,
        accuracy: scored.accuracy,
      });
    } else {
      // Merge richer metadata, ALWAYS preferring non-compilation studio album cover over compilation art!
      const best = adjustedRaw > existing.raw ? normTrack : existing.track;
      const other = adjustedRaw > existing.raw ? existing.track : normTrack;
      const bestIsComp = isCompilationAlbum(best.album);
      const otherIsComp = isCompilationAlbum(other.album);
      const preferOtherArt =
        (bestIsComp && !otherIsComp && Boolean(other.cover)) ||
        (other.source === 'spotify' && best.source !== 'spotify' && Boolean(other.cover)) ||
        (!best.cover && Boolean(other.cover));
      const merged: Track = {
        ...other,
        ...best,
        title: best.title,
        channel: best.channel,
        yt: best.yt || other.yt,
        url: best.url || other.url,
        aid: best.aid ?? other.aid,
        alid: preferOtherArt ? other.alid ?? best.alid : best.alid ?? other.alid,
        album: preferOtherArt ? other.album || best.album : best.album || other.album,
        cover: preferOtherArt ? other.cover : best.cover || other.cover,
        thumb: preferOtherArt ? other.thumb || other.cover : best.thumb || other.thumb,
        viewCount: Math.max(best.viewCount || 0, other.viewCount || 0) || undefined,
        spotifyPopularity: best.spotifyPopularity ?? other.spotifyPopularity,
        popularity: Math.max(best.popularity || 0, other.popularity || 0) || undefined,
        releaseDate: best.releaseDate || other.releaseDate,
        releaseTimestamp: best.releaseTimestamp || other.releaseTimestamp,
        accuracyScore: Math.max(scored.accuracy, existing.accuracy),
      };
      dedup.set(dedupKey, {
        track: merged,
        raw: Math.max(adjustedRaw, existing.raw),
        accuracy: Math.max(scored.accuracy, existing.accuracy),
      });
    }
  });

  return [...dedup.values()]
    .sort((a, b) => b.raw - a.raw)
    .map((x) => x.track);
}

/**
 * Sorts any track list safely by accuracy, YouTube viewCount, release date, or Spotify popularity.
 */
export function sortTracks(tracks: Track[], mode: SearchSortMode): Track[] {
  const copy = [...tracks];
  switch (mode) {
    case 'views':
      return copy.sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0) || (b.popularity || 0) - (a.popularity || 0));
    case 'newest':
      return copy.sort(
        (a, b) =>
          (b.releaseTimestamp || normalizeReleaseDate(b.releaseDate).timestamp) -
          (a.releaseTimestamp || normalizeReleaseDate(a.releaseDate).timestamp)
      );
    case 'oldest':
      return copy.sort((a, b) => {
        const ta = a.releaseTimestamp || normalizeReleaseDate(a.releaseDate).timestamp || Number.MAX_SAFE_INTEGER;
        const tb = b.releaseTimestamp || normalizeReleaseDate(b.releaseDate).timestamp || Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
    case 'popularity':
      return copy.sort(
        (a, b) =>
          (b.spotifyPopularity ?? Math.min(100, Math.round(Math.log10(Math.max(10, b.popularity || 10)) * 16))) -
          (a.spotifyPopularity ?? Math.min(100, Math.round(Math.log10(Math.max(10, a.popularity || 10)) * 16)))
      );
    case 'accuracy':
    default:
      return copy;
  }
}

/**
 * Generates personalized editorial mixes strictly from the user's listening profile and track pool.
 */
export function buildPersonalizedMixes(
  profile: TasteProfile,
  pool: Track[],
  history: HistoryEntry[],
  liked: Track[]
): PersonalizedMix[] {
  const uniqueTracks = (list: Track[]) => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const item of list) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  };

  const onRepeatTracks = uniqueTracks([
    ...[...history].sort((a, b) => (b.playCount || 1) - (a.playCount || 1)),
    ...liked,
    ...pool,
  ]).slice(0, 20);

  const topNames = profile.topArtists.slice(0, 3).map((a) => a.name);
  const artistSubtitle = topNames.length
    ? `Featuring ${topNames.join(', ')} and similar sounds`
    : 'Crafted dynamically from your listening taste';

  const chillTracks = uniqueTracks([
    ...pool.filter((t) => /chill|lofi|acoustic|night|soft|slow|love|ambient/i.test(`${t.title} ${t.album ?? ''}`)),
    ...liked,
    ...pool,
  ]).slice(0, 20);

  const focusTracks = uniqueTracks([
    ...pool.filter((t) => /focus|piano|instrumental|score|study|ambient|synth/i.test(`${t.title} ${t.album ?? ''}`)),
    ...pool.slice().reverse(),
  ]).slice(0, 20);

  const energyTracks = uniqueTracks([
    ...pool.filter((t) => /pop|rock|dance|remix|live|hip|rap|ener/i.test(`${t.title} ${t.album ?? ''}`)),
    ...pool,
  ]).slice(0, 20);

  const discoveryTracks = uniqueTracks(
    pool.filter((t) => !history.some((h) => h.id === t.id))
  ).slice(0, 20);

  const firstCover = (list: Track[], fallback = '') =>
    list.find((t) => t.cover || t.thumb)?.cover || list.find((t) => t.thumb)?.thumb || fallback;

  const mixes: PersonalizedMix[] = [
    {
      id: 'daily-horizon',
      title: 'Daily Taste Mix',
      subtitle: artistSubtitle,
      cover: firstCover(liked) || firstCover(pool),
      accentColor: '#d97706',
      mood: 'all',
      tracks: uniqueTracks([...liked.slice(0, 5), ...pool]).slice(0, 24),
    },
    {
      id: 'on-repeat',
      title: 'On Repeat',
      subtitle: 'Tracks you come back to most often',
      cover: firstCover(onRepeatTracks),
      accentColor: '#dc2626',
      mood: 'repeat',
      tracks: onRepeatTracks,
    },
    {
      id: 'late-night',
      title: 'Late Night Resonance',
      subtitle: 'Atmospheric & mellow picks tuned to your ear',
      cover: firstCover(chillTracks),
      accentColor: '#0284c7',
      mood: 'chill',
      tracks: chillTracks,
    },
    {
      id: 'deep-focus',
      title: 'Deep Focus Flow',
      subtitle: 'Steady rhythms & clean instrumentation',
      cover: firstCover(focusTracks),
      accentColor: '#10b981',
      mood: 'focus',
      tracks: focusTracks,
    },
  ];

  if (discoveryTracks.length >= 4) {
    mixes.push({
      id: 'fresh-discover',
      title: 'Fresh Discovery',
      subtitle: 'New songs matched to your favorite artists',
      cover: firstCover(discoveryTracks),
      accentColor: '#8b5cf6',
      mood: 'discover',
      tracks: discoveryTracks,
    });
  } else if (energyTracks.length >= 4) {
    mixes.push({
      id: 'sonic-pulse',
      title: 'High Energy Pulse',
      subtitle: 'Upbeat favorites and high-tempo cuts',
      cover: firstCover(energyTracks),
      accentColor: '#e11d48',
      mood: 'energize',
      tracks: energyTracks,
    });
  }

  return mixes.filter((m) => m.tracks.length > 0);
}

/**
 * Parses LRC format synced lyrics `[mm:ss.xx] Line text` with `[offset:ms]`
 * and multi-timestamp lines into exact time-ordered LyricLine entries.
 */
export function parseLrc(lrc: string): LyricLine[] {
  if (!lrc) return [];
  const lines: LyricLine[] = [];
  let offsetSec = 0;

  const offsetMatch = lrc.match(/\[offset:([+-]?\d+)\]/i);
  if (offsetMatch) {
    offsetSec = Number(offsetMatch[1]) / 1000;
  }

  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const raw of lrc.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(raw)) !== null) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const msStr = (match[3] || '0').padEnd(3, '0').slice(0, 3);
      const ms = Number(msStr) / 1000;
      timestamps.push(Math.max(0, min * 60 + sec + ms - offsetSec));
    }
    if (!timestamps.length) continue;
    const text = raw.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
    if (!text) continue;
    for (const time of timestamps) {
      lines.push({ time, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export const STARTER_TASTE_ARTISTS: ArtistSummary[] = [
  { id: 'The Weeknd', name: 'The Weeknd', pic: '' },
  { id: 'Ravyn Lenae', name: 'Ravyn Lenae', pic: '' },
  { id: 'Daft Punk', name: 'Daft Punk', pic: '' },
  { id: 'Arctic Monkeys', name: 'Arctic Monkeys', pic: '' },
  { id: 'Tame Impala', name: 'Tame Impala', pic: '' },
  { id: 'Coldplay', name: 'Coldplay', pic: '' },
  { id: 'Billie Eilish', name: 'Billie Eilish', pic: '' },
  { id: 'Eminem', name: 'Eminem', pic: '' },
  { id: 'Linkin Park', name: 'Linkin Park', pic: '' },
  { id: 'Taylor Swift', name: 'Taylor Swift', pic: '' },
  { id: 'Queen', name: 'Queen', pic: '' },
  { id: 'Radiohead', name: 'Radiohead', pic: '' },
];

export function filterMixesByMood(mixes: PersonalizedMix[], mood: MoodFilter): PersonalizedMix[] {
  if (mood === 'all') return mixes;
  const matched = mixes.filter((m) => m.mood === mood);
  return matched.length ? matched : mixes;
}
