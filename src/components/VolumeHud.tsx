import React, { useRef, useState } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useMusic } from '../context/MusicContext';

/**
 * Single sleek frosted-glass Volume HUD inspired by translucent control bars:
 * volume icon left (tap to mute/unmute), sliding translucent white fill ending in
 * a crisp vertical white capsule indicator, and clean sans-serif percentage right.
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
    setVolume(Math.round(ratio * 100) / 100, true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    keepVolumeHudAlive();
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    keepVolumeHudAlive();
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

  return (
    <div
      data-testid="volume-hud"
      role="status"
      aria-live="polite"
      onPointerEnter={keepVolumeHudAlive}
      onClick={(e) => e.stopPropagation()}
      className="vol-hud-enter fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 z-[110] w-[min(86vw,300px)] select-none pointer-events-auto"
    >
      <div className="relative h-12 px-3 rounded-[18px] bg-[#16161f]/75 backdrop-blur-2xl border border-white/[0.20] shadow-[0_18px_48px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.2)] flex items-center gap-2.5">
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
          className="w-8 h-8 rounded-full flex items-center justify-center text-white/95 hover:text-white active:scale-95 transition-transform shrink-0"
        >
          <Icon className="w-[18px] h-[18px]" strokeWidth={2.2} />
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
          className="relative flex-1 h-7 rounded-[10px] bg-white/[0.10] overflow-hidden cursor-pointer touch-none flex items-center"
        >
          <div
            className="h-full rounded-[10px] bg-white/[0.32] pointer-events-none transition-[width] duration-100 ease-out flex items-center justify-end"
            style={{
              width: `${Math.max(pct, 0)}%`,
              minWidth: pct > 0 ? '10px' : '0px',
            }}
          >
            {pct > 0 && (
              <span
                aria-hidden="true"
                className={`w-[3px] h-4 mr-1 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.5)] transition-transform duration-100 shrink-0 ${
                  dragging ? 'scale-y-115' : 'scale-y-100'
                }`}
              />
            )}
          </div>
        </div>

        <span
          key={volumeHud.seq}
          data-testid="volume-hud-pct"
          className={`w-10 text-right shrink-0 font-sans text-[14px] font-semibold tracking-tight text-white/95 tabular-nums ${
            volumeHud.dir === 'up' ? 'vol-pct-up' : 'vol-pct-down'
          }`}
        >
          {pct}%
        </span>
      </div>
    </div>
  );
};
