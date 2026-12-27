import React from 'react';
import { useSteady } from '../utils/extras';
import { ArtworkImage } from './MediaElements';
import { fetchRelatedTracks } from '../utils/api';
import type { Track } from '../types/music';

const uniq = (l: Track[]) => [...new Map(l.map((t) => [t.id, t])).values()];
const COLORS = ['#f4a261', '#8ecae6', '#e5989b', '#b7e4a7', '#cdb4ff', '#ffd166'];
type Mix = { name: string; note: string; seed: Track; known: Track[]; fresh?: boolean };

export const MadeForYou: React.FC = () => {
  const { history, liked, playList } = useSteady();
  const skipped = new Set(history.filter((h) => h.skippedEarly).map((h) => h.id));
  const mine = uniq([...liked, ...history]).filter((t) => !skipped.has(t.id));
  if (!mine.length) return null;

  // Taste score: plays and likes count in favour of an artist
  const score = new Map<string, number>();
  history.forEach((h) => !h.skippedEarly && score.set(h.channel, (score.get(h.channel) || 0) + h.playCount));
  liked.forEach((t) => score.set(t.channel, (score.get(t.channel) || 0) + 3));
  const top = [...score].sort((a, b) => b[1] - a[1]).map(([a]) => a).slice(0, 4);

  const hour = new Date().getHours();
  const part = hour < 5 ? 'late night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  const sameTime = history.filter((h) => !h.skippedEarly && Math.abs(new Date(h.playedAt).getHours() - hour) <= 3);
  const mixes: Mix[] = [
    { name: 'Daylist', note: `Your ${part} sound`, seed: sameTime[0] || mine[0], known: sameTime },
    { name: 'Discover', note: 'Songs you have not played', seed: mine[0], known: [], fresh: true },
    ...top.map((a, i) => {
      const known = mine.filter((t) => t.channel === a);
      return { name: `Daily Mix ${i + 1}`, note: a.replace(/ - Topic$/, ''), seed: known[0], known };
    }),
  ].filter((m) => m.seed);

  const play = async (m: Mix) => {
    const heard = new Set(mine.map((t) => t.id));
    const more = await fetchRelatedTracks(m.seed, 40).catch(() => [] as Track[]);
    const nice = (t: Track) => !!t.cover || !t.thumb.includes('ytimg');
    if (m.fresh) more.sort((a, b) => Number(nice(b)) - Number(nice(a)));
    const list = uniq([...m.known.slice(0, 15), ...more.filter((t) => !skipped.has(t.id) && !(m.fresh && heard.has(t.id)))]);
    if (list.length) playList(list, 0);
  };

  const row = (title: string, cards: React.ReactNode) => (
    <section className="space-y-3">
      <h2 className="text-xl md:text-2xl font-extrabold text-white">{title}</h2>
      <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x">{cards}</div>
    </section>
  );
  const card = (m: Mix, color: string) => {
    let art = uniq([m.seed, ...m.known, ...mine]).slice(0, 4);
    if (art.length < 4) art = [m.seed];
    return (
      <button key={m.name} type="button" onClick={() => void play(m)} className="group w-32 md:w-40 shrink-0 text-left">
        <span className={`relative grid aspect-square overflow-hidden rounded-lg shadow-2xl bg-white/5 ${art.length > 1 ? 'grid-cols-2' : ''}`}>
          {art.map((t) => <ArtworkImage key={t.id} src={t.cover || t.thumb} alt="" rounded="none" className="w-full h-full aspect-square" />)}
          <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
          <span className="absolute left-0 bottom-2.5 border-l-4 pl-2 text-base font-extrabold text-white" style={{ borderColor: color }}>{m.name}</span>
        </span>
        <span className="mt-2 block text-xs text-zinc-400 line-clamp-2">{m.note}</span>
      </button>
    );
  };

  return (
    <>
      {row('Made for you', mixes.map((m, i) => card(m, COLORS[i % 6])))}
    </>
  );
};
