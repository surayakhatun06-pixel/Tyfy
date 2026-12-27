import { useDragScroll } from './utils/extras';
import React from 'react';
import { MusicProvider, useMusic } from './context/MusicContext';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { FloatingSideNav } from './components/FloatingSideNav';
import { RightPanel } from './components/RightPanel';
import { BottomBar } from './components/BottomBar';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import {
  AlbumView,
  ArtistView,
  MobileLibraryView,
  PlaylistView,
  UserCollectionView,
} from './components/CollectionViews';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { FloatingPlayer } from './components/FloatingPlayer';
import { SettingsModal } from './components/SettingsModal';
import { VolumeHud } from './components/VolumeHud';
import { TrackActionMenu } from './components/MediaElements';

const AppShell: React.FC = () => {
  useDragScroll();
  const {
    view,
    currentTrack,
    toastMessage,
    fullScreenOpen,
    scraperBannerVisible,
    dismissScraperBanner,
    setSettingsOpen,
    saveModalTrack,
    closeSaveModal,
  } = useMusic();

  const renderMainView = () => {
    switch (view.type) {
      case 'home':
        return <HomeView />;
      case 'search':
        return <SearchView query={view.query} initialTab={view.tab} />;
      case 'artist':
        return <ArtistView id={view.id} fallbackName={view.name} />;
      case 'album':
        return <AlbumView id={view.id} />;
      case 'playlist':
        return <PlaylistView id={view.id} />;
      case 'liked':
        return <UserCollectionView mode="liked" />;
      case 'history':
        return <UserCollectionView mode="history" />;
      case 'myplaylist':
        return <UserCollectionView mode="myplaylist" playlistName={view.name} />;
      case 'library':
        return <MobileLibraryView />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="tyshi-shell relative isolate h-[100dvh] w-full flex flex-col bg-black text-zinc-100 overflow-hidden">
      <div aria-hidden className="tyshi-backdrop" style={currentTrack?.thumb ? { backgroundImage: `url("${currentTrack?.thumb}")`, opacity: 1 } : undefined} />
      <TopBar />

      <div className="flex-1 min-h-0 flex gap-2 md:gap-2.5 px-2 py-2 md:p-2.5 overflow-hidden">
        <Sidebar />

        <main className="flex-1 min-w-0 rounded-2xl bg-[#121218] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] overflow-y-auto overflow-x-hidden tyshi-scroll relative">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-56 opacity-40 transition-colors duration-700"
            style={{
              background: 'radial-gradient(ellipse at top left, var(--bgc), transparent 70%)',
            }}
          />
          <div className="relative z-10">{renderMainView()}</div>
        </main>

        <RightPanel />
      </div>

      <FloatingSideNav />
      <BottomBar />

      <FullScreenPlayer />
      <FloatingPlayer />
      <SettingsModal />
      <VolumeHud />
      {saveModalTrack && <TrackActionMenu track={saveModalTrack} onClose={closeSaveModal} />}

      {scraperBannerVisible && (
        <div className="fixed bottom-28 md:bottom-20 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,540px)] px-4 py-2.5 rounded-2xl bg-zinc-900/95 border border-amber-400/35 text-xs text-zinc-100 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3">
          <span className="leading-snug">
            Audio paused: connect your external scraper URL in <strong className="text-white">Settings</strong> or run on your PC.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[var(--acc)] text-zinc-950 font-semibold hover:brightness-110"
            >
              Settings
            </button>
            <button
              type="button"
              onClick={dismissScraperBanner}
              aria-label="Dismiss scraper notice"
              className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-300"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className={`fixed left-1/2 -translate-x-1/2 z-[95] px-4 py-2 rounded-full bg-white text-zinc-950 text-xs font-semibold shadow-2xl pointer-events-none whitespace-nowrap transition-all ${
            fullScreenOpen ? 'bottom-[190px] md:bottom-[152px]' : 'bottom-24'
          }`}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <MusicProvider>
      <AppShell />
    </MusicProvider>
  );
}
