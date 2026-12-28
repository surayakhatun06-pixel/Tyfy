import React, { useEffect, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import type { EqPresetName } from '../types/music';
import { EQ_PRESETS } from '../utils/storage';
import { useMusic } from '../context/MusicContext';
import {
  getBrowserDirectScraperUrls,
  refreshBoardUrl,
  probeBrowserScraperPool,
  setBrowserDirectScraperUrls,
} from '../utils/scraperBridge';

const SPEEDS = [0.75, 1, 1.25, 1.5];
const SLEEP_OPTIONS: Array<number | null> = [null, 15, 30, 45, 60];

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    settings,
    updateSettings,
    applyEqPreset,
    setSleepTimer,
    clearHistory,
    resetAllData,
    showToast,
  } = useMusic();

  const [scraperInput, setScraperInput] = useState(settings.externalScraperUrl || '');
  const [health, setHealth] = useState<{
    externalConnected?: boolean;
    autoDetectedLocal?: boolean;
    scraperCount?: number;
  } | null>(null);
  const [browserDirectCount, setBrowserDirectCount] = useState(0);
  const [autoLink, setAutoLink] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    setScraperInput(settings.externalScraperUrl || '');
    setBrowserDirectCount(getBrowserDirectScraperUrls().length);
    void refreshBoardUrl().then(setAutoLink);
    void fetch('/api/scraper/status')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});
  }, [settings.externalScraperUrl, settingsOpen]);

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
          directUrls.length > 0
            ? 'Connected to tunnel URL'
            : 'Saved URL (tunnel offline or unreachable)'
        );
      } else {
        setBrowserDirectScraperUrls([]);
        setBrowserDirectCount(0);
        showToast(d?.externalConnected ? 'Tunnel connected' : 'Using default connection');
      }
    } finally {
      setSaving(false);
    }
  };

  const activeSleepMins =
    settings.sleepTimerEnd && settings.sleepTimerEnd > Date.now()
      ? Math.max(1, Math.round((settings.sleepTimerEnd - Date.now()) / 60000))
      : null;

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        data-testid="settings-modal"
        className="w-full max-w-md rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden text-white"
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
              <div className="text-xs text-zinc-400">Tint highlights from the playing album</div>
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ coverTint: !settings.coverTint })}
              aria-pressed={settings.coverTint}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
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
              <div className="text-xs text-zinc-400">Keep playing similar songs after the queue ends</div>
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ autoNext: !settings.autoNext })}
              aria-pressed={settings.autoNext}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                settings.autoNext ? 'bg-[var(--acc)] text-zinc-950' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {settings.autoNext ? 'On' : 'Off'}
            </button>
          </div>

          {/* Playback Speed */}
          <div className="space-y-2 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium">Playback speed</div>
              <span className="text-xs text-zinc-400 tabular-nums">{settings.playbackRate}x</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {SPEEDS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => updateSettings({ playbackRate: rate })}
                  className={`py-2 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                    settings.playbackRate === rate
                      ? 'bg-white text-zinc-950'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>

          {/* Equalizer Preset */}
          <div className="space-y-2 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium">Sound equalizer</div>
              <span className="text-xs text-zinc-400">{settings.eqPreset}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(EQ_PRESETS) as EqPresetName[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyEqPreset(preset)}
                  className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors truncate ${
                    settings.eqPreset === preset
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Sleep Timer */}
          <div className="space-y-2 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium">Sleep timer</div>
              <span className="text-xs text-zinc-400 tabular-nums">
                {activeSleepMins ? `${activeSleepMins} min left` : 'Off'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {SLEEP_OPTIONS.map((mins) => {
                const isSelected = mins === null ? !activeSleepMins : Boolean(activeSleepMins && Math.abs(activeSleepMins - mins) <= 2);
                return (
                  <button
                    key={String(mins)}
                    type="button"
                    onClick={() => setSleepTimer(mins)}
                    className={`py-2 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-white text-zinc-950 font-semibold'
                        : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                    }`}
                  >
                    {mins ? `${mins}m` : 'Off'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Default Tunnel Link */}
          <form onSubmit={saveScraperUrl} className="space-y-2 pt-3 border-t border-white/10">
            <div>
              <div className="text-sm font-medium">Tunnel link</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Optional HTTPS tunnel URL for remote audio playback.
              </div>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={autoLink || scraperInput}
                readOnly={Boolean(autoLink)}
                onChange={(e) => setScraperInput(e.target.value)}
                placeholder="https://your-tunnel.trycloudflare.com"
                aria-label="Tunnel link"
                className="flex-1 min-w-0 bg-zinc-800 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
              />
              <button
                type="submit"
                disabled={saving || Boolean(autoLink)}
                className="px-3.5 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 flex items-center gap-1.5 shrink-0"
              >
                {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Save</span>
              </button>
            </div>
            {(autoLink || health) && (
              <div className="text-[11px] text-zinc-400">
                {autoLink
                  ? 'Link received automatically from your PC'
                  : health?.externalConnected || browserDirectCount > 0
                  ? 'Tunnel connected'
                  : 'Using default connection'}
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
