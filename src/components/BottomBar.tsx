import React from 'react';
import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { cleanArtistName, cleanTrackTitle, formatDuration } from '../utils/tasteEngine';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage } from './MediaElements';

export const BottomBar: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    isLiked,
    toggleLike,
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    setFullScreenOpen,
    floatingOpen,
    setFloatingOpen,
    rightPanelTab,
    setRightPanelTab,
  } = useMusic();

  const seekPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = (muted ? 0 : volume) * 100;

  return (
    <div className="shrink-0 z-30 bg-[#0b0b0f]/95 border-t border-white/[0.08] md:bg-transparent md:border-t-0 md:px-2.5 md:pb-2.5 relative">
      {/* Mobile Interactive Thin Progress Line */}
      {currentTrack && (
        <div
          className="md:hidden h-[3px] w-full bg-white/10 relative cursor-pointer"
          onClick={(e) => {
            if (duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            seekTo(ratio * duration);
          }}
        >
          <div
            className="h-full bg-[var(--acc)] transition-[width] duration-150"
            style={{ width: `${seekPct}%` }}
          />
        </div>
      )}

      {/* Mobile Compact Spotify-Style Mini Player Strip with Extended Controls */}
      <div
        data-testid="mobile-mini-player"
        className="md:hidden px-3 h-14 flex items-center justify-between gap-2"
      >
        {currentTrack ? (
          <>
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setFullScreenOpen(true)}
                aria-label="Open full screen audio player"
                className="shrink-0 rounded-lg overflow-hidden hover:opacity-90 transition-opacity"
              >
                <ArtworkImage
                  src={currentTrack.cover || currentTrack.thumb}
                  alt={currentTrack.title}
                  className="w-10 h-10"
                />
              </button>
              <button
                type="button"
                onClick={() => setFullScreenOpen(true)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="text-[13px] font-semibold text-white truncate">
                  {cleanTrackTitle(currentTrack.title)}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {cleanArtistName(currentTrack.channel)}
                </div>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                aria-label={isLiked(currentTrack) ? 'Unlike song' : 'Like song'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                  isLiked(currentTrack) ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLiked(currentTrack) ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                onClick={prevTrack}
                aria-label="Previous track"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-md mx-0.5"
              >
                {isLoadingAudio ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void nextTrack()}
                aria-label="Next track"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => setFloatingOpen(!floatingOpen)}
                aria-label="Floating mini player"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                  floatingOpen ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setFullScreenOpen(true)}
                aria-label="Expand player"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <div className="text-xs text-zinc-500 px-1">Select a song to start listening</div>
        )}
      </div>

      {/* Desktop Player Strip (floats cleanly above the bottom edge on PC only) */}
      <div className="hidden md:grid px-4 h-[66px] grid-cols-[1fr_1.4fr_1fr] items-center gap-3 rounded-2xl bg-[#0e0e14]/95 border border-white/[0.09] shadow-[0_14px_38px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl">
        {/* Left: Track Info */}
        <div className="flex items-center gap-3 min-w-0">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => setFullScreenOpen(true)}
                aria-label="Open full screen audio player"
                className="shrink-0 rounded-lg overflow-hidden hover:opacity-90 transition-opacity"
              >
                <ArtworkImage
                  src={currentTrack.cover || currentTrack.thumb}
                  alt={currentTrack.title}
                  className="w-11 h-11"
                />
              </button>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setFullScreenOpen(true)}
                  className="block w-full text-left text-sm font-semibold text-white truncate hover:underline"
                >
                  {cleanTrackTitle(currentTrack.title)}
                </button>
                <div className="text-xs text-zinc-400 truncate">
                  {cleanArtistName(currentTrack.channel)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                aria-label={isLiked(currentTrack) ? 'Unlike song' : 'Like song'}
                className={`flex w-9 h-9 rounded-full items-center justify-center shrink-0 transition-colors ${
                  isLiked(currentTrack) ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLiked(currentTrack) ? 'fill-current' : ''}`} />
              </button>
            </>
          ) : (
            <div className="text-xs text-zinc-500 px-1">Select a song to start listening</div>
          )}
        </div>

        {/* Center: Playback Controls & Seek Bar */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              className={`flex w-8 h-8 rounded-full items-center justify-center transition-colors ${
                shuffle ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="flex w-9 h-9 rounded-full items-center justify-center text-zinc-300 hover:text-white transition-colors"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 transition-transform shadow-md"
            >
              {isLoadingAudio ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void nextTrack()}
              aria-label="Next track"
              className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Repeat"
              className={`flex w-8 h-8 rounded-full items-center justify-center transition-colors ${
                repeatMode > 0 ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeatMode === 2 ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>
          </div>

          <div className="flex items-center gap-2.5 w-full max-w-md text-[11px] text-zinc-400 font-mono-nums">
            <span className="w-9 text-right">{formatDuration(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek audio position"
              style={{ '--p': `${seekPct}%` } as React.CSSProperties}
              className="tyshi-range flex-1"
            />
            <span className="w-9">{formatDuration(duration)}</span>
          </div>
        </div>

        {/* Right: Volume, Queue, Floating Mini, Fullscreen (Desktop) */}
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setRightPanelTab(rightPanelTab === 'queue' ? 'now' : 'queue')}
            aria-label="Queue"
            title="Queue"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              rightPanelTab === 'queue' ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setFloatingOpen(!floatingOpen)}
            aria-label="Floating mini player"
            title="Floating window"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              floatingOpen ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <PictureInPicture2 className="w-4 h-4" />
          </button>

          <div
            className="flex items-center gap-2 px-1"
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY !== 0 ? -e.deltaY : e.deltaX;
              const step = Math.sign(delta) * Math.max(0.02, Math.min(0.06, Math.abs(delta) / 1400));
              const base = muted ? 0 : volume;
              setVolume(Math.round(Math.max(0, Math.min(1, base + step)) * 100) / 100, false);
            }}
          >
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value), false)}
              aria-label="Volume"
              style={{ '--p': `${volPct}%` } as React.CSSProperties}
              className="tyshi-range w-24"
            />
          </div>

          <button
            type="button"
            onClick={() => currentTrack && setFullScreenOpen(true)}
            aria-label="Full screen audio player"
            title="Full screen player"
            className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
