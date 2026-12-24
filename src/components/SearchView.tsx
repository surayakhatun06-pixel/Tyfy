import React, { useEffect, useMemo, useState } from 'react';
import { Play, TrendingUp } from 'lucide-react';
import type {
  AlbumSummary,
  ArtistSummary,
  PlaylistSummary,
  SearchSortMode,
  Track,
} from '../types/music';
import {
  cleanArtistName,
  cleanTrackTitle,
  extractYoutubeId,
  formatDuration,
  formatViewCount,
  sortTracks,
} from '../utils/tasteEngine';
import {
  fetchDeezer,
  prefetchBatchTracks,
  searchYoutubeTracks,
} from '../utils/api';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage, MediaCard, TrackRow } from './MediaElements';

type SearchTab = 'all' | 'songs' | 'most-viewed' | 'artists' | 'albums' | 'playlists' | 'yt' | 'pod';

const TABS: Array<{ id: SearchTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'most-viewed', label: 'Most Viewed' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
];

const SORT_MODES: Array<{ id: SearchSortMode; label: string }> = [
  { id: 'accuracy', label: 'Best Match' },
  { id: 'views', label: 'Most Viewed' },
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
];

export const SearchView: React.FC<{ query: string; initialTab?: SearchTab }> = ({
  query,
  initialTab = 'all',
}) => {
  const { playWithRadio, navigate } = useMusic();
  const [tab, setTab] = useState<SearchTab>(initialTab);
  const [sortMode, setSortMode] = useState<SearchSortMode>(
    initialTab === 'most-viewed' ? 'views' : 'accuracy'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [artists, setArtists] = useState<ArtistSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);

  useEffect(() => {
    setTab(initialTab);
    if (initialTab === 'most-viewed') setSortMode('views');
  }, [initialTab]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setTracks([]);
      setArtists([]);
      setAlbums([]);
      setPlaylists([]);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    const apiType: 'all' | 'yt' | 'podcast' | 'most-viewed' =
      tab === 'pod' ? 'podcast' : tab === 'yt' ? 'yt' : tab === 'most-viewed' ? 'most-viewed' : 'all';
    const effectiveSort: SearchSortMode = tab === 'most-viewed' ? 'views' : sortMode;

    if (apiType === 'yt' || apiType === 'podcast' || apiType === 'most-viewed') {
      void searchYoutubeTracks(q, apiType, effectiveSort)
        .then((ytResults) => {
          if (!active) return;
          setTracks(ytResults);
          setLoading(false);
          const preItems = ytResults
            .slice(0, 6)
            .map((t) => {
              const vid = extractYoutubeId(t);
              return vid ? { id: vid, title: t.title, artist: cleanArtistName(t.channel) } : null;
            })
            .filter((x): x is { id: string; title: string; artist: string } => Boolean(x));
          if (preItems.length) void prefetchBatchTracks(preItems);
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Search failed');
          setLoading(false);
        });
      return () => {
        active = false;
      };
    }

    const encQ = encodeURIComponent(q);

    void searchYoutubeTracks(q, 'all', effectiveSort)
      .then((results) => {
        if (!active) return;
        setTracks(results);
        setLoading(false);
        const preItems = results
          .slice(0, 6)
          .map((t) => {
            const vid = extractYoutubeId(t);
            return vid ? { id: vid, title: t.title, artist: cleanArtistName(t.channel) } : null;
          })
          .filter((x): x is { id: string; title: string; artist: string } => Boolean(x));
        if (preItems.length) void prefetchBatchTracks(preItems);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Search failed');
        setLoading(false);
      });

    void fetchDeezer<{ data: any[] }>(`/search/artist?q=${encQ}&limit=12`)
      .then((res) => {
        if (!active) return;
        setArtists(
          (res.data || []).map((a) => ({
            id: a.id,
            name: a.name,
            pic: a.picture_big || a.picture_xl || a.picture_medium || '',
          }))
        );
      })
      .catch(() => {});

    void fetchDeezer<{ data: any[] }>(`/search/album?q=${encQ}&limit=12`)
      .then((res) => {
        if (!active) return;
        setAlbums(
          (res.data || []).map((al) => ({
            id: al.id,
            title: al.title,
            artist: al.artist?.name || '',
            cover: al.cover_xl || al.cover_big || al.cover_medium || '',
          }))
        );
      })
      .catch(() => {});

    void fetchDeezer<{ data: any[] }>(`/search/playlist?q=${encQ}&limit=12`)
      .then((res) => {
        if (!active) return;
        setPlaylists(
          (res.data || []).map((p) => ({
            id: p.id,
            title: p.title,
            creator: p.user?.name || '',
            cover: p.picture_big || p.picture_xl || p.picture_medium || '',
          }))
        );
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [query, tab, sortMode]);

  const sortedTracks = useMemo(
    () => sortTracks(tracks, tab === 'most-viewed' ? 'views' : sortMode),
    [tracks, tab, sortMode]
  );

  const topTrack = sortedTracks[0];
  const topArtist = (() => {
    if (!topTrack) return undefined;
    const primaryName = cleanArtistName(topTrack.channel).split(',')[0].trim().toLowerCase();
    if (!primaryName) return undefined;
    return (
      artists.find((a) => a.name.toLowerCase() === primaryName) ||
      artists.find(
        (a) => a.name.toLowerCase().includes(primaryName) || primaryName.includes(a.name.toLowerCase())
      )
    );
  })();

  const showSortBar =
    tab === 'all' || tab === 'songs' || tab === 'most-viewed' || tab === 'yt' || tab === 'pod';

  return (
    <div className="px-3.5 md:px-7 py-4 md:py-5 pb-14 space-y-5 max-w-[1440px] mx-auto">
      {/* Single Clean Filter & Sort Row */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id === 'most-viewed') setSortMode('views');
              }}
              data-testid={`search-tab-${t.id}`}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-white text-zinc-950 font-semibold'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              {t.id === 'most-viewed' && <TrendingUp className="w-3.5 h-3.5" />}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {showSortBar && query.trim() && (
          <label className="flex items-center gap-1.5 shrink-0" data-testid="search-sort-bar">
            <select
              value={tab === 'most-viewed' ? 'views' : sortMode}
              onChange={(e) => {
                const next = e.target.value as SearchSortMode;
                setSortMode(next);
                if (tab === 'most-viewed' && next !== 'views') setTab('all');
              }}
              aria-label="Sort search results"
              className="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.09] text-xs font-medium text-zinc-200 outline-none cursor-pointer transition-colors"
            >
              {SORT_MODES.map((m) => (
                <option key={m.id} value={m.id} className="bg-zinc-900 text-zinc-100">
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {!query.trim() ? (
        <div className="py-16 text-center text-sm text-zinc-400">
          Search songs, artists, albums, or paste a YouTube link.
        </div>
      ) : loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-1">
              <div className="w-11 h-11 rounded-lg bg-white/[0.06] animate-pulse shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-2/5 rounded bg-white/[0.06] animate-pulse" />
                <div className="h-3 w-1/4 rounded bg-white/[0.04] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="py-12 text-center text-sm text-rose-400">{error}</div>
      ) : sortedTracks.length === 0 && artists.length === 0 && albums.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <div className="text-sm text-zinc-400">No results found for “{query}”.</div>
          <button
            type="button"
            onClick={() => setTab('yt')}
            className="px-4 py-2 rounded-lg bg-white/[0.08] text-white text-xs font-medium hover:bg-white/[0.14]"
          >
            Search YouTube directly
          </button>
        </div>
      ) : tab === 'songs' || tab === 'yt' || tab === 'pod' || tab === 'most-viewed' ? (
        <div className="space-y-0.5">
          {tab === 'most-viewed' && (
            <div className="px-2.5 pb-2 text-xs text-zinc-400">
              Ranked by exact view counts and popularity across available catalogs for “{query}”.
            </div>
          )}
          {sortedTracks.map((t, i) => (
            <TrackRow
              key={`${t.id}-${i}`}
              track={t}
              index={i}
              hideIndex={tab !== 'most-viewed'}
              showAlbum={tab === 'songs'}
              showMetrics
              onPlay={() => playWithRadio(t)}
            />
          ))}
        </div>
      ) : tab === 'artists' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
          {artists.map((a) => (
            <MediaCard
              key={a.id}
              title={a.name}
              subtitle="Artist"
              cover={a.pic}
              round
              onOpen={() => navigate({ type: 'artist', id: String(a.id), name: a.name })}
            />
          ))}
        </div>
      ) : tab === 'albums' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
          {albums.map((al) => (
            <MediaCard
              key={al.id}
              title={al.title}
              subtitle={al.artist}
              cover={al.cover}
              onOpen={() => navigate({ type: 'album', id: String(al.id) })}
            />
          ))}
        </div>
      ) : tab === 'playlists' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
          {playlists.map((p) => (
            <MediaCard
              key={p.id}
              title={p.title}
              subtitle={p.creator || 'Playlist'}
              cover={p.cover}
              onOpen={() => navigate({ type: 'playlist', id: String(p.id) })}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {topTrack && (
              <div className="lg:col-span-5 space-y-3">
                <h2 className="font-display text-lg font-bold text-white tracking-tight">
                  Top result
                </h2>
                <div
                  data-testid="search-top-result"
                  className="group flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-start gap-4 p-4 rounded-2xl bg-white/[0.04] hover:bg-white/[0.07] transition-colors overflow-hidden"
                >
                  <ArtworkImage
                    src={topTrack.cover || topTrack.thumb}
                    alt={topTrack.title}
                    rounded="xl"
                    className="w-24 h-24 md:w-28 md:h-28 shrink-0 shadow-xl"
                  />
                  <div className="min-w-0 flex-1 space-y-2.5 w-full">
                    <div className="min-w-0">
                      <h3 className="font-display text-xl font-bold text-white line-clamp-2 leading-tight">
                        {cleanTrackTitle(topTrack.title)}
                      </h3>
                      <p className="text-xs md:text-sm text-zinc-400 mt-1 truncate">
                        Song · {cleanArtistName(topTrack.channel)}
                        {topTrack.duration > 0 ? ` · ${formatDuration(topTrack.duration)}` : ''}
                        {topTrack.releaseDate ? ` · ${topTrack.releaseDate.slice(0, 4)}` : ''}
                      </p>
                      {topTrack.viewCount && (
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-zinc-400 tabular-nums">
                          <span>{formatViewCount(topTrack.viewCount)} views</span>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => playWithRadio(topTrack)}
                        aria-label={`Play ${topTrack.title}`}
                        className="flex items-center gap-2 px-5 py-2 rounded-full bg-white text-zinc-950 font-semibold text-xs md:text-sm hover:scale-[1.03] transition-transform shadow-md shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play</span>
                      </button>
                      {(topArtist || topTrack.aid) && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              type: 'artist',
                              id: String(topArtist?.id ?? topTrack.aid),
                              name: topArtist?.name ?? cleanArtistName(topTrack.channel).split(',')[0].trim(),
                            })
                          }
                          className="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors truncate max-w-[200px]"
                        >
                          {topArtist?.name ?? cleanArtistName(topTrack.channel).split(',')[0].trim()}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-white tracking-tight">Songs</h2>
                {sortedTracks.length > 7 && (
                  <button
                    type="button"
                    onClick={() => setTab('songs')}
                    className="text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                  >
                    More
                  </button>
                )}
              </div>
              <div className="space-y-0.5">
                {sortedTracks.slice(0, 7).map((t, i) => (
                  <TrackRow
                    key={`${t.id}-${i}`}
                    track={t}
                    index={i}
                    hideIndex
                    showAlbum={false}
                    showMetrics
                    onPlay={() => playWithRadio(t)}
                  />
                ))}
              </div>
            </div>
          </div>

          {artists.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-white tracking-tight">Artists</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
                {artists.slice(0, 6).map((a) => (
                  <MediaCard
                    key={a.id}
                    title={a.name}
                    subtitle="Artist"
                    cover={a.pic}
                    round
                    onOpen={() => navigate({ type: 'artist', id: String(a.id), name: a.name })}
                  />
                ))}
              </div>
            </section>
          )}

          {albums.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-white tracking-tight">Albums</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
                {albums.slice(0, 6).map((al) => (
                  <MediaCard
                    key={al.id}
                    title={al.title}
                    subtitle={al.artist}
                    cover={al.cover}
                    onOpen={() => navigate({ type: 'album', id: String(al.id) })}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
