let browserDirectScraperUrls: string[] = [];
let lastNegativeProbeAt = 0;

export function normalizeBrowserScraperUrl(url: string): string {
  return (url || '')
    .trim()
    .replace(/^(https?:\/\/)0\.0\.0\.0(?=[:/]|$)/i, '$1localhost')
    .replace(/\/+$/, '');
}

/**
 * Parses single or comma/whitespace-separated scraper URLs (e.g. two simultaneous scrapers on :8000, :8080)
 */
export function parseScraperUrlList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw || '').split(/[,\n;\s]+/)) {
    const clean = normalizeBrowserScraperUrl(part);
    if (clean && /^https?:\/\//i.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

// Link published by the scraper PC (see netlify/functions/scraper-link.mts). It wins over saved links.
let boardUrl = '';

export async function refreshBoardUrl(): Promise<string> {
  try {
    const r = await fetch('/scraper-link', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const url = normalizeBrowserScraperUrl(((await r.json()) as { url?: string }).url || '');
    // Use it straight away: a brand-new tunnel can take a minute to answer a health check.
    boardUrl = url;
  } catch {
    // Keep the last known link if the website could not be asked
  }
  return boardUrl;
}

export function getBrowserDirectScraperUrls(): string[] {
  return boardUrl ? [boardUrl] : browserDirectScraperUrls;
}

export function getBrowserDirectScraperUrl(): string {
  return getBrowserDirectScraperUrls()[0] || '';
}

export function setBrowserDirectScraperUrls(urls: string[]): void {
  const cleaned = urls.map(normalizeBrowserScraperUrl).filter(Boolean);
  browserDirectScraperUrls = [...new Set(cleaned)];
}

export function setBrowserDirectScraperUrl(url: string): void {
  setBrowserDirectScraperUrls(parseScraperUrlList(url));
}

export async function probeBrowserScraper(candidateUrl: string): Promise<boolean> {
  const clean = normalizeBrowserScraperUrl(candidateUrl);
  if (!clean) return false;
  try {
    const r = await fetch(`${clean}/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!r.ok) return false;
    const data = (await r.json().catch(() => null)) as { ok?: boolean } | null;
    return Boolean(data?.ok);
  } catch {
    return false;
  }
}

export async function probeBrowserScraperPool(rawList: string): Promise<string[]> {
  const parsed = parseScraperUrlList(rawList);
  if (!parsed.length) return [];
  const checks = await Promise.all(
    parsed.map(async (url) => ((await probeBrowserScraper(url)) ? url : null))
  );
  return checks.filter((u): u is string => Boolean(u));
}

/**
 * Discovers ALL healthy scrapers running in parallel (e.g. dual scrapers on :8000 and :8080).
 */
export async function detectWorkingBrowserScrapers(preferredRaw = '', force = false): Promise<string[]> {
  if (boardUrl || (await refreshBoardUrl())) return [boardUrl];
  if (!force && browserDirectScraperUrls.length > 0) {
    return browserDirectScraperUrls;
  }
  const now = Date.now();
  if (!force && !preferredRaw && now - lastNegativeProbeAt < 10_000) {
    return [];
  }

  const envTunnel =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SCRAPER_URL
      ? String(import.meta.env.VITE_SCRAPER_URL)
      : '';
  const candidates: string[] = [
    ...parseScraperUrlList(preferredRaw),
    ...parseScraperUrlList(envTunnel),
  ];
  if (typeof window !== 'undefined') {
    const isLocalHost =
      window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    const isHttp = window.location.protocol === 'http:';
    if (isLocalHost || isHttp) {
      for (const localUrl of [
        'http://localhost:8000',
        'http://localhost:8080',
        'http://127.0.0.1:8000',
        'http://127.0.0.1:8080',
      ]) {
        if (!candidates.includes(localUrl)) candidates.push(localUrl);
      }
      if (!isLocalHost && !window.location.hostname.endsWith('.run.app')) {
        for (const port of [8000, 8080]) {
          const hostCandidate = `${window.location.protocol}//${window.location.hostname}:${port}`;
          if (!candidates.includes(hostCandidate)) candidates.push(hostCandidate);
        }
      }
    }
  }

  const settled = await Promise.all(
    candidates.map(async (url) => ((await probeBrowserScraper(url)) ? url : null))
  );
  const healthy: string[] = [];
  const seenHosts = new Set<string>();
  for (const url of settled) {
    if (!url) continue;
    // Deduplicate localhost vs 127.0.0.1 on the same port while keeping different ports (8000 & 8080)
    const canonical = url.replace('://127.0.0.1:', '://localhost:');
    if (!seenHosts.has(canonical)) {
      seenHosts.add(canonical);
      healthy.push(url);
    }
  }

  if (healthy.length > 0) {
    browserDirectScraperUrls = healthy;
    return healthy;
  }
  lastNegativeProbeAt = Date.now();
  return [];
}

export async function detectWorkingBrowserScraper(preferredRaw = '', force = false): Promise<string> {
  const found = await detectWorkingBrowserScrapers(preferredRaw, force);
  return found[0] || '';
}

/**
 * Dual-scraper hedged request: calls primary scraper immediately and kicks off secondary
 * scraper automatically if primary errors or takes longer than `hedgeDelayMs`.
 */
export async function raceScraperJson<T>(
  urls: string[],
  pathWithQuery: string,
  hedgeDelayMs = 950,
  timeoutMs = 7000
): Promise<T | null> {
  const cleanUrls = urls.filter(Boolean);
  if (!cleanUrls.length) return null;
  if (cleanUrls.length === 1) {
    try {
      const r = await fetch(`${cleanUrls[0]}${pathWithQuery}`, { signal: AbortSignal.timeout(timeoutMs) });
      return r.ok ? ((await r.json()) as T) : null;
    } catch {
      return null;
    }
  }

  return new Promise<T | null>((resolve) => {
    let settled = false;
    let remaining = cleanUrls.length;
    const controllers: AbortController[] = [];

    const finish = (val: T | null) => {
      if (settled) return;
      settled = true;
      for (const c of controllers) c.abort();
      resolve(val);
    };

    let hedged = false;

    const launch = (baseUrl: string) => {
      if (settled) return;
      const ctrl = new AbortController();
      controllers.push(ctrl);
      const t = window.setTimeout(() => ctrl.abort(), timeoutMs);
      fetch(`${baseUrl}${pathWithQuery}`, { signal: ctrl.signal })
        .then(async (r) => {
          window.clearTimeout(t);
          if (!r.ok) throw new Error(String(r.status));
          const json = (await r.json()) as T;
          finish(json);
        })
        .catch(() => {
          window.clearTimeout(t);
          remaining -= 1;
          if (!hedged && cleanUrls[1]) {
            hedged = true;
            launch(cleanUrls[1]);
          } else if (remaining <= 0) {
            finish(null);
          }
        });
    };

    // Launch primary immediately
    launch(cleanUrls[0]);
    // Hedge: launch secondary after short delay if primary hasn't resolved yet
    const hedgeTimer = window.setTimeout(() => {
      if (!settled && !hedged && cleanUrls[1]) {
        hedged = true;
        launch(cleanUrls[1]);
      }
    }, hedgeDelayMs);

    window.setTimeout(() => {
      window.clearTimeout(hedgeTimer);
      if (!settled) finish(null);
    }, timeoutMs + 200);
  });
}
