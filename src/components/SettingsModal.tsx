import React, { useEffect, useState } from 'react';
import { Check, KeyRound, RefreshCw, X } from 'lucide-react';
import type { ApiKeyPrefs, ApiStatusReport } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { clearApiCaches, fetchApiStatus, validateApiKeys } from '../utils/api';
import {
  getBrowserDirectScraperUrls,
  probeBrowserScraperPool,
  setBrowserDirectScraperUrls,
} from '../utils/scraperBridge';

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    settings,
    updateSettings,
    apiKeys,
    updateApiKeys,
    clearHistory,
    resetAllData,
    showToast,
  } = useMusic();

  const [scraperInput, setScraperInput] = useState(settings.externalScraperUrl || '');
  const [draftKeys, setDraftKeys] = useState<ApiKeyPrefs>(apiKeys);
  const [apiStatus, setApiStatus] = useState<ApiStatusReport | null>(null);
  const [validatingKeys, setValidatingKeys] = useState(false);

  const [health, setHealth] = useState<{
    builtIn?: boolean;
    cachedUrls?: number;
    cachedHeadChunks?: number;
    ytdlp?: boolean;
    externalConnected?: boolean;
    autoDetectedLocal?: boolean;
    externalScraperUrl?: string;
    activeScrapers?: string[];
    scraperCount?: number;
  } | null>(null);
  const [browserDirectCount, setBrowserDirectCount] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    setScraperInput(settings.externalScraperUrl || '');
    setDraftKeys(apiKeys);
    setBrowserDirectCount(getBrowserDirectScraperUrls().length);
    void fetch('/api/scraper/status')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});
    void fetchApiStatus().then((st) => {
      if (st) setApiStatus(st);
    });
  }, [apiKeys, settings.externalScraperUrl, settingsOpen]);

  if (!settingsOpen) return null;

  const saveScraperUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleaned = scraperInput.trim().replace(/\/+$/, '');
      updateSettings({ externalScraperUrl: cleaned });
      const r = await fetch('/api/scraper/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ externalScraperUrl: cleaned }),
      });
      const d = r.ok ? await r.json() : null;
      if (d) setHealth(d);

      if (cleaned && !d?.externalConnected) {
        const directUrls = await probeBrowserScraperPool(cleaned);
        setBrowserDirectScraperUrls(directUrls);
        setBrowserDirectCount(directUrls.length);
        showToast(
          directUrls.length > 1
            ? `Connected directly to ${directUrls.length} scrapers`
            : directUrls.length === 1
              ? 'Browser connected directly to your scraper'
              : 'Saved URL (scraper offline or blocked)'
        );
      } else {
        setBrowserDirectScraperUrls([]);
        setBrowserDirectCount(0);
        const count = Number(d?.scraperCount || 0);
        showToast(
          d?.externalConnected
            ? count > 1
              ? `Dual Python scrapers connected (${count})`
              : 'Connected to Python scraper'
            : 'Using built-in YouTube scraper'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveApiKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidatingKeys(true);
    try {
      const cleaned: ApiKeyPrefs = {
        spotifyClientId: draftKeys.spotifyClientId.trim(),
        spotifyClientSecret: draftKeys.spotifyClientSecret.trim(),
        youtubeApiKey: draftKeys.youtubeApiKey.trim(),
        lastfmApiKey: draftKeys.lastfmApiKey.trim(),
      };
      updateApiKeys(cleaned);
      clearApiCaches();
      const report = await validateApiKeys();
      if (report) {
        setApiStatus(report);
        const activeCount = [report.spotify.active, report.youtube.active, report.lastfm.active].filter(Boolean).length;
        showToast(activeCount > 0 ? `API connections updated (${activeCount + 1} active)` : 'API preferences saved');
      } else {
        showToast('API preferences saved locally');
      }
    } finally {
      setValidatingKeys(false);
    }
  };

  const badge = (info?: { active: boolean; source: string }) => {
    if (!info) return { label: 'Optional', cls: 'bg-white/[0.06] text-zinc-400' };
    if (info.source === 'builtin') return { label: 'Built-in', cls: 'bg-emerald-500/15 text-emerald-300' };
    if (info.active && info.source === 'env') return { label: 'Env', cls: 'bg-emerald-500/15 text-emerald-300' };
    if (info.active && info.source === 'client') return { label: 'Local', cls: 'bg-sky-500/15 text-sky-300' };
    return { label: 'Optional', cls: 'bg-white/[0.06] text-zinc-400' };
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        data-testid="settings-modal"
        className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="font-display text-base font-bold">Settings</h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[78vh] overflow-y-auto tyshi-scroll">
          {/* Dynamic Cover Colors */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium">Dynamic cover colors</div>
              <div className="text-xs text-zinc-400">Tint accent highlights from the playing album</div>
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ coverTint: !settings.coverTint })}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                settings.coverTint ? 'bg-[var(--acc)] text-zinc-950' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {settings.coverTint ? 'On' : 'Off'}
            </button>
          </div>

          {/* Auto-Next Play */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium">Auto-next continuous play</div>
              <div className="text-xs text-zinc-400">Automatically play taste-matched songs after queue ends</div>
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ autoNext: !settings.autoNext })}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                settings.autoNext ? 'bg-[var(--acc)] text-zinc-950' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {settings.autoNext ? 'On' : 'Off'}
            </button>
          </div>

          {/* Optional Multi-API Connections */}
          <form onSubmit={handleSaveApiKeys} className="space-y-3 pt-3 border-t border-white/10">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[var(--acc)]" />
              <div className="text-sm font-medium">API Keys &amp; Connections</div>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Optional keys are stored locally in your browser and sent securely via request headers only. Server environment variables always work automatically.
            </p>

            {/* Spotify Web API */}
            <div className="space-y-1.5 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">Catalog Artwork &amp; Popularity</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${badge(apiStatus?.spotify).cls}`}>
                  {badge(apiStatus?.spotify).label}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  autoComplete="off"
                  value={draftKeys.spotifyClientId}
                  onChange={(e) => setDraftKeys((p) => ({ ...p, spotifyClientId: e.target.value }))}
                  placeholder="Spotify Client ID"
                  aria-label="Spotify Client ID"
                  className="bg-zinc-800 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
                />
                <input
                  type="password"
                  autoComplete="off"
                  value={draftKeys.spotifyClientSecret}
                  onChange={(e) => setDraftKeys((p) => ({ ...p, spotifyClientSecret: e.target.value }))}
                  placeholder="Spotify Client Secret"
                  aria-label="Spotify Client Secret"
                  className="bg-zinc-800 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
                />
              </div>
            </div>

            {/* YouTube Data API v3 */}
            <div className="space-y-1.5 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">YouTube Data API v3</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${badge(apiStatus?.youtube).cls}`}>
                  {badge(apiStatus?.youtube).label}
                </span>
              </div>
              <input
                type="password"
                autoComplete="off"
                value={draftKeys.youtubeApiKey}
                onChange={(e) => setDraftKeys((p) => ({ ...p, youtubeApiKey: e.target.value }))}
                placeholder="YouTube API Key (optional, unlocks exact view counts)"
                aria-label="YouTube Data API v3 Key"
                className="w-full bg-zinc-800 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
              />
            </div>

            {/* Last.fm API */}
            <div className="space-y-1.5 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">Last.fm API</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${badge(apiStatus?.lastfm).cls}`}>
                  {badge(apiStatus?.lastfm).label}
                </span>
              </div>
              <input
                type="password"
                autoComplete="off"
                value={draftKeys.lastfmApiKey}
                onChange={(e) => setDraftKeys((p) => ({ ...p, lastfmApiKey: e.target.value }))}
                placeholder="Last.fm API Key (optional, boosts similar tracks)"
                aria-label="Last.fm API Key"
                className="w-full bg-zinc-800 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
              />
            </div>

            {/* MusicBrainz Built-in */}
            <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
              <div>
                <div className="font-medium text-zinc-200">MusicBrainz Metadata</div>
                <div className="text-[11px] text-zinc-400">Open fallback catalog — no API key required</div>
              </div>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${badge(apiStatus?.musicbrainz ?? { active: true, source: 'builtin' }).cls}`}>
                Built-in
              </span>
            </div>

            <button
              type="submit"
              disabled={validatingKeys}
              data-testid="save-validate-keys-btn"
              className="w-full py-2.5 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {validatingKeys ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{validatingKeys ? 'Validating...' : 'Save & Validate Keys'}</span>
            </button>
          </form>

          {/* Scraper Engine Connector */}
          <form onSubmit={saveScraperUrl} className="space-y-2.5 pt-3 border-t border-white/10">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-medium">External Scraper Connection</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  Auto-detects <code className="text-zinc-300">:8000</code> and <code className="text-zinc-300">:8080</code>, or paste your separate scraper URL(s).
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={scraperInput}
                onChange={(e) => setScraperInput(e.target.value)}
                placeholder="http://localhost:8000, http://localhost:8080"
                className="flex-1 min-w-0 bg-zinc-800 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
              />
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 flex items-center gap-1.5 shrink-0"
              >
                {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Save</span>
              </button>
            </div>
            {health && (
              <div className="text-[11px] text-zinc-400 font-mono-nums flex flex-wrap gap-2">
                <span>
                  {health.externalConnected
                    ? (health.scraperCount ?? 1) > 1
                      ? `Dual Python scrapers active (${health.scraperCount})`
                      : health.autoDetectedLocal
                        ? 'Python scraper auto-connected'
                        : 'Python scraper connected'
                    : browserDirectCount > 0
                      ? browserDirectCount > 1
                        ? `Dual browser scrapers active (${browserDirectCount})`
                        : 'Browser direct scraper active'
                      : 'Built-in YouTube scraper active'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{health.cachedHeadChunks ?? 0} tracks pre-buffered</span>
              </div>
            )}
          </form>

          {/* Data Controls */}
          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={clearHistory}
              className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200"
            >
              Clear listening history
            </button>
            <button
              type="button"
              onClick={() => {
                resetAllData();
                setSettingsOpen(false);
              }}
              className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-300"
            >
              Reset all data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
