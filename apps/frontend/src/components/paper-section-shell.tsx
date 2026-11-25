'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Disc3, Heart, Library, ListMusic } from 'lucide-react';
import { ReactNode, createContext, useContext, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../providers/auth-provider';
import { useCollectionCounts } from './use-collection-counts';
import './paper-sections.css';
import '../app/profile/profile-player.css';
import { ShelfThemeToggle } from './shelf-theme-toggle';
import { LanguageSwitcher } from './language-switcher';
import { SiteLang } from '../lib/language';
import { ArchivePageHeader } from './archive-page-header';
import { CollectionSectionNavigation } from './collection-section-navigation';
import { archiveDesktopContentTop, setLayoutProperties } from '../lib/layout-measurement';
import { archiveCoverGrid } from '../lib/collection-navigator';

const PaperSearchContext = createContext('');
export const usePaperSearch = () => useContext(PaperSearchContext);
export function matchesPaperSearch(text: string, query: string) {
  const haystack = text.toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean).every(word => haystack.includes(word));
}

export function PaperSectionShell({children, section, lang, djPlaylistId}: {children: ReactNode; section:'favorites'|'mixes'|'playlists'|'dj'; lang: SiteLang; djPlaylistId?: string}) {
  const [uiLang,setUiLang] = useState<SiteLang>(lang);
  useEffect(() => setUiLang(lang),[lang]);
  useEffect(() => {
    const update = (event: Event) => setUiLang((event as CustomEvent<SiteLang>).detail);
    window.addEventListener('vinyl:language-change',update);
    return () => window.removeEventListener('vinyl:language-change',update);
  },[]);
  const ru = uiLang === 'ru';
  const router = useRouter();
  const {user} = useAuth();
  const counts = useCollectionCounts();
  const [avatarFailed,setAvatarFailed] = useState(false);
  const [search,setSearch] = useState('');
  const [pendingSection,setPendingSection] = useState<'collection'|'playlists'|'mixes'|'favorites'|null>(null);
  const query = useDeferredValue(search);
  const page = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = page.current;
    if (section !== 'dj' || !element) return;
    const header = document.querySelector('.archive-chrome .archive-page-header');
    const search = header?.querySelector('.paper-search');
    const modes = header?.querySelector('.paper-layout-controls');
    const nav = element.querySelector('.vinyl-dj-navigation');
    if (!header || !search || !modes || !nav) return;
    const measure = () => {
      const bounds = element.getBoundingClientRect();
      const origin = bounds.top + window.scrollY;
      const grid = archiveCoverGrid(bounds.width, true);
      const top = archiveDesktopContentTop(search.getBoundingClientRect().bottom, 0,
        djPlaylistId ? modes.getBoundingClientRect().bottom - origin : undefined);
      setLayoutProperties(element, {
        '--dj-content-top': `${top - (djPlaylistId ? 0 : origin)}px`,
        '--dj-header-bottom': `${header.getBoundingClientRect().bottom - origin}px`,
        '--dj-grid-left': `${grid.left}px`,
        '--dj-grid-width': `${grid.width}px`,
        '--dj-grid-right': `${bounds.width - grid.left - grid.width}px`,
        '--dj-nav-inset': `${Math.max(0, nav.getBoundingClientRect().right - bounds.left - grid.left + 8)}px`,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(search);
    observer.observe(modes);
    observer.observe(nav);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [section, djPlaylistId]);
  useEffect(() => setAvatarFailed(false),[user?.avatarStorageUrl]);
  return <PaperSearchContext.Provider value={query}><main ref={page} className={`paper-section-page paper-section-page--${section}`}>
    {section==='dj' ? <ArchivePageHeader lang={uiLang} search={search} onSearchChange={setSearch} activeLayout={null} djActive djPlaylistId={djPlaylistId}
      onHome={() => router.push('/', { scroll: false })}
      onLayoutChange={layout => {
        const params = new URLSearchParams({ layout });
        if (djPlaylistId) params.set('playlist', djPlaylistId);
        router.push('/?' + params + (djPlaylistId ? '' : window.location.hash), { scroll: false });
      }} /> : <header className="paper-page-header">
      <div className="paper-page-identity">
        <Link href="/profile" className="paper-page-avatar" aria-label={ru ? 'Настройки профиля' : 'Profile settings'}>
          {user?.avatarStorageUrl && !avatarFailed ? <img src={user.avatarStorageUrl} alt="" onError={()=>setAvatarFailed(true)}/> : <span>{user?.displayName?.slice(0,1).toUpperCase() || '○'}</span>}
        </Link>
        <div className="paper-page-identity-text"><div className="paper-page-brand-row"><Link href="/">{ru ? 'Коллекция винила' : 'Vinyl collection'}</Link><ShelfThemeToggle compact iconOnly/><LanguageSwitcher lang={lang} single /></div>
          <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={section==='playlists' ? (ru ? 'Поиск плейлистов' : 'Search playlists') : section==='favorites' ? (ru ? 'Поиск треков' : 'Search tracks') : (ru ? 'Поиск миксов' : 'Search mixes')} aria-label={section==='playlists' ? (ru ? 'Поиск плейлистов' : 'Search playlists') : section==='favorites' ? (ru ? 'Поиск в избранном' : 'Search favorites') : (ru ? 'Поиск миксов' : 'Search mixes')}/>
        </div>
      </div>
      <span>{section==='playlists' ? (ru ? 'Плейлисты' : 'Playlists') : section==='favorites' ? (ru ? 'Избранное' : 'Favorites') : (ru ? 'Миксы' : 'Mixes')} : {ru ? 'коллекция' : 'collection'}</span>
      <div className="paper-page-header__actions"><Link href="/">{ru ? 'Вся коллекция' : 'All collection'}</Link></div>
    </header>}
    {section==='dj' ? <CollectionSectionNavigation
      className="vinyl-dj-navigation" ru={ru}
      counts={{ collection: counts.releases, playlists: counts.playlists, mixes: counts.mixes, originals: counts.originals, favorites: counts.favorites }}
      active={djPlaylistId ? 'playlists' : 'collection'}
    /> : <nav className="paper-page-nav" aria-label="Collection sections">
      <Link href="/" className="paper-section-collection" aria-current={pendingSection==='collection'?'page':undefined} onClick={()=>setPendingSection('collection')}><Library size={16}/><span>{ru ? 'Коллекция' : 'Collection'} <sup>{counts.releases}</sup></span></Link>
      <Link href="/?view=playlists" aria-current={(pendingSection ? pendingSection==='playlists' : section==='playlists')?'page':undefined} onClick={()=>setPendingSection('playlists')}><ListMusic size={16}/><span>{ru ? 'Плейлисты' : 'Playlists'} <sup>{counts.playlists}</sup></span></Link>
      <Link href="/mixes" aria-current={(pendingSection ? pendingSection==='mixes' : section==='mixes')?'page':undefined} onClick={()=>setPendingSection('mixes')}><Disc3 size={16}/><span>{ru ? 'Миксы' : 'Mixes'} <sup>{counts.mixes}</sup></span></Link>
      <Link href="/favorites" aria-current={(pendingSection ? pendingSection==='favorites' : section==='favorites')?'page':undefined} onClick={()=>setPendingSection('favorites')}><Heart size={16}/><span>{ru ? 'Избранное' : 'Favorites'} <sup>{counts.favorites}</sup></span></Link>
    </nav>}
    <div className="paper-page-content" aria-busy={query!==search}>{children}</div>
  </main></PaperSearchContext.Provider>;
}
