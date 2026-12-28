import React, { useEffect, useState } from 'react';
import { Check, EyeOff, Heart, ListPlus, MoreHorizontal, Music2, Play, Plus } from 'lucide-react';
import type { Track } from '../types/music';
import {
  cleanArtistName,
  cleanTrackTitle,
  extractYoutubeId,
  formatDuration,
  formatViewCount,
  upgradeImageQuality,
} from '../utils/tasteEngine';
import { prefetchBatchTracks, proxyImageUrl } from '../utils/api';
import { useMusic } from '../context/MusicContext';

export const ArtworkImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  rounded?: 'full' | 'md' | 'lg' | 'xl' | '2xl' | 'none';
}> = ({ src, alt, className = '', rounded = 'lg' }) => {
  const [useRawFallback, setUseRawFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const upgraded = upgradeImageQuality(src);
  const raw = src || '';
  const candidate = useRawFallback ? raw : upgraded || raw;
  const resolved = candidate ? proxyImageUrl(candidate) : '';

  useEffect(() => {
    setUseRawFallback(false);
    setFailed(false);
  }, [src]);

  const radiusClass =
    rounded === 'full'
      ? 'rounded-full'
      : rounded === 'none'
        ? ''
        : rounded === 'md'
          ? 'rounded-md'
          : rounded === 'xl'
            ? 'rounded-xl'
            : rounded === '2xl'
              ? 'rounded-2xl'
              : 'rounded-lg';

  if (!resolved || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900 text-zinc-500 ${radiusClass} ${className}`}
        aria-label={alt}
      >
        <Music2 className="w-1/3 h-1/3 opacity-70" />
      </div>
    );
  }

  return (
    <img
      key={resolved}
      src={resolved.replace(/(=|%3D)w(600|800|1200)-h(600|800|1200)/, '$1w400-h400').replace('1000x1000', '500x500').replace('maxresdefault', 'hqdefault')}
      decoding="async"
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        if (!useRawFallback && raw && upgraded && raw !== upgraded) {
          setUseRawFallback(true);
        } else {
          setFailed(true);
        }
      }}
      className={`object-cover bg-zinc-900 ${radiusClass} ${className}`}
    />
  );
};

export const TrackActionMenu: React.FC<{
  track: Track;
  onClose: () => void;
  anchorRect?: DOMRect | null;
}> = ({ track, onClose }) => {
  const {
    playlists,
    isLiked,
    toggleLike,
    playNextInQueue,
    addToQueue,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    createPlaylist,
    hideTrack,
    navigate,
  } = useMusic();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (createPlaylist(newName)) {
      addTrackToPlaylist(newName.trim(), track);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 p-4 border-b border-white/10">
          <ArtworkImage src={track.cover || track.thumb} alt={track.title} className="w-12 h-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-sm text-white truncate">{track.title}</div>
            <div className="text-xs text-zinc-400 truncate">{cleanArtistName(track.channel)}</div>
          </div>
        </div>

        <div className="p-2 flex flex-col gap-0.5 max-h-[60vh] overflow-y-auto tyshi-scroll">
          <button
            type="button"
            onClick={() => {
              playNextInQueue(track);
              onClose();
            }}
            className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors"
          >
            Play next
          </button>
          <button
            type="button"
            onClick={() => {
              addToQueue(track);
              onClose();
            }}
            className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors"
          >
            Add to queue
          </button>
          <button
            type="button"
            onClick={() => {
              toggleLike(track);
              onClose();
            }}
            className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors"
          >
            {isLiked(track) ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
          </button>

          {track.aid && (
            <button
              type="button"
              onClick={() => {
                navigate({ type: 'artist', id: String(track.aid), name: cleanArtistName(track.channel) });
                onClose();
              }}
              className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors"
            >
              Go to artist
            </button>
          )}
          {track.alid && (
            <button
              type="button"
              onClick={() => {
                navigate({ type: 'album', id: String(track.alid) });
                onClose();
              }}
              className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors"
            >
              Go to album
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              hideTrack(track);
              onClose();
            }}
            className="w-full flex items-center gap-2 text-left px-3 py-2.5 rounded-lg text-sm text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors"
          >
            <EyeOff className="w-4 h-4 shrink-0" />
            <span>Not interested</span>
          </button>

          <div className="my-1 border-t border-white/10" />
          <div className="px-3 py-1.5 text-xs font-medium text-zinc-400">Save to playlist</div>

          {Object.entries(playlists).map(([plName, items]) => {
            const inPl = items.some((x) => x.id === track.id);
            return (
              <button
                key={plName}
                type="button"
                onClick={() => {
                  if (inPl) removeTrackFromPlaylist(plName, track.id);
                  else addTrackToPlaylist(plName, track);
                  onClose();
                }}
                className="w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ListPlus className={`w-4 h-4 shrink-0 ${inPl ? 'text-[var(--acc)]' : 'text-zinc-400'}`} />
                  <span className="truncate">{plName}</span>
                </span>
                {inPl && (
                  <span className="w-5 h-5 rounded-full bg-white text-zinc-950 flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}

          {creating ? (
            <form onSubmit={handleCreate} className="p-2 flex gap-2">
              <input
                type="text"
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Playlist name"
                className="flex-1 bg-zinc-800 border border-white/15 rounded-lg px-3 py-1.5 text-sm text-white outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-semibold text-xs whitespace-nowrap"
              >
                Create
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="w-full flex items-center gap-2 text-left px-3 py-2.5 rounded-lg text-sm text-emerald-400 hover:bg-white/10 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New playlist</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const TrackRow: React.FC<{
  track: Track;
  index: number;
  onPlay: () => void;
  showAlbum?: boolean;
  hideIndex?: boolean;
  showMetrics?: boolean;
  extraRight?: React.ReactNode;
}> = ({ track, index, onPlay, showAlbum = true, hideIndex = false, showMetrics = false, extraRight }) => {
  const { currentTrack, isPlaying, isLiked, toggleLike, navigate } = useMusic();
  const [menuOpen, setMenuOpen] = useState(false);
  const active = currentTrack?.id === track.id;
  const liked = isLiked(track);
  const viewsText = track.viewCount ? formatViewCount(track.viewCount) : '';
  const yearText = track.releaseDate ? track.releaseDate.slice(0, 4) : '';

  const handlePrefetch = () => {
    const vid = extractYoutubeId(track);
    if (vid) void prefetchBatchTracks([{ id: vid, title: track.title, artist: cleanArtistName(track.channel) }]);
  };

  const gridCols = hideIndex
    ? showAlbum
      ? 'grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] max-md:grid-cols-[minmax(0,1fr)_auto]'
      : 'grid-cols-[minmax(0,1fr)_auto]'
    : showAlbum
      ? 'grid-cols-[28px_minmax(0,1.5fr)_minmax(0,1fr)_auto] max-md:grid-cols-[minmax(0,1fr)_auto]'
      : 'grid-cols-[28px_minmax(0,1fr)_auto] max-md:grid-cols-[minmax(0,1fr)_auto]';

  return (
    <>
      <div
        onMouseEnter={handlePrefetch}
        className={`tyshi-row group grid items-center gap-3 px-2.5 py-1.5 rounded-xl transition-colors ${gridCols} ${
          active ? 'bg-white/10' : 'hover:bg-white/[0.06]'
        }`}
      >
        {/* Index / Play / Equalizer */}
        {!hideIndex && (
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${track.title}`}
            className="max-md:hidden w-7 h-7 flex items-center justify-center text-sm text-zinc-400 font-mono-nums"
          >
            {active ? (
              <span className={`eq-bars h-3.5 flex items-end gap-[2px] ${isPlaying ? '' : 'paused'}`}>
                <span />
                <span />
                <span />
              </span>
            ) : (
              <>
                <span className="group-hover:hidden">{index + 1}</span>
                <Play className="w-4 h-4 hidden group-hover:block text-white fill-white" />
              </>
            )}
          </button>
        )}

        {/* Title & Artist */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${track.title} by ${cleanArtistName(track.channel)}`}
            className="relative shrink-0 w-11 h-11 rounded-lg overflow-hidden"
          >
            <ArtworkImage src={track.cover || track.thumb} alt={track.title} className="w-11 h-11" />
            {hideIndex && active && (
              <span className="absolute inset-0 bg-black/55 flex items-center justify-center">
                <span className={`eq-bars h-3.5 flex items-end gap-[2px] ${isPlaying ? '' : 'paused'}`}>
                  <span />
                  <span />
                  <span />
                </span>
              </span>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onPlay}
              className={`block w-full text-left text-sm font-medium truncate transition-colors ${
                active ? 'text-[var(--acc)]' : 'text-zinc-100 hover:underline'
              }`}
            >
              {cleanTrackTitle(track.title)}
            </button>
            <div className="text-xs text-zinc-400 truncate mt-0.5 flex items-center gap-1.5">
              {track.aid ? (
                <button
                  type="button"
                  onClick={() =>
                    navigate({ type: 'artist', id: String(track.aid), name: cleanArtistName(track.channel) })
                  }
                  className="hover:text-zinc-200 hover:underline truncate"
                >
                  {cleanArtistName(track.channel)}
                </button>
              ) : (
                <span className="truncate">{cleanArtistName(track.channel)}</span>
              )}
              {showMetrics && viewsText && (
                <span className="text-[11px] text-zinc-400/90 tabular-nums shrink-0">
                  · {viewsText} views
                </span>
              )}
              {showMetrics && yearText && (
                <span className="max-sm:hidden text-[11px] text-zinc-500 tabular-nums shrink-0">
                  · {yearText}
                </span>
              )}
              {track.duration > 0 && (
                <span className="md:hidden text-zinc-500 font-mono-nums shrink-0">
                  · {formatDuration(track.duration)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Album */}
        {showAlbum && (
          <div className="max-md:hidden min-w-0 text-xs text-zinc-400 truncate">
            {track.alid ? (
              <button
                type="button"
                onClick={() => navigate({ type: 'album', id: String(track.alid) })}
                className="hover:text-zinc-200 hover:underline truncate max-w-full"
              >
                {track.album}
              </button>
            ) : (
              <span className="truncate">{track.album || '—'}</span>
            )}
          </div>
        )}

        {/* Controls & Duration */}
        <div className="flex items-center justify-end gap-1.5">
          {extraRight}
          <button
            type="button"
            onClick={() => toggleLike(track)}
            aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full transition-colors ${
              liked
                ? 'text-[var(--acc)]'
                : 'text-zinc-400 opacity-0 group-hover:opacity-100 max-md:opacity-100 hover:text-white'
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <span className="max-md:hidden text-xs text-zinc-400 font-mono-nums w-11 text-right">
            {formatDuration(track.duration)}
          </span>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={`More options for ${track.title}`}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white transition-colors"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {menuOpen && <TrackActionMenu track={track} onClose={() => setMenuOpen(false)} />}
    </>
  );
};

export const MediaCard: React.FC<{
  title: string;
  subtitle: string;
  cover?: string;
  round?: boolean;
  compactShelf?: boolean;
  onOpen: () => void;
  onPlay?: () => void;
  prefetchTrack?: Track;
}> = ({ title, subtitle, cover, round = false, compactShelf = false, onOpen, onPlay, prefetchTrack }) => {
  const handleHover = () => {
    if (!prefetchTrack) return;
    const vid = extractYoutubeId(prefetchTrack);
    if (vid) void prefetchBatchTracks([{ id: vid, title: prefetchTrack.title, artist: cleanArtistName(prefetchTrack.channel) }]);
  };

  return (
    <div
      onMouseEnter={handleHover}
      className={`group relative flex flex-col min-w-0 p-2 md:p-3 rounded-lg hover:bg-white/[0.08] transition-colors ${
        compactShelf ? 'w-[156px] sm:w-[176px] md:w-auto shrink-0' : ''
      }`}
    >
      <div
        className={`relative aspect-square w-full mb-2 overflow-hidden bg-zinc-900/90 ${
          round ? 'rounded-full shadow-lg shadow-black/50' : 'rounded-md shadow-lg shadow-black/50'
        }`}
      >
        <button
          type="button"
          onClick={onOpen}
          aria-label={title}
          className="w-full h-full block"
        >
          <ArtworkImage
            src={cover}
            alt={title}
            rounded={round ? 'full' : 'lg'}
            className="w-full h-full transition-transform duration-300 group-hover:scale-[1.04]"
          />
        </button>
        {onPlay && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            aria-label={`Play ${title}`}
            className="absolute right-2 bottom-2 w-10 h-10 md:w-12 md:h-12 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl shadow-black/60 opacity-0 translate-y-2 focus-visible:opacity-100 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 hover:scale-105"
          >
            <Play className="w-3.5 h-3.5 md:w-4 md:h-4 fill-current translate-x-[0.5px]" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onOpen}
        className={`font-bold text-[13px] md:text-sm text-white truncate hover:underline leading-snug ${
          round ? 'text-center' : 'text-left'
        }`}
      >
        {cleanTrackTitle(title)}
      </button>
      {subtitle && (
        <div
          className={`text-[11px] text-zinc-400 mt-0.5 truncate leading-tight ${
            round ? 'text-center' : 'text-left'
          }`}
        >
          {subtitle}
        </div>
      )}
    </div>
  );
};
