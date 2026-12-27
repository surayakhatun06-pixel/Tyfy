import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Disc3,
  Edit3,
  Heart,
  History,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import type { AlbumSummary, ArtistSummary, Track } from '../types/music';
import {
  cleanArtistName,
  formatTotalDuration,
  formatViewCount,
} from '../utils/tasteEngine';
import {
  type DiscographyPayload,
  fetchArtistBio,
  fetchArtistDiscography,
  fetchDeezer,
  fetchYoutubeMatches,
  mapDeezerTrack,
  searchYoutubeTracks,
} from '../utils/api';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage, MediaCard, TrackRow } from './MediaElements';

type DiscoTab = 'albums' | 'singles' | 'compilations' | 'appearsOn' | 'allTracks';
type EraFilter = 'all' | '2020s' | '2010s' | '2000s' | 'pre2000';

const DISCO_TABS: Array<{ id: DiscoTab; label: string }> = [
  { id: 'albums', label: 'Albums' },
  { id: 'singles', label: 'Singles & EPs' },
  { id: 'compilations', label: 'Compilations' },
  { id: 'appearsOn', label: 'Appears On' },
  { id: 'allTracks', label: 'All Tracks' },
];

const ERA_FILTERS: Array<{ id: EraFilter; label: string }> = [
  { id: 'all', label: 'All Eras' },
  { id: '2020s', label: '2020s' },
  { id: '2010s', label: '2010s' },
  { id: '2000s', label: '2000s' },
  { id: 'pre2000', label: 'Pre-2000' },
];

function matchesEra(releaseDate: string | undefined, era: EraFilter): boolean {
  if (era === 'all') return true;
  const year = Number((releaseDate || '').slice(0, 4));
  if (!Number.isFinite(year) || year < 1900) return false;
  if (era === '2020s') return year >= 2020;
  if (era === '2010s') return year >= 2010 && year <= 2019;
  if (era === '2000s') return year >= 2000 && year <= 2009;
  return year < 2000;
}

export const ArtistView: React.FC<{ id: string; fallbackName?: string }> = ({ id, fallbackName }) => {
  const {
    playList,
    playWithRadio,
    navigate,
    isFollowed,
    toggleFollow,
    openSaveModal,
    playlists,
    addTrackToPlaylist,
    createPlaylist,
    showToast,
  } = useMusic();
  const [addAllOpen, setAddAllOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [loading, setLoading] = useState(true);
  const [artist, setArtist] = useState<any>(null);
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  const [disco, setDisco] = useState<DiscographyPayload>({
    albums: [],
    singles: [],
    compilations: [],
    appearsOn: [],
    allTracks: [],
  });
  const [discoTab, setDiscoTab] = useState<DiscoTab>('albums');
  const [era, setEra] = useState<EraFilter>('all');
  const [ytViewCache, setYtViewCache] = useState<Record<string, { views?: number; loading?: boolean }>>({});
  const [related, setRelated] = useState<ArtistSummary[]>([]);
  const [bio, setBio] = useState<{ banner?: string; logo?: string; bio?: string } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);

    const load = async () => {
      try {
        let artistId = id;
        if (!artistId || !/^\d+$/.test(artistId)) {
          if (fallbackName) {
            const sr = await fetchDeezer<{ data: any[] }>(`/search/artist?q=${encodeURIComponent(fallbackName)}&limit=1`);
            if (sr.data?.[0]?.id) artistId = String(sr.data[0].id);
          }
        }
        if (!artistId || !/^\d+$/.test(artistId)) {
          if (active) setLoading(false);
          return;
        }

        const [aRes, topRes, albRes, relRes] = await Promise.allSettled([
          fetchDeezer<any>(`/artist/${artistId}`),
          fetchDeezer<{ data: any[] }>(`/artist/${artistId}/top?limit=15`),
          fetchDeezer<{ data: any[] }>(`/artist/${artistId}/albums?limit=50`),
          fetchDeezer<{ data: any[] }>(`/artist/${artistId}/related?limit=12`),
        ]);
        if (!active) return;

        const a =
          aRes.status === 'fulfilled' && aRes.value?.name
            ? aRes.value
            : { id: artistId, name: fallbackName || 'Artist', nb_fan: 0, picture_xl: '', picture_medium: '' };
        const topData = topRes.status === 'fulfilled' ? topRes.value?.data || [] : [];
        const albData = albRes.status === 'fulfilled' ? albRes.value?.data || [] : [];
        const relData = relRes.status === 'fulfilled' ? relRes.value?.data || [] : [];

        setArtist(a);
        const mappedTop = topData.map((t) => mapDeezerTrack(t));
        setTopTracks(mappedTop);

        const mapAlb = (x: any): AlbumSummary => ({
          id: x.id,
          title: x.title,
          artist: a.name,
          cover: x.cover_xl || x.cover_big || x.cover_medium || '',
          releaseDate: x.release_date,
          recordType: x.record_type || 'album',
        });
        const initialAlbums = albData.filter((x) => (x.record_type || 'album') === 'album').map(mapAlb);
        const initialSingles = albData.filter((x) => x.record_type === 'single' || x.record_type === 'ep').map(mapAlb);
        const initialComps = albData.filter((x) => x.record_type === 'compile' || x.record_type === 'compilation').map(mapAlb);
        const fallbackDisco: DiscographyPayload = {
          albums: initialAlbums,
          singles: initialSingles,
          compilations: initialComps,
          appearsOn: [],
          allTracks: mappedTop,
        };
        setDisco(fallbackDisco);
        if (initialAlbums.length > 0) setDiscoTab('albums');
        else if (initialSingles.length > 0) setDiscoTab('singles');
        else if (mappedTop.length > 0) setDiscoTab('allTracks');

        setRelated(
          relData.map((r) => ({
            id: r.id,
            name: r.name,
            pic: r.picture_big || r.picture_xl || r.picture_medium || '',
          }))
        );
        setLoading(false);

        void fetchArtistDiscography(artistId, a.name).then((fullDisco) => {
          if (!active || !fullDisco) return;
          setDisco((prev) => {
            const next = {
              albums: fullDisco.albums.length ? fullDisco.albums : prev.albums,
              singles: fullDisco.singles.length ? fullDisco.singles : prev.singles,
              compilations: fullDisco.compilations.length ? fullDisco.compilations : prev.compilations,
              appearsOn: fullDisco.appearsOn.length ? fullDisco.appearsOn : prev.appearsOn,
              allTracks: fullDisco.allTracks.length ? fullDisco.allTracks : prev.allTracks,
            };
            if (next.albums.length === 0 && next.singles.length > 0) {
              setDiscoTab((cur) => (cur === 'albums' ? 'singles' : cur));
            } else if (next.albums.length === 0 && next.singles.length === 0 && next.allTracks.length > 0) {
              setDiscoTab((cur) => (cur === 'albums' ? 'allTracks' : cur));
            }
            return next;
          });
          if (fullDisco.allTracks.length > 0) {
            setTopTracks((prev) => (prev.length >= 3 ? prev : fullDisco.allTracks.slice(0, 15)));
          }
        });

        // Final guarantee: if Popular is still empty, pull YouTube Music top songs for this artist
        if (mappedTop.length === 0 && a.name) {
          void searchYoutubeTracks(a.name, 'all', 'views')
            .then((ytTracks) => {
              if (!active || !ytTracks.length) return;
              setTopTracks((prev) => (prev.length > 0 ? prev : ytTracks.slice(0, 12)));
              setDisco((prev) => ({
                ...prev,
                allTracks: prev.allTracks.length > 0 ? prev.allTracks : ytTracks.slice(0, 25),
              }));
            })
            .catch(() => {});
        }

        void fetchArtistBio(a.name).then((info) => {
          if (active && info) setBio(info);
        });
      } catch {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [fallbackName, id]);

  const lookupTrackViews = async (t: Track) => {
    if (ytViewCache[t.id]?.loading || ytViewCache[t.id]?.views) return;
    setYtViewCache((prev) => ({ ...prev, [t.id]: { loading: true } }));
    const matches = await fetchYoutubeMatches(`${cleanArtistName(t.channel)} ${t.title}`);
    const bestViews = matches.reduce((mx, m) => Math.max(mx, m.viewCount || 0), 0);
    setYtViewCache((prev) => ({ ...prev, [t.id]: { views: bestViews || undefined, loading: false } }));
  };

  const filteredAlbums = useMemo(() => {
    const list =
      discoTab === 'albums'
        ? disco.albums
        : discoTab === 'singles'
          ? disco.singles
          : discoTab === 'compilations'
            ? disco.compilations
            : disco.appearsOn;
    return list.filter((al) => matchesEra(al.releaseDate, era));
  }, [disco, discoTab, era]);

  const filteredAllTracks = useMemo(
    () => disco.allTracks.filter((t) => matchesEra(t.releaseDate, era)),
    [disco.allTracks, era]
  );

  if (loading) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-56 rounded-2xl bg-zinc-900 animate-pulse" />
        <div className="h-14 rounded-xl bg-zinc-900 animate-pulse" />
        <div className="h-14 rounded-xl bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  if (!artist) {
    return (
      <div className="p-12 text-center text-sm text-zinc-400">
        Artist details could not be loaded. Try searching for {fallbackName || 'another artist'}.
      </div>
    );
  }

  const following = isFollowed(artist.name);

  return (
    <div className="pb-14">
      <div className="relative h-64 md:h-72 overflow-hidden flex items-end p-6 md:p-8 bg-zinc-900">
        {(bio?.banner || artist.picture_xl) && (
          <img
            src={`/api/proxy?url=${encodeURIComponent(bio?.banner || artist.picture_xl)}`}
            alt={artist.name}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#111114] via-[#111114]/50 to-transparent" />
        <div className="relative z-10 space-y-2 max-w-3xl">
          <div className="text-xs font-medium text-zinc-300">Artist</div>
          <h1 className="font-display text-4xl md:text-6xl font-extrabold tracking-tight text-white">
            {artist.name}
          </h1>
          <div className="text-xs text-zinc-300 font-mono-nums">
            {(artist.nb_fan || 0).toLocaleString()} fans
          </div>
        </div>
      </div>

      <div className="px-4 md:px-7 py-5 space-y-8 max-w-[1400px] mx-auto">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => topTracks.length && playList(topTracks, 0)}
            className="flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--acc)] text-zinc-950 font-semibold text-sm hover:scale-105 transition-transform"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Play</span>
          </button>
          <button
            type="button"
            onClick={() =>
              toggleFollow({
                id: artist.id,
                name: artist.name,
                pic: artist.picture_medium || '',
              })
            }
            className={`flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium border transition-colors ${
              following
                ? 'border-[var(--acc)] text-[var(--acc)] bg-white/5'
                : 'border-white/25 text-white hover:border-white'
            }`}
          >
            {following ? <Check className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            <span>{following ? 'Following' : 'Follow'}</span>
          </button>
          <button
            type="button"
            data-testid="artist-add-all-btn"
            disabled={topTracks.length === 0 && disco.allTracks.length === 0}
            onClick={() => setAddAllOpen(true)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium bg-white/[0.08] hover:bg-white/[0.15] text-white transition-colors disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </div>

        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold text-white">Popular</h2>
          {topTracks.length === 0 ? (
            <div className="py-6 text-sm text-zinc-400">Loading top tracks for {artist.name}...</div>
          ) : (
            <div className="space-y-0.5">
              {topTracks.slice(0, 10).map((t, i) => (
                <TrackRow
                  key={t.id}
                  track={t}
                  index={i}
                  showAlbum={false}
                  onPlay={() => playList(topTracks, i)}
                  extraRight={
                    <button
                      type="button"
                      onClick={() => openSaveModal(t)}
                      aria-label={`Add ${t.title} to playlist`}
                      title="Add to playlist"
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  }
                />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold text-white">Discography Explorer</h2>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {ERA_FILTERS.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setEra(e.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    era === e.id
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/35'
                      : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                  }`}
                >
                  {e.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {DISCO_TABS.map((t) => {
              const count =
                t.id === 'albums'
                  ? disco.albums.length
                  : t.id === 'singles'
                    ? disco.singles.length
                    : t.id === 'compilations'
                      ? disco.compilations.length
                      : t.id === 'appearsOn'
                        ? disco.appearsOn.length
                        : disco.allTracks.length;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDiscoTab(t.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    discoTab === t.id
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {t.label}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

          {discoTab === 'allTracks' ? (
            filteredAllTracks.length === 0 ? (
              <div className="py-8 text-sm text-zinc-400">No tracks found for this era filter.</div>
            ) : (
              <div className="space-y-0.5">
                {filteredAllTracks.slice(0, 60).map((t, i) => {
                  const viewInfo = ytViewCache[t.id];
                  const mergedViews = t.viewCount || viewInfo?.views;
                  return (
                    <TrackRow
                      key={`${t.id}-${i}`}
                      track={{ ...t, viewCount: mergedViews }}
                      index={i}
                      showAlbum
                      showMetrics
                      onPlay={() => playWithRadio(t)}
                      extraRight={
                        <div className="flex items-center gap-1 shrink-0">
                          {!mergedViews && (
                            <button
                              type="button"
                              onClick={() => void lookupTrackViews(t)}
                              disabled={viewInfo?.loading}
                              title="Look up YouTube views"
                              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-medium text-zinc-300 shrink-0 disabled:opacity-50"
                            >
                              <TrendingUp className="w-3 h-3" />
                              <span>{viewInfo?.loading ? '...' : 'Views'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openSaveModal(t)}
                            aria-label={`Add ${t.title} to playlist`}
                            title="Add to playlist"
                            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      }
                    />
                  );
                })}
              </div>
            )
          ) : filteredAlbums.length === 0 ? (
            <div className="py-8 text-sm text-zinc-400">No releases in this category for the selected era.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3.5">
              {filteredAlbums.map((al) => (
                <MediaCard
                  key={`${al.id}-${al.title}`}
                  title={al.title}
                  subtitle={`${al.releaseDate ? al.releaseDate.slice(0, 4) : '—'} · ${
                    al.recordType === 'ep'
                      ? 'EP'
                      : al.recordType === 'single'
                        ? 'Single'
                        : al.recordType === 'compilation' || al.recordType === 'compile'
                          ? 'Compilation'
                          : 'Album'
                  }`}
                  cover={al.cover}
                  onOpen={() => navigate({ type: 'album', id: String(al.id), source: al.source })}
                />
              ))}
            </div>
          )}
        </section>

        {related.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-xl font-bold text-white">Fans also like</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3.5">
              {related.slice(0, 6).map((r) => (
                <MediaCard
                  key={r.id}
                  title={r.name}
                  subtitle="Artist"
                  cover={r.pic}
                  round
                  onOpen={() => navigate({ type: 'artist', id: String(r.id), name: r.name })}
                />
              ))}
            </div>
          </section>
        )}

        {bio?.bio && (
          <section className="space-y-2 max-w-3xl">
            <h2 className="font-display text-xl font-bold text-white">About</h2>
            <p className="text-sm text-zinc-300 leading-relaxed">{bio.bio.slice(0, 900)}</p>
          </section>
        )}
      </div>

      {addAllOpen && (
        <div
          className="fixed inset-0 z-[90] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          onClick={() => setAddAllOpen(false)}
        >
          <div
            data-testid="artist-add-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-white/10">
              <div className="text-sm font-semibold text-white truncate">
                Add {artist.name} songs
              </div>
              <div className="text-xs text-zinc-400">
                Save {(disco.allTracks.length > 0 ? disco.allTracks : topTracks).slice(0, 60).length} tracks to a playlist
              </div>
            </div>
            <div className="p-2 flex flex-col gap-0.5 max-h-[55vh] overflow-y-auto tyshi-scroll">
              {Object.keys(playlists).map((plName) => (
                <button
                  key={plName}
                  type="button"
                  onClick={() => {
                    const batch = (disco.allTracks.length > 0 ? disco.allTracks : topTracks).slice(0, 60);
                    batch.forEach((tr) => addTrackToPlaylist(plName, tr));
                    showToast(`Added ${batch.length} songs to ${plName}`);
                    setAddAllOpen(false);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/10 transition-colors truncate"
                >
                  {plName}
                </button>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const target = (newPlName || artist.name).trim();
                  if (!target) return;
                  if (!playlists[target]) createPlaylist(target);
                  const batch = (disco.allTracks.length > 0 ? disco.allTracks : topTracks).slice(0, 60);
                  batch.forEach((tr) => addTrackToPlaylist(target, tr));
                  showToast(`Saved ${batch.length} songs to ${target}`);
                  setNewPlName('');
                  setAddAllOpen(false);
                }}
                className="p-2 flex gap-2 border-t border-white/10 mt-1"
              >
                <input
                  type="text"
                  value={newPlName}
                  onChange={(e) => setNewPlName(e.target.value)}
                  placeholder={`${artist.name} Mix`}
                  aria-label="New playlist name"
                  className="flex-1 bg-zinc-800 border border-white/15 rounded-lg px-3 py-1.5 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-semibold text-xs whitespace-nowrap"
                >
                  Save all
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AlbumView: React.FC<{ id: string }> = ({ id }) => {
  const { playList, albums: savedAlbums, toggleSaveAlbum, navigate } = useMusic();
  const [album, setAlbum] = useState<any>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchDeezer<any>(`/album/${id}`)
      .then((d) => {
        if (!active) return;
        setAlbum(d);
        setTracks((d.tracks?.data || []).map((t: any) => mapDeezerTrack(t, d)));
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-48 rounded-2xl bg-zinc-900 animate-pulse" />
        <div className="h-14 rounded-xl bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  if (!album) {
    return <div className="p-12 text-center text-sm text-zinc-400">Album not found.</div>;
  }

  const totalSec = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  const isSaved = savedAlbums.some((a) => String(a.id) === String(album.id));

  return (
    <div className="px-4 md:px-7 py-6 pb-14 space-y-6 max-w-[1400px] mx-auto">
      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        <ArtworkImage
          src={album.cover_xl || album.cover_big || album.cover_medium}
          alt={album.title}
          rounded="2xl"
          className="w-44 h-44 md:w-52 md:h-52 shadow-2xl shrink-0"
        />
        <div className="space-y-2 text-center sm:text-left min-w-0">
          <div className="text-xs font-medium text-zinc-400">Album</div>
          <h1 className="font-display text-3xl md:text-5xl font-extrabold text-white tracking-tight">
            {album.title}
          </h1>
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-zinc-300">
            <button
              type="button"
              onClick={() =>
                album.artist?.id &&
                navigate({ type: 'artist', id: String(album.artist.id), name: album.artist.name })
              }
              className="font-semibold text-white hover:underline"
            >
              {album.artist?.name}
            </button>
            <span aria-hidden="true">·</span>
            <span className="font-mono-nums">{(album.release_date || '').slice(0, 4)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-nums">
              {tracks.length} songs, {formatTotalDuration(totalSec)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => tracks.length && playList(tracks, 0)}
          className="flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--acc)] text-zinc-950 font-semibold text-sm hover:scale-105 transition-transform"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Play</span>
        </button>
        <button
          type="button"
          onClick={() =>
            toggleSaveAlbum({
              id: album.id,
              title: album.title,
              artist: album.artist?.name || '',
              cover: album.cover_big || album.cover_xl || album.cover_medium || '',
            })
          }
          className="flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/20 text-sm text-white hover:border-white transition-colors"
        >
          {isSaved ? <Check className="w-4 h-4 text-[var(--acc)]" /> : <Plus className="w-4 h-4" />}
          <span>{isSaved ? 'Saved' : 'Save album'}</span>
        </button>
      </div>

      <div className="space-y-0.5">
        {tracks.map((t, i) => (
          <TrackRow key={t.id} track={t} index={i} showAlbum={false} onPlay={() => playList(tracks, i)} />
        ))}
      </div>
    </div>
  );
};

export const PlaylistView: React.FC<{ id: string }> = ({ id }) => {
  const { playList } = useMusic();
  const [pl, setPl] = useState<any>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      fetchDeezer<any>(`/playlist/${id}`),
      fetchDeezer<{ data: any[] }>(`/playlist/${id}/tracks?limit=100`),
    ])
      .then(([d, tr]) => {
        if (!active) return;
        setPl(d);
        setTracks((tr.data || []).map((t) => mapDeezerTrack(t)));
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <div className="p-8 text-sm text-zinc-400">Loading playlist...</div>;
  if (!pl) return <div className="p-8 text-sm text-zinc-400">Playlist not found.</div>;

  return (
    <div className="px-4 md:px-7 py-6 pb-14 space-y-6 max-w-[1400px] mx-auto">
      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        <ArtworkImage
          src={pl.picture_xl || pl.picture_big || pl.picture_medium}
          alt={pl.title}
          rounded="2xl"
          className="w-44 h-44 shadow-2xl shrink-0"
        />
        <div className="space-y-2 text-center sm:text-left">
          <div className="text-xs font-medium text-zinc-400">Playlist</div>
          <h1 className="font-display text-3xl md:text-5xl font-extrabold text-white">{pl.title}</h1>
          <div className="text-xs text-zinc-400 font-mono-nums">
            {pl.creator?.name || 'Curated'} · {tracks.length} songs
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => tracks.length && playList(tracks, 0)}
        className="flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--acc)] text-zinc-950 font-semibold text-sm hover:scale-105 transition-transform"
      >
        <Play className="w-4 h-4 fill-current" />
        <span>Play all</span>
      </button>

      <div className="space-y-0.5">
        {tracks.map((t, i) => (
          <TrackRow key={`${t.id}-${i}`} track={t} index={i} onPlay={() => playList(tracks, i)} />
        ))}
      </div>
    </div>
  );
};

export const UserCollectionView: React.FC<{ mode: 'liked' | 'history' | 'myplaylist'; playlistName?: string }> = ({
  mode,
  playlistName,
}) => {
  const {
    liked,
    history,
    playlists,
    playList,
    clearHistory,
    renamePlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    navigate,
  } = useMusic();

  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(playlistName || '');

  const tracks: Track[] =
    mode === 'liked' ? liked : mode === 'history' ? history : (playlistName && playlists[playlistName]) || [];

  const title =
    mode === 'liked' ? 'Liked Songs' : mode === 'history' ? 'Listening History' : playlistName || 'Playlist';

  const totalSec = tracks.reduce((s, t) => s + (t.duration || 0), 0);

  const handleRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (playlistName && renamePlaylist(playlistName, draftName)) {
      setRenaming(false);
      navigate({ type: 'myplaylist', name: draftName.trim() });
    }
  };

  return (
    <div className="px-4 md:px-7 py-6 pb-14 space-y-6 max-w-[1400px] mx-auto">
      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        {mode === 'liked' ? (
          <div className="w-40 h-40 md:w-48 md:h-48 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-800 flex items-center justify-center text-white shadow-2xl shrink-0">
            <Heart className="w-16 h-16 fill-current" />
          </div>
        ) : mode === 'history' ? (
          <div className="w-40 h-40 md:w-48 md:h-48 rounded-2xl bg-gradient-to-br from-zinc-700 to-zinc-900 flex items-center justify-center text-zinc-200 shadow-2xl shrink-0">
            <History className="w-16 h-16" />
          </div>
        ) : (
          <ArtworkImage src={tracks[0]?.cover || tracks[0]?.thumb} alt={title} rounded="2xl" className="w-44 h-44 shadow-2xl shrink-0" />
        )}

        <div className="space-y-2 text-center sm:text-left min-w-0 flex-1">
          <div className="text-xs font-medium text-zinc-400">
            {mode === 'history' ? 'Recent Activity' : 'Playlist'}
          </div>
          {renaming ? (
            <form onSubmit={handleRename} className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="bg-zinc-800 border border-white/20 rounded-xl px-3 py-2 text-xl font-bold text-white outline-none"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[var(--acc)] text-zinc-950 font-semibold text-sm">
                Save
              </button>
            </form>
          ) : (
            <h1 className="font-display text-3xl md:text-5xl font-extrabold text-white tracking-tight truncate">
              {title}
            </h1>
          )}
          <div className="text-xs text-zinc-400 font-mono-nums">
            {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
            {totalSec > 0 ? ` · ${formatTotalDuration(totalSec)}` : ''}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => tracks.length && playList(tracks, 0)}
          disabled={!tracks.length}
          className="flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--acc)] text-zinc-950 font-semibold text-sm disabled:opacity-40 hover:scale-105 transition-transform"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Play all</span>
        </button>

        {tracks.length > 1 && (
          <button
            type="button"
            onClick={() => playList(tracks, Math.floor(Math.random() * tracks.length))}
            className="flex items-center gap-2 px-5 py-2.5 rounded-full border border-white/20 text-sm text-white hover:border-white transition-colors"
          >
            <Shuffle className="w-4 h-4" />
            <span>Shuffle</span>
          </button>
        )}

        {mode === 'history' && tracks.length > 0 && (
          <button
            type="button"
            onClick={clearHistory}
            className="flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 text-xs text-zinc-300 hover:text-white hover:border-white/40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear history</span>
          </button>
        )}

        {mode === 'myplaylist' && playlistName && (
          <>
            <button
              type="button"
              onClick={() => {
                setDraftName(playlistName);
                setRenaming((r) => !r);
              }}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-white/15 text-xs text-zinc-300 hover:text-white"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Rename</span>
            </button>
            <button
              type="button"
              onClick={() => deletePlaylist(playlistName)}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-rose-500/30 text-xs text-rose-300 hover:bg-rose-500/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </>
        )}
      </div>

      {tracks.length === 0 ? (
        <div className="py-12 text-center text-sm text-zinc-400">
          {mode === 'liked'
            ? 'Tap the heart on any song to save it here.'
            : mode === 'history'
              ? 'Songs you play will appear here so you can jump back anytime.'
              : 'This playlist is empty. Use the menu on any song to add tracks.'}
        </div>
      ) : (
        <div className="space-y-0.5">
          {tracks.map((t, i) => (
            <TrackRow
              key={`${t.id}-${i}`}
              track={t}
              index={i}
              onPlay={() => playList(tracks, i)}
              extraRight={
                mode === 'history' && t.playCount ? (
                  <span className="hidden sm:inline text-[11px] text-zinc-500 font-mono-nums mr-1">
                    {t.playCount}×
                  </span>
                ) : mode === 'myplaylist' && playlistName ? (
                  <button
                    type="button"
                    onClick={() => removeTrackFromPlaylist(playlistName, t.id)}
                    aria-label={`Remove ${t.title}`}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                ) : null
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const MobileLibraryView: React.FC = () => {
  const {
    liked,
    history,
    playlists,
    followed,
    albums,
    tasteProfile,
    createPlaylist,
    playList,
    navigate,
  } = useMusic();
  const [name, setName] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (createPlaylist(name)) {
      setName('');
      setShowCreate(false);
    }
  };

  const playlistEntries = Object.entries(playlists);
  const totalSavedTracks = playlistEntries.reduce((sum, [, items]) => sum + items.length, 0);
  const topVibes = Object.entries(tasteProfile.tagWeights || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <div
      data-testid="library-hub-view"
      className="px-4 md:px-7 py-5 md:py-6 pb-14 space-y-7 max-w-[1400px] mx-auto"
    >
      {/* Clean Header with Customize toggle */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl md:text-3xl font-extrabold text-white tracking-tight">
          Your Library
        </h1>
        <button
          type="button"
          onClick={() => setShowCustomize((s) => !s)}
          data-testid="library-customize-btn"
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-colors ${
            showCustomize
              ? 'bg-white text-zinc-950'
              : 'bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100'
          }`}
        >
          <span>Customize</span>
        </button>
      </div>

      {/* Collapsible Customize Section (holds Create, Most Viewed, Stats & Taste Profile) */}
      {showCustomize && (
        <div
          data-testid="library-customize-panel"
          className="space-y-4 p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreate((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Playlist</span>
            </button>
            <button
              type="button"
              onClick={() =>
                navigate({
                  type: 'search',
                  query: tasteProfile.topArtists[0]?.name || 'top hits',
                  tab: 'most-viewed',
                })
              }
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-100 transition-colors"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Most Viewed</span>
            </button>
          </div>

          {showCreate && (
            <form onSubmit={handleCreate} className="flex gap-2 max-w-md">
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Playlist name"
                className="flex-1 bg-zinc-900 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/35"
              />
              <button type="submit" className="px-4 py-2.5 rounded-xl bg-[var(--acc)] text-zinc-950 font-semibold text-sm">
                Create
              </button>
            </form>
          )}

          {/* Stats Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Liked Songs', value: liked.length, icon: Heart, accent: 'text-emerald-400', onClick: () => navigate({ type: 'liked' }) },
              { label: 'Tracks Played', value: history.reduce((s, h) => s + (h.playCount || 1), 0), icon: History, accent: 'text-sky-400', onClick: () => navigate({ type: 'history' }) },
              { label: 'Playlists', value: playlistEntries.length, sub: `${totalSavedTracks} saved`, icon: Disc3, accent: 'text-violet-400' },
              { label: 'Followed Artists', value: followed.length, icon: Users, accent: 'text-amber-300' },
            ].map((stat) => {
              const Icon = stat.icon;
              const Tag = stat.onClick ? 'button' : 'div';
              return (
                <Tag
                  key={stat.label}
                  type={stat.onClick ? 'button' : undefined}
                  onClick={stat.onClick}
                  className={`p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.06] text-left transition-colors ${
                    stat.onClick ? 'hover:bg-white/[0.08] cursor-pointer' : ''
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-zinc-400">{stat.label}</span>
                    <Icon className={`w-4 h-4 ${stat.accent}`} />
                  </div>
                  <div className="font-display text-xl font-extrabold text-white tabular-nums">
                    {stat.value}
                  </div>
                  {stat.sub && <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">{stat.sub}</div>}
                </Tag>
              );
            })}
          </div>

          {/* Taste Profile Breakdown */}
          {tasteProfile.topArtists.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-white">Taste Profile</h2>
                <button
                  type="button"
                  onClick={() => navigate({ type: 'search', query: tasteProfile.topArtists[0].name, tab: 'all' })}
                  className="flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-white shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Explore</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tasteProfile.topArtists.slice(0, 6).map((a) => {
                  const maxScore = Math.max(1, tasteProfile.topArtists[0].score || 1);
                  const pct = Math.max(14, Math.min(100, Math.round((a.score / maxScore) * 100)));
                  return (
                    <button
                      key={a.name}
                      type="button"
                      onClick={() =>
                        a.aid
                          ? navigate({ type: 'artist', id: String(a.aid), name: a.name })
                          : navigate({ type: 'search', query: a.name, tab: 'all' })
                      }
                      className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-left transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-zinc-100 truncate">{a.name}</span>
                        <span className="text-zinc-400 tabular-nums shrink-0">{a.plays} plays</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-400/85" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
              {topVibes.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {topVibes.map(([tag]) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => navigate({ type: 'search', query: tag, tab: 'most-viewed' })}
                      className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-zinc-300 capitalize transition-colors"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Normal Library Quick Cards (Liked Songs + Listening History) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-700/70 via-teal-900/60 to-zinc-900 p-4 border border-white/[0.08] flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate({ type: 'liked' })}
            className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
          >
            <div className="w-14 h-14 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Heart className="w-7 h-7 text-white fill-current" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-lg font-bold text-white truncate">Liked Songs</div>
              <div className="text-xs text-emerald-100/80 tabular-nums">
                {liked.length} {liked.length === 1 ? 'song' : 'songs'}
              </div>
            </div>
          </button>
          <button
            type="button"
            disabled={!liked.length}
            onClick={() => liked.length && playList(liked, 0)}
            aria-label="Play Liked Songs"
            className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 transition-transform disabled:opacity-40 shrink-0"
          >
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => navigate({ type: 'history' })}
          className="rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] p-4 border border-white/[0.06] flex items-center gap-3.5 text-left transition-colors"
        >
          <div className="w-14 h-14 rounded-xl bg-zinc-800 flex items-center justify-center shrink-0">
            <History className="w-6 h-6 text-zinc-200" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-lg font-bold text-white truncate">Listening History</div>
            <div className="text-xs text-zinc-400 tabular-nums">{history.length} recent</div>
          </div>
        </button>
      </div>

      {/* Playlists Cover Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-white">Your Playlists</h2>
          <span className="text-xs text-zinc-500 tabular-nums">{playlistEntries.length} total</span>
        </div>
        {playlistEntries.length === 0 ? (
          <div className="p-6 rounded-2xl bg-white/[0.03] border border-dashed border-white/10 text-sm text-zinc-400">
            No custom playlists yet. Tap the <strong className="text-white">+</strong> button in the player or create one above.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
            {playlistEntries.map(([plName, items]) => (
              <MediaCard
                key={plName}
                title={plName}
                subtitle={`${items.length} ${items.length === 1 ? 'song' : 'songs'}`}
                cover={items[0]?.cover || items[0]?.thumb}
                onOpen={() => navigate({ type: 'myplaylist', name: plName })}
                onPlay={items.length ? () => playList(items, 0) : undefined}
              />
            ))}
          </div>
        )}
      </section>

      {/* Recently Played Horizontal Strip */}
      {history.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">Recently Played</h2>
            <button
              type="button"
              onClick={() => navigate({ type: 'history' })}
              className="text-xs font-medium text-zinc-400 hover:text-white"
            >
              View all
            </button>
          </div>
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1 md:grid md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 md:gap-4">
            {history.slice(0, 7).map((item, idx) => (
              <MediaCard
                key={`${item.id}-${idx}`}
                title={item.title}
                subtitle={`${cleanArtistName(item.channel)} · ${item.playCount}×`}
                cover={item.cover || item.thumb}
                compactShelf
                onOpen={() => playList(history, idx)}
                onPlay={() => playList(history, idx)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Followed Artists & Saved Albums */}
      {followed.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-white">Followed Artists</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
            {followed.map((a) => (
              <MediaCard
                key={a.name}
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
          <h2 className="font-display text-lg font-bold text-white">Saved Albums</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
            {albums.map((al) => (
              <MediaCard
                key={al.id}
                title={al.title}
                subtitle={al.artist}
                cover={al.cover}
                onOpen={() => navigate({ type: 'album', id: String(al.id), source: al.source })}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
