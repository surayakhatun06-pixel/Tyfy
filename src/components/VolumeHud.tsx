import React, { useRef, useState } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useMusic } from '../context/MusicContext';

/**
 * Compact, ultra-smooth YouTube-style Volume HUD pill.
 * Triggered by keyboard volume keys (ArrowUp / ArrowDown) or mobile tap — never by bottom mouse/touch sliders.
 * Uses GPU-composited bar fill with zero remounting so percentage ticks stay instantaneous.
 */
export const VolumeHud: React.FC = () => {
  const { volumeHud, volume, muted, setVolume, toggleMute, keepVolumeHudAlive } = useMusic();
  const barRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  if (!volumeHud.visible) return null;

  const pct = muted ? 0 : Math.round(volume * 100);
  const Icon = pct === 0 ? VolumeX : pct < 45 ? Volume1 : Volume2;

  const updateFromClientX = (clientX: number) => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setVolume(Math.round(ratio * 100) / 100, false);
    keepVolumeHudAlive();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore release errors
    }
    keepVolumeHudAlive();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const delta = e.deltaY !== 0 ? -e.deltaY : e.deltaX;
    const step = Math.sign(delta) * Math.max(0.02, Math.min(0.06, Math.abs(delta) / 1400));
    const base = muted ? 0 : volume;
    setVolume(Math.round(Math.max(0, Math.min(1, base + step)) * 100) / 100, false);
    keepVolumeHudAlive();
  };

  return (
    <div
      data-testid="volume-hud"
      role="status"
      aria-live="polite"
      onPointerEnter={keepVolumeHudAlive}
      onWheel={handleWheel}
      onClick={(e) => e.stopPropagation()}
      className="vol-hud-enter fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 z-[110] select-none pointer-events-auto"
    >
      <div className="h-9 pl-2 pr-3 rounded-full bg-black/78 backdrop-blur-xl border border-white/[0.12] shadow-[0_10px_28px_rgba(0,0,0,0.48)] flex items-center gap-2">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            toggleMute();
            keepVolumeHudAlive();
          }}
          aria-label={pct === 0 ? 'Unmute volume' : 'Mute volume'}
          data-testid="volume-hud-mute-btn"
          className="w-6 h-6 rounded-full flex items-center justify-center text-white/90 hover:text-white active:scale-90 transition-transform shrink-0"
        >
          <Icon className="w-3.5 h-3.5" strokeWidth={2.2} />
        </button>

        <div
          ref={barRef}
          role="slider"
          aria-label="Volume level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          tabIndex={0}
          data-testid="volume-hud-slider"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-24 sm:w-28 h-5 flex items-center cursor-pointer touch-none"
        >
          <div className="w-full h-[3px] rounded-full bg-white/20 overflow-hidden">
            <div
              className={`h-full w-full origin-left bg-white rounded-full will-change-transform ${
                dragging ? 'transition-none' : 'transition-transform duration-75 ease-out'
              }`}
              style={{ transform: `scaleX(${pct / 100})` }}
            />
          </div>
          <span
            aria-hidden="true"
            className={`absolute top-1/2 -translate-y-1/2 -ml-[5px] w-2.5 h-2.5 rounded-full bg-white shadow-sm pointer-events-none will-change-transform ${
              dragging ? 'scale-115 transition-none' : 'scale-100 transition-all duration-75 ease-out'
            }`}
            style={{ left: `${pct}%` }}
          />
        </div>

        <span
          data-testid="volume-hud-pct"
          className="w-8 text-right shrink-0 font-sans text-xs font-medium text-white/95 tabular-nums leading-none"
        >
          {pct}%
        </span>
      </div>
    </div>
  );
};
