import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GripHorizontal,
  Heart,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { cleanArtistName, cleanTrackTitle, formatDuration } from '../utils/tasteEngine';
import { proxyImageUrl } from '../utils/api';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage } from './MediaElements';

export const FloatingPlayer: React.FC = () => {
  const {
    currentTrack,
    queue,
    queueIndex,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    settings,
    floatingOpen,
    setFloatingOpen,
    setFullScreenOpen,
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
    updateSettings,
    showToast,
  } = useMusic();

  const [compact, setCompact] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const pipWinRef = useRef<Window | null>(null);

  const nextQueued = queue[queueIndex + 1];

  // Keep fresh closures for Document PiP window buttons across song updates
  const liveActionsRef = useRef({
    currentTrack,
    prevTrack,
    togglePlay,
    nextTrack,
    toggleLike,
    seekTo,
    setVolume,
  });
  liveActionsRef.current = {
    currentTrack,
    prevTrack,
    togglePlay,
    nextTrack,
    toggleLike,
    seekTo,
    setVolume,
  };

  // Clamp floating widget inside viewport on resize
  useEffect(() => {
    const onResize = () => {
      if (!pos || !cardRef.current) return;
      const maxX = Math.max(8, window.innerWidth - cardRef.current.offsetWidth - 8);
      const maxY = Math.max(8, window.innerHeight - cardRef.current.offsetHeight - 8);
      setPos({
        x: Math.max(8, Math.min(maxX, pos.x)),
        y: Math.max(8, Math.min(maxY, pos.y)),
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pos]);

  // Sync Document Picture-in-Picture popup if open
  useEffect(() => {
    const w = pipWinRef.current;
    if (!w || w.closed || !currentTrack) return;
    const d = w.document;
    const titleEl = d.getElementById('pip-title');
    const artistEl = d.getElementById('pip-artist');
    const imgEl = d.getElementById('pip-img') as HTMLImageElement | null;
    const ppEl = d.getElementById('pip-pp');
    const seekEl = d.getElementById('pip-seek') as HTMLInputElement | null;
    const volEl = d.getElementById('pip-vol') as HTMLInputElement | null;
    const curEl = d.getElementById('pip-cur');
    const durEl = d.getElementById('pip-dur');
    const nextEl = d.getElementById('pip-next-label');
    const likeEl = d.getElementById('pip-like');

    const cleanTitle = cleanTrackTitle(currentTrack.title);
    d.title = `Tyshi · ${cleanTitle}`;
    if (titleEl) titleEl.textContent = cleanTitle;
    if (artistEl) artistEl.textContent = cleanArtistName(currentTrack.channel);
    if (imgEl) imgEl.src = proxyImageUrl(currentTrack.cover || currentTrack.thumb);
    if (ppEl) ppEl.textContent = isPlaying ? 'Pause' : 'Play';
    if (curEl) curEl.textContent = formatDuration(currentTime);
    if (durEl) durEl.textContent = formatDuration(duration);
    if (seekEl) {
      seekEl.max = String(duration || 100);
      seekEl.value = String(currentTime || 0);
    }
    if (volEl) {
      volEl.value = String(muted ? 0 : volume);
    }
    if (nextEl) nextEl.textContent = nextQueued ? `Up next: ${cleanTrackTitle(nextQueued.title)}` : 'Auto-next radio ready';
    if (likeEl) {
      const liked = isLiked(currentTrack);
      likeEl.textContent = liked ? '♥' : '♡';
      likeEl.style.color = liked ? '#10b981' : '#a1a1aa';
    }
  }, [currentTime, currentTrack, duration, isLiked, isPlaying, muted, nextQueued, volume]);

  const openPopOutWindow = async () => {
    if (!currentTrack) return;
    if (pipWinRef.current && !pipWinRef.current.closed) {
      pipWinRef.current.focus();
      return;
    }

    let w: Window | null = null;
    const docPip = (window as unknown as {
      documentPictureInPicture?: { requestWindow: (opts: { width: number; height: number }) => Promise<Window> };
    }).documentPictureInPicture;

    try {
      if (docPip) {
        w = await docPip.requestWindow({ width: 380, height: 215 });
      }
    } catch {
      w = null;
    }

    if (!w) {
      showToast('Floating widget stays active across Tyshi');
      return;
    }

    const cleanTitle = cleanTrackTitle(currentTrack.title);
    const d = w.document;
    d.title = `Tyshi · ${cleanTitle}`;
    d.body.style.cssText =
      'margin:0;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;padding:14px;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;height:100vh;overflow:hidden;';

    d.body.innerHTML = `
      <div style="display:flex;gap:12px;align-items:center;">
        <img id="pip-img" src="${proxyImageUrl(currentTrack.cover || currentTrack.thumb)}" style="width:56px;height:56px;border-radius:10px;object-fit:cover;background:#18181b;flex-shrink:0;" />
        <div style="min-width:0;flex:1;">
          <div id="pip-title" style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${cleanTitle}</div>
          <div id="pip-artist" style="font-size:12px;color:#a1a1aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${cleanArtistName(currentTrack.channel)}</div>
          <div id="pip-next-label" style="font-size:11px;color:#71717a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:4px;">${nextQueued ? `Up next: ${cleanTrackTitle(nextQueued.title)}` : 'Auto-next radio ready'}</div>
        </div>
        <button id="pip-like" style="background:none;border:0;font-size:18px;cursor:pointer;color:${isLiked(currentTrack) ? '#10b981' : '#a1a1aa'};padding:6px;">${isLiked(currentTrack) ? '♥' : '♡'}</button>
      </div>
      <div style="display:flex;align-items:center;gap:8px;font-size:11px;color:#a1a1aa;font-variant-numeric:tabular-nums;">
        <span id="pip-cur">${formatDuration(currentTime)}</span>
        <input id="pip-seek" type="range" min="0" max="${duration || 100}" value="${currentTime || 0}" step="0.5" style="flex:1;accent-color:#10b981;cursor:pointer;" />
        <span id="pip-dur">${formatDuration(duration)}</span>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <button id="pip-prev" style="background:#18181b;color:#fff;border:1px solid #27272a;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;">Prev</button>
          <button id="pip-pp" style="background:#fff;color:#09090b;border:0;border-radius:999px;padding:7px 16px;font-weight:700;font-size:12px;cursor:pointer;">${isPlaying ? 'Pause' : 'Play'}</button>
          <button id="pip-next" style="background:#18181b;color:#fff;border:1px solid #27272a;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;">Next</button>
        </div>
        <input id="pip-vol" type="range" min="0" max="1" step="0.02" value="${muted ? 0 : volume}" style="width:82px;accent-color:#10b981;cursor:pointer;" />
      </div>
    `;

    d.getElementById('pip-prev')?.addEventListener('click', () => liveActionsRef.current.prevTrack());
    d.getElementById('pip-pp')?.addEventListener('click', () => liveActionsRef.current.togglePlay());
    d.getElementById('pip-next')?.addEventListener('click', () => void liveActionsRef.current.nextTrack());
    d.getElementById('pip-like')?.addEventListener('click', () => {
      if (liveActionsRef.current.currentTrack) {
        liveActionsRef.current.toggleLike(liveActionsRef.current.currentTrack);
      }
    });
    d.getElementById('pip-seek')?.addEventListener('input', (ev) => {
      liveActionsRef.current.seekTo(Number((ev.target as HTMLInputElement).value));
    });
    d.getElementById('pip-vol')?.addEventListener('input', (ev) => {
      liveActionsRef.current.setVolume(Number((ev.target as HTMLInputElement).value), true);
    });

    pipWinRef.current = w;
    w.addEventListener('pagehide', () => {
      pipWinRef.current = null;
    });
  };

  if (!floatingOpen || !currentTrack) return null;

  const seekPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = (muted ? 0 : volume) * 100;
  const liked = isLiked(currentTrack);

  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input')) return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || !cardRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const maxX = Math.max(8, window.innerWidth - cardRef.current.offsetWidth - 8);
    const maxY = Math.max(8, window.innerHeight - cardRef.current.offsetHeight - 8);
    setPos({
      x: Math.max(8, Math.min(maxX, dragRef.current.origX + dx)),
      y: Math.max(8, Math.min(maxY, dragRef.current.origY + dy)),
    });
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      ref={cardRef}
      data-testid="floating-player"
      data-compact={compact ? 'true' : 'false'}
      style={
        pos
          ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' }
          : undefined
      }
      className={`fixed z-[60] ${
        pos ? '' : 'bottom-28 md:bottom-20 right-3 md:right-5'
      } ${
        compact ? 'w-[min(295px,calc(100vw-24px))]' : 'w-[min(340px,calc(100vw-24px))]'
      } rounded-2xl bg-zinc-950/95 backdrop-blur-2xl border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden text-white transition-[width] duration-200`}
    >
      {/* Top 2px thin progress bar in compact mode */}
      {compact && (
        <div className="h-[2px] w-full bg-white/10">
          <div
            className="h-full bg-[var(--acc)] transition-[width] duration-150"
            style={{ width: `${seekPct}%` }}
          />
        </div>
      )}

      {/* Drag Handle Header */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className="flex items-center justify-between px-3 py-1.5 bg-white/[0.04] border-b border-white/[0.06] cursor-grab active:cursor-grabbing touch-none"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
          <GripHorizontal className="w-3.5 h-3.5" />
          <span>{compact ? 'Mini Player' : 'Floating Player'}</span>
        </div>
        <div
          className="flex items-center gap-0.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => void openPopOutWindow()}
            aria-label="Pop out browser window"
            title="Pop out separate window"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCompact((c) => !c)}
            aria-label={compact ? 'Expand floating player' : 'Collapse floating player'}
            title={compact ? 'Expand controls' : 'Minimize to bar'}
            data-testid="floating-collapse-btn"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10"
          >
            {compact ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setFloatingOpen(false);
              setFullScreenOpen(true);
            }}
            aria-label="Open full screen player"
            title="Full screen player"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFloatingOpen(false)}
            aria-label="Close floating player"
            title="Close"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsed Ultra-Minimal Bar vs Full Floating Card */}
      {compact ? (
        <div
          data-testid="floating-compact-bar"
          className="px-3 py-2 flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={() => {
              setFloatingOpen(false);
              setFullScreenOpen(true);
            }}
            className="shrink-0 rounded-lg overflow-hidden"
          >
            <ArtworkImage
              src={currentTrack.cover || currentTrack.thumb}
              alt={currentTrack.title}
              className="w-9 h-9"
            />
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white truncate">{cleanTrackTitle(currentTrack.title)}</div>
            <div className="text-[11px] text-zinc-400 truncate">
              {cleanArtistName(currentTrack.channel)}
            </div>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-200 hover:text-white"
            >
              <SkipBack className="w-3.5 h-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-8 h-8 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 transition-transform"
            >
              {isLoadingAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void nextTrack()}
              aria-label="Next"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-200 hover:text-white"
            >
              <SkipForward className="w-3.5 h-3.5 fill-current" />
            </button>
          </div>
        </div>
      ) : (
        <div data-testid="floating-expanded-body" className="p-3.5 space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setFloatingOpen(false);
                setFullScreenOpen(true);
              }}
              className="shrink-0 rounded-xl overflow-hidden"
            >
              <ArtworkImage
                src={currentTrack.cover || currentTrack.thumb}
                alt={currentTrack.title}
                className="w-12 h-12"
              />
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white truncate">{cleanTrackTitle(currentTrack.title)}</div>
              <div className="text-xs text-zinc-400 truncate">
                {cleanArtistName(currentTrack.channel)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleLike(currentTrack)}
              aria-label={liked ? 'Unlike track' : 'Like track'}
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                liked ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
            </button>
          </div>

          {/* Interactive Seek Bar */}
          <div className="flex items-center gap-2 text-[11px] text-zinc-400 font-mono-nums">
            <span>{formatDuration(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Floating player seek"
              style={{ '--p': `${seekPct}%` } as React.CSSProperties}
              className="tyshi-range flex-1"
            />
            <span>{formatDuration(duration)}</span>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              className={`w-9 h-9 rounded-full flex items-center justify-center ${
                shuffle ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous"
              className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-200 hover:text-white"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 transition-transform"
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
              aria-label="Next"
              className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-200 hover:text-white"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Repeat"
              className={`w-9 h-9 rounded-full flex items-center justify-center ${
                repeatMode > 0 ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeatMode === 2 ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>
          </div>

          {/* Expanded Section: Volume, Auto-Next & Up Next Peek */}
          <div className="pt-2.5 border-t border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label="Mute"
                  className="text-zinc-300 hover:text-white"
                >
                  {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value), true)}
                  aria-label="Floating volume"
                  style={{ '--p': `${volPct}%` } as React.CSSProperties}
                  className="tyshi-range flex-1"
                />
              </div>

              <button
                type="button"
                onClick={() => updateSettings({ autoNext: !settings.autoNext })}
                aria-label="Toggle auto-next"
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
                  settings.autoNext
                    ? 'bg-[var(--acc)] text-zinc-950 font-semibold'
                    : 'bg-white/10 text-zinc-300'
                }`}
              >
                <Radio className="w-3 h-3" />
                <span>Auto-next</span>
              </button>
            </div>

            {nextQueued && (
              <button
                type="button"
                onClick={() => void nextTrack()}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-left text-[11px] transition-colors"
              >
                <span className="text-zinc-400 shrink-0">Up next:</span>
                <span className="text-zinc-200 font-medium truncate flex-1">{cleanTrackTitle(nextQueued.title)}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
