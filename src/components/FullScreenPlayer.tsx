import { PinnedList, togglePin, usePins, useLyricClock } from '../utils/extras';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  PictureInPicture2,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { EqPresetName } from '../types/music';
import { cleanArtistName, cleanTrackTitle, formatDuration, splitAndCleanYoutubeTitle } from '../utils/tasteEngine';
import { audioEngine } from '../utils/audioEngine';
import { EQ_PRESETS } from '../utils/storage';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage, TrackActionMenu } from './MediaElements';

const EQ_BANDS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];
const SPEEDS = [0.75, 1, 1.25, 1.5];

export const FullScreenPlayer: React.FC = () => {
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
    queue,
    queueIndex,
    lyrics,
    lyricsLoading,
    settings,
    fullScreenOpen,
    setFullScreenOpen,
    setFloatingOpen,
    isLiked,
    isSavedInPlaylist,
    toggleLike,
    openSaveModal,
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
    toggleMute,
    openVolumeHud,
    toggleShuffle,
    cycleRepeat,
    downloadTrack,
    jumpToQueueIndex,
    removeFromQueue,
    moveQueueItem,
    loadMoreRadio,
    refreshRadioQueue,
    radioLoading,
    updateSettings,
    applyEqPreset,
    setEqBand,
    setSleepTimer,
    navigate,
    setVolume,
  } = useMusic();

  const [centerTab, setCenterTab] = useState<'player' | 'lyrics'>('player');
  const [eqOpen, setEqOpen] = useState(false);
  const [upNextOpen, setUpNextOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [isBrowserFs, setIsBrowserFs] = useState(false);
  const [liveLyricIdx, setLiveLyricIdx] = useState<number>(-1);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const lyricBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const userScrolledUntilRef = useRef<number>(0);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastVolTapRef = useRef<number>(0);
  const autoLoadLockRef = useRef<number>(0);

  const pins = usePins();
  const clock = useLyricClock(currentTrack?.id);

  // High-precision 60fps synced lyrics index tracking
  useEffect(() => {
    const lines = lyrics.synced;
    if (!fullScreenOpen || centerTab !== 'lyrics' || lines.length === 0) {
      setLiveLyricIdx(-1);
      return;
    }

    const computeIdx = (raw: number) => {
      const t = clock.toSong(raw);
      let idx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (t + 0.015 >= lines[i].time) idx = i;
        else break;
      }
      return idx;
    };

    setLiveLyricIdx(computeIdx(audioEngine.audio.currentTime || currentTime));

    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const idx = computeIdx(audioEngine.audio.currentTime);
      setLiveLyricIdx((prev) => (prev === idx ? prev : idx));
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [centerTab, currentTime, fullScreenOpen, isPlaying, lyrics.synced, clock.cuts]);

  const fallbackLyricIdx = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyrics.synced.length; i++) {
      if (clock.toSong(currentTime) + 0.015 >= lyrics.synced[i].time) idx = i;
      else break;
    }
    return idx;
  }, [currentTime, lyrics.synced, clock.cuts]);

  const activeLyricIdx =
    centerTab === 'lyrics' && lyrics.synced.length > 0
      ? liveLyricIdx >= -1
        ? liveLyricIdx
        : fallbackLyricIdx
      : fallbackLyricIdx;

  // Smoothly auto-scroll the active lyric line to the vertical center
  useEffect(() => {
    if (!fullScreenOpen || centerTab !== 'lyrics' || activeLyricIdx < 0) return;
    if (Date.now() < userScrolledUntilRef.current) return;
    const container = lyricsContainerRef.current;
    const el = lyricBtnRefs.current[activeLyricIdx];
    if (!container || !el) return;

    const targetTop = Math.max(
      0,
      el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2
    );
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [activeLyricIdx, centerTab, fullScreenOpen]);

  // Real-time Audio Visualizer Bar Canvas
  useEffect(() => {
    if (!fullScreenOpen || centerTab !== 'player') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let phase = 0;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const bins = audioEngine.getFrequencyData();
      const hasReal = audioEngine.hasAnalyser() && bins.some((v) => v > 0);
      const barCount = 28;
      const gap = 4;
      const barW = (w - gap * (barCount - 1)) / barCount;

      phase += isPlaying ? 0.08 : 0.01;
      const acc = getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#10b981';

      for (let i = 0; i < barCount; i++) {
        let amp = 0.14;
        if (isPlaying) {
          if (hasReal) {
            amp = Math.max(0.14, (bins[i % bins.length] || 0) / 255);
          } else {
            amp = 0.25 + 0.55 * Math.abs(Math.sin(phase + i * 0.42)) * Math.cos(phase * 0.5 + i * 0.2);
          }
        }
        const barH = Math.max(4, Math.round(amp * h));
        const x = i * (barW + gap);
        const y = h - barH;
        ctx.fillStyle = acc;
        ctx.globalAlpha = isPlaying ? 0.85 : 0.35;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 3);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (isPlaying) {
        raf = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [centerTab, fullScreenOpen, isPlaying]);

  // Browser Fullscreen change listener
  useEffect(() => {
    const onFsChange = () => setIsBrowserFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-replenish Up Next in the background when drawer opens or queue runs low
  useEffect(() => {
    if (!fullScreenOpen || !currentTrack || radioLoading) return;
    const remaining = queue.length - (queueIndex + 1);
    if ((upNextOpen && remaining < 30) || remaining < 12) {
      const now = Date.now();
      if (now - autoLoadLockRef.current > 4000) {
        autoLoadLockRef.current = now;
        void loadMoreRadio();
      }
    }
  }, [currentTrack?.id, fullScreenOpen, loadMoreRadio, queue.length, queueIndex, radioLoading, upNextOpen]);

  if (!fullScreenOpen || !currentTrack) return null;

  const seekPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = (muted ? 0 : volume) * 100;
  const liked = isLiked(currentTrack);
  const saved = isSavedInPlaylist(currentTrack);

  const handleMobileVolumeTap = () => {
    const now = Date.now();
    if (now - lastVolTapRef.current < 320) {
      lastVolTapRef.current = 0;
      toggleMute();
      openVolumeHud();
    } else {
      lastVolTapRef.current = now;
      openVolumeHud();
    }
  };

  // Swipe-left to open Up Next, swipe-right to close Up Next
  const handleTouchStart = (e: React.TouchEvent | React.PointerEvent) => {
    if ('touches' in e && e.touches.length) {
      swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else if ('clientX' in e) {
      swipeStartRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleTouchEnd = (e: React.TouchEvent | React.PointerEvent) => {
    if (!swipeStartRef.current) return;
    let endX = 0;
    let endY = 0;
    if ('changedTouches' in e && e.changedTouches.length) {
      endX = e.changedTouches[0].clientX;
      endY = e.changedTouches[0].clientY;
    } else if ('clientX' in e) {
      endX = e.clientX;
      endY = e.clientY;
    }
    const dx = endX - swipeStartRef.current.x;
    const dy = endY - swipeStartRef.current.y;
    swipeStartRef.current = null;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) setUpNextOpen(true);
      else setUpNextOpen(false);
    }
  };

  const toggleBrowserFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (rootRef.current?.requestFullscreen) {
      void rootRef.current.requestFullscreen().catch(() => {});
    }
  };

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(settings.playbackRate);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    updateSettings({ playbackRate: next });
  };

  const upNextQueue = queue.slice(queueIndex + 1);

  return (
    <div
      ref={rootRef}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="fixed inset-0 z-[80] bg-[#09090b] text-white flex flex-col overflow-hidden select-none"
      data-testid="fullscreen-player"
    >
      {/* Dynamic blurred artwork backdrop (lighter blur on mobile for smooth 60fps gestures) */}
      <div
        className="absolute inset-0 bg-center bg-cover scale-115 blur-[22px] md:blur-[42px] saturate-125 opacity-48 transition-opacity duration-500 pointer-events-none will-change-transform"
        style={{
          backgroundImage:
            currentTrack.cover || currentTrack.thumb
              ? `url("${currentTrack.cover || currentTrack.thumb}")`
              : undefined,
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/30 to-black/85 pointer-events-none" />

      {/* Top Bar: Symmetrical 3-col grid so Player | Lyrics sits dead-center on BOTH phone & PC */}
      <header className="relative z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 md:px-7 pt-3 pb-2">
        <button
          type="button"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
            setFullScreenOpen(false);
          }}
          aria-label="Close player"
          className="justify-self-start w-9 h-9 md:w-10 md:h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors shrink-0"
        >
          <ChevronDown className="w-5 h-5 md:w-6 md:h-6" />
        </button>

        {/* Center Tabs: Clean Player | Lyrics toggle */}
        <div className="justify-self-center flex items-center gap-0.5 p-1 rounded-full bg-white/[0.09] backdrop-blur-md border border-white/[0.08] shrink-0">
          {[
            { id: 'player', label: 'Player' },
            { id: 'lyrics', label: 'Lyrics' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCenterTab(t.id as 'player' | 'lyrics')}
              data-testid={`fs-tab-${t.id}`}
              className={`px-4 sm:px-5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                centerTab === t.id ? 'bg-white text-zinc-950 shadow-sm' : 'text-zinc-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Right Top Controls: Speed, Equalizer, Playlists, Sleep Timer, Floating Window, Fullscreen */}
        <div className="justify-self-end flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={cycleSpeed}
            title="Playback speed"
            className="hidden sm:flex h-9 md:h-10 px-3 rounded-full bg-white/[0.09] hover:bg-white/20 items-center justify-center text-xs font-mono-nums font-semibold"
          >
            {settings.playbackRate}x
          </button>

          <button
            type="button"
            onClick={() => setEqOpen((o) => !o)}
            aria-label="Equalizer"
            title="Equalizer"
            data-testid="eq-toggle-btn"
            className={`w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-colors ${
              eqOpen ? 'bg-white text-zinc-950' : 'bg-white/[0.09] hover:bg-white/20 text-white'
            }`}
          >
            <Sliders className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setPlaylistMenuOpen(true)}
            aria-label="Add to playlist"
            title="Add to playlist"
            className="hidden sm:flex w-9 h-9 md:w-10 md:h-10 rounded-full bg-white/[0.09] hover:bg-white/20 items-center justify-center text-white transition-colors"
          >
            <ListPlus className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setSleepMenuOpen((o) => !o)}
              aria-label="Sleep timer"
              title="Sleep timer"
              className={`w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-colors ${
                settings.sleepTimerEnd ? 'bg-[var(--acc)] text-zinc-950' : 'bg-white/[0.09] hover:bg-white/20 text-white'
              }`}
            >
              <Moon className="w-4 h-4" />
            </button>
            {sleepMenuOpen && (
              <div className="absolute right-0 top-12 w-40 rounded-xl bg-zinc-900/95 backdrop-blur-xl border border-white/10 shadow-2xl p-1.5 z-40">
                <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-400">Sleep timer</div>
                {[null, 15, 30, 45, 60].map((mins) => (
                  <button
                    key={String(mins)}
                    type="button"
                    onClick={() => {
                      setSleepTimer(mins);
                      setSleepMenuOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/10"
                  >
                    {mins ? `${mins} minutes` : 'Turn off'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setFloatingOpen(true);
              setFullScreenOpen(false);
            }}
            aria-label="Switch to floating player"
            title="Floating window"
            className="hidden sm:flex w-9 h-9 md:w-10 md:h-10 rounded-full bg-white/[0.09] hover:bg-white/20 items-center justify-center transition-colors"
          >
            <PictureInPicture2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleBrowserFullscreen}
            aria-label="Toggle browser fullscreen"
            className="hidden md:flex w-10 h-10 rounded-full bg-white/[0.09] hover:bg-white/20 items-center justify-center transition-colors"
          >
            {isBrowserFs ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <div
        className={`relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-5 md:px-10 py-2 transition-all duration-300 ${
          upNextOpen ? 'lg:mr-[380px]' : ''
        }`}
      >
        {centerTab === 'player' && (
          <div className="w-full max-w-2xl flex flex-col items-center gap-3.5 sm:gap-4 pt-2">
            <div className="relative w-[min(41vh,80vw)] sm:w-[min(45vh,396px)] lg:w-[min(48vh,420px)] aspect-square rounded-2xl overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.78)] ring-1 ring-white/12 shrink-0">
              <ArtworkImage
                key={currentTrack.id}
                src={currentTrack.cover || currentTrack.thumb}
                alt={currentTrack.title}
                rounded="2xl"
                className="w-full h-full"
              />
            </div>

            {/* Live Frequency Visualizer */}
            <canvas ref={canvasRef} width={280} height={32} className="w-56 h-7 opacity-90 shrink-0" />

            {/* Title & Artist (strictly single-line across wide width so poster never hits header) */}
            {(() => {
              const display = splitAndCleanYoutubeTitle(currentTrack.title, currentTrack.channel);
              return (
                <div className="w-full max-w-2xl px-2 text-center space-y-1 min-w-0">
                  <h2
                    title={display.title}
                    className="font-display text-lg sm:text-xl md:text-2xl font-extrabold text-white truncate whitespace-nowrap leading-tight"
                  >
                    {display.title}
                  </h2>
                  <div className="flex items-center justify-center gap-2 text-sm text-zinc-300">
                    <button
                      type="button"
                      onClick={() => {
                        if (currentTrack.aid) {
                          setFullScreenOpen(false);
                          navigate({
                            type: 'artist',
                            id: String(currentTrack.aid),
                            name: display.artist,
                          });
                        }
                      }}
                      className="hover:text-white hover:underline truncate max-w-[260px]"
                    >
                      {display.artist}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {centerTab === 'lyrics' && (
          <div
            ref={lyricsContainerRef}
            data-testid="lyrics-container"
            onWheel={() => {
              userScrolledUntilRef.current = Date.now() + 3000;
            }}
            onTouchMove={() => {
              userScrolledUntilRef.current = Date.now() + 3000;
            }}
            className="w-full max-w-2xl h-full max-h-[60vh] overflow-y-auto no-scrollbar px-4 sm:px-8 py-20 lyrics-fade-mask scroll-smooth"
          >
            {lyricsLoading ? (
              <div className="h-full flex items-center justify-center text-sm text-zinc-400">
                Loading lyrics...
              </div>
            ) : lyrics.synced.length > 0 ? (
              <div className="space-y-3 sm:space-y-4 text-center py-10">
                {lyrics.synced.map((line, idx) => {
                  const isCurrent = idx === activeLyricIdx;
                  const dist = activeLyricIdx >= 0 ? Math.abs(idx - activeLyricIdx) : 99;
                  const isPast = activeLyricIdx >= 0 && idx < activeLyricIdx;
                  return (
                    <button
                      key={`${line.time}-${idx}`}
                      ref={(el) => {
                        lyricBtnRefs.current[idx] = el;
                      }}
                      type="button"
                      onClick={() => {
                        userScrolledUntilRef.current = 0;
                        seekTo(clock.toVideo(line.time));
                      }}
                      data-active-lyric={isCurrent ? 'true' : undefined}
                      className="block w-full text-center font-display text-[20px] sm:text-2xl md:text-[26px] font-bold leading-snug tracking-tight py-1 px-2 transition-colors duration-300"
                    >
                      <span
                        className={`block transition-[opacity,transform,color] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          isCurrent
                            ? 'text-white opacity-100 scale-100 lyric-line-active'
                            : activeLyricIdx === -1 && idx === 0
                              ? 'text-white/90 opacity-100 scale-100'
                              : activeLyricIdx === -1
                                ? idx <= 2
                                  ? 'text-white/60 opacity-100 scale-[0.985] hover:text-white/90'
                                  : 'text-white/42 opacity-100 scale-[0.97] hover:text-white/75'
                                : isPast
                                  ? dist === 1
                                    ? 'text-white/42 opacity-100 scale-[0.98]'
                                    : 'text-white/26 opacity-100 scale-[0.965]'
                                  : dist === 1
                                    ? 'text-white/58 opacity-100 scale-[0.98] hover:text-white/88'
                                    : 'text-white/34 opacity-100 scale-[0.965] hover:text-white/72'
                        }`}
                      >
                        {line.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : lyrics.plain ? (
              <div className="whitespace-pre-line text-center font-display text-lg sm:text-xl leading-relaxed text-white/85 py-6">
                {lyrics.plain}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-zinc-400">
                No lyrics found for this track.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls Dock (Raised nicely from bottom; Phone keeps 2-row controls, PC combines into 1 symmetrical row) */}
      <div
        className={`relative z-20 px-4 md:px-10 pb-7 md:pb-10 pt-2 max-w-5xl w-full mx-auto space-y-3 transition-all duration-300 ${
          upNextOpen ? 'lg:mr-[390px]' : ''
        }`}
      >
        {/* Seek Bar */}
        <div className="flex items-center gap-3 text-xs text-zinc-300 font-mono-nums">
          <span className="w-10 text-right">{formatDuration(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.5}
            value={Math.min(currentTime, duration || 100)}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label="Seek position"
            style={{ '--p': `${seekPct}%` } as React.CSSProperties}
            className="tyshi-range flex-1"
          />
          <span className="w-10">{formatDuration(duration)}</span>
        </div>

        {/* PC Single-Line Symmetrical Control Row (md+) */}
        <div
          data-testid="fs-pc-single-row"
          className="hidden md:grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-1"
        >
          {/* Left: Like, Playlist, Inline Volume */}
          <div className="justify-self-start flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => toggleLike(currentTrack)}
              aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              title={liked ? 'Liked' : 'Like song'}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                liked
                  ? 'bg-[var(--acc)]/20 text-[var(--acc)] ring-1 ring-[var(--acc)]/40'
                  : 'bg-white/[0.08] text-zinc-300 hover:bg-white/15 hover:text-white'
              }`}
            >
              <Heart className={`w-[18px] h-[18px] ${liked ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => openSaveModal(currentTrack)}
              aria-label={saved ? 'Saved to playlist (manage)' : 'Save to playlist'}
              aria-pressed={saved}
              title={saved ? 'Saved in playlist — click to manage' : 'Save to playlist'}
              data-testid="fs-save-toggle-btn"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                saved
                  ? 'bg-white text-zinc-950 shadow-md hover:bg-white/90'
                  : 'bg-white/[0.08] text-zinc-300 hover:bg-white/15 hover:text-white'
              }`}
            >
              {saved ? <Check className="w-[18px] h-[18px]" strokeWidth={2.5} /> : <Plus className="w-[18px] h-[18px]" />}
            </button>

            <div
              className="flex items-center gap-2 px-3 py-2 rounded-full bg-white/[0.08] border border-white/[0.07]"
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
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="text-zinc-200 hover:text-white transition-colors"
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
                aria-label="Volume control"
                style={{ '--p': `${volPct}%` } as React.CSSProperties}
                className="tyshi-range w-24 lg:w-28"
              />
            </div>
          </div>

          {/* Center: Shuffle, Prev, Play/Pause, Next, Repeat */}
          <div className="justify-self-center flex items-center gap-3.5 lg:gap-4 shrink-0">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                shuffle ? 'text-[var(--acc)] bg-white/10' : 'text-zinc-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Shuffle className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
            >
              <SkipBack className="w-5 h-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-14 h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-2xl hover:scale-105 transition-transform"
            >
              {isLoadingAudio ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void nextTrack()}
              aria-label="Next track"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Repeat mode"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                repeatMode > 0 ? 'text-[var(--acc)] bg-white/10' : 'text-zinc-300 hover:text-white hover:bg-white/10'
              }`}
            >
              {repeatMode === 2 ? <Repeat1 className="w-[18px] h-[18px]" /> : <Repeat className="w-[18px] h-[18px]" />}
            </button>
          </div>

          {/* Right: Auto-next, Download, Up next (Icon-only symmetrical pills) */}
          <div className="justify-self-end flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => updateSettings({ autoNext: !settings.autoNext })}
              aria-pressed={settings.autoNext}
              aria-label="Auto-next"
              title={settings.autoNext ? 'Auto-next: On' : 'Auto-next: Off'}
              data-testid="autonext-toggle"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                settings.autoNext
                  ? 'bg-[var(--acc)]/20 text-[var(--acc)] ring-1 ring-[var(--acc)]/45'
                  : 'bg-white/[0.08] text-zinc-300 hover:bg-white/15 hover:text-white'
              }`}
            >
              <Radio className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => void downloadTrack(currentTrack)}
              aria-label="Download track"
              title="Download audio"
              data-testid="player-download-btn"
              className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/15 text-zinc-200 hover:text-white flex items-center justify-center transition-all"
            >
              <Download className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => setUpNextOpen((o) => !o)}
              aria-label="Toggle Up next"
              title="Up next"
              data-testid="upnext-toggle"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                upNextOpen
                  ? 'bg-white text-zinc-950 shadow-lg'
                  : 'bg-white/[0.08] text-zinc-200 hover:bg-white/15 hover:text-white'
              }`}
            >
              <ListMusic className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        {/* Mobile Transport + Utility Rows (< md kept cleanly intact as requested) */}
        <div className="md:hidden space-y-2.5">
          <div className="flex items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                shuffle ? 'text-[var(--acc)] bg-white/10' : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-14 h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-2xl hover:scale-105 transition-transform"
            >
              {isLoadingAudio ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void nextTrack()}
              aria-label="Next track"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Repeat mode"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                repeatMode > 0 ? 'text-[var(--acc)] bg-white/10' : 'text-zinc-300 hover:text-white'
              }`}
            >
              {repeatMode === 2 ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
            </button>
          </div>

          <div
            data-testid="fs-utility-row"
            className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-2.5 border-t border-white/10"
          >
            <div className="justify-self-start flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                  liked
                    ? 'bg-[var(--acc)]/20 text-[var(--acc)] ring-1 ring-[var(--acc)]/40'
                    : 'bg-white/[0.08] text-zinc-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Heart className={`w-[18px] h-[18px] ${liked ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => openSaveModal(currentTrack)}
                aria-label={saved ? 'Saved to playlist (manage)' : 'Save to playlist'}
                aria-pressed={saved}
                data-testid="fs-mobile-save-toggle-btn"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                  saved
                    ? 'bg-white text-zinc-950 shadow-md'
                    : 'bg-white/[0.08] text-zinc-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                {saved ? <Check className="w-[18px] h-[18px]" strokeWidth={2.5} /> : <Plus className="w-[18px] h-[18px]" />}
              </button>

              <button
                type="button"
                onClick={handleMobileVolumeTap}
                aria-label="Volume (double tap to mute)"
                data-testid="fs-mobile-volume-btn"
                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/15 flex items-center justify-center text-zinc-300 hover:text-white transition-all"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-[18px] h-[18px]" />
                ) : (
                  <Volume2 className="w-[18px] h-[18px]" />
                )}
              </button>
            </div>

            <div className="justify-self-center" />

            <div className="justify-self-end flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => updateSettings({ autoNext: !settings.autoNext })}
                aria-pressed={settings.autoNext}
                aria-label="Auto-next"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                  settings.autoNext
                    ? 'bg-[var(--acc)]/20 text-[var(--acc)] ring-1 ring-[var(--acc)]/45'
                    : 'bg-white/[0.08] text-zinc-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Radio className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => void downloadTrack(currentTrack)}
                aria-label="Download track"
                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/15 text-zinc-200 hover:text-white flex items-center justify-center transition-all"
              >
                <Download className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => setUpNextOpen((o) => !o)}
                aria-label="Toggle Up next"
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                  upNextOpen
                    ? 'bg-white text-zinc-950 shadow-lg'
                    : 'bg-white/[0.08] text-zinc-200 hover:bg-white/15 hover:text-white'
                }`}
              >
                <ListMusic className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Slide-out Up Next Drawer with attached swipe handle (single unified GPU layer) */}
      <aside
        data-testid="upnext-drawer"
        className={`fixed top-0 right-0 bottom-0 z-30 w-[min(390px,92vw)] overflow-visible will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          upNextOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <button
          type="button"
          onClick={() => setUpNextOpen((o) => !o)}
          aria-label={upNextOpen ? 'Close Up next drawer' : 'Slide left to open Up next'}
          title="Slide left or tap for Up next"
          data-testid="upnext-swipe-bar"
          className="absolute top-1/2 -left-6 -translate-y-1/2 z-40 flex items-center justify-center w-6 h-24 rounded-l-xl bg-white/15 hover:bg-white/30 backdrop-blur-md transition-colors cursor-pointer"
        >
          <span className="w-1 h-10 rounded-full bg-white/80" />
        </button>

        <div className="h-full w-full bg-zinc-950/92 backdrop-blur-xl border-l border-white/[0.1] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-white leading-tight">Up Next</h3>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {upNextQueue.length} queued
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refreshRadioQueue()}
              disabled={radioLoading}
              aria-label="Refresh Up next queue"
              title="Refresh recommendations"
              data-testid="upnext-refresh-btn"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${radioLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setUpNextOpen(false)}
              aria-label="Close Up next"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <PinnedList />

        <div
          className="flex-1 overflow-y-auto tyshi-scroll overscroll-contain touch-pan-y p-2.5 space-y-1"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (!radioLoading && el.scrollHeight - el.scrollTop - el.clientHeight < 320) {
              const now = Date.now();
              if (now - autoLoadLockRef.current > 4000) {
                autoLoadLockRef.current = now;
                void loadMoreRadio();
              }
            }
          }}
        >
          {upNextQueue.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <div className="flex items-center justify-center gap-2 text-xs text-zinc-400">
                {radioLoading && <Loader2 className="w-4 h-4 animate-spin text-zinc-300" />}
                <span>{radioLoading ? 'Finding similar tracks...' : 'Queue updates automatically as you listen.'}</span>
              </div>
            </div>
          ) : (
            <>
              {upNextQueue.map((track, idx) => {
                const realIdx = queueIndex + 1 + idx;
                const rowLiked = isLiked(track);
                return (
                  <div
                    key={`q-${track.id}-${realIdx}`}
                    className={`group flex items-center gap-2.5 p-1.5 rounded-xl transition-colors ${
                      pins.some((p) => p.id === track.id) ? 'bg-white/[0.08]' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => jumpToQueueIndex(realIdx)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                    >
                      <ArtworkImage src={track.cover || track.thumb} alt={track.title} className="w-11 h-11 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-white truncate">
                          {cleanTrackTitle(track.title)}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {cleanArtistName(track.channel)}
                          {track.duration > 0 ? ` · ${formatDuration(track.duration)}` : ''}
                        </div>
                      </div>
                    </button>

                    {/* Phone: clean Love button only */}
                    <button
                      type="button"
                      onClick={() => toggleLike(track)}
                      aria-label={rowLiked ? 'Unlike song' : 'Like song'}
                      className={`md:hidden w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        rowLiked ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${rowLiked ? 'fill-current' : ''}`} />
                    </button>

                    {/* PC: subtle hover queue actions */}
                    <div className="hidden md:flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => toggleLike(track)}
                        aria-label={rowLiked ? 'Unlike song' : 'Like song'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                          rowLiked ? 'text-[var(--acc)]' : 'text-zinc-400 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${rowLiked ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePin(track)}
                        aria-label={pins.some((p) => p.id === track.id) ? 'Unpin track' : 'Pin track'}
                        title={pins.some((p) => p.id === track.id) ? 'Unpin' : 'Pin to top'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                          pins.some((p) => p.id === track.id) ? 'text-[var(--acc)] bg-white/10' : 'text-zinc-400 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQueueItem(realIdx, realIdx - 1)}
                        disabled={idx === 0}
                        aria-label="Move up"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQueueItem(realIdx, realIdx + 1)}
                        disabled={idx === upNextQueue.length - 1}
                        aria-label="Move down"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFromQueue(realIdx)}
                        aria-label="Remove from queue"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-rose-400 hover:bg-white/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {radioLoading && (
                <div className="py-3 flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Adding more songs...</span>
                </div>
              )}
            </>
          )}
        </div>
        </div>
      </aside>

      {/* Equalizer Overlay Modal (tucked away cleanly behind header button) */}
      {eqOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setEqOpen(false)}
        >
          <div
            data-testid="eq-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md p-5 rounded-2xl bg-[#111116]/95 backdrop-blur-2xl border border-white/[0.12] shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Sliders className="w-4 h-4 text-[var(--acc)]" />
                <span>Equalizer</span>
                <span className="text-xs text-zinc-400 font-normal ml-1">{settings.eqPreset}</span>
              </div>
              <button
                type="button"
                onClick={() => setEqOpen(false)}
                aria-label="Close equalizer"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(EQ_PRESETS) as EqPresetName[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyEqPreset(preset)}
                  className={`px-2.5 py-2 rounded-lg text-xs font-medium transition-colors truncate ${
                    settings.eqPreset === preset
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.15]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-3 pt-2">
              {EQ_BANDS.map((label, idx) => {
                const db = settings.eqGains[idx] ?? 0;
                return (
                  <div key={label} className="flex flex-col items-center gap-2">
                    <span className="text-[11px] font-mono-nums text-zinc-300">
                      {db > 0 ? `+${db}` : db}dB
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={db}
                      onChange={(e) => setEqBand(idx, Number(e.target.value))}
                      aria-label={`${label} gain`}
                      className="w-24 -rotate-90 my-8 accent-[var(--acc)] cursor-pointer"
                    />
                    <span className="text-[11px] font-mono-nums text-zinc-400">{label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {playlistMenuOpen && (
        <TrackActionMenu track={currentTrack} onClose={() => setPlaylistMenuOpen(false)} />
      )}
    </div>
  );
};
