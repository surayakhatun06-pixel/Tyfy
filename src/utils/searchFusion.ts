import type { Track } from '../types/music';

/** One ranked list per source. Catalogue lists know the real song; video lists are only extra matches. */
export interface SourceList {
  tracks: Track[];
  weight: number;
  catalog?: boolean;
}

const VERSION = /\b(karaoke|slowed|reverb|sped ?up|nightcore|8d|cover|instrumental|remix|mashup|live|acoustic|reaction|loop|bass boosted|lofi|1 ?hour)\b/i;

const norm = (v: string) =>
  v.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const artistOf = (channel: string) =>
  norm((channel || '').replace(/\s*-\s*topic$|vevo$|\bofficial\b/gi, '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]);

function titleOf(t: Track): string {
  let s = (t.title || '')
    .replace(/[([][^)\]]*\b(feat|ft|official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|from)\b[^)\]]*[)\]]/gi, ' ')
    .replace(/\s(feat|ft)\.? .*$/i, '');
  const [head, ...rest] = s.split(' - ');
  if (rest.length && artistOf(t.channel) && norm(head).includes(artistOf(t.channel))) s = rest.join(' ');
  return norm(s);
}

/** True when the two words differ by at most one typo. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

/** A video can stand in for a song only if it is about as long. */
export function sameLength(a?: number, b?: number): boolean {
  return !a || !b || Math.abs(a - b) <= Math.max(20, a * 0.12);
}

/** 0 to 100: how widely a song is actually listened to, from whichever source knows. */
function popularityOf(t: Track): number {
  const views = t.viewCount ? (Math.log10(t.viewCount) - 4) * 20 : 0;
  const streams = t.spotifyPopularity ?? 0;
  const deezer = t.source !== 'youtube' && (t.popularity ?? 0) <= 1_000_000 ? (t.popularity ?? 0) / 10_000 : 0;
  return Math.max(0, Math.min(100, Math.max(views, streams, deezer)));
}

/**
 * Merges the sources into one list. A song scores for matching the words typed and for
 * being ranked high by several sources; altered versions sink unless asked for.
 */
export function fuseSearch(query: string, lists: SourceList[]): Track[] {
  const q = norm(query);
  const words = q.split(' ').filter(Boolean);
  const wantsVersion = VERSION.test(query);
  const groups = new Map<string, { items: Track[]; agree: number; catalog: boolean }>();

  for (const list of lists) {
    const counted = new Set<string>();
    list.tracks.forEach((t, rank) => {
      const key = `${titleOf(t)}|${artistOf(t.channel)}`;
      const g = groups.get(key) ?? { items: [], agree: 0, catalog: false };
      g.items.push(t);
      g.catalog ||= Boolean(list.catalog);
      if (!counted.has(key)) g.agree += list.weight / (10 + rank); // reciprocal rank fusion
      counted.add(key);
      groups.set(key, g);
    });
  }

  const scored = [...groups.values()].map((g) => {
    const first = g.items[0];
    const playable = g.items.find((t) => t.yt && sameLength(first.duration, t.duration));
    const views = Math.max(...g.items.map((t) => t.viewCount || 0));
    const track: Track = {
      ...first,
      yt: first.yt || playable?.yt,
      url: first.yt ? first.url : playable?.url || first.url,
      cover: first.cover || g.items.find((t) => t.cover)?.cover || '',
      viewCount: views || undefined,
    };
    const title = titleOf(first);
    const artist = artistOf(first.channel);
    const have = norm(`${first.title} ${first.channel}`).split(' ');
    const covered = words.filter((w, i) =>
      have.some((h) => near(w, h) || (i === words.length - 1 && h.startsWith(w)))
    ).length;
    let score = words.length ? (covered / words.length) * 200 : 0;
    if (title === q || `${title} ${artist}` === q || `${artist} ${title}` === q) score += 35;
    else if (title.startsWith(q)) score += 12;
    if (artist === q) score += 30;
    score += g.agree * 100 + Math.max(...g.items.map(popularityOf)) * 1.2;
    if (VERSION.test(first.title)) score += wantsVersion ? 80 : -55;
    if (!g.catalog) score -= 20;
    return { track, score };
  });

  return scored.sort((a, b) => b.score - a.score).map((s) => s.track);
}
