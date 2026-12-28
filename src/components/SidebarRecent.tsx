import React from 'react';
import { ArtworkImage } from './MediaElements';
import { useMusic } from '../context/MusicContext';

export const SidebarRecent: React.FC = () => {
  const { history, playTrack, playlists, followed } = useMusic();
  return (
    <div className="pt-4">
      {!Object.keys(playlists).length && <p className="px-2 pb-3 text-xs text-zinc-400">No playlists yet. Press Customize to make one.</p>}
      {!followed.length && <p className="px-2 pb-3 text-xs text-zinc-400">Artists you follow will show here.</p>}
      <h3 className="px-2 pb-1 text-sm font-bold text-white">Recently played</h3>
      {history.slice(0, 12).map((t) => (
        <button key={t.id} type="button" onClick={() => playTrack(t)} className="w-full flex items-center gap-2.5 p-2 rounded-md text-left hover:bg-white/10">
          <ArtworkImage src={t.cover || t.thumb} alt="" className="w-10 h-10 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold text-white">{t.title}</span>
            <span className="block truncate text-xs text-zinc-400">{t.channel}</span>
          </span>
        </button>
      ))}
    </div>
  );
};
