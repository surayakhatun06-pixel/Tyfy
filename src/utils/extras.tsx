import React, { useEffect, useState } from 'react';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage } from '../components/MediaElements';
import type { Track } from '../types/music';

// Home stays the same until the page is reloaded
let snap: any = null;
export function useSteady() {
  const m = useMusic();
  if (!snap && m.history.length) snap = { history: m.history, tasteProfile: m.tasteProfile };
  return { ...m, ...snap } as typeof m;
}

// Pinned songs: saved until unpinned
const read = (): Track[] => { try { return JSON.parse(localStorage.getItem('tyshi_pins') || '[]'); } catch { return []; } };
export function togglePin(t: Track) {
  const p = read();
  const next = p.some((x) => x.id === t.id) ? p.filter((x) => x.id !== t.id) : [...p, t];
  try { localStorage.setItem('tyshi_pins', JSON.stringify(next)); } catch { /* storage full */ }
  window.dispatchEvent(new Event('tyshi-pins'));
}
export function usePins() {
  const [pins, set] = useState(read);
  useEffect(() => {
    const on = () => set(read());
    window.addEventListener('tyshi-pins', on);
    return () => window.removeEventListener('tyshi-pins', on);
  }, []);
  return pins;
}
export const PinnedList: React.FC = () => {
  const pins = usePins();
  const { playTrack } = useMusic();
  if (!pins.length) return null;
  return (
    <div className="px-3 py-2 shrink-0 max-h-52 overflow-y-auto">
      <h3 className="text-sm font-bold text-white pb-1">Pinned</h3>
      {pins.map((t) => (
        <div key={t.id} className="flex items-center gap-2 py-1">
          <button type="button" onClick={() => playTrack(t)} className="flex-1 min-w-0 flex items-center gap-2 text-left">
            <ArtworkImage src={t.cover || t.thumb} alt="" className="w-9 h-9 shrink-0" />
            <span className="truncate text-xs font-semibold text-white">{t.title}</span>
          </button>
          <button type="button" onClick={() => togglePin(t)} className="text-xs text-zinc-300 hover:text-white">Unpin</button>
        </div>
      ))}
    </div>
  );
};

// Parts of a video that are not music (from SponsorBlock), so lyrics can ignore them
export function useLyricClock(videoId?: string) {
  const [cuts, set] = useState<[number, number][]>([]);
  useEffect(() => {
    set([]);
    if (!videoId) return;
    let on = true;
    fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${videoId}&category=music_offtopic`)
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => on && set(d.map((x: any) => x.segment).sort((a: number[], b: number[]) => a[0] - b[0])))
      .catch(() => {});
    return () => { on = false; };
  }, [videoId]);
  return {
    cuts,
    toSong: (t: number) => t - cuts.reduce((n, [a, b]) => n + Math.max(0, Math.min(t, b) - a), 0),
    toVideo: (s: number) => cuts.reduce((t, [a, b]) => (t >= a ? t + b - a : t), s),
  };
}

// Drag rows sideways with the mouse
export function useDragScroll() {
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const row = (e.target as HTMLElement).closest?.('.no-scrollbar') as HTMLElement | null;
      if (!row || e.pointerType !== 'mouse' || e.button !== 0 || row.scrollWidth <= row.clientWidth) return;
      const x = e.clientX, left = row.scrollLeft;
      let dragged = false;
      const move = (ev: PointerEvent) => {
        if (Math.abs(ev.clientX - x) > 5) dragged = true;
        if (dragged) row.scrollLeft = left - (ev.clientX - x);
      };
      const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      const up = () => {
        window.removeEventListener('pointermove', move);
        if (dragged) {
          window.addEventListener('click', stop, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', stop, true), 50);
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up, { once: true });
    };
    const noGhost = (e: Event) => { if ((e.target as HTMLElement).closest?.('.no-scrollbar')) e.preventDefault(); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('dragstart', noGhost);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('dragstart', noGhost); };
  }, []);
}
