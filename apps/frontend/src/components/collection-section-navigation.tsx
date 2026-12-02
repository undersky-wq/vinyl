import Link from 'next/link';
import { AudioLines, Disc3, Heart, Library, ListMusic } from 'lucide-react';

export const collectionSections = [
  { id: 'collection', className: 'paper-section-collection', ru: 'Коллекция', en: 'Collection', icon: Library, href: '/' },
  { id: 'playlists', className: '', ru: 'Плейлисты', en: 'Playlists', icon: ListMusic, href: '/?view=playlists' },
  { id: 'mixes', className: 'paper-section-mixes', ru: 'Миксы', en: 'Mixes', icon: Disc3, href: '/mixes' },
  { id: 'originals', className: 'paper-section-originals', ru: 'Треки', en: 'Tracks', icon: AudioLines, href: '/tracks' },
  { id: 'favorites', className: 'paper-section-favorites', ru: 'Избранное', en: 'Favorites', icon: Heart, href: '/favorites' },
] as const;

type Section = typeof collectionSections[number]['id'];

export function CollectionSectionNavigation({
  ru, counts, active, className = '', actions, playlistsExpanded,
}: {
  ru: boolean;
  counts: Record<Section, number | string>;
  active: Section | null;
  className?: string;
  actions?: Record<Section, () => void>;
  playlistsExpanded?: boolean;
}) {
  return <nav className={`paper-sections collection-section-navigation ${className}`.trim()} aria-label={ru ? 'Разделы коллекции' : 'Collection sections'}>
    {collectionSections.map(({ id, className, ru: russian, en, icon: Icon, href }) => {
      const content = <><Icon size={17} aria-hidden="true" /><span>{ru ? russian : en} <sup>{counts[id]}</sup></span></>;
      const current = active === id ? 'page' : undefined;
      const controlsPlaylists = id === 'playlists' && playlistsExpanded !== undefined;
      return actions
        ? <button key={id} type="button" className={className} aria-current={current}
            aria-expanded={controlsPlaylists ? playlistsExpanded : undefined}
            aria-controls={controlsPlaylists ? 'paper-playlists-panel' : undefined}
            onClick={actions[id]}>{content}</button>
        : <Link key={id} className={className} aria-current={current} href={href}>{content}</Link>;
    })}
  </nav>;
}
