import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Home, Library, Search } from 'lucide-react';
import { useMusic } from '../context/MusicContext';

/**
 * True floating glass side navigation rail (position: fixed).
 * Hovers cleanly over the workspace with zero reserved flex layout space on PC and phone.
 * Includes a sleek collapse toggle so users can tuck it to a tiny edge handle anytime.
 */
export const FloatingSideNav: React.FC = () => {
  const { view, navigate, fullScreenOpen } = useMusic();
  const [collapsed, setCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setCollapsed(true);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (fullScreenOpen) return null;

  const isHome = view.type === 'home';
  const isSearch = view.type === 'search';
  const isLibrary =
    view.type === 'library' ||
    view.type === 'liked' ||
    view.type === 'myplaylist' ||
    view.type === 'history';

  const navItems = [
    {
      id: 'home',
      label: 'Home',
      active: isHome,
      icon: Home,
      onClick: () => navigate({ type: 'home' }),
    },
    {
      id: 'search',
      label: 'Search',
      active: isSearch,
      icon: Search,
      onClick: () => navigate({ type: 'search', query: view.type === 'search' ? view.query : '' }),
    },
    {
      id: 'library',
      label: 'Library',
      active: isLibrary,
      icon: Library,
      onClick: () => navigate({ type: 'library' }),
    },
  ];

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        aria-label="Expand navigation rail"
        data-testid="floating-side-nav-expand"
        className="fixed left-0 top-1/2 -translate-y-1/2 z-30 w-5 h-16 rounded-r-xl bg-[#16161f]/82 backdrop-blur-2xl border border-l-0 border-white/[0.14] shadow-[0_10px_28px_rgba(0,0,0,0.48)] flex items-center justify-center text-zinc-300 hover:text-white hover:bg-[#1e1e2a]/90 transition-all"
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    );
  }

  return (
    <nav
      aria-label="Primary navigation"
      data-testid="floating-side-nav"
      className="fixed left-2 md:left-3 top-1/2 -translate-y-1/2 z-30 pointer-events-auto"
    >
      <div className="flex flex-col items-center gap-1 p-1.5 rounded-2xl bg-[#14141c]/82 backdrop-blur-2xl border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.08)]">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-label={item.label}
              aria-current={item.active ? 'page' : undefined}
              title={item.label}
              className={`group relative w-9 h-9 md:w-10 md:h-10 rounded-xl flex items-center justify-center transition-all duration-150 ${
                item.active
                  ? 'bg-white text-zinc-950 shadow-sm'
                  : 'text-zinc-300 hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" strokeWidth={item.active ? 2.25 : 1.9} />
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Hide navigation rail"
          title="Hide navigation"
          data-testid="floating-side-nav-collapse"
          className="mt-0.5 w-8 h-5 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      </div>
    </nav>
  );
};
