'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { SiteLang } from '../lib/language';
import { archiveDesktopContentTop, setLayoutProperties } from '../lib/layout-measurement';
import { shelfMobileContextTop, shelfMobileNavigationTop } from '../lib/shelf-mobile-layout';
import { ArchiveHeaderContext, cancelArchiveNavigation, type ArchiveHeaderRegistration } from './archive-header-context';
import { ArchivePageHeaderView } from './archive-page-header';

export function ArchiveHeaderShell({ children, lang }: { children: ReactNode; lang: SiteLang }) {
  const pathname = usePathname();
  const router = useRouter();
  const [registration, register] = useState<ArchiveHeaderRegistration | null>(null);
  const [aboutSearch, setAboutSearch] = useState<string | null>(null);
  const navigationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const about = pathname === '/about';
  const dj = pathname === '/dj';
  const supported = about || dj || ['/', '/mixes', '/tracks', '/favorites', '/playlists'].includes(pathname)
    || /^\/(mixes|tracks)\/[^/]+$/.test(pathname);
  const props = registration?.props;
  const search = about ? aboutSearch ?? props?.search ?? '' : props?.search ?? '';
  useLayoutEffect(() => {
    const header = chrome.current?.querySelector('.archive-page-header');
    const searchField = header?.querySelector('.paper-search');
    if (!header || !searchField) return;
    const root = document.documentElement;
    const measure = () => {
      const searchBottom = searchField.getBoundingClientRect().bottom;
      const top = matchMedia('(max-width:700px)').matches
        ? shelfMobileNavigationTop(window.innerWidth, searchBottom)
        : archiveDesktopContentTop(searchBottom, 0) + 18;
      setLayoutProperties(root, {
        '--archive-sections-top': `${top}px`,
        '--archive-mobile-context-top': `${shelfMobileContextTop(searchBottom)}px`,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(searchField);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--archive-sections-top');
      root.style.removeProperty('--archive-mobile-context-top');
    };
  }, [supported]);
  useLayoutEffect(() => {
    delete document.documentElement.dataset.aboutLeaving;
    if (!about) setAboutSearch(null);
    cancelArchiveNavigation(navigationTimer);
  }, [pathname, about]);
  useEffect(() => () => cancelArchiveNavigation(navigationTimer), []);
  const leaveAbout = (href: string) => {
    if (navigationTimer.current) return;
    document.documentElement.dataset.aboutLeaving = 'true';
    navigationTimer.current = setTimeout(() => {
      navigationTimer.current = null;
      router.push(href, {scroll:false});
    }, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 320);
  };
  const goSearch = () => leaveAbout(`/?search=${encodeURIComponent(search)}&layout=${props?.activeLayout ?? 'shelf'}`);
  const returnToArchive = (layout = props?.activeLayout) => {
    const url = new URL(registration?.href ?? '/', location.origin);
    if (layout) {
      if (url.pathname === '/dj') url.pathname = '/';
      url.searchParams.set('layout', layout);
    }
    leaveAbout(url.pathname + url.search + url.hash);
  };

  return <ArchiveHeaderContext.Provider value={register}>
    {children}
    {supported && <div ref={chrome} className="archive-chrome" data-about={about || undefined} data-dj={dj || undefined}>
      <ArchivePageHeaderView
        lang={lang} search={search} searchStatus={about ? undefined : props?.searchStatus}
        activeLayout={dj ? null : props?.activeLayout ?? null}
        djActive={dj}
        djPlaylistId={props?.djPlaylistId}
        djStyles={props?.djStyles}
        showDj={pathname==='/' && props?.showDj}
        onSearchChange={about ? setAboutSearch : props?.onSearchChange ?? setAboutSearch}
        onSearchSubmit={about ? goSearch : props?.onSearchSubmit}
        onHome={about ? () => returnToArchive() : props?.onHome ?? (() => router.push('/'))}
        onLayoutChange={about ? returnToArchive : props?.onLayoutChange ?? (layout => router.push(`/?layout=${layout}`))}
      />
    </div>}
  </ArchiveHeaderContext.Provider>;
}
