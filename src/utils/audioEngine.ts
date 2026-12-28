import { getBrowserDirectScraperUrl } from './scraperBridge';

const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

class TyshiAudioEngine {
  public readonly audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private freqBins = new Uint8Array(32);
  private eqInitialized = false;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
  }

  public isWebAudioAttached(): boolean {
    return this.eqInitialized;
  }

  public setCrossOrigin(anonymous: boolean): void {
    if (anonymous) {
      this.audio.crossOrigin = 'anonymous';
    } else if (!this.eqInitialized) {
      this.audio.removeAttribute('crossorigin');
      this.audio.crossOrigin = null;
    }
  }

  public initWebAudio(): void {
    if (this.eqInitialized || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.sourceNode = this.ctx.createMediaElementSource(this.audio);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqBins = new Uint8Array(this.analyser.frequencyBinCount);

      this.filters = EQ_FREQUENCIES.map((freq, idx) => {
        const f = this.ctx!.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = 0;
        return f;
      });

      let head: AudioNode = this.sourceNode;
      for (const filter of this.filters) {
        head.connect(filter);
        head = filter;
      }
      head.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.eqInitialized = true;
    } catch {
      // If WebAudio is blocked/unsupported in headless mode, fall back cleanly to raw <audio>
      this.eqInitialized = false;
    }
  }

  public resumeContext(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setEqGains(gains: [number, number, number, number, number]): void {
    this.filters.forEach((f, i) => {
      f.gain.value = gains[i] ?? 0;
    });
  }

  public getFrequencyData(): Uint8Array {
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.freqBins);
      return this.freqBins;
    }
    return this.freqBins;
  }

  public hasAnalyser(): boolean {
    return Boolean(this.analyser);
  }
}

export const audioEngine = new TyshiAudioEngine();

export function isAppleSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iP(hone|ad|od)|Safari/i.test(ua) && !/Chrome|Chromium|Android/i.test(ua);
}

export function buildAudioStreamUrl(
  vid: string,
  opts: { title?: string; artist?: string; download?: boolean; name?: string; overrideBase?: string } = {}
): string {
  const qs = new URLSearchParams();
  if (opts.title) qs.set('title', opts.title);
  if (opts.artist) qs.set('artist', opts.artist);
  if (opts.download) qs.set('download', '1');
  if (opts.name) qs.set('name', opts.name);
  const base = opts.overrideBase !== undefined ? opts.overrideBase : getBrowserDirectScraperUrl();
  if (base) {
    return `${base}/audio/${vid}?${qs.toString()}`;
  }
  if (!opts.download && isAppleSafari()) qs.set('compat', 'm4a');
  return `/api/audio/${vid}?${qs.toString()}`;
}

export function extractDominantColor(
  imageUrl: string,
  cb: (accent: string, bg: string) => void
): void {
  if (!imageUrl || typeof document === 'undefined') return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 12;
      canvas.height = 12;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 12, 12);
      const data = ctx.getImageData(0, 0, 12, 12).data;
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        count++;
      }
      r /= count || 1;
      g /= count || 1;
      b /= count || 1;
      const maxVal = Math.max(r, g, b, 1);
      const boost = Math.min(2.6, 225 / maxVal);
      const acc = `rgb(${Math.min(255, Math.round(r * boost))}, ${Math.min(255, Math.round(g * boost))}, ${Math.min(255, Math.round(b * boost))})`;
      const bg = `rgb(${Math.round(r * 0.45)}, ${Math.round(g * 0.45)}, ${Math.round(b * 0.45)})`;
      cb(acc, bg);
    } catch {
      // ignore canvas security errors
    }
  };
  img.src = imageUrl.startsWith('/') ? imageUrl : `/api/proxy?url=${encodeURIComponent(imageUrl)}`;
}
