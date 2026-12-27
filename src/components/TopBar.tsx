import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  PictureInPicture2,
  Play,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { SearchSuggestion, Track } from '../types/music';
import { cleanArtistName, cleanTrackTitle, extractYoutubeId, formatDuration } from '../utils/tasteEngine';
import { fetchSearchSuggestions, prefetchBatchTracks } from '../utils/api';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage } from './MediaElements';

export const TopBar: React.FC = () => {
  const {
    view,
    canGoBack,
    canGoForward,
    navigate,
    goBack,
    goForward,
    recentSearches,
    addSearchHistory,
    removeSearchHistory,
    playTrack,
    floatingOpen,
    setFloatingOpen,
    setSettingsOpen,
    currentTrack,
  } = useMusic();

  const [query, setQuery] = useState(view.type === 'search' ? view.query : '');
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [topMatch, setTopMatch] = useState<Track | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (view.type === 'search') {
      setQuery(view.query);
    }
  }, [view]);

  // '/' shortcut focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && ['INPUT', 'TEXTAREA'].includes(target.tagName);
      if (e.key === '/' && !isInput) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Live YouTube autocomplete fetch
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setTopMatch(null);
      setActiveIdx(-1);
      return;
    }

    const timer = window.setTimeout(async () => {
      const res = await fetchSearchSuggestions(trimmed);
      setSuggestions(res.suggestions);
      setTopMatch(res.topMatch);
      setActiveIdx(-1);
      if (res.topMatch) {
        const vid = extractYoutubeId(res.topMatch);
        if (vid) {
          void prefetchBatchTracks([{ id: vid, title: res.topMatch.title, artist: cleanArtistName(res.topMatch.channel) }]);
        }
      }
    }, 90);

    return () => window.clearTimeout(timer);
  }, [query]);

  const submitSearch = (qText: string) => {
    const cleaned = qText.trim();
    if (!cleaned) return;
    addSearchHistory(cleaned);
    setFocused(false);
    inputRef.current?.blur();
    navigate({ type: 'search', query: cleaned, tab: 'all' });
  };

  const displayList: Array<{ label: string; isHistory: boolean }> = query.trim()
    ? suggestions.map((s) => ({ label: s.text, isHistory: false }))
    : recentSearches.slice(0, 6).map((s) => ({ label: s, isHistory: true }));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => Math.min(displayList.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) => Math.max(-1, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIdx >= 0 && displayList[activeIdx]) {
        submitSearch(displayList[activeIdx].label);
      } else {
        submitSearch(query);
      }
    } else if (e.key === 'Escape') {
      setFocused(false);
      inputRef.current?.blur();
    }
  };

  const showDropdown = focused && (displayList.length > 0 || topMatch !== null);

  const isHome = view.type === 'home';

  return (
    <header className="relative z-40 grid grid-cols-[auto_1fr_auto] md:grid-cols-[1fr_minmax(0,40rem)_1fr] items-center gap-2 md:gap-3 px-2.5 md:px-4 h-12 md:h-14 bg-[#0b0b0f]/95 border-b border-white/[0.08]">
      {/* Left: Brand on Home; Back (and optional Forward on PC) on other pages */}
      <div className="justify-self-start flex items-center gap-1.5 shrink-0 min-w-[40px] md:min-w-[84px]">
        {isHome ? (
          <button
            type="button"
            onClick={() => navigate({ type: 'home' })}
            data-testid="topbar-brand"
            className="font-display font-bold text-base md:text-lg tracking-tight text-white px-2 py-1 rounded-lg hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            <img src="/logo.png" alt="Tyshi" className="w-9 h-9" />
          </button>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={goBack}
              aria-label="Go back"
              title="Back"
              data-testid="topbar-back-btn"
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[#181821] border border-white/12 text-zinc-100 hover:bg-[#232330] transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            {canGoForward && (
              <button
                type="button"
                onClick={goForward}
                aria-label="Go forward"
                title="Forward"
                className="hidden md:flex w-9 h-9 rounded-full items-center justify-center bg-[#181821] border border-white/12 text-zinc-100 hover:bg-[#232330] transition-colors shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Center: Symmetrical Auto-Detect Search */}
      <div className="w-full min-w-0 justify-self-center flex items-center gap-2" ref={boxRef}>
        <div className="relative flex-1 min-w-0">
          <div className="flex items-center h-9 md:h-10 rounded-full bg-[#16161e] border border-white/12 focus-within:border-white/30 px-3 gap-2 transition-colors">
            <button
              type="button"
              onClick={() => (query.trim() ? submitSearch(query) : inputRef.current?.focus())}
              aria-label="Run search"
              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white shrink-0"
            >
              <Search className="w-4 h-4" />
            </button>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onFocus={() => setFocused(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setFocused(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search"
              aria-label="Search music"
              className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSuggestions([]);
                  setTopMatch(null);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* YouTube-Caliber Predictive Search Dropdown (full-width overlay on mobile) */}
          {showDropdown && (
            <div
              data-testid="search-dropdown"
              className="max-md:fixed max-md:left-2.5 max-md:right-2.5 max-md:top-[52px] md:absolute md:left-0 md:right-0 md:top-12 rounded-2xl bg-[#16161e]/98 backdrop-blur-2xl border border-white/14 shadow-[0_24px_60px_rgba(0,0,0,0.75)] overflow-hidden z-50"
            >
              {topMatch && query.trim().length >= 3 && (
                <div className="p-2 border-b border-white/[0.08]">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-400">
                    Instant match
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addSearchHistory(query.trim());
                      setFocused(false);
                      playTrack(topMatch);
                    }}
                    className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left transition-colors"
                  >
                    <ArtworkImage src={topMatch.cover || topMatch.thumb} alt={topMatch.title} className="w-11 h-11 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white truncate">{cleanTrackTitle(topMatch.title)}</div>
                      <div className="text-xs text-zinc-400 truncate">
                        {cleanArtistName(topMatch.channel)}
                        {topMatch.duration > 0 ? ` · ${formatDuration(topMatch.duration)}` : ''}
                      </div>
                    </div>
                    <span className="w-9 h-9 rounded-full bg-[var(--acc)] text-zinc-950 flex items-center justify-center shrink-0">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </span>
                  </button>
                </div>
              )}

              <div className="p-1.5 max-h-72 overflow-y-auto tyshi-scroll">
                {displayList.map((item, idx) => {
                  const qLow = query.trim().toLowerCase();
                  const labelLow = item.label.toLowerCase();
                  const starts = qLow && labelLow.startsWith(qLow);
                  return (
                    <div
                      key={`${item.label}-${idx}`}
                      className={`flex items-center rounded-xl transition-colors ${
                        idx === activeIdx ? 'bg-white/15' : 'hover:bg-white/10'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => submitSearch(item.label)}
                        className="flex-1 flex items-center gap-3 px-3 py-2.5 text-left text-sm text-zinc-200 min-w-0"
                      >
                        {item.isHistory ? (
                          <Clock className="w-4 h-4 text-zinc-500 shrink-0" />
                        ) : (
                          <Search className="w-4 h-4 text-zinc-500 shrink-0" />
                        )}
                        <span className="truncate">
                          {starts ? (
                            <>
                              <span className="text-zinc-400">{item.label.slice(0, qLow.length)}</span>
                              <span className="font-semibold text-white">{item.label.slice(qLow.length)}</span>
                            </>
                          ) : (
                            item.label
                          )}
                        </span>
                      </button>
                      {item.isHistory && (
                        <button
                          type="button"
                          onClick={() => removeSearchHistory(item.label)}
                          aria-label={`Remove ${item.label} from search history`}
                          className="w-9 h-9 flex items-center justify-center text-zinc-500 hover:text-white shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Floating Mini Window & Settings */}
      <div className="justify-self-end flex items-center gap-1.5 shrink-0 min-w-[40px] md:min-w-[84px] justify-end">
        {currentTrack && (
          <button
            type="button"
            onClick={() => setFloatingOpen(!floatingOpen)}
            aria-label="Toggle floating player"
            title="Floating mini player"
            className={`hidden md:flex w-10 h-10 rounded-full items-center justify-center transition-colors ${
              floatingOpen
                ? 'bg-[var(--acc)]/20 text-[var(--acc)]'
                : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
            }`}
          >
            <PictureInPicture2 className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Settings"
          title="Settings"
          className="w-10 h-10 rounded-full flex items-center justify-center bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
