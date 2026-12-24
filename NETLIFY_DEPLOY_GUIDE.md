# Tyshi — Netlify Deployment & API Guide

Everything you need to put **Tyshi** online on **Netlify** and stream music from your PC over a **Cloudflare Tunnel** on any Wi-Fi or mobile network.

---

## 1. Do I need to add APIs manually in Netlify?

- **Built-in APIs (Section 2):** **No.** They are free public APIs already built into the code—no keys, no sign-up, nothing to paste.
- **Optional keys & your Cloudflare Tunnel (Section 3):** **Yes, you add them yourself** in Netlify under:
  **Site configuration → Environment variables → Add a variable** (or click **Import from a `.env` file** and paste the block in Section 4).

> **Tip:** Never share private API keys or cookies in public chats or GitHub repos. Only paste them inside your own Netlify dashboard (or your local `.env` file).

---

## 2. Built-in APIs (Already Included — NO Keys Needed)

These work automatically right after you deploy to Netlify:

| API | What it does in Tyshi | Key required? |
|---|---|---|
| **Deezer Public API** (`https://api.deezer.com`) | Song/artist/album search, `1000×1000` square album covers, artist pages, radio & similar tracks | No |
| **YouTube Innertube (`youtubei.js`)** | YouTube & YouTube Music search, real view counts, video metadata, and Up Next queue | No |
| **YouTube oEmbed** (`https://www.youtube.com/oembed`) | Fallback title/thumbnail lookup for pasted YouTube links | No |
| **iTunes Search API** (`https://itunes.apple.com/search`) | Fallback `1000×1000` square album artwork | No |
| **LRCLIB API** (`https://lrclib.net/api`) | Time-synced (`.lrc`) and plain lyrics | No |
| **MusicBrainz API** (`https://musicbrainz.org/ws/2`) | Fallback recording lookup when primary searches return empty | No |

---

## 3. Optional Environment Variables (Add in Netlify If You Use Them)

| Variable | Required? | What it does | Where to get it |
|---|---|---|---|
| `SCRAPER_URL` | Needed for audio playback | Your PC scraper's **HTTPS Cloudflare Tunnel URL** (e.g. `https://music.yourdomain.com`) | Your Cloudflare Tunnel output |
| `VITE_SCRAPER_URL` | Recommended on Netlify | Same HTTPS Cloudflare Tunnel URL so every phone/PC streams **directly** from your PC (avoids Netlify serverless timeout/size limits) | Same URL as `SCRAPER_URL` |
| `SPOTIFY_CLIENT_ID` | Optional | Silent server-side Spotify album cover posters & popularity ranking (no Spotify logos/links shown) | https://developer.spotify.com/dashboard |
| `SPOTIFY_CLIENT_SECRET` | Optional | Paired with `SPOTIFY_CLIENT_ID` | https://developer.spotify.com/dashboard |
| `YOUTUBE_API_KEY` | Optional | YouTube Data API v3 for extra exact view counts & Most Viewed sorting | Google Cloud Console → YouTube Data API v3 |
| `LASTFM_API_KEY` | Optional | Search autocorrect & deeper similar-track recommendations | https://www.last.fm/api/account/create |
| `YT_COOKIES` | Optional | Cookie header for age-restricted or blocked YouTube streams (only if your scraper needs it) | Your browser cookie export |

---

## 4. Copy-Paste Block for Netlify ("Import from a `.env` file")

Fill in your tunnel URL (and any optional keys you want), then paste this into **Netlify → Site configuration → Environment variables → Import from a `.env` file**:

```env
# Cloudflare Tunnel URL for your PC audio scraper (HTTPS, no trailing slash)
SCRAPER_URL=https://YOUR-TUNNEL-URL.trycloudflare.com
VITE_SCRAPER_URL=https://YOUR-TUNNEL-URL.trycloudflare.com

# Optional — silent Spotify album cover posters (leave blank if unused)
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=

# Optional — extra YouTube Data API v3 view counts (leave blank if unused)
YOUTUBE_API_KEY=

# Optional — Last.fm autocorrect & similar tracks (leave blank if unused)
LASTFM_API_KEY=

# Optional — YouTube cookies header (leave blank if unused)
YT_COOKIES=
```

---

## 5. Step-by-Step: Deploy Tyshi to Netlify

1. **Push the project to GitHub**
   Make sure these files are in your repo:
   - `netlify.toml` (build, `dist` publish dir, `/api/*` → Netlify Function redirect, SPA fallback)
   - `netlify/functions/api.ts` (runs all search, artwork proxy, lyrics, artist pages, and recommendations)
   - `package.json` (includes `serverless-http`)

2. **Create your Netlify site**
   - Go to https://app.netlify.com
   - Click **Add new site → Import an existing project → GitHub**
   - Select your Tyshi repository
   - Netlify automatically reads `netlify.toml`:
     - **Build command:** `npm run build`
     - **Publish directory:** `dist`
     - **Functions directory:** `netlify/functions`

3. **Paste your environment variables**
   - Open **Site configuration → Environment variables**
   - Click **Import from a `.env` file** and paste the filled-in block from Section 4 (or add each key one by one)
   - Save, then go to **Deploys → Trigger deploy → Deploy site**

4. **Connect your PC scraper through Cloudflare Tunnel**
   - Keep your scraper running on your PC (make sure it allows CORS from your Netlify URL or `*`).
   - Run your Cloudflare Tunnel pointing to your scraper's local port (e.g., `cloudflared tunnel --url http://127.0.0.1:8000`).
   - Copy the generated `https://...` URL and paste it into:
     - `SCRAPER_URL` and `VITE_SCRAPER_URL` in Netlify (**redeploy** after changing `VITE_SCRAPER_URL`), **or**
     - Directly inside **Tyshi → Settings → External Scraper Connection** on any device (updates instantly with no redeploy!).

5. **Listen from outside on any Wi-Fi or mobile data**
   - Leave your PC, scraper, and Cloudflare Tunnel running.
   - Open your `https://your-site.netlify.app` link on your phone or another PC and play music normally.
   - **Tip for permanent URL:** Use a free **named Cloudflare Tunnel** on your domain so the URL stays the same every time your PC restarts.
   - **Two scrapers at once:** Separate multiple URLs with a comma (e.g. `https://s1.yourdomain.com,https://s2.yourdomain.com`).

---

## 6. Quick Troubleshooting

| Issue | Fix |
|---|---|
| Posters / search / lyrics work, but audio won't play | Check that your PC, scraper, and Cloudflare Tunnel are running, CORS is enabled on the scraper, and the exact `https://...` URL (no trailing slash) is set in `VITE_SCRAPER_URL` or **Settings**. |
| Temporary `trycloudflare.com` URL stopped working after PC restart | Copy the new tunnel URL into **Tyshi → Settings → External Scraper Connection**, or switch to a named Cloudflare Tunnel. |
| Changed `VITE_SCRAPER_URL` in Netlify and nothing changed | Variables starting with `VITE_` are baked in at build time—click **Deploys → Trigger deploy** in Netlify. |
| Spotify posters aren't showing | Add both `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` in Netlify env vars and redeploy. Without them, Tyshi automatically uses high-res Deezer/iTunes/YouTube Music covers. |
