import { Innertube, ClientType, Log } from 'youtubei.js';
import type { Request, Response } from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { URL } from 'node:url';

Log.setLevel(Log.Level.NONE);

const execFileAsync = promisify(execFile);

const HEAD_CHUNK_BYTES = 512 * 1024; // 512KB RAM head-chunk cache per track
const URL_TTL_MS = 3 * 3600 * 1000;
const MAX_URL_CACHE = 240;
const MAX_HEAD_CACHE = 36;
const LOCAL_SCRAPER_CANDIDATES = ['http://127.0.0.1:8000', 'http://127.0.0.1:8080'];
const SCRAPER_PROBE_TTL_MS = 8_000;

export interface ResolvedStream {
  url: string;
  mime: string;
  headers: Record<string, string>;
  contentLength?: number;
  bitrate?: number;
  codecLabel: string;
  sourceKind: 'youtube-innertube' | 'youtube-ytdlp' | 'youtube-mirror' | 'external-scraper';
  resolvedAt: number;
  vid: string;
}

interface HeadChunkEntry {
  buffer: Buffer;
  mime: string;
  totalLength?: number;
  codecLabel: string;
  sourceKind: ResolvedStream['sourceKind'];
}

const keepAliveHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30_000 });
const keepAliveHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30_000 });

const urlCache = new Map<string, ResolvedStream>();
const headCache = new Map<string, HeadChunkEntry>();
const inflightResolve = new Map<string, Promise<ResolvedStream>>();
const inflightPrefetch = new Map<string, Promise<void>>();

const innertubePool = new Map<string, Promise<Innertube>>();

function readConfigScraperUrl(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { scraper?: string };
      if (parsed?.scraper) return String(parsed.scraper).trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore malformed config.json
  }
  return '';
}

function normalizeScraperUrl(url: string): string {
  return (url || '')
    .trim()
    .replace(/^(https?:\/\/)0\.0\.0\.0(?=[:/]|$)/i, '$1127.0.0.1')
    .replace(/\/+$/, '');
}

function parseScraperUrls(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw || '').split(/[,\n;\s]+/)) {
    const clean = normalizeScraperUrl(part);
    if (clean && /^https?:\/\//i.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

let runtimeExternalScraperUrl = normalizeScraperUrl(
  process.env.SCRAPER_URL || readConfigScraperUrl() || ''
);
let runtimeExternalScraperUrls: string[] = parseScraperUrls(
  process.env.SCRAPER_URL || readConfigScraperUrl() || ''
);
let ytdlpAvailable: boolean | null = null;
let autoScraperCache: { urls: string[]; checkedAt: number } = { urls: [], checkedAt: 0 };

export function setExternalScraperUrl(url: string) {
  runtimeExternalScraperUrl = (url || '').trim();
  runtimeExternalScraperUrls = parseScraperUrls(url);
  autoScraperCache = { urls: [], checkedAt: 0 };
}

export function getExternalScraperUrl(): string {
  return runtimeExternalScraperUrl;
}

/**
 * Resolves ALL active Python scraper URLs in parallel (supports dual scrapers on :8000 and :8080
 * or comma-separated external URLs).
 */
export async function resolveActiveScraperUrls(): Promise<string[]> {
  if (runtimeExternalScraperUrls.length > 0) {
    return runtimeExternalScraperUrls;
  }
  const now = Date.now();
  if (now - autoScraperCache.checkedAt < SCRAPER_PROBE_TTL_MS) {
    return autoScraperCache.urls;
  }
  const results = await Promise.all(
    LOCAL_SCRAPER_CANDIDATES.map(async (candidate) => {
      try {
        const r = await fetch(`${candidate}/health`, {
          signal: AbortSignal.timeout(450),
        });
        if (r.ok) {
          const data = (await r.json().catch(() => null)) as { ok?: boolean } | null;
          if (data?.ok === true) return candidate;
        }
      } catch {
        // Local Python scraper not running on this candidate port
      }
      return null;
    })
  );
  const healthy = results.filter((u): u is string => Boolean(u));
  autoScraperCache = { urls: healthy, checkedAt: now };
  return healthy;
}

export async function resolveActiveScraperUrl(): Promise<string> {
  const all = await resolveActiveScraperUrls();
  return all[0] || '';
}

export function getInnertube(clientType: ClientType = ClientType.WEB): Promise<Innertube> {
  const key = String(clientType);
  let pending = innertubePool.get(key);
  if (!pending) {
    pending = Innertube.create({
      client_type: clientType,
      generate_session_locally: true,
      retrieve_player: clientType === ClientType.WEB,
    }).catch((err) => {
      innertubePool.delete(key);
      throw err;
    });
    innertubePool.set(key, pending);
  }
  return pending;
}

// Warm up default WEB & IOS Innertube sessions + probe local Python scraper at startup
void getInnertube(ClientType.WEB).catch(() => {});
void getInnertube(ClientType.IOS).catch(() => {});
void resolveActiveScraperUrl().catch(() => {});

async function hasYtDlp(): Promise<boolean> {
  if (ytdlpAvailable !== null) return ytdlpAvailable;
  try {
    await execFileAsync('which', ['yt-dlp'], { timeout: 2000 });
    ytdlpAvailable = true;
  } catch {
    ytdlpAvailable = false;
  }
  return ytdlpAvailable;
}

function setLru<K, V>(map: Map<K, V>, key: K, val: V, max: number) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function isValidYoutubeId(vid: string): boolean {
  return /^[\w-]{11}$/.test(vid);
}

const CLIENT_ORDER: Array<{ type: ClientType; ua?: string }> = [
  { type: ClientType.ANDROID_VR },
  { type: ClientType.TV },
  { type: ClientType.IOS, ua: 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X)' },
  { type: ClientType.ANDROID, ua: 'com.google.android.youtube/19.29.37 (Linux; U; Android 14)' },
  { type: ClientType.WEB },
];

async function extractWithInnertube(vid: string): Promise<ResolvedStream> {
  let lastError = 'No playable YouTube stream found';
  for (const { type, ua } of CLIENT_ORDER) {
    try {
      const yt = await getInnertube(type);
      const info = type === ClientType.WEB ? await yt.getInfo(vid) : await yt.getBasicInfo(vid);
      const status = info.playability_status?.status;
      if (status && status !== 'OK' && status !== 'LIVE_STREAM_OFFLINE') {
        lastError = info.playability_status?.reason || status;
        continue;
      }
      const allFormats = [
        ...(info.streaming_data?.adaptive_formats ?? []),
        ...(info.streaming_data?.formats ?? []),
      ];
      const audioFormats = allFormats.filter((f) => f.has_audio && !f.has_video);
      const mp4Formats = audioFormats
        .filter((f) => f.mime_type?.includes('audio/mp4') || f.mime_type?.includes('mp4a'))
        .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
      const sortedAudio = [
        ...mp4Formats,
        ...audioFormats.filter((f) => !mp4Formats.includes(f)).sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0)),
      ];

      for (const fmt of sortedAudio) {
        let streamUrl = fmt.url || '';
        if (!streamUrl && typeof fmt.decipher === 'function') {
          try {
            streamUrl = await fmt.decipher(yt.session.player);
          } catch {
            continue;
          }
        }
        if (!streamUrl) continue;

        const mime = fmt.mime_type?.split(';')[0]?.trim() || 'audio/mp4';
        const kbps = fmt.bitrate ? Math.round(fmt.bitrate / 1000) : 128;
        const codecLabel = mime.includes('mp4') ? `AAC ${kbps}kbps` : `OPUS ${kbps}kbps`;
        const headers: Record<string, string> = {};
        if (ua) headers['User-Agent'] = ua;
        if (process.env.YT_COOKIES) headers['Cookie'] = process.env.YT_COOKIES;

        return {
          url: streamUrl,
          mime,
          headers,
          contentLength: fmt.content_length ?? undefined,
          bitrate: fmt.bitrate ?? undefined,
          codecLabel,
          sourceKind: 'youtube-innertube',
          resolvedAt: Date.now(),
          vid,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(lastError);
}

async function extractWithYtDlp(vid: string): Promise<ResolvedStream> {
  if (!(await hasYtDlp())) {
    throw new Error('yt-dlp not installed');
  }
  const args = [
    '-f',
    'bestaudio*/best',
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--ignore-no-formats-error',
    '--extractor-args',
    'youtube:player_client=android_vr,tv,web_safari,web',
    `https://www.youtube.com/watch?v=${vid}`,
  ];
  const { stdout } = await execFileAsync('yt-dlp', args, { timeout: 14_000, maxBuffer: 4 * 1024 * 1024 });
  const info = JSON.parse(stdout);
  if (!info?.url) throw new Error('yt-dlp returned no stream URL');
  const ext = info.ext || 'm4a';
  const kbps = Math.round(info.abr || info.tbr || 128);
  return {
    url: info.url,
    mime: ext === 'webm' ? 'audio/webm' : 'audio/mp4',
    headers: info.http_headers || {},
    contentLength: info.filesize || info.filesize_approx || undefined,
    codecLabel: `${ext.toUpperCase()} ${kbps}kbps`,
    sourceKind: 'youtube-ytdlp',
    resolvedAt: Date.now(),
    vid,
  };
}

async function resolveMirrorYoutubeId(originalVid: string, title: string, artist: string): Promise<string | null> {
  if (!title) return null;
  try {
    const yt = await getInnertube(ClientType.WEB);
    const query = `${artist} ${title}`.trim();
    const res = await yt.music.search(query, { type: 'song' });
    const candidates = (res.songs?.contents ?? [])
      .map((item: unknown) => {
        const x = item as { id?: string; video_id?: string };
        return x.id || x.video_id;
      })
      .filter((id): id is string => Boolean(id && isValidYoutubeId(id) && id !== originalVid));
    return candidates[0] ?? null;
  } catch {
    return null;
  }
}

export async function resolveAudioStream(
  vid: string,
  opts: { fresh?: boolean; title?: string; artist?: string } = {}
): Promise<ResolvedStream> {
  const { fresh = false, title = '', artist = '' } = opts;

  if (!fresh) {
    const cached = urlCache.get(vid);
    if (cached && Date.now() - cached.resolvedAt < URL_TTL_MS) {
      setLru(urlCache, vid, cached, MAX_URL_CACHE);
      return cached;
    }
  }

  const flightKey = `${vid}:${fresh ? '1' : '0'}`;
  const pending = inflightResolve.get(flightKey);
  if (pending) return pending;

  const task = (async (): Promise<ResolvedStream> => {
    let lastError = 'Unable to scrape YouTube audio';
    try {
      const stream = await extractWithInnertube(vid);
      setLru(urlCache, vid, stream, MAX_URL_CACHE);
      return stream;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      try {
        const stream = await extractWithYtDlp(vid);
        setLru(urlCache, vid, stream, MAX_URL_CACHE);
        return stream;
      } catch (err2) {
        if (err2 instanceof Error && err2.message !== 'yt-dlp not installed') {
          lastError = err2.message;
        }
        // Only try a YouTube mirror if exact video failed across Innertube & yt-dlp
        if (title) {
          const mirrorVid = await resolveMirrorYoutubeId(vid, title, artist);
          if (mirrorVid) {
            try {
              const mirrorStream = await extractWithInnertube(mirrorVid);
              mirrorStream.sourceKind = 'youtube-mirror';
              setLru(urlCache, vid, mirrorStream, MAX_URL_CACHE);
              return mirrorStream;
            } catch {
              // preserve primary error
            }
          }
        }
        throw new Error(lastError);
      }
    }
  })();

  inflightResolve.set(flightKey, task);
  try {
    return await task;
  } finally {
    inflightResolve.delete(flightKey);
  }
}

function fetchBytesRange(
  targetUrl: string,
  headers: Record<string, string>,
  rangeHeader: string
): Promise<{ status: number; headers: http.IncomingHttpHeaders; stream: http.IncomingMessage }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const mod = parsed.protocol === 'https:' ? https : http;
    const agent = parsed.protocol === 'https:' ? keepAliveHttpsAgent : keepAliveHttpAgent;
    const req = mod.request(
      parsed,
      {
        method: 'GET',
        agent,
        headers: {
          ...headers,
          Range: rangeHeader,
        },
        timeout: 15_000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          fetchBytesRange(res.headers.location, headers, rangeHeader).then(resolve, reject);
          return;
        }
        resolve({ status: res.statusCode || 200, headers: res.headers, stream: res });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Upstream audio request timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function prefetchTrack(
  vid: string,
  title = '',
  artist = '',
  preferredScraperIdx = 0
): Promise<{ ok: boolean; buffered: boolean }> {
  if (!isValidYoutubeId(vid)) return { ok: false, buffered: false };
  if (headCache.has(vid)) return { ok: true, buffered: true };

  const existing = inflightPrefetch.get(vid);
  if (existing) {
    await existing;
    return { ok: true, buffered: headCache.has(vid) };
  }

  const job = (async () => {
    const scrapers = await resolveActiveScraperUrls();
    if (scrapers.length > 0) {
      // Try designated scraper shard first, then fall back to alternate scraper
      const ordered = scrapers.map((_, i) => scrapers[(i + preferredScraperIdx) % scrapers.length]);
      for (const scraperBase of ordered) {
        try {
          const extRes = await fetch(
            `${scraperBase}/prefetch/${vid}?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`,
            { signal: AbortSignal.timeout(7000) }
          );
          if (extRes.ok) return;
        } catch {
          // try next scraper in pool
        }
      }
    }

    const resolved = await resolveAudioStream(vid, { title, artist });
    const { status, headers, stream } = await fetchBytesRange(
      resolved.url,
      resolved.headers,
      `bytes=0-${HEAD_CHUNK_BYTES - 1}`
    );
    if (status >= 400) {
      stream.resume();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const buffer = Buffer.concat(chunks);
    let totalLength = resolved.contentLength;
    const cr = headers['content-range'];
    if (cr && cr.includes('/')) {
      const parsedTotal = Number(cr.split('/').pop());
      if (Number.isFinite(parsedTotal) && parsedTotal > 0) totalLength = parsedTotal;
    } else if (status === 200 && headers['content-length']) {
      totalLength = Number(headers['content-length']);
    }

    setLru(
      headCache,
      vid,
      {
        buffer,
        mime: String(headers['content-type'] || resolved.mime || 'audio/mp4'),
        totalLength,
        codecLabel: resolved.codecLabel,
        sourceKind: resolved.sourceKind,
      },
      MAX_HEAD_CACHE
    );
  })();

  inflightPrefetch.set(vid, job);
  try {
    await job;
    return { ok: true, buffered: headCache.has(vid) };
  } catch {
    return { ok: false, buffered: false };
  } finally {
    inflightPrefetch.delete(vid);
  }
}

function parseRangeHeader(rangeHeader: string | undefined): { start: number; end?: number } {
  if (!rangeHeader) return { start: 0 };
  const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
  if (!m) return { start: 0 };
  return {
    start: Number(m[1]),
    end: m[2] ? Number(m[2]) : undefined,
  };
}

export async function streamAudio(req: Request, res: Response) {
  const vid = String(req.params.vid || '');
  if (!isValidYoutubeId(vid)) {
    res.status(400).json({ detail: 'Invalid video ID' });
    return;
  }

  const title = String(req.query.title || '');
  const artist = String(req.query.artist || '');
  const name = String(req.query.name || '');
  const download = req.query.download === '1' || Boolean(name);
  const compatM4a = req.query.compat === 'm4a';
  const tryHarder = req.query.try_harder === '1';
  const rangeHdr = req.headers.range;

  // 1. Auto-route through connected Python scraper pool (supports dual-scraper hedged racing)
  const activeScrapers = await resolveActiveScraperUrls();
  if (activeScrapers.length > 0) {
    const qs = new URLSearchParams();
    if (title) qs.set('title', title);
    if (artist) qs.set('artist', artist);
    if (name) qs.set('name', name);
    if (download) qs.set('download', '1');
    if (tryHarder) qs.set('try_harder', '1');
    const extHeaders: Record<string, string> = {};
    if (rangeHdr) extHeaders['Range'] = rangeHdr;

    const raceFetchAudio = async (): Promise<globalThis.Response | null> => {
      if (activeScrapers.length === 1) {
        try {
          const r = await fetch(`${activeScrapers[0]}/audio/${vid}?${qs.toString()}`, {
            headers: extHeaders,
            signal: AbortSignal.timeout(14_000),
          });
          return r.ok || r.status === 206 ? r : null;
        } catch {
          return null;
        }
      }

      // Dual-scraper hedged race: start primary immediately, start secondary at 1100ms (or immediately on failure)
      return new Promise<globalThis.Response | null>((resolve) => {
        let done = false;
        let pending = activeScrapers.length;
        const ctrls: AbortController[] = [];
        let secondaryStarted = false;

        const finish = (resp: globalThis.Response | null, winnerCtrl?: AbortController) => {
          if (done) {
            if (resp && resp.body) void resp.body.cancel().catch(() => {});
            return;
          }
          done = true;
          for (const c of ctrls) {
            if (c !== winnerCtrl) c.abort();
          }
          resolve(resp);
        };

        const launch = (baseUrl: string) => {
          if (done) return;
          const ctrl = new AbortController();
          ctrls.push(ctrl);
          const timer = setTimeout(() => ctrl.abort(), 14_000);
          fetch(`${baseUrl}/audio/${vid}?${qs.toString()}`, { headers: extHeaders, signal: ctrl.signal })
            .then((r) => {
              clearTimeout(timer);
              if (r.ok || r.status === 206) {
                finish(r, ctrl);
              } else {
                if (r.body) void r.body.cancel().catch(() => {});
                throw new Error(String(r.status));
              }
            })
            .catch(() => {
              clearTimeout(timer);
              pending -= 1;
              if (!secondaryStarted && activeScrapers[1]) {
                secondaryStarted = true;
                launch(activeScrapers[1]);
              } else if (pending <= 0) {
                finish(null);
              }
            });
        };

        launch(activeScrapers[0]);
        setTimeout(() => {
          if (!done && !secondaryStarted && activeScrapers[1]) {
            secondaryStarted = true;
            launch(activeScrapers[1]);
          }
        }, 700);
      });
    };

    try {
      const extResp = await raceFetchAudio();
      if (extResp) {
        res.status(extResp.status);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('X-Stream-Source', 'external-scraper');
        const ct = extResp.headers.get('content-type');
        if (ct) res.setHeader('Content-Type', ct);
        const cl = extResp.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        const cr = extResp.headers.get('content-range');
        if (cr) res.setHeader('Content-Range', cr);
        const cd = extResp.headers.get('content-disposition');
        if (cd) res.setHeader('Content-Disposition', cd);
        if (extResp.body) {
          const reader = extResp.body.getReader();
          req.on('close', () => {
            void reader.cancel().catch(() => {});
          });
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!res.write(value)) {
              await new Promise<void>((r) => res.once('drain', r));
            }
          }
          res.end();
          return;
        }
      }
    } catch {
      // Fall through to built-in YouTube scraper
    }
  }

  // 2. Instant RAM head-chunk hit (<2ms) for initial playback bursts & Safari probes
  const { start, end } = parseRangeHeader(rangeHdr);
  const headEntry = !download ? headCache.get(vid) : undefined;
  if (headEntry && !compatM4a && end !== undefined && end < headEntry.buffer.length && start <= end) {
    const slice = headEntry.buffer.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', headEntry.mime);
    res.setHeader('Content-Length', String(slice.length));
    res.setHeader('X-Codec-Label', headEntry.codecLabel);
    res.setHeader('X-Stream-Source', headEntry.sourceKind);
    if (headEntry.totalLength) {
      res.setHeader('Content-Range', `bytes ${start}-${end}/${headEntry.totalLength}`);
    }
    res.end(slice);
    return;
  }

  // 3. Stream directly from resolved YouTube stream over keep-alive socket (with fresh + mirror retry)
  let resolved: ResolvedStream | null = null;
  let upstream: { status: number; headers: http.IncomingHttpHeaders; stream: http.IncomingMessage } | null = null;
  let lastStreamError = 'Unable to scrape YouTube stream';

  for (const fresh of [false, true]) {
    try {
      resolved = await resolveAudioStream(vid, { fresh, title, artist });
      const targetRange = rangeHdr || 'bytes=0-';
      const attempt = await fetchBytesRange(resolved.url, resolved.headers, targetRange);
      if (attempt.status < 400) {
        upstream = attempt;
        break;
      }
      lastStreamError = `Upstream HTTP ${attempt.status}`;
      attempt.stream.resume();
    } catch (err) {
      lastStreamError = err instanceof Error ? err.message : 'Unable to scrape YouTube stream';
    }
  }

  // Mirror rescue if exact video failed across both attempts
  if (!upstream && title) {
    try {
      const mirrorVid = await resolveMirrorYoutubeId(vid, title, artist);
      if (mirrorVid) {
        const mirrorStream = await resolveAudioStream(mirrorVid, { fresh: true, title, artist });
        const targetRange = rangeHdr || 'bytes=0-';
        const mirrorAttempt = await fetchBytesRange(mirrorStream.url, mirrorStream.headers, targetRange);
        if (mirrorAttempt.status < 400) {
          resolved = { ...mirrorStream, sourceKind: 'youtube-mirror' };
          upstream = mirrorAttempt;
        } else {
          mirrorAttempt.stream.resume();
        }
      }
    } catch {
      // preserve primary error
    }
  }

  if (!upstream || !resolved) {
    const needsScraper = /bot|sign in|login_required|yt-dlp not installed/i.test(lastStreamError);
    res.status(502).json({
      code: needsScraper ? 'SCRAPER_REQUIRED' : 'STREAM_FAILED',
      detail: needsScraper
        ? "YouTube blocked this cloud preview server IP. Run your local scraper (port 8000 & 8080) or run 'npm run dev' on your PC."
        : lastStreamError,
    });
    return;
  }

  // Transcode webm/opus -> AAC/ADTS on-the-fly if client explicitly needs M4A compatibility (e.g., iOS Safari)
  if (compatM4a && resolved.mime.includes('webm') && !download) {
    res.status(200);
    res.setHeader('Content-Type', 'audio/aac');
    res.setHeader('X-Codec-Label', 'AAC Live Remux');
    res.setHeader('X-Stream-Source', resolved.sourceKind);
    const ff = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      'pipe:0',
      '-vn',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-f',
      'adts',
      'pipe:1',
    ]);
    upstream.stream.pipe(ff.stdin);
    ff.stdout.pipe(res);
    req.on('close', () => {
      upstream?.stream.destroy();
      ff.kill('SIGKILL');
    });
    return;
  }

  res.status(upstream.status);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', String(upstream.headers['content-type'] || resolved.mime || 'audio/mp4'));
  res.setHeader('X-Codec-Label', resolved.codecLabel);
  res.setHeader('X-Stream-Source', resolved.sourceKind);
  res.setHeader('Access-Control-Expose-Headers', 'X-Codec-Label, X-Stream-Source');

  if (upstream.headers['content-length']) {
    res.setHeader('Content-Length', String(upstream.headers['content-length']));
  }
  if (upstream.headers['content-range']) {
    res.setHeader('Content-Range', String(upstream.headers['content-range']));
  }
  if (download) {
    const safeName = encodeURIComponent((name || title || vid).replace(/[^\w\s\-().]/g, '').trim() || vid);
    const ext = resolved.mime.includes('mpeg') ? 'mp3' : 'm4a';
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeName}.${ext}`);
  }

  upstream.stream.pipe(res);
  req.on('close', () => {
    upstream?.stream.destroy();
  });
}

export async function getScraperHealth() {
  const activeUrls = await resolveActiveScraperUrls();
  let externalOk = false;
  let externalVersion = '';
  const connectedScrapers: string[] = [];

  await Promise.all(
    activeUrls.map(async (url) => {
      try {
        const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1800) });
        if (r.ok) {
          const data = (await r.json().catch(() => null)) as { ok?: boolean; version?: string } | null;
          if (data?.ok === true) {
            externalOk = true;
            if (!externalVersion && data.version) externalVersion = data.version;
            connectedScrapers.push(url);
          }
        }
      } catch {
        // ignore offline candidate
      }
    })
  );

  return {
    ok: true,
    builtIn: true,
    cachedUrls: urlCache.size,
    cachedHeadChunks: headCache.size,
    ytdlp: await hasYtDlp(),
    externalScraperUrl: runtimeExternalScraperUrl || connectedScrapers.join(', ') || activeUrls[0] || '',
    activeScrapers: connectedScrapers,
    scraperCount: connectedScrapers.length,
    autoDetectedLocal: !runtimeExternalScraperUrl && externalOk,
    externalConnected: externalOk,
    externalVersion,
  };
}
