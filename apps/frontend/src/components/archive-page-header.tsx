'use client';

import Link from 'next/link';
import { Headphones } from 'lucide-react';
import { useContext, useEffect, useLayoutEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { SiteLang } from '../lib/language';
import { useAuth } from '../providers/auth-provider';
import { ShelfThemeToggle } from './shelf-theme-toggle';
import { LanguageSwitcher } from './language-switcher';
import { ArchiveLayoutIcon } from './archive-layout-icon';
import { ArchiveHeaderContext, archiveHeaderLocation } from './archive-header-context';
import { rememberPlaylistRail } from './playlist-rail-items';
import './archive-page-header.css';

export type ArchiveLayout = 'shelf' | 'stack' | 'grid' | 'tracks';

export type ArchivePageHeaderProps = {
  djActive?: boolean;
  showDj?: boolean;
  djPlaylistId?: string | null;
  djStyles?: string[];
  lang: SiteLang;
  search: string;
  onSearchChange: (search: string) => void;
  onSearchSubmit?: () => void;
  onHome: () => void;
  activeLayout: ArchiveLayout | null;
  onLayoutChange: (layout: ArchiveLayout) => void;
  searchStatus?: string;
};

// Route content supplies controls, while the layout owns the actual DOM nodes.
// Do not clear on unmount: the same header remains visible while About loads.
export function ArchivePageHeader(props: ArchivePageHeaderProps) {
  const register = useContext(ArchiveHeaderContext);
  const pathname = usePathname();
  useLayoutEffect(() => {
    if ((pathname === '/dj') !== Boolean(props.djActive)) return;
    const current = archiveHeaderLocation(pathname, window.location);
    if (current) register?.({ ...current, props });
  }, [register, pathname, props]);
  return register ? null : <ArchivePageHeaderView {...props} />;
}

export function ArchivePageHeaderView({ lang, search, onSearchChange, onSearchSubmit, onHome, activeLayout, onLayoutChange, searchStatus, djActive, djPlaylistId, djStyles, showDj }: ArchivePageHeaderProps) {
  const { user, allowGuestDj } = useAuth();
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => setAvatarFailed(false), [user?.avatarStorageUrl]);
  const ru = lang === 'ru';
  const djHref = djPlaylistId ? '/dj?playlist=' + encodeURIComponent(djPlaylistId)
    : djStyles?.length ? '/dj#' + new URLSearchParams({ styles: djStyles.join(',') }) : '/dj';
  return <div className="paper-identity paper-page-identity archive-page-header">
    <Link href="/profile" className="paper-avatar" aria-label={ru ? 'Настройки профиля' : 'Profile settings'}>
      {user?.avatarStorageUrl && !avatarFailed ? <img src={user.avatarStorageUrl} alt="" onError={() => setAvatarFailed(true)} /> : <span>{user?.displayName?.slice(0,1).toUpperCase() || '○'}</span>}
    </Link>
    <div className="paper-identity__content">
      <div className="paper-brand-row">
        <button type="button" className="paper-brand" onClick={onHome}>{ru ? 'Коллекция винила' : 'Vinyl collection'}</button>
        <ShelfThemeToggle compact iconOnly />
        <LanguageSwitcher lang={lang} single />
      </div>
      <div className="paper-search-row">
        <input className="paper-search" type="search" value={search} placeholder={ru ? 'Поиск' : 'Search'} aria-label={ru ? 'Поиск релизов и миксов' : 'Search releases and mixes'} onChange={event => onSearchChange(event.target.value)} onKeyDown={event => {if (event.key === 'Enter') onSearchSubmit?.();}} />
        {searchStatus && <span className="paper-search-status" role="status">{searchStatus}</span>}
        <nav className="paper-layout-controls" aria-label="Collection view">
          {(['shelf','stack','grid','tracks'] as const).map((layout,index) => {
            const label = (ru ? ['Полка','Стопка','Сетка','Треки'] : ['Shelf','Stack','Grid','Tracks'])[index];
            return <button key={layout} type="button" aria-label={label} data-site-tooltip={label} aria-pressed={activeLayout === layout} onClick={() => onLayoutChange(layout)}><ArchiveLayoutIcon layout={layout}/></button>;
          })}
          {(djActive || showDj && (user || allowGuestDj)) && <Link className="archive-dj-link" href={djHref} scroll={false} onNavigate={event => {
            if (djActive) event.preventDefault();
            else if (djPlaylistId) rememberPlaylistRail(djPlaylistId);
          }} aria-current={djActive ? 'page' : undefined} aria-label={ru ? 'Открыть DJ-режим' : 'Open DJ mode'} data-site-tooltip="DJ">
            <Headphones size={22} aria-hidden="true" />
          </Link>}
        </nav>
      </div>
    </div>
  </div>;
}
