import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AlbumSummary,
  ApiKeyPrefs,
  ArtistSummary,
  EqPresetName,
  HistoryEntry,
  LyricsResult,
  PlayerSettings,
  PlaylistMap,
  RouteView,
  TasteProfile,
  Track,
} from '../types/music';
import {
  analyzeTaste,
  cleanArtistName,
  cleanTrackTitle,
  extractYoutubeId,
  interleaveQueue,
} from '../utils/tasteEngine';
import {
  EQ_PRESETS,
  loadInitialState,
  saveApiKeys,
  STORAGE_KEYS,
  writeStorage,
} from '../utils/storage';
import {
  clearApiCaches,
  fetchLyrics,
  fetchRelatedTracks,
  prefetchBatchTracks,
  proxyImageUrl,
  resolveTrackYoutubeId,
} from '../utils/api';
import {
  audioEngine,
  buildAudioStreamUrl,
  extractDominantColor,
} from '../utils/audioEngine';
import {
  detectWorkingBrowserScrapers,
  getBrowserDirectScraperUrls,
  probeBrowserScraperPool,
  setBrowserDirectScraperUrls,
} from '../utils/scraperBridge';

interface MusicContextValue {
  // Navigation
  view: RouteView;
  canGoBack: boolean;
  canGoForward: boolean;
  navigate: (next: RouteView, pushHistory?: boolean) => void;
  goBack: () => void;
  goForward: () => void;

  // Library & History
  liked: Track[];
  playlists: PlaylistMap;
  history: HistoryEntry[];
  followed: ArtistSummary[];
  albums: AlbumSummary[];
  recentSearches: string[];
  tasteProfile: TasteProfile;
  isLiked: (track: Track | null | undefined) => boolean;
  isSavedInPlaylist: (track: Track | null | undefined) => boolean;
  isTrackSaved: (track: Track | null | undefined) => boolean;
  isFollowed: (name: string) => boolean;
  toggleLike: (track: Track) => void;
  toggleSaveTrack: (track: Track) => void;
  saveModalTrack: Track | null;
  openSaveModal: (track: Track) => void;
  closeSaveModal: () => void;
  hiddenIds: string[];
  hideTrack: (track: Track) => void;
  apiKeys: ApiKeyPrefs;
  updateApiKeys: (next: ApiKeyPrefs) => void;
  toggleFollow: (artist: ArtistSummary) => void;
  toggleSaveAlbum: (album: AlbumSummary) => void;
  createPlaylist: (name: string) => boolean;
  renamePlaylist: (oldName: string, newName: string) => boolean;
  deletePlaylist: (name: string) => void;
  addTrackToPlaylist: (playlistName: string, track: Track) => void;
  removeTrackFromPlaylist: (playlistName: string, trackId: string) => void;
  addSearchHistory: (q: string) => void;
  removeSearchHistory: (q: string) => void;
  clearHistory: () => void;
  resetAllData: () => void;

  // Player & Queue
  queue: Track[];
  queueIndex: number;
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: 0 | 1 | 2; // 0 off, 1 all, 2 one
  lyrics: LyricsResult;
  lyricsLoading: boolean;
  radioLoading: boolean;
  streamMeta: { codec: string; source: string };
  playList: (tracks: Track[], startIndex?: number) => void;
  playTrack: (track: Track) => void;
  playWithRadio: (track: Track) => void;
  loadMoreRadio: () => Promise<void>;
  refreshRadioQueue: () => Promise<void>;
  playNextInQueue: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (fromIdx: number, toIdx: number) => void;
  togglePinQueueItem: (index: number) => void;
  jumpToQueueIndex: (index: number) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number, showHud?: boolean) => void;
  toggleMute: () => void;
  volumeHud: { visible: boolean; pct: number; prevPct: number; dir: 'up' | 'down'; seq: number };
  openVolumeHud: () => void;
  keepVolumeHudAlive: () => void;
  dismissVolumeHud: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  downloadTrack: (track: Track) => void;

  // Overlays & UI
  fullScreenOpen: boolean;
  setFullScreenOpen: (open: boolean) => void;
  floatingOpen: boolean;
  setFloatingOpen: (open: boolean) => void;
  rightPanelTab: 'now' | 'queue';
  setRightPanelTab: (tab: 'now' | 'queue') => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  scraperBannerVisible: boolean;
  dismissScraperBanner: () => void;
  retryCurrentTrack: () => void;
  settings: PlayerSettings;
  updateSettings: (patch: Partial<PlayerSettings>) => void;
  applyEqPreset: (preset: EqPresetName) => void;
  setEqBand: (index: number, db: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  accentColor: string;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = useMemo(() => loadInitialState(), []);

  const [view, setView] = useState<RouteView>({ type: 'home' });
  const navHistRef = useRef<RouteView[]>([{ type: 'home' }]);
  const navPosRef = useRef<number>(0);

  const [liked, setLiked] = useState<Track[]>(initial.liked);
  const [playlists, setPlaylists] = useState<PlaylistMap>(initial.playlists);
  const [history, setHistory] = useState<HistoryEntry[]>(initial.history);
  const [followed, setFollowed] = useState<ArtistSummary[]>(initial.followed);
  const [albums, setAlbums] = useState<AlbumSummary[]>(initial.albums);
  const [recentSearches, setRecentSearches] = useState<string[]>(initial.recentSearches);
  const [resolvedIds, setResolvedIds] = useState<Record<string, string>>(initial.resolvedIds);
  const [hiddenIds, setHiddenIds] = useState<string[]>(initial.hiddenIds);
  const [apiKeys, setApiKeysState] = useState<ApiKeyPrefs>(initial.apiKeys);
  const [settings, setSettings] = useState<PlayerSettings>(initial.settings);

  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState<boolean>(false);
  const [radioLoading, setRadioLoading] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume, setVolumeState] = useState<number>(initial.volume);
  const [muted, setMuted] = useState<boolean>(false);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<0 | 1 | 2>(0);

  const [lyrics, setLyrics] = useState<LyricsResult>({ synced: [], plain: '', source: '' });
  const [lyricsLoading, setLyricsLoading] = useState<boolean>(false);
  const [streamMeta, setStreamMeta] = useState<{ codec: string; source: string }>({ codec: '', source: '' });

  const [fullScreenOpen, setFullScreenOpen] = useState<boolean>(false);
  const [floatingOpen, setFloatingOpen] = useState<boolean>(false);
  const [rightPanelTab, setRightPanelTab] = useState<'now' | 'queue'>('now');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [scraperBannerVisible, setScraperBannerVisible] = useState<boolean>(false);
  const [saveModalTrack, setSaveModalTrack] = useState<Track | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [accentColor, setAccentColor] = useState<string>('#10b981');
  const [volumeHud, setVolumeHud] = useState<{
    visible: boolean;
    pct: number;
    prevPct: number;
    dir: 'up' | 'down';
    seq: number;
  }>({
    visible: false,
    pct: Math.round(initial.volume * 100),
    prevPct: Math.round(initial.volume * 100),
    dir: 'up',
    seq: 0,
  });

  const dismissScraperBanner = useCallback(() => setScraperBannerVisible(false), []);

  const loadTokenRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const volHudTimerRef = useRef<number | null>(null);
  const volumeRef = useRef<number>(initial.volume);
  const mutedRef = useRef<boolean>(false);
  const activeStartTrackRef = useRef<Track | null>(null);

  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  }, []);

  const keepVolumeHudAlive = useCallback(() => {
    if (volHudTimerRef.current) window.clearTimeout(volHudTimerRef.current);
    volHudTimerRef.current = window.setTimeout(() => {
      setVolumeHud((prev) => ({ ...prev, visible: false }));
    }, 2800);
  }, []);

  const dismissVolumeHud = useCallback(() => {
    if (volHudTimerRef.current) window.clearTimeout(volHudTimerRef.current);
    setVolumeHud((prev) => ({ ...prev, visible: false }));
  }, []);

  const openVolumeHud = useCallback(() => {
    const pct = Math.round((muted ? 0 : volume) * 100);
    setVolumeHud((prev) => ({ ...prev, visible: true, pct }));
    keepVolumeHudAlive();
  }, [keepVolumeHudAlive, muted, volume]);

  // Persist user collections
  useEffect(() => writeStorage(STORAGE_KEYS.liked, liked), [liked]);
  useEffect(() => writeStorage(STORAGE_KEYS.playlists, playlists), [playlists]);
  useEffect(() => writeStorage(STORAGE_KEYS.history, history), [history]);
  useEffect(() => writeStorage(STORAGE_KEYS.followed, followed), [followed]);
  useEffect(() => writeStorage(STORAGE_KEYS.albums, albums), [albums]);
  useEffect(() => writeStorage(STORAGE_KEYS.recentSearches, recentSearches), [recentSearches]);
  useEffect(() => writeStorage(STORAGE_KEYS.resolved, resolvedIds), [resolvedIds]);
  useEffect(() => writeStorage(STORAGE_KEYS.settings, settings), [settings]);
  useEffect(() => writeStorage(STORAGE_KEYS.volume, volume), [volume]);
  useEffect(() => writeStorage(STORAGE_KEYS.hidden, hiddenIds), [hiddenIds]);

  // Sync single or dual external scrapers (including Cloudflare Tunnel URLs) to server & browser bridge
  useEffect(() => {
    const raw = settings.externalScraperUrl;
    if (!raw) {
      void detectWorkingBrowserScrapers('').then(async (found) => {
        if (found.length > 0) return;
        // Pick up SCRAPER_URL env var exposed via /api/scraper/status (e.g. on Netlify)
        const status = await fetch('/api/scraper/status')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null) as { externalScraperUrl?: string } | null;
        if (status?.externalScraperUrl) {
          const healthy = await probeBrowserScraperPool(status.externalScraperUrl);
          if (healthy.length > 0) setBrowserDirectScraperUrls(healthy);
        }
      });
      return;
    }

    // Always prefer direct browser streaming when the phone/PC can reach the HTTPS tunnel URL directly
    // (critical on Netlify so long audio streams bypass serverless function size/timeout limits).
    void probeBrowserScraperPool(raw).then((healthy) => {
      if (healthy.length > 0) {
        setBrowserDirectScraperUrls(healthy);
      }
    });

    void fetch('/api/scraper/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ externalScraperUrl: raw }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (status: { externalConnected?: boolean } | null) => {
        const healthy = await probeBrowserScraperPool(raw);
        if (healthy.length > 0) {
          setBrowserDirectScraperUrls(healthy);
        } else if (status?.externalConnected) {
          setBrowserDirectScraperUrls([]);
        }
      })
      .catch(() => {});
  }, [settings.externalScraperUrl]);

  const tasteProfile = useMemo(
    () => analyzeTaste(history, liked, followed, albums, playlists),
    [history, liked, followed, albums, playlists]
  );

  // Navigation
  const navigate = useCallback((next: RouteView, pushHistory = true) => {
    if (pushHistory) {
      const sliced = navHistRef.current.slice(0, navPosRef.current + 1);
      sliced.push(next);
      navHistRef.current = sliced;
      navPosRef.current = sliced.length - 1;
    }
    setView(next);
  }, []);

  const goBack = useCallback(() => {
    if (navPosRef.current > 0) {
      navPosRef.current -= 1;
      setView(navHistRef.current[navPosRef.current]);
    }
  }, []);

  const goForward = useCallback(() => {
    if (navPosRef.current < navHistRef.current.length - 1) {
      navPosRef.current += 1;
      setView(navHistRef.current[navPosRef.current]);
    }
  }, []);

  // Library mutations
  const isLiked = useCallback(
    (track: Track | null | undefined) => Boolean(track && liked.some((x) => x.id === track.id)),
    [liked]
  );

  const isSavedInPlaylist = useCallback(
    (track: Track | null | undefined) => {
      if (!track) return false;
      return Object.values(playlists).some((list) => list.some((x) => x.id === track.id));
    },
    [playlists]
  );

  // Kept for backwards compatibility; reflects playlist membership independently of Like.
  const isTrackSaved = isSavedInPlaylist;

  const isFollowed = useCallback(
    (name: string) => followed.some((a) => a.name.toLowerCase() === cleanArtistName(name).toLowerCase()),
    [followed]
  );

  const toggleLike = useCallback(
    (track: Track) => {
      setLiked((prev) => {
        const exists = prev.some((x) => x.id === track.id);
        showToast(exists ? 'Removed from Liked Songs' : 'Added to Liked Songs');
        return exists ? prev.filter((x) => x.id !== track.id) : [track, ...prev];
      });
    },
    [showToast]
  );

  const openSaveModal = useCallback((track: Track) => {
    setSaveModalTrack(track);
  }, []);

  const closeSaveModal = useCallback(() => {
    setSaveModalTrack(null);
  }, []);

  const toggleSaveTrack = useCallback(
    (track: Track) => {
      setSaveModalTrack(track);
    },
    []
  );

  const hideTrack = useCallback(
    (track: Track) => {
      setHiddenIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
      setQueue((prev) => prev.filter((t, i) => i === queueIndex || t.id !== track.id));
      showToast('Track hidden from recommendations');
    },
    [queueIndex, showToast]
  );

  const updateApiKeys = useCallback(
    (next: ApiKeyPrefs) => {
      setApiKeysState(next);
      saveApiKeys(next);
      clearApiCaches();
    },
    []
  );

  const toggleFollow = useCallback(
    (artist: ArtistSummary) => {
      const cleanName = cleanArtistName(artist.name);
      setFollowed((prev) => {
        const exists = prev.some((a) => a.name.toLowerCase() === cleanName.toLowerCase());
        showToast(exists ? `Unfollowed ${cleanName}` : `Following ${cleanName}`);
        return exists
          ? prev.filter((a) => a.name.toLowerCase() !== cleanName.toLowerCase())
          : [{ ...artist, name: cleanName }, ...prev];
      });
    },
    [showToast]
  );

  const toggleSaveAlbum = useCallback(
    (album: AlbumSummary) => {
      setAlbums((prev) => {
        const exists = prev.some((a) => String(a.id) === String(album.id));
        showToast(exists ? 'Removed album from Library' : 'Saved album to Library');
        return exists ? prev.filter((a) => String(a.id) !== String(album.id)) : [album, ...prev];
      });
    },
    [showToast]
  );

  const createPlaylist = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed || playlists[trimmed]) {
        showToast('Playlist name already exists or is empty');
        return false;
      }
      setPlaylists((prev) => ({ ...prev, [trimmed]: [] }));
      showToast(`Created "${trimmed}"`);
      return true;
    },
    [playlists, showToast]
  );

  const renamePlaylist = useCallback(
    (oldName: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed || (trimmed !== oldName && playlists[trimmed])) {
        showToast('Invalid or duplicate playlist name');
        return false;
      }
      setPlaylists((prev) => {
        const next: PlaylistMap = {};
        for (const [k, v] of Object.entries(prev)) {
          next[k === oldName ? trimmed : k] = v;
        }
        return next;
      });
      showToast(`Renamed to "${trimmed}"`);
      return true;
    },
    [playlists, showToast]
  );

  const deletePlaylist = useCallback(
    (name: string) => {
      setPlaylists((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
      showToast(`Deleted "${name}"`);
      navigate({ type: 'home' });
    },
    [navigate, showToast]
  );

  const addTrackToPlaylist = useCallback(
    (playlistName: string, track: Track) => {
      setPlaylists((prev) => {
        const list = prev[playlistName] || [];
        if (list.some((x) => x.id === track.id)) {
          showToast(`Already in "${playlistName}"`);
          return prev;
        }
        showToast(`Added to "${playlistName}"`);
        return { ...prev, [playlistName]: [...list, track] };
      });
    },
    [showToast]
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistName: string, trackId: string) => {
      setPlaylists((prev) => ({
        ...prev,
        [playlistName]: (prev[playlistName] || []).filter((x) => x.id !== trackId),
      }));
      showToast(`Removed from "${playlistName}"`);
    },
    [showToast]
  );

  const addSearchHistory = useCallback((q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => [trimmed, ...prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, 12));
  }, []);

  const removeSearchHistory = useCallback((q: string) => {
    setRecentSearches((prev) => prev.filter((x) => x !== q));
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    showToast('Listening history cleared');
  }, [showToast]);

  const resetAllData = useCallback(() => {
    localStorage.clear();
    setLiked([]);
    setPlaylists({});
    setHistory([]);
    setFollowed([]);
    setAlbums([]);
    setRecentSearches([]);
    setResolvedIds({});
    showToast('Library & taste data reset');
  }, [showToast]);

  // Record completion/skip signal for Taste Engine
  const recordPreviousCompletion = useCallback(() => {
    const prev = activeStartTrackRef.current;
    if (!prev) return;
    const dur = audioEngine.audio.duration || prev.duration || 0;
    const played = audioEngine.audio.currentTime || 0;
    const rate = dur > 0 ? Math.min(1, Math.max(0, played / dur)) : 0.7;
    const skippedEarly = dur > 45 && played > 0.5 && played < 15;

    setHistory((h) =>
      h.map((entry) =>
        entry.id === prev.id
          ? { ...entry, completionRate: Math.max(entry.completionRate, rate), skippedEarly }
          : entry
      )
    );
  }, []);

  // Preload previous + next + Up Next tracks across active scrapers simultaneously
  const warmSurroundingTracks = useCallback(
    async (list: Track[], idx: number, activeTrack: Track) => {
      const prevCand = idx > 0 ? [list[idx - 1]] : [];
      const nextCands = list.slice(idx + 1, idx + 6);
      const candidates: Track[] = [...nextCands, ...prevCand];

      // Also fetch Up Next related songs if queue is short so upcoming recommendations are pre-warmed too
      if (nextCands.length < 4) {
        const rel = await fetchRelatedTracks(activeTrack).catch(() => [] as Track[]);
        for (const r of rel.slice(0, 4)) {
          if (r.id !== activeTrack.id && !candidates.some((c) => c.id === r.id)) {
            candidates.push(r);
          }
        }
      }

      if (!candidates.length) return;
      const items: Array<{ id: string; title: string; artist: string }> = [];
      const seenIds = new Set<string>();

      await Promise.allSettled(
        candidates.slice(0, 9).map(async (c) => {
          const knownYt = extractYoutubeId(c) || resolvedIds[c.id];
          if (knownYt && !seenIds.has(knownYt)) {
            seenIds.add(knownYt);
            items.push({ id: knownYt, title: c.title, artist: cleanArtistName(c.channel) });
          } else if (!knownYt) {
            const resolved = await resolveTrackYoutubeId(c);
            if (resolved && !seenIds.has(resolved)) {
              seenIds.add(resolved);
              setResolvedIds((prev) => ({ ...prev, [c.id]: resolved }));
              items.push({ id: resolved, title: c.title, artist: cleanArtistName(c.channel) });
            }
          }
        })
      );

      if (items.length) {
        void prefetchBatchTracks(items);
      }
    },
    [resolvedIds]
  );

  // Load & Play current queueIndex (caps attempts at 4 max, racing/failing over dual scrapers!)
  const loadAndPlayTrack = useCallback(
    async (targetQueue: Track[], idx: number) => {
      const track = targetQueue[idx];
      if (!track) return;

      recordPreviousCompletion();
      const myToken = ++loadTokenRef.current;
      activeStartTrackRef.current = track;

      const audio = audioEngine.audio;
      audio.pause();
      setCurrentTime(0);
      setDuration(track.duration || 0);
      setIsLoadingAudio(true);

      // Update dynamic cover accent color
      if (settings.coverTint && (track.cover || track.thumb)) {
        extractDominantColor(track.cover || track.thumb, (acc, bg) => {
          setAccentColor(acc);
          document.documentElement.style.setProperty('--acc', acc);
          document.documentElement.style.setProperty('--bgc', bg);
        });
      }

      // Fetch Lyrics in parallel
      setLyricsLoading(true);
      void fetchLyrics(track).then((lyr) => {
        if (myToken === loadTokenRef.current) {
          setLyrics(lyr);
          setLyricsLoading(false);
        }
      });

      try {
        let vid: string | null = extractYoutubeId(track) || resolvedIds[track.id] || null;
        if (!vid) {
          vid = await resolveTrackYoutubeId(track);
          if (myToken !== loadTokenRef.current) return;
          if (vid) {
            setResolvedIds((prev) => ({ ...prev, [track.id]: vid! }));
            track.yt = vid;
          }
        }

        if (!vid) {
          throw new Error('Could not find audio stream for this track');
        }

        audio.playbackRate = settings.playbackRate;
        audio.volume = muted ? 0 : volume;

        // Build ordered scraper endpoints (supports dual local scrapers + server proxy, capped at 4 attempts max)
        let directPool = getBrowserDirectScraperUrls();
        if (!directPool.length) {
          directPool = await detectWorkingBrowserScrapers(settings.externalScraperUrl);
          if (myToken !== loadTokenRef.current) return;
        }

        const candidateBases: string[] = [];
        for (const base of directPool) {
          if (!candidateBases.includes(base)) candidateBases.push(base);
        }
        // Always allow server '/api' route as a candidate
        candidateBases.push('');
        // Fill up to 4 total retry slots across primary/secondary scraper for transient YouTube hiccups
        const MAX_LOAD_ATTEMPTS = 4;
        while (candidateBases.length < MAX_LOAD_ATTEMPTS) {
          candidateBases.push(directPool[candidateBases.length % Math.max(1, directPool.length)] ?? '');
        }
        const attempts = candidateBases.slice(0, MAX_LOAD_ATTEMPTS);

        let playedBase: string | null = null;
        let lastErr: unknown = null;

        for (let attemptIdx = 0; attemptIdx < attempts.length; attemptIdx++) {
          if (myToken !== loadTokenRef.current) return;
          const base = attempts[attemptIdx];
          const isSameOrigin = base === '';
          const streamUrl = buildAudioStreamUrl(vid, {
            title: cleanTrackTitle(track.title),
            artist: cleanArtistName(track.channel),
            overrideBase: base,
          });

          try {
            audioEngine.setCrossOrigin(isSameOrigin);
            const harderFlag = attemptIdx >= 1 ? '&try_harder=1' : '';
            audio.src = attemptIdx > 0 ? `${streamUrl}${harderFlag}&_try=${attemptIdx + 1}` : streamUrl;
            audio.load();
            await audio.play();
            playedBase = base;
            break;
          } catch (playErr) {
            if (myToken !== loadTokenRef.current) return;
            if (playErr instanceof DOMException && playErr.name === 'NotAllowedError') {
              throw playErr;
            }
            lastErr = playErr;
          }
        }

        // Last-resort alternate YouTube ID rescue (same song, different upload) before failing
        if (playedBase === null) {
          try {
            const altQuery = `${cleanArtistName(track.channel)} ${cleanTrackTitle(track.title)} official audio`.trim();
            const altRes = await fetch(`/api/search?q=${encodeURIComponent(altQuery)}&type=yt`, {
              signal: AbortSignal.timeout(4500),
            });
            if (altRes.ok) {
              const altData = (await altRes.json()) as { results?: Track[] };
              const altTrack = (altData.results || []).find((cand) => {
                const cid = extractYoutubeId(cand);
                return cid && cid !== vid;
              });
              const altVid = altTrack ? extractYoutubeId(altTrack) : null;
              if (altVid && myToken === loadTokenRef.current) {
                for (const base of [directPool[0] ?? '', '']) {
                  if (myToken !== loadTokenRef.current) return;
                  try {
                    const isSameOrigin = base === '';
                    audioEngine.setCrossOrigin(isSameOrigin);
                    audio.src =
                      buildAudioStreamUrl(altVid, {
                        title: cleanTrackTitle(track.title),
                        artist: cleanArtistName(track.channel),
                        overrideBase: base,
                      }) + '&try_harder=1';
                    audio.load();
                    await audio.play();
                    playedBase = base;
                    setResolvedIds((prev) => ({ ...prev, [track.id]: altVid }));
                    break;
                  } catch {
                    // try next base
                  }
                }
              }
            }
          } catch {
            // preserve original error
          }
        }

        if (myToken !== loadTokenRef.current) return;
        if (playedBase === null) {
          // Inspect backend error detail if '/api' failed
          let serverDetail =
            'Track could not be loaded after 4 attempts. Check your scraper or try another song.';
          try {
            const probeResp = await fetch(buildAudioStreamUrl(vid, { overrideBase: '' }), {
              headers: { Range: 'bytes=0-1' },
              signal: AbortSignal.timeout(3500),
            });
            if (!probeResp.ok) {
              const errJson = (await probeResp.json().catch(() => null)) as { detail?: string } | null;
              if (errJson?.detail) serverDetail = errJson.detail;
            }
          } catch {
            if (lastErr instanceof Error && lastErr.message) serverDetail = lastErr.message;
          }
          throw new Error(serverDetail);
        }

        setScraperBannerVisible(false);

        const playedSameOrigin = playedBase === '';
        if (playedSameOrigin) {
          audioEngine.initWebAudio();
          audioEngine.resumeContext();
          audioEngine.setEqGains(settings.eqGains);
        }

        setStreamMeta({ codec: '', source: '' });
        setIsLoadingAudio(false);

        setHistory((prev) => {
          const existing = prev.find((x) => x.id === track.id);
          const nextEntry: HistoryEntry = {
            ...track,
            title: cleanTrackTitle(track.title),
            yt: vid || track.yt,
            playedAt: Date.now(),
            playCount: (existing?.playCount || 0) + 1,
            completionRate: existing?.completionRate ?? 0.8,
            skippedEarly: false,
          };
          return [nextEntry, ...prev.filter((x) => x.id !== track.id)].slice(0, 60);
        });

        if ('mediaSession' in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: cleanTrackTitle(track.title),
            artist: cleanArtistName(track.channel),
            album: track.album || 'Tyshi',
            artwork: track.cover || track.thumb ? [{ src: proxyImageUrl(track.cover || track.thumb), sizes: '512x512', type: 'image/jpeg' }] : [],
          });
        }

        // Proactively warm up prev, next, and Up Next tracks across scrapers
        void warmSurroundingTracks(targetQueue, idx, track);
      } catch (err) {
        if (myToken !== loadTokenRef.current) return;
        setIsLoadingAudio(false);
        const msg = err instanceof Error ? err.message : 'Unable to scrape track';
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          showToast('Tap Play to start audio');
        } else if (/scraper|cloud|blocked|port 8000/i.test(msg)) {
          setScraperBannerVisible(true);
        } else {
          showToast(msg);
        }
      }
    },
    [muted, recordPreviousCompletion, resolvedIds, settings.coverTint, settings.eqGains, settings.externalScraperUrl, settings.playbackRate, showToast, volume, warmSurroundingTracks]
  );

  const playList = useCallback(
    (tracks: Track[], startIndex = 0) => {
      if (!tracks.length) return;
      const safeIdx = Math.max(0, Math.min(startIndex, tracks.length - 1));
      const cloned = tracks.map((t) => ({ ...t }));
      setQueue(cloned);
      setQueueIndex(safeIdx);
      void loadAndPlayTrack(cloned, safeIdx);
    },
    [loadAndPlayTrack]
  );

  const playTrack = useCallback(
    (track: Track) => {
      playList([track], 0);
    },
    [playList]
  );

  const playWithRadio = useCallback(
    (track: Track) => {
      const cloned = { ...track };
      setQueue([cloned]);
      setQueueIndex(0);
      void loadAndPlayTrack([cloned], 0);
      setRadioLoading(true);
      void fetchRelatedTracks(cloned, 55)
        .then((related) => {
          const hiddenSet = new Set(hiddenIds);
          const filtered = interleaveQueue(
            related.filter((r) => r.id !== cloned.id && !hiddenSet.has(r.id)),
            50
          );
          if (!filtered.length) return;
          setQueue((prev) => {
            if (prev.length !== 1 || prev[0].id !== cloned.id) return prev;
            return [cloned, ...filtered];
          });
        })
        .finally(() => setRadioLoading(false));
    },
    [hiddenIds, loadAndPlayTrack]
  );

  const loadMoreRadio = useCallback(async () => {
    if (!currentTrack || radioLoading) return;
    setRadioLoading(true);
    try {
      const related = await fetchRelatedTracks(currentTrack, 105);
      const hiddenSet = new Set(hiddenIds);
      setQueue((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const fresh = related.filter((r) => !seen.has(r.id) && !hiddenSet.has(r.id));
        if (!fresh.length) {
          showToast('No additional tracks found');
          return prev;
        }
        const added = interleaveQueue(fresh, 50);
        showToast(`Added ${added.length} more tracks to Up Next`);
        return [...prev, ...added];
      });
    } finally {
      setRadioLoading(false);
    }
  }, [currentTrack, hiddenIds, radioLoading, showToast]);

  const refreshRadioQueue = useCallback(async () => {
    if (!currentTrack || radioLoading) return;
    setRadioLoading(true);
    try {
      const related = await fetchRelatedTracks(currentTrack, 60);
      const hiddenSet = new Set(hiddenIds);
      setQueue((prev) => {
        const head = prev.slice(0, queueIndex + 1);
        const pinned = prev.slice(queueIndex + 1).filter((t) => t.pinned);
        const seen = new Set([...head, ...pinned].map((t) => t.id));
        const fresh = interleaveQueue(
          related.filter((r) => !seen.has(r.id) && !hiddenSet.has(r.id)),
          50
        );
        return [...head, ...pinned, ...fresh];
      });
      showToast('Refreshed Up Next queue');
    } finally {
      setRadioLoading(false);
    }
  }, [currentTrack, hiddenIds, queueIndex, radioLoading, showToast]);

  const playNextInQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        if (prev.length === 0) {
          setQueueIndex(0);
          void loadAndPlayTrack([track], 0);
          return [{ ...track, pinned: true }];
        }
        const next = prev.slice();
        next.splice(queueIndex + 1, 0, { ...track, pinned: true, reason: track.reason || 'Pinned next' });
        return next;
      });
      showToast('Playing next');
    },
    [loadAndPlayTrack, queueIndex, showToast]
  );

  const addToQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        if (prev.length === 0) {
          setQueueIndex(0);
          void loadAndPlayTrack([track], 0);
          return [track];
        }
        return [...prev, { ...track, reason: track.reason || 'Added to queue' }];
      });
      showToast('Added to queue');
    },
    [loadAndPlayTrack, showToast]
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => {
        if (index === queueIndex || index < 0 || index >= prev.length) return prev;
        const next = prev.filter((_, i) => i !== index);
        if (index < queueIndex) setQueueIndex((q) => Math.max(0, q - 1));
        return next;
      });
    },
    [queueIndex]
  );

  const moveQueueItem = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (fromIdx === toIdx || fromIdx <= queueIndex || toIdx <= queueIndex) return;
      setQueue((prev) => {
        if (fromIdx >= prev.length || toIdx >= prev.length) return prev;
        const next = prev.slice();
        const [item] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, item);
        return next;
      });
    },
    [queueIndex]
  );

  const togglePinQueueItem = useCallback(
    (index: number) => {
      if (index <= queueIndex) return;
      setQueue((prev) => {
        if (index >= prev.length) return prev;
        const next = prev.slice();
        const target = { ...next[index], pinned: !next[index].pinned };
        next.splice(index, 1);
        if (target.pinned) {
          // Move pinned item ahead of unpinned auto-generated items
          let insertAt = queueIndex + 1;
          while (insertAt < next.length && next[insertAt].pinned) insertAt++;
          next.splice(insertAt, 0, target);
        } else {
          next.splice(Math.min(index, next.length), 0, target);
        }
        return next;
      });
    },
    [queueIndex]
  );

  const jumpToQueueIndex = useCallback(
    (index: number) => {
      if (index < 0 || index >= queue.length) return;
      setQueueIndex(index);
      void loadAndPlayTrack(queue, index);
    },
    [loadAndPlayTrack, queue]
  );

  const retryCurrentTrack = useCallback(() => {
    if (queue.length && queueIndex >= 0) {
      void loadAndPlayTrack(queue, queueIndex);
    }
  }, [loadAndPlayTrack, queue, queueIndex]);

  const togglePlay = useCallback(() => {
    const audio = audioEngine.audio;
    if (!audio.src || audio.error) {
      if (queue.length && queueIndex >= 0) {
        void loadAndPlayTrack(queue, queueIndex);
      }
      return;
    }
    audioEngine.resumeContext();
    if (audio.paused) {
      void audio.play().catch(() => {
        if (queue.length && queueIndex >= 0) {
          void loadAndPlayTrack(queue, queueIndex);
        }
      });
    } else {
      audio.pause();
    }
  }, [loadAndPlayTrack, queue, queueIndex]);

  const nextTrack = useCallback(async () => {
    if (!queue.length) return;
    if (shuffle && queue.length > 1) {
      let nextIdx = Math.floor(Math.random() * queue.length);
      if (nextIdx === queueIndex) nextIdx = (queueIndex + 1) % queue.length;
      setQueueIndex(nextIdx);
      void loadAndPlayTrack(queue, nextIdx);
      return;
    }
    if (queueIndex + 1 < queue.length) {
      const nextIdx = queueIndex + 1;
      setQueueIndex(nextIdx);
      void loadAndPlayTrack(queue, nextIdx);
      return;
    }
    if (repeatMode === 1) {
      setQueueIndex(0);
      void loadAndPlayTrack(queue, 0);
      return;
    }
    if (settings.autoNext && currentTrack) {
      setIsLoadingAudio(true);
      const related = await fetchRelatedTracks(currentTrack, 55);
      const hiddenSet = new Set(hiddenIds);
      const fresh = interleaveQueue(
        related.filter((r) => !queue.some((q) => q.id === r.id) && !hiddenSet.has(r.id)),
        50
      );
      if (fresh.length) {
        const nextQueue = [...queue, ...fresh];
        const nextIdx = queue.length;
        setQueue(nextQueue);
        setQueueIndex(nextIdx);
        void loadAndPlayTrack(nextQueue, nextIdx);
        return;
      }
      setIsLoadingAudio(false);
    }
    audioEngine.audio.pause();
  }, [currentTrack, hiddenIds, loadAndPlayTrack, queue, queueIndex, repeatMode, settings.autoNext, shuffle]);

  const prevTrack = useCallback(() => {
    const audio = audioEngine.audio;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    if (queueIndex > 0) {
      const prevIdx = queueIndex - 1;
      setQueueIndex(prevIdx);
      void loadAndPlayTrack(queue, prevIdx);
    } else {
      audio.currentTime = 0;
    }
  }, [loadAndPlayTrack, queue, queueIndex]);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioEngine.audio;
    if (!Number.isFinite(seconds)) return;
    audio.currentTime = Math.max(0, Math.min(seconds, audio.duration || seconds));
    setCurrentTime(audio.currentTime);
  }, []);

  const setVolume = useCallback(
    (vol: number, showHud = false) => {
      const clamped = Math.max(0, Math.min(1, vol));
      const oldPct = Math.round(volumeRef.current * 100);
      const newPct = Math.round(clamped * 100);
      volumeRef.current = clamped;
      setVolumeState(clamped);
      if (showHud) {
        setVolumeHud((hud) => ({
          visible: true,
          prevPct: hud.visible ? hud.pct : oldPct,
          pct: newPct,
          dir: newPct >= (hud.visible ? hud.pct : oldPct) ? 'up' : 'down',
          seq: hud.seq + 1,
        }));
        keepVolumeHudAlive();
      }
      mutedRef.current = clamped === 0;
      setMuted(clamped === 0);
      audioEngine.audio.volume = clamped;
      audioEngine.audio.muted = clamped === 0;
    },
    [keepVolumeHudAlive]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      audioEngine.audio.muted = next;
      return next;
    });
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(() => setRepeatMode((r) => ((r + 1) % 3) as 0 | 1 | 2), []);

  const downloadTrack = useCallback(
    async (track: Track) => {
      let vid: string | null = extractYoutubeId(track) || resolvedIds[track.id] || null;
      if (!vid) {
        showToast('Preparing download...');
        vid = await resolveTrackYoutubeId(track);
      }
      if (!vid) {
        showToast('Could not resolve download stream');
        return;
      }
      const cleanName = `${cleanArtistName(track.channel)} - ${track.title}`;
      const href = buildAudioStreamUrl(vid, {
        title: track.title,
        artist: cleanArtistName(track.channel),
        download: true,
        name: cleanName,
      });
      const a = document.createElement('a');
      a.href = href;
      a.download = `${cleanName}.m4a`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('Downloading audio');
    },
    [resolvedIds, showToast]
  );

  // Settings, EQ & Sleep timer
  const updateSettings = useCallback((patch: Partial<PlayerSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.playbackRate !== undefined) {
        audioEngine.audio.playbackRate = patch.playbackRate;
      }
      if (patch.coverTint === false) {
        document.documentElement.style.setProperty('--acc', '#10b981');
        document.documentElement.style.setProperty('--bgc', '#14241e');
        setAccentColor('#10b981');
      }
      return next;
    });
  }, []);

  const applyEqPreset = useCallback(
    (preset: EqPresetName) => {
      const gains = [...EQ_PRESETS[preset]] as [number, number, number, number, number];
      audioEngine.setEqGains(gains);
      updateSettings({ eqPreset: preset, eqGains: gains });
    },
    [updateSettings]
  );

  const setEqBand = useCallback(
    (index: number, db: number) => {
      setSettings((prev) => {
        const nextGains = [...prev.eqGains] as [number, number, number, number, number];
        nextGains[index] = db;
        audioEngine.setEqGains(nextGains);
        return { ...prev, eqGains: nextGains };
      });
    },
    []
  );

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      if (!minutes) {
        updateSettings({ sleepTimerEnd: null });
        showToast('Sleep timer turned off');
        return;
      }
      updateSettings({ sleepTimerEnd: Date.now() + minutes * 60_000 });
      showToast(`Sleep timer set for ${minutes} min`);
    },
    [showToast, updateSettings]
  );

  // Sleep timer interval check
  useEffect(() => {
    if (!settings.sleepTimerEnd) return;
    const id = window.setInterval(() => {
      if (settings.sleepTimerEnd && Date.now() >= settings.sleepTimerEnd) {
        audioEngine.audio.pause();
        updateSettings({ sleepTimerEnd: null });
        showToast('Sleep timer paused playback');
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [settings.sleepTimerEnd, showToast, updateSettings]);

  // Attach native <audio> listeners
  useEffect(() => {
    const audio = audioEngine.audio;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onPlaying = () => setIsLoadingAudio(false);
    const onWaiting = () => setIsLoadingAudio(true);
    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onLoadedMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onEnded = () => {
      if (repeatMode === 2) {
        audio.currentTime = 0;
        void audio.play().catch(() => {});
      } else {
        void nextTrack();
      }
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMeta);
    audio.addEventListener('ended', onEnded);

    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
      navigator.mediaSession.setActionHandler('nexttrack', () => void nextTrack());
      navigator.mediaSession.setActionHandler('play', () => void audio.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    }

    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
      audio.removeEventListener('ended', onEnded);
    };
  }, [nextTrack, prevTrack, repeatMode]);

  // Global keyboard shortcuts (including ArrowUp / ArrowDown +/- 5% Volume with animated HUD)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) && (target as HTMLInputElement).type !== 'range';
      if (e.key === 'Escape') {
        setFullScreenOpen(false);
        setSettingsOpen(false);
        dismissVolumeHud();
      }
      if (isInput) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const base = mutedRef.current ? 0 : volumeRef.current;
        setVolume(Math.min(1, Math.round((base + 0.05) * 100) / 100), true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const base = mutedRef.current ? 0 : volumeRef.current;
        setVolume(Math.max(0, Math.round((base - 0.05) * 100) / 100), true);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (currentTrack) setFullScreenOpen((o) => !o);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void nextTrack();
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        prevTrack();
      } else if (e.key === 'ArrowRight' && !e.shiftKey) {
        e.preventDefault();
        seekTo(audioEngine.audio.currentTime + 5);
      } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
        e.preventDefault();
        seekTo(audioEngine.audio.currentTime - 5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentTrack, dismissVolumeHud, muted, nextTrack, prevTrack, seekTo, setVolume, toggleMute, togglePlay, volume]);

  const value: MusicContextValue = {
    view,
    canGoBack: navPosRef.current > 0,
    canGoForward: navPosRef.current < navHistRef.current.length - 1,
    navigate,
    goBack,
    goForward,
    liked,
    playlists,
    history,
    followed,
    albums,
    recentSearches,
    tasteProfile,
    isLiked,
    isSavedInPlaylist,
    isTrackSaved,
    isFollowed,
    toggleLike,
    toggleSaveTrack,
    saveModalTrack,
    openSaveModal,
    closeSaveModal,
    hiddenIds,
    hideTrack,
    apiKeys,
    updateApiKeys,
    toggleFollow,
    toggleSaveAlbum,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    addSearchHistory,
    removeSearchHistory,
    clearHistory,
    resetAllData,
    queue,
    queueIndex,
    currentTrack,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    lyrics,
    lyricsLoading,
    radioLoading,
    streamMeta,
    playList,
    playTrack,
    playWithRadio,
    loadMoreRadio,
    refreshRadioQueue,
    playNextInQueue,
    addToQueue,
    removeFromQueue,
    moveQueueItem,
    togglePinQueueItem,
    jumpToQueueIndex,
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    volumeHud,
    openVolumeHud,
    keepVolumeHudAlive,
    dismissVolumeHud,
    toggleShuffle,
    cycleRepeat,
    downloadTrack,
    fullScreenOpen,
    setFullScreenOpen,
    floatingOpen,
    setFloatingOpen,
    rightPanelTab,
    setRightPanelTab,
    settingsOpen,
    setSettingsOpen,
    scraperBannerVisible,
    dismissScraperBanner,
    retryCurrentTrack,
    settings,
    updateSettings,
    applyEqPreset,
    setEqBand,
    setSleepTimer,
    toastMessage,
    showToast,
    accentColor,
  };

  return <MusicContext.Provider value={value}>{children}</MusicContext.Provider>;
};

export function useMusic(): MusicContextValue {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used inside MusicProvider');
  return ctx;
}
