import React, { useEffect, useState } from 'react';
import { Heart, ListMusic, Trash2 } from 'lucide-react';
import type { Track } from '../types/music';
import { cleanArtistName, cleanTrackTitle } from '../utils/tasteEngine';
import { fetchArtistBio, fetchRelatedTracks } from '../utils/api';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage } from './MediaElements';

export const RightPanel: React.FC = () => {
  const {
    currentTrack,
    queue,
    queueIndex,
    rightPanelTab,
    setRightPanelTab,
    isLiked,
    toggleLike,
    isFollowed,
    toggleFollow,
    jumpToQueueIndex,
    removeFromQueue,
    playNextInQueue,
    setFullScreenOpen,
    navigate,
  } = useMusic();

  const [similar, setSimilar] = useState<Track[]>([]);
  const [bio, setBio] = useState<{ banner?: string; bio?: string } | null>(null);

  useEffect(() => {
    if (!currentTrack) {
      setSimilar([]);
      setBio(null);
      return;
    }
    let active = true;
    void fetchRelatedTracks(currentTrack).then((res) => {
      if (active) setSimilar(res.slice(0, 8));
    });
    void fetchArtistBio(currentTrack.channel).then((b) => {
      if (active) setBio(b);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.id]);

  return (
    <aside className="hidden xl:flex flex-col w-80 shrink-0 rounded-2xl bg-[#121218] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.08]">
        <h2 className="font-display text-sm font-bold text-white truncate">
          {rightPanelTab === 'queue' ? 'Queue' : currentTrack?.album || 'Now Playing'}
        </h2>
        <button
          type="button"
          onClick={() => setRightPanelTab(rightPanelTab === 'queue' ? 'now' : 'queue')}
          aria-label="Toggle queue view"
          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
            rightPanelTab === 'queue'
              ? 'bg-white text-zinc-950'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <ListMusic className="w-4 h-4" />
        </button>
      </div>

      {!currentTrack ? (
        <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-zinc-500">
          Pick a song to see live track details, similar recommendations, and your queue.
        </div>
      ) : rightPanelTab === 'queue' ? (
        <div className="flex-1 overflow-y-auto tyshi-scroll p-3 space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-400 px-1">Now playing</div>
            <div className="flex items-center gap-3 p-2 rounded-xl bg-white/10">
              <ArtworkImage src={currentTrack.cover || currentTrack.thumb} alt={currentTrack.title} className="w-10 h-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--acc)] truncate">{cleanTrackTitle(currentTrack.title)}</div>
                <div className="text-[11px] text-zinc-400 truncate">{cleanArtistName(currentTrack.channel)}</div>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-400 px-1">Next up</div>
            {queue.slice(queueIndex + 1).length === 0 ? (
              <div className="px-2 py-4 text-xs text-zinc-500">
                Queue is empty. Auto-next will continue with taste-matched songs.
              </div>
            ) : (
              queue.slice(queueIndex + 1, queueIndex + 30).map((t, idx) => {
                const realIdx = queueIndex + 1 + idx;
                return (
                  <div
                    key={`${t.id}-${realIdx}`}
                    className="group flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/[0.06] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => jumpToQueueIndex(realIdx)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                    >
                      <ArtworkImage src={t.cover || t.thumb} alt={t.title} className="w-9 h-9 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-zinc-100 truncate">{cleanTrackTitle(t.title)}</div>
                        <div className="text-[11px] text-zinc-400 truncate">{cleanArtistName(t.channel)}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFromQueue(realIdx)}
                      aria-label={`Remove ${t.title} from queue`}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto tyshi-scroll p-4 space-y-5">
          <button
            type="button"
            onClick={() => setFullScreenOpen(true)}
            className="w-full block rounded-2xl overflow-hidden shadow-2xl group"
          >
            <ArtworkImage
              src={currentTrack.cover || currentTrack.thumb}
              alt={currentTrack.title}
              rounded="2xl"
              className="w-full aspect-square group-hover:scale-[1.02] transition-transform duration-300"
            />
          </button>

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => setFullScreenOpen(true)}
                className="text-left font-display text-lg font-bold text-white leading-snug hover:underline block"
              >
                {cleanTrackTitle(currentTrack.title)}
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate({
                    type: 'artist',
                    id: String(currentTrack.aid || ''),
                    name: cleanArtistName(currentTrack.channel),
                  })
                }
                className="text-xs text-zinc-400 hover:text-white hover:underline mt-0.5 block truncate"
              >
                {cleanArtistName(currentTrack.channel)}
              </button>
            </div>
            <button
              type="button"
              onClick={() => toggleLike(currentTrack)}
              aria-label="Like current track"
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                isLiked(currentTrack) ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${isLiked(currentTrack) ? 'fill-current' : ''}`} />
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[#1a1a23] border border-white/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {cleanArtistName(currentTrack.channel)}
              </div>
              <div className="text-[11px] text-zinc-400">Main Artist</div>
            </div>
            <button
              type="button"
              onClick={() =>
                toggleFollow({
                  id: currentTrack.aid || '',
                  name: cleanArtistName(currentTrack.channel),
                  pic: currentTrack.cover || currentTrack.thumb,
                })
              }
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors shrink-0 ${
                isFollowed(currentTrack.channel)
                  ? 'border-[var(--acc)] text-[var(--acc)]'
                  : 'border-white/20 text-white hover:border-white'
              }`}
            >
              {isFollowed(currentTrack.channel) ? 'Following' : 'Follow'}
            </button>
          </div>

          {bio?.bio && (
            <div className="rounded-xl bg-[#1a1a23] border border-white/[0.08] overflow-hidden">
              {bio.banner && (
                <img
                  src={`/api/proxy?url=${encodeURIComponent(bio.banner)}`}
                  alt={currentTrack.channel}
                  referrerPolicy="no-referrer"
                  className="w-full h-24 object-cover opacity-80"
                />
              )}
              <div className="p-3.5 space-y-1.5">
                <div className="text-xs font-semibold text-white">About the artist</div>
                <p className="text-xs text-zinc-400 leading-relaxed line-clamp-4">{bio.bio}</p>
              </div>
            </div>
          )}

          {similar.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-300">Similar tracks</div>
              <div className="space-y-1">
                {similar.slice(0, 5).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => playNextInQueue(s)}
                    className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/[0.06] text-left transition-colors"
                  >
                    <ArtworkImage src={s.cover || s.thumb} alt={s.title} className="w-9 h-9 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-zinc-100 truncate">{cleanTrackTitle(s.title)}</div>
                      <div className="text-[11px] text-zinc-400 truncate">{cleanArtistName(s.channel)}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
