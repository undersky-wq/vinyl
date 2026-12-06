'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ListFilter, ListMusic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PaperSectionShell, usePaperSearch, usePaperSectionCounts } from '../../components/paper-section-shell';
import { collectionSections } from '../../components/collection-section-navigation';
import { MobileCollectionPicker } from '../../components/mobile-collection-picker';
import { PlaylistTrackSort } from '../../components/playlist-track-sort';
import { PlaylistRailItems } from '../../components/playlist-rail-items';
import { CollectionNavigator } from '../../components/collection-navigator';
import { allGenresLabel, MAX_SELECTED_STYLES } from '../../lib/collection-genres';
import { filterByHarmonicKeys, parseHarmonicKey, sortByTrackMetadata, type TrackSort } from '../../lib/harmonic-key';
import type { SiteLang } from '../../lib/language';
import type { DjLoadSettings } from '../../types';
import { usePlaylists } from '../../providers/playlists-provider';
import { useAuth } from '../../providers/auth-provider';
import { TrackPlaylistMenu } from '../../components/track-actions';
import { RecordingDialog } from './recording-dialog';
import { RecordingDraftsDialog } from './recording-drafts-dialog';
import { getRecordingDraft, type RecordingDraft } from './recording-drafts';
import '../../components/harmonic-key.css';
import './workspace.css';

type DjController = {
  dispose: () => void;
  setLanguage: (lang: SiteLang) => void;
  search: (value: string) => void;
  filterStyles: (values: string[] | null) => void;
  setPlaylist: (playlist?: string, refresh?: boolean) => void;
  setTrackFilter: (sort: TrackSort, keys: number[]) => void;
};
type LibraryNavigation = {
  tracks: { id: string; artist: string; title: string; cover: string }[];
  positions: number[];
};
type LibraryMenuTarget = { id: string; playlistControl: HTMLElement };

function readStyles() {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  if (hash.get('genres') === 'off') return null;
  return [...new Set((hash.get('styles') ?? '').split(',').filter(Boolean))].slice(0, MAX_SELECTED_STYLES);
}
const NO_SELECTED_STYLES: string[] = [];

type DjWorkspaceProps = { lang: SiteLang; styles: [string, number][]; releaseCount: number; loadSettings: DjLoadSettings };

export function DjWorkspace(props: DjWorkspaceProps) {
  const { user } = useAuth();
  const playlistId = useSearchParams().get('playlist');
  const playlist = user ? playlistId || undefined : undefined;
  return <PaperSectionShell lang={props.lang} section="dj" djPlaylistId={playlist}>
    <DjConsole {...props} playlist={playlist} />
  </PaperSectionShell>;
}

function DjConsole({ lang, playlist, styles, releaseCount, loadSettings }: DjWorkspaceProps & { playlist?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const libraryRegion = useRef<HTMLDivElement>(null);
  const libraryHost = useRef<HTMLDivElement>(null);
  const analysisHost = useRef<HTMLDivElement>(null);
  const controller = useRef<DjController | null>(null);
  const search = usePaperSearch();
  const counts = usePaperSectionCounts();
  const router = useRouter();
  const [mobilePicker, setMobilePicker] = useState<'sections' | 'genres' | 'playlists' | null>(null);
  const playlists = usePlaylists();
  const { user } = useAuth();
  const [recording, setRecording] = useState<{ file: File; id: string; draft?: RecordingDraft } | null>(null);
  const [recordingOpen, setRecordingOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const owner = useRef(user?.id);
  const playlistTracks = playlists.playlists.find(item => item.id === playlist)?.items;
  const membership = playlistTracks && JSON.stringify(playlistTracks.map(item => item.track.id).sort());
  const lastMembership = useRef<{ playlist?: string; membership?: string }>({});
  const currentPlaylists = useRef(playlists);
  const currentPlaylist = useRef(playlist);
  const [styleFilter, setStyleFilter] = useState<string[] | null>(NO_SELECTED_STYLES);
  const selectedStyles = styleFilter ?? NO_SELECTED_STYLES;
  const allGenresActive = styleFilter !== null && !selectedStyles.length;
  const [sort, setSort] = useState<TrackSort>(null);
  const [keys, setKeys] = useState<number[]>([]);
  const [keyValues, setKeyValues] = useState<(string | null | undefined)[]>([]);
  const [navigation, setNavigation] = useState<LibraryNavigation>({ tracks: [], positions: [] });
  const [menuTargets, setMenuTargets] = useState<LibraryMenuTarget[]>([]);
  const [uiLang, setUiLang] = useState(lang);
  const currentFilter = useRef({ sort, keys });
  const current = useRef({ lang, search });
  useEffect(() => { currentPlaylists.current = playlists; }, [playlists]);
  useEffect(() => {
    if (owner.current !== user?.id) {
      setRecording(null);
      setRecordingOpen(false);
      setDraftsOpen(false);
      owner.current = user?.id;
    }
  }, [user?.id]);
  useEffect(() => {
    current.current = { lang: uiLang, search };
    controller.current?.setLanguage(uiLang);
    controller.current?.search(search);
  }, [uiLang, search]);
  useEffect(() => { setUiLang(lang); }, [lang]);
  useEffect(() => {
    currentPlaylist.current = playlist;
    controller.current?.setPlaylist(playlist);
  }, [playlist]);
  useEffect(() => {
    const previous = lastMembership.current;
    lastMembership.current = { playlist, membership };
    if (playlist && playlist === previous.playlist && previous.membership !== undefined && membership !== previous.membership) {
      controller.current?.setPlaylist(playlist, true);
    }
  }, [playlist, membership]);

  useEffect(() => {
    currentFilter.current = { sort, keys };
    controller.current?.setTrackFilter(sort, keys);
  }, [sort, keys]);

  useEffect(() => {
    const update = () => {
      const selection = readStyles();
      setStyleFilter(selection);
      controller.current?.filterStyles(selection);
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  function toggleStyle(style: string) {
    if (!selectedStyles.includes(style) && selectedStyles.length >= MAX_SELECTED_STYLES) return;
    const next = selectedStyles.includes(style)
      ? selectedStyles.filter(value => value !== style) : [...selectedStyles, style];
    applyStyles(next);
  }

  function applyStyles(next: string[] | null) {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    if (next?.length) hash.set('styles', next.join(','));
    else hash.delete('styles');
    if (next === null) hash.set('genres', 'off');
    else hash.delete('genres');
    url.hash = hash.toString();
    window.history.replaceState(window.history.state, '', url);
    setStyleFilter(next);
    controller.current?.filterStyles(next);
  }

  useEffect(() => {
    const element = host.current;
    const region = libraryRegion.current;
    const libraryElement = libraryHost.current;
    const analysisElement = analysisHost.current;
    if (!element || !region || !libraryElement || !analysisElement) return;
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
    const abort = new AbortController();
    const signal = abort.signal;
    const files = ['/dj/index.html', '/dj/console.css', '/dj/vinyl.css'];
    const version = '?v=dj-toolbar-icons';
    const moduleUrl = '/dj/app.mjs?v=dj-compact-mobile-rows';
    async function load(region: HTMLDivElement, libraryElement: HTMLDivElement, analysisElement: HTMLDivElement) {
      const [markup, consoleCss, themeCss] = await Promise.all(files.map(async file => {
        const response = await fetch(file + version, { signal });
        if (!response.ok) throw Error('DJ asset could not be loaded');
        return response.text();
      }));
      const { mountDj } = await import(/* webpackIgnore: true */ moduleUrl);
      if (signal.aborted) return;
      const documentWithTemplate = new DOMParser().parseFromString(markup, 'text/html');
      const content = documentWithTemplate.querySelector('main');
      const library = content?.querySelector('.vinyl-dj-library');
      const analysisControls = library?.querySelector('#library-analysis');
      if (!content || !library || !analysisControls) throw Error('DJ template missing');
      const style = document.createElement('style');
      style.textContent = (consoleCss + '\n' + themeCss)
        .replaceAll(':root', ':host')
        .replace(/\bbody\b(?![\w-])/g, 'main');
      root.replaceChildren(style, content);
      analysisElement.replaceChildren(analysisControls);
      libraryElement.replaceChildren(library);
      controller.current = mountDj(root, region, {
        analysisOwner: user?.id,
        guest: !user,
        loadSettings,
        createRecordingEncoder: () => new Worker(new URL('./recording-mp3.worker.ts', import.meta.url), { type: 'module' }),
        parseKey: parseHarmonicKey,
        filterByKeys: filterByHarmonicKeys,
        sortByMetadata: sortByTrackMetadata,
        onKeyValues: setKeyValues,
        onVisibleTracks: setNavigation,
        onWindowTracks: setMenuTargets,
        onRecording: async (file: File, id: string, review: boolean) => {
          const userId = owner.current;
          const draft = review && userId ? await getRecordingDraft(userId, id).catch(() => undefined) : undefined;
          if (signal.aborted || owner.current !== userId) return;
          setRecording(previous => previous?.id === id ? previous : { file, id, draft });
          setRecordingOpen(true);
        },
        onRecordingDrafts: () => setDraftsOpen(true),
        saveOrder: async (playlistId: string, trackIds: string[]) => {
          const { playlists, reorderTracks } = currentPlaylists.current;
          const source = playlists.find(item => item.id === playlistId);
          if (!source) throw Error('Playlist is unavailable');
          const ids = [...source.items].sort((a, b) => a.sortOrder - b.sortOrder).map(({ track }) => track.id);
          const playable = new Set(trackIds);
          if (ids.filter(id => playable.has(id)).length !== trackIds.length) throw Error('Playlist tracks have changed');
          // Leave tracks without playable audio in their existing positions.
          let index = 0;
          await reorderTracks(playlistId, ids.map(id => playable.has(id) ? trackIds[index++] : id));
        },
      });
      controller.current?.setLanguage(current.current.lang);
      controller.current?.search(current.current.search);
      controller.current?.filterStyles(readStyles());
      controller.current?.setTrackFilter(currentFilter.current.sort, currentFilter.current.keys);
      controller.current?.setPlaylist(currentPlaylist.current);
    }
    void load(region, libraryElement, analysisElement).catch(() => {
      if (signal.aborted) return;
      libraryElement.replaceChildren();
      analysisElement.replaceChildren();
      root.textContent = current.current.lang === 'ru' ? 'Не удалось открыть DJ-пульт.' : 'Could not load the DJ workspace.';
    });
    const onLanguage = (event: Event) => {
      const next = (event as CustomEvent<SiteLang>).detail;
      current.current.lang = next;
      setUiLang(next);
      controller.current?.setLanguage(next);
    };
    window.addEventListener('vinyl:language-change', onLanguage);
    return () => {
      window.removeEventListener('vinyl:language-change', onLanguage);
      abort.abort();
      controller.current?.dispose();
      controller.current = null;
      root.replaceChildren();
      libraryElement.replaceChildren();
      analysisElement.replaceChildren();
    };
  }, [user?.id, loadSettings]);

  const ru = uiLang === 'ru';
  const genreChoices = <>
    <button type="button" aria-pressed={allGenresActive} onClick={() => applyStyles(allGenresActive ? null : [])}>
      {allGenresLabel(ru)} <sup>{releaseCount}</sup>
    </button>
    <div>{styles.map(([style, count]) => {
      const selected = selectedStyles.includes(style);
      return <button type="button" key={style} data-style={style} aria-pressed={selected}
        disabled={!selected && selectedStyles.length >= MAX_SELECTED_STYLES} onClick={() => toggleStyle(style)}>
        {style} <sup>{count}</sup>
      </button>;
    })}</div>
  </>;
  const playlistLabel = ru ? 'Плейлисты' : 'Playlists';
  const contextPicker = playlist ? 'playlists' : 'genres';
  const activeSection = playlist ? collectionSections[1] : collectionSections[0];
  const SectionIcon = activeSection.icon;
  const sectionCounts = {
    collection: counts?.releases ?? releaseCount,
    playlists: counts?.playlists ?? playlists.playlists.length,
    mixes: counts?.mixes ?? '—',
    originals: counts?.originals ?? '—',
    favorites: counts?.favorites ?? '—',
  };
  const activePlaylist = playlists.playlists.find(item => item.id === playlist);
  const contextLabel = playlist ? activePlaylist?.name || playlistLabel : selectedStyles.length ? selectedStyles.join(' + ') : allGenresLabel(ru);

  function choosePlaylist(id: string) {
    if (id === playlist) return;
    const url = new URL(window.location.href);
    url.searchParams.set('playlist', id);
    window.history.pushState(null, '', url.pathname + url.search);
  }
  const playlistChoices = <>
    {playlists.isLoading && <span>{ru ? 'Загрузка плейлистов…' : 'Loading playlists…'}</span>}
    {playlists.playlists.map(item => {
      const href = '/dj?playlist=' + encodeURIComponent(item.id);
      return <Link key={item.id} href={href} prefetch={false} scroll={false} aria-current={item.id === playlist ? 'page' : undefined}
        onNavigate={event => {
          event.preventDefault();
          choosePlaylist(item.id);
        }}>
        {item.name} <sup>{item.items.length}</sup>
      </Link>;
    })}
  </>;
  return <div className="vinyl-dj-workspace">
    {recording && <RecordingDialog key={`${user?.id ?? 'guest'}:${recording.id}:${recording.draft?.savedAt ?? ''}`} {...recording} lang={uiLang} open={recordingOpen}
      owner={user?.id} artistName={user?.displayName ?? ''} canPublish={user?.role === 'ADMIN'}
      onClose={() => setRecordingOpen(false)} />}
    {draftsOpen && user && <RecordingDraftsDialog key={user.id} owner={user.id} lang={uiLang}
      onClose={() => setDraftsOpen(false)}
      onSelect={draft => {
        setDraftsOpen(false);
        setRecording({ file: draft.file, id: draft.id, draft });
        setRecordingOpen(true);
      }} />}
    <div className="vinyl-dj-mobile-pickers" data-section={activeSection.id}>
      <button type="button" aria-haspopup="dialog" aria-expanded={mobilePicker === 'sections'}
        aria-label={ru ? 'Выбрать раздел' : 'Choose section'} onClick={() => setMobilePicker('sections')}>
        <SectionIcon size={14} aria-hidden="true" />
        <span className="vinyl-dj-picker-label">{ru ? activeSection.ru : activeSection.en}</span><sup>{sectionCounts[activeSection.id]}</sup>
        <ChevronDown className="vinyl-dj-picker-chevron" aria-hidden="true" />
      </button>
      <button type="button" aria-haspopup="dialog" aria-expanded={mobilePicker === contextPicker}
        data-filter-off={!playlist && styleFilter === null || undefined}
        aria-label={playlist ? (ru ? 'Выбрать плейлист' : 'Choose playlist') : (ru ? 'Выбрать жанры' : 'Choose genres')}
        onClick={() => setMobilePicker(contextPicker)}>
        {playlist
          ? <ListMusic className="vinyl-dj-picker-context-icon" size={18} aria-hidden="true" />
          : <ListFilter className="vinyl-dj-picker-context-icon" size={18} aria-hidden="true" />}
        <span className="vinyl-dj-picker-label">{contextLabel}</span>
        {activePlaylist && <sup>{activePlaylist.items.length}</sup>}
        {!playlist && styleFilter !== null && <sup>{selectedStyles.length || sectionCounts.collection}</sup>}
        <ChevronDown className="vinyl-dj-picker-chevron" aria-hidden="true" />
      </button>
    </div>
    <MobileCollectionPicker layout="dj" kind={mobilePicker} ru={ru} section={activeSection.id}
      music={[]} onMusic={() => {}}
      sections={collectionSections.map(item => ({key: item.id, label: ru ? item.ru : item.en, count: sectionCounts[item.id]}))}
      genres={styles} selectedGenres={selectedStyles} maxGenres={MAX_SELECTED_STYLES} genresOff={styleFilter === null}
      playlists={playlists.playlists.map(item => ({id: item.id, name: item.name, count: item.items.length}))}
      selectedPlaylist={playlist ?? null} onClose={() => setMobilePicker(null)}
      onSection={section => {
        const href = collectionSections.find(item => item.id === section)?.href;
        if (href && section !== activeSection.id) router.push(href, {scroll: false});
      }}
      onGenres={(styles, off) => applyStyles(off ? null : styles)} onPlaylist={choosePlaylist} />
    {!playlist &&
      <nav className="paper-styles vinyl-dj-genres" aria-label={ru ? 'Жанры коллекции' : 'Collection genres'}>{genreChoices}</nav>
    }
    {playlist &&
      <nav className="vinyl-dj-playlists vinyl-dj-playlist-links" aria-label={playlistLabel}>
        <PlaylistRailItems continuePlaylist={playlist}>{playlistChoices}</PlaylistRailItems>
      </nav>
    }
    <div className="vinyl-dj-decks" ref={host} />
    <div className="vinyl-dj-library-region" ref={libraryRegion}>
      <div className="vinyl-dj-library-filters">
        <PlaylistTrackSort ru={ru} sort={sort} onChange={setSort}
          selectedKeys={keys} onKeysChange={setKeys} keyValues={keyValues} leading={<div ref={analysisHost} />} />
      </div>
      <div className="vinyl-dj-library-list">
        <div className="vinyl-dj-library-host" ref={libraryHost} />
        {user && menuTargets.map(({ id, playlistControl }) => createPortal(
          <TrackPlaylistMenu trackId={id} lang={uiLang} portal />,
          playlistControl,
          id,
        ))}
        <CollectionNavigator releases={navigation.tracks} positions={navigation.positions}
          getScroller={() => libraryHost.current?.querySelector<HTMLElement>('.vinyl-dj-tracklist') ?? null}
          top={0} bottom={0} right={0} playing={false} ru={ru}
          labels={{navigation:ru ? 'Прокрутка треков' : 'Track scrolling',position:ru ? 'Позиция в списке треков' : 'Track list position'}} />
      </div>
    </div>
  </div>;
}
