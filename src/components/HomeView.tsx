import React, { useEffect, useMemo, useState } from 'react';
import { MoreHorizontal, Play, TrendingUp } from 'lucide-react';
import type { AlbumSummary, ArtistSummary, HomeShelf, MoodFilter, Track } from '../types/music';
import {
  canonicalTrackKey,
  cleanArtistName,
  cleanTrackTitle,
  extractYoutubeId,
  formatViewCount,
  getGreeting,
  interleaveQueue,
  isPhonkOrFunkNoise,
  STARTER_TASTE_ARTISTS,
} from '../utils/tasteEngine';
import {
  fetchPersonalizedRecommendations,
  getCachedRecommendations,
} from '../utils/api';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage, MediaCard, TrackActionMenu } from './MediaElements';

const MOOD_TABS: Array<{ id: MoodFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'repeat', label: 'Repeat' },
  { id: 'chill', label: 'Chill' },
  { id: 'energize', label: 'Energize' },
  { id: 'focus', label: 'Focus' },
  { id: 'discover', label: 'Discover' },
];

export const HomeView: React.FC = () => {
  const {
    liked,
    history,
    followed,
    tasteProfile,
    currentTrack,
    isPlaying,
    toggleFollow,
    playList,
    playWithRadio,
    navigate,
  } = useMusic();

  const [mood, setMood] = useState<MoodFilter>('all');
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);

  const seedSignature = useMemo(() => {
    const artistNames = tasteProfile.topArtists.slice(0, 4).map((a) => a.name).join('|');
    return `${artistNames}::${mood}::${followed.length}`;
  }, [followed.length, mood, tasteProfile.topArtists]);

  const initialCache = useMemo(() => getCachedRecommendations(seedSignature), [seedSignature]);

  const [loading, setLoading] = useState<boolean>(!initialCache);
  const [loadError, setLoadError] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [shelves, setShelves] = useState<HomeShelf[]>(initialCache?.shelves || []);
  const [tasteAlbums, setTasteAlbums] = useState<AlbumSummary[]>(initialCache?.tasteAlbums || []);
  const [tasteArtists, setTasteArtists] = useState<ArtistSummary[]>(
    initialCache?.tasteArtists || []
  );

  useEffect(() => {
    let active = true;
    const cached = getCachedRecommendations(seedSignature);
    if (cached) {
      setShelves(cached.shelves || []);
      setTasteAlbums(cached.tasteAlbums || []);
      setTasteArtists(cached.tasteArtists || []);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const recentYtIds = history
      .map((h) => extractYoutubeId(h))
      .filter((id): id is string => Boolean(id))
      .slice(0, 4);

    const recentQueries = history
      .slice(0, 4)
      .map((h) => `${cleanArtistName(h.channel)} ${h.title}`.trim());

    setLoadError(false);
    void fetchPersonalizedRecommendations(tasteProfile, recentYtIds, recentQueries, mood, seedSignature)
      .then((res) => {
        if (!active) return;
        setShelves(res.shelves || []);
        setTasteAlbums(res.tasteAlbums || []);
        setTasteArtists(res.tasteArtists || []);
        setLoadError((res.shelves || []).length === 0 && (res.tasteAlbums || []).length === 0);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(true);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [seedSignature, retryCount]);

  // Never show phonk/funk shelves even if stale cache existed
  const cleanShelves = useMemo(
    () =>
      shelves
        .filter((s) => !isPhonkOrFunkNoise(`${s.id} ${s.title}`))
        .map((s) => ({
          ...s,
          tracks: s.tracks.filter((t) => !isPhonkOrFunkNoise(`${t.title} ${t.channel} ${t.album || ''}`)),
        }))
        .filter((s) => s.tracks.length > 0),
    [shelves]
  );

  // YT Music Quick Picks 4-row horizontal column pool (diverse & canonically deduped across shelves)
  const quickPickTracks = useMemo(() => {
    const pooled: Track[] = [];
    const maxLen = Math.max(0, ...cleanShelves.map((s) => s.tracks.length));
    for (let i = 0; i < maxLen; i += 1) {
      for (const shelf of cleanShelves) {
        const track = shelf.tracks[i];
        if (track) pooled.push(track);
      }
    }
    const merged: Track[] = [];
    const seen = new Set<string>();
    const seenKeys = new Set<string>();
    for (const item of [...pooled, ...liked.slice(0, 6)]) {
      if (!item?.id || seen.has(item.id)) continue;
      if (isPhonkOrFunkNoise(`${item.title} ${item.channel} ${item.album || ''}`)) continue;
      const ck = canonicalTrackKey(item.title, item.channel);
      if (seenKeys.has(ck)) continue;
      seen.add(item.id);
      seenKeys.add(ck);
      merged.push(item);
    }
    return interleaveQueue(merged, 16);
  }, [cleanShelves, liked]);

  // Recently played first, then liked songs, one tile per song
  const jumpBack = useMemo(() => {
    const seen = new Set<string>();
    return [...history, ...liked]
      .filter((t) => {
        const key = canonicalTrackKey(t.title, t.channel);
        if (!t.id || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 8);
  }, [history, liked]);

  const quickPickIds = useMemo(
    () => new Set(quickPickTracks.map((t) => t.id)),
    [quickPickTracks]
  );

  const quickPickColumns = useMemo(() => {
    const cols: Track[][] = [];
    for (let i = 0; i < quickPickTracks.length; i += 4) {
      cols.push(quickPickTracks.slice(i, i + 4));
    }
    return cols;
  }, [quickPickTracks]);

  const remainingShelves = useMemo(() => {
    return cleanShelves
      .filter((s) => s.id !== 'taste-radio')
      .map((shelf) => {
        const fresh = shelf.tracks.filter((t) => !quickPickIds.has(t.id));
        return fresh.length >= 4 ? { ...shelf, tracks: fresh } : shelf;
      });
  }, [cleanShelves, quickPickIds]);

  return (
    <div className="px-3.5 md:px-7 py-4 md:py-5 pb-14 space-y-8 max-w-[1440px] mx-auto">
      {/* Compact Header & Mood Filter Chips */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h1 className="font-display text-xl md:text-2xl font-bold tracking-tight text-white">
            {getGreeting()}
          </h1>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {MOOD_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMood(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mood === t.id
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => navigate({ type: 'search', query: tasteProfile.topArtists[0]?.name || 'top hits', tab: 'most-viewed' })}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200 transition-colors whitespace-nowrap shrink-0"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Most Viewed</span>
            </button>
          </div>
        </div>

        {jumpBack.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
            {jumpBack.map((t, i) => (
              <button
                key={t.id}
                type="button"
                onClick={() => playList(jumpBack, i)}
                className="group flex items-center gap-3 min-w-0 h-14 md:h-16 rounded-md overflow-hidden bg-white/[0.07] hover:bg-white/[0.16] text-left transition-colors"
              >
                <ArtworkImage src={t.cover || t.thumb} alt="" className="w-14 h-14 md:w-16 md:h-16 shrink-0" />
                <span className="flex-1 text-xs md:text-sm font-bold text-white line-clamp-2">{cleanTrackTitle(t.title)}</span>
                <span className="hidden md:flex mr-3 w-9 h-9 shrink-0 rounded-full bg-[#1ed760] text-black items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 shadow-xl">
                  <Play className="w-4 h-4 fill-current" />
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Minimal Artist Quick Selector on Cold Start */}
        {tasteProfile.isColdStart && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            {STARTER_TASTE_ARTISTS.slice(0, 8).map((art) => {
              const active = followed.some((f) => f.name.toLowerCase() === art.name.toLowerCase());
              return (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => toggleFollow(art)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.11] hover:text-white'
                  }`}
                >
                  {active ? art.name : `+ ${art.name}`}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Listen Again (Borderless YT Music style) */}
      {history.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-lg md:text-xl font-bold text-white tracking-tight">
              Listen again
            </h2>
            <button
              type="button"
              onClick={() => navigate({ type: 'history' })}
              className="text-xs font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
            >
              More
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar md:grid md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 md:gap-4">
            {history.slice(0, 7).map((item, idx) => (
              <MediaCard
                key={`${item.id}-${idx}`}
                title={item.title}
                subtitle={cleanArtistName(item.channel)}
                cover={item.cover || item.thumb}
                compactShelf
                onOpen={() => playList(history, idx)}
                onPlay={() => playList(history, idx)}
                prefetchTrack={item}
              />
            ))}
          </div>
        </section>
      )}

      {/* Quick Picks (YT Music 4-Row Horizontal Borderless Track Grid) */}
      {loading && quickPickTracks.length === 0 ? (
        <section className="space-y-3">
          <div className="h-5 w-32 rounded-md bg-white/[0.07] animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2.5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-1">
                <div className="w-12 h-12 rounded-lg bg-white/[0.06] animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-3/5 rounded bg-white/[0.06] animate-pulse" />
                  <div className="h-3 w-2/5 rounded bg-white/[0.04] animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        quickPickColumns.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-lg md:text-xl font-bold text-white tracking-tight">
                Quick picks
              </h2>
              <button
                type="button"
                onClick={() => playList(quickPickTracks, 0)}
                className="text-xs font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Play all
              </button>
            </div>

            <div className="flex gap-4 overflow-x-auto no-scrollbar px-1 pb-2 -mx-1 snap-x snap-mandatory">
              {quickPickColumns.map((col, colIdx) => (
                <div
                  key={`qp-col-${colIdx}`}
                  className="snap-start shrink-0 w-[86%] sm:w-[320px] md:w-[336px] flex flex-col gap-1"
                >
                  {col.map((track) => {
                    const active = currentTrack?.id === track.id;
                    return (
                      <div
                        key={track.id}
                        className={`group flex items-center gap-3 p-1.5 rounded-xl transition-colors ${
                          active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.06]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => playWithRadio(track)}
                          aria-label={`Play ${track.title}`}
                          className="relative shrink-0 w-12 h-12 rounded-lg overflow-hidden bg-zinc-900"
                        >
                          <ArtworkImage
                            src={track.cover || track.thumb}
                            alt={track.title}
                            className="w-12 h-12"
                          />
                          <span
                            className={`absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity ${
                              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {active ? (
                              <span
                                className={`eq-bars h-3.5 flex items-end gap-[2px] ${
                                  isPlaying ? '' : 'paused'
                                }`}
                              >
                                <span />
                                <span />
                                <span />
                              </span>
                            ) : (
                              <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                            )}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => playWithRadio(track)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div
                            className={`text-[13px] md:text-sm font-medium truncate ${
                              active ? 'text-[var(--acc)]' : 'text-zinc-100'
                            }`}
                          >
                            {cleanTrackTitle(track.title)}
                          </div>
                          <div className="text-xs text-zinc-400 truncate mt-0.5">
                            {cleanArtistName(track.channel)}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setMenuTrack(track)}
                          aria-label={`More options for ${track.title}`}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 opacity-0 group-hover:opacity-100 max-md:opacity-100 hover:text-white shrink-0 transition-opacity"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        )
      )}

      {/* Personalized Borderless Artwork Carousels */}
      {remainingShelves.map((shelf) => (
        <section key={shelf.id} className="space-y-3">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-lg md:text-xl font-bold text-white tracking-tight truncate">
                  {shelf.title}
                </h2>
                {typeof shelf.matchScore === 'number' && shelf.matchScore > 0 && (
                  <span className="text-[11px] font-medium text-emerald-300/90 tabular-nums shrink-0">
                    {Math.round(shelf.matchScore)}% match
                  </span>
                )}
              </div>
              {(shelf.reason || shelf.subtitle) && (
                <p className="text-xs text-zinc-400 mt-0.5 truncate">
                  {shelf.reason || shelf.subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => playList(shelf.tracks, 0)}
              className="text-xs font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Play all
            </button>
          </div>
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar px-0.5 pb-1 -mx-0.5 md:grid md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 md:gap-4">
            {shelf.tracks.slice(0, 7).map((t, idx) => {
              const views = t.viewCount ? formatViewCount(t.viewCount) : '';
              const sub = views
                ? `${cleanArtistName(t.channel)} · ${views}`
                : cleanArtistName(t.channel);
              return (
                <MediaCard
                  key={`${shelf.id}-${t.id}`}
                  title={t.title}
                  subtitle={sub}
                  cover={t.cover || t.thumb}
                  compactShelf
                  onOpen={() => playList(shelf.tracks, idx)}
                  onPlay={() => playList(shelf.tracks, idx)}
                  prefetchTrack={t}
                />
              );
            })}
          </div>
        </section>
      ))}

      {/* Albums */}
      {tasteAlbums.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg md:text-xl font-bold text-white tracking-tight">
            Albums for you
          </h2>
          <div className="flex gap-3 overflow-x-auto no-scrollbar md:grid md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 md:gap-4">
            {tasteAlbums.slice(0, 7).map((alb) => (
              <MediaCard
                key={alb.id}
                title={alb.title}
                subtitle={`${alb.artist}${alb.releaseDate ? ` · ${alb.releaseDate.slice(0, 4)}` : ''}`}
                cover={alb.cover}
                compactShelf
                onOpen={() => navigate({ type: 'album', id: String(alb.id) })}
              />
            ))}
          </div>
        </section>
      )}

      {/* Similar Artists */}
      {tasteArtists.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg md:text-xl font-bold text-white tracking-tight">
            Similar artists
          </h2>
          <div className="flex gap-3 overflow-x-auto no-scrollbar md:grid md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 md:gap-4">
            {tasteArtists.slice(0, 7).map((art) => (
              <MediaCard
                key={art.id}
                title={art.name}
                subtitle="Artist"
                cover={art.pic}
                round
                compactShelf
                onOpen={() => navigate({ type: 'artist', id: String(art.id), name: art.name })}
              />
            ))}
          </div>
        </section>
      )}

      {!loading && loadError && cleanShelves.length === 0 && tasteAlbums.length === 0 && (
        <section className="py-12 text-center space-y-3">
          <p className="text-sm text-zinc-300">
            Couldn&apos;t load recommendations from the API right now.
          </p>
          <button
            type="button"
            onClick={() => setRetryCount((n) => n + 1)}
            className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors"
          >
            Try again
          </button>
        </section>
      )}

      {menuTrack && <TrackActionMenu track={menuTrack} onClose={() => setMenuTrack(null)} />}
    </div>
  );
};
