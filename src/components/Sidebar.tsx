import { SidebarRecent } from './SidebarRecent';
import React, { useState } from 'react';
import { Clock, Heart, History, Library, Plus, Search } from 'lucide-react';
import { useMusic } from '../context/MusicContext';
import { ArtworkImage } from './MediaElements';

export const Sidebar: React.FC = () => {
  const {
    view,
    navigate,
    liked,
    playlists,
    followed,
    albums,
    history,
    createPlaylist,
  } = useMusic();

  const [tab, setTab] = useState<'pl' | 'ar' | 'al'>('pl');
  const [filter, setFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [sortAz, setSortAz] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const [showCustomize, setShowCustomize] = useState(false);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (createPlaylist(newPlName)) {
      const name = newPlName.trim();
      setNewPlName('');
      setCreating(false);
      navigate({ type: 'myplaylist', name });
    }
  };

  const playlistNames = Object.keys(playlists)
    .filter((n) => n.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (sortAz ? a.localeCompare(b) : 0));

  const filteredArtists = followed
    .filter((a) => a.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (sortAz ? a.name.localeCompare(b.name) : 0));

  const filteredAlbums = albums
    .filter((a) => a.title.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (sortAz ? a.title.localeCompare(b.title) : 0));

  return (
    <aside className="hidden lg:flex flex-col w-64 shrink-0 rounded-2xl bg-[#121218] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={() => navigate({ type: 'library' })}
          className="flex items-center gap-2.5 text-sm font-semibold text-zinc-200 hover:text-white transition-colors"
        >
          <Library className="w-4 h-4 text-zinc-400" />
          <span>Your Library</span>
        </button>
        <button
          type="button"
          onClick={() => setShowCustomize((v) => !v)}
          data-testid="sidebar-customize-btn"
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            showCustomize ? 'bg-white text-zinc-950 font-semibold' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
          }`}
        >
          Customize
        </button>
      </div>

      {/* Customize Options Drawer (tabs, create, filter, sort) */}
      {showCustomize && (
        <div className="px-3 pb-3 space-y-2 border-b border-white/[0.06] mb-2">
          <div className="flex items-center justify-between gap-1">
            {[
              { id: 'pl', label: 'Playlists' },
              { id: 'ar', label: 'Artists' },
              { id: 'al', label: 'Albums' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as 'pl' | 'ar' | 'al')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === item.id ? 'bg-white text-zinc-950' : 'bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCreating((c) => !c);
                setNewPlName(`Mix #${Object.keys(playlists).length + 1}`);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFilter((s) => !s);
                if (showFilter) setFilter('');
              }}
              aria-label="Filter library"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/5"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSortAz((s) => !s)}
              className="text-xs text-zinc-400 hover:text-white px-2 py-1 rounded-md whitespace-nowrap"
            >
              {sortAz ? 'A to Z' : 'Recents'}
            </button>
          </div>

          {showFilter && (
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter..."
              className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
            />
          )}

          {creating && (
            <form onSubmit={handleCreate} className="flex gap-2">
              <input
                type="text"
                autoFocus
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder="Playlist name"
                className="flex-1 min-w-0 bg-zinc-800 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg bg-[var(--acc)] text-zinc-950 font-semibold text-xs shrink-0"
              >
                Save
              </button>
            </form>
          )}
        </div>
      )}

      {/* Library List */}
      <div className="flex-1 overflow-y-auto tyshi-scroll px-2 pb-4 space-y-0.5">
        {tab === 'pl' && (
          <>
            <button
              type="button"
              onClick={() => navigate({ type: 'liked' })}
              className={`w-full flex items-center gap-3 p-2 rounded-xl text-left transition-colors ${
                view.type === 'liked' ? 'bg-white/10' : 'hover:bg-white/[0.06]'
              }`}
            >
              <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center text-white shrink-0">
                <Heart className="w-5 h-5 fill-current" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-white truncate">Liked Songs</div>
                <div className="text-xs text-zinc-400 truncate font-mono-nums">
                  {liked.length} {liked.length === 1 ? 'song' : 'songs'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate({ type: 'history' })}
              className={`w-full flex items-center gap-3 p-2 rounded-xl text-left transition-colors ${
                view.type === 'history' ? 'bg-white/10' : 'hover:bg-white/[0.06]'
              }`}
            >
              <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-200 shrink-0">
                <History className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-white truncate">Listening History</div>
                <div className="text-xs text-zinc-400 truncate font-mono-nums">
                  {history.length} recent
                </div>
              </div>
            </button>

            {playlistNames.map((name) => {
              const items = playlists[name] || [];
              const active = view.type === 'myplaylist' && view.name === name;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => navigate({ type: 'myplaylist', name })}
                  className={`w-full flex items-center gap-3 p-2 rounded-xl text-left transition-colors ${
                    active ? 'bg-white/10' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <ArtworkImage src={items[0]?.cover || items[0]?.thumb} alt={name} className="w-11 h-11 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{name}</div>
                    <div className="text-xs text-zinc-400 truncate font-mono-nums">
                      Playlist · {items.length}
                    </div>
                  </div>
                </button>
              );
            })}
          </>
        )}

        {tab === 'ar' && (
          <>
            {filteredArtists.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-zinc-500">
                Follow artists to shape your taste profile and quick library.
              </div>
            ) : (
              filteredArtists.map((a) => (
                <button
                  key={a.name}
                  type="button"
                  onClick={() => navigate({ type: 'artist', id: String(a.id), name: a.name })}
                  className="w-full flex items-center gap-3 p-2 rounded-xl text-left hover:bg-white/[0.06] transition-colors"
                >
                  <ArtworkImage src={a.pic} alt={a.name} rounded="full" className="w-11 h-11 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{a.name}</div>
                    <div className="text-xs text-zinc-400">Artist</div>
                  </div>
                </button>
              ))
            )}
          </>
        )}

        {tab === 'al' && (
          <>
            {filteredAlbums.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-zinc-500">
                Save albums you love to keep them here.
              </div>
            ) : (
              filteredAlbums.map((al) => (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => navigate({ type: 'album', id: String(al.id) })}
                  className="w-full flex items-center gap-3 p-2 rounded-xl text-left hover:bg-white/[0.06] transition-colors"
                >
                  <ArtworkImage src={al.cover} alt={al.title} className="w-11 h-11 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{al.title}</div>
                    <div className="text-xs text-zinc-400 truncate">Album · {al.artist}</div>
                  </div>
                </button>
              ))
            )}
          </>
        )}
        <SidebarRecent />
      </div>
    </aside>
  );
};
