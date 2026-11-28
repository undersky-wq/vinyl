'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PaperSectionShell, usePaperSearch } from '../../components/paper-section-shell';
import { PlaylistTrackSort } from '../../components/playlist-track-sort';
import { PlaylistRailItems } from '../../components/playlist-rail-items';
import { CollectionNavigator } from '../../components/collection-navigator';
import { navigatorIndex } from '../../lib/collection-navigator';
import { MAX_SELECTED_STYLES } from '../../lib/collection-genres';
import { filterByHarmonicKeys, parseHarmonicKey, sortByTrackMetadata, type TrackSort } from '../../lib/harmonic-key';
import type { SiteLang } from '../../lib/language';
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
  filterStyles: (values: string[]) => void;
  setPlaylist: (playlist?: string, refresh?: boolean) => void;
  setTrackFilter: (sort: TrackSort, keys: number[]) => void;
};
type LibraryNavigation = {
  tracks: { id: string; artist: string; title: string; cover: string; playlistControl?: HTMLElement }[];
  positions: number[];
};

function DjPlaylistMenus({ navigation, lang }: { navigation: LibraryNavigation; lang: SiteLang }) {
  const { tracks, positions } = navigation;
  const [range, setRange] = useState({ first: 0, end: 0 });
  useEffect(() => {
    const scroller = tracks[0]?.playlistControl?.closest('.vinyl-dj-tracklist');
    if (!scroller) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const margin = 240;
      const first = navigatorIndex(positions, scroller.scrollTop - margin, 0, 0);
      const end = navigatorIndex(positions, scroller.scrollTop + scroller.clientHeight + margin, 0, 0) + 1;
      setRange(previous => previous.first === first && previous.end === end ? previous : { first, end });
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    const observer = new ResizeObserver(onScroll);
    observer.observe(scroller);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [tracks, positions]);

  return tracks.slice(range.first, range.end).map(track => track.playlistControl && createPortal(
    <TrackPlaylistMenu trackId={track.id} lang={lang} portal />,
    track.playlistControl,
    track.id,
  ));
}

function readStyles() {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  return [...new Set((hash.get('styles') ?? '').split(',').filter(Boolean))].slice(0, MAX_SELECTED_STYLES);
}

type DjWorkspaceProps = { lang: SiteLang; styles: [string, number][]; releaseCount: number };

export function DjWorkspace(props: DjWorkspaceProps) {
  const playlist = useSearchParams().get('playlist') || undefined;
  return <PaperSectionShell lang={props.lang} section="dj" djPlaylistId={playlist}>
    <DjConsole {...props} playlist={playlist} />
  </PaperSectionShell>;
}

function DjConsole({ lang, playlist, styles, releaseCount }: DjWorkspaceProps & { playlist?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const libraryRegion = useRef<HTMLDivElement>(null);
  const libraryHost = useRef<HTMLDivElement>(null);
  const analysisHost = useRef<HTMLDivElement>(null);
  const controller = useRef<DjController | null>(null);
  const search = usePaperSearch();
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
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [sort, setSort] = useState<TrackSort>(null);
  const [keys, setKeys] = useState<number[]>([]);
  const [keyValues, setKeyValues] = useState<(string | null | undefined)[]>([]);
  const [navigation, setNavigation] = useState<LibraryNavigation>({ tracks: [], positions: [] });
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
      setSelectedStyles(selection);
      controller.current?.filterStyles(selection);
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  function toggleStyle(style: string | null) {
    if (style && !selectedStyles.includes(style) && selectedStyles.length >= MAX_SELECTED_STYLES) return;
    const next = style === null ? [] : selectedStyles.includes(style)
      ? selectedStyles.filter(value => value !== style) : [...selectedStyles, style];
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    if (next.length) hash.set('styles', next.join(','));
    else hash.delete('styles');
    url.hash = hash.toString();
    window.history.replaceState(window.history.state, '', url);
    setSelectedStyles(next);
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
    const version = '?v=loop-number';
    const moduleUrl = '/dj/app.mjs?v=library-bpm';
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
        parseKey: parseHarmonicKey,
        filterByKeys: filterByHarmonicKeys,
        sortByMetadata: sortByTrackMetadata,
        onKeyValues: setKeyValues,
        onVisibleTracks: setNavigation,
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
  }, [user?.id]);

  const ru = uiLang === 'ru';
  const genreChoices = <>
    <button type="button" aria-pressed={!selectedStyles.length} onClick={() => toggleStyle(null)}>
      {ru ? 'Все' : 'All'} <sup>{releaseCount}</sup>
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
  const playlistChoices = <>
    {playlists.isLoading && <span>{ru ? 'Загрузка плейлистов…' : 'Loading playlists…'}</span>}
    {playlists.playlists.map(item => {
      const href = '/dj?playlist=' + encodeURIComponent(item.id);
      return <Link key={item.id} href={href} prefetch={false} scroll={false} aria-current={item.id === playlist ? 'page' : undefined}
        onNavigate={event => {
          event.preventDefault();
          if (item.id !== playlist) window.history.pushState(null, '', href);
        }}>
        {item.name} <sup>{item.items.length}</sup>
      </Link>;
    })}
  </>;
  return <div className="vinyl-dj-workspace">
    {recording && user && <RecordingDialog key={`${user.id}:${recording.id}:${recording.draft?.savedAt ?? ''}`} {...recording} lang={uiLang} open={recordingOpen}
      owner={user.id} artistName={user.displayName ?? ''} canPublish={user.role === 'ADMIN'}
      onClose={() => setRecordingOpen(false)} />}
    {draftsOpen && user && <RecordingDraftsDialog key={user.id} owner={user.id} lang={uiLang}
      onClose={() => setDraftsOpen(false)}
      onSelect={draft => {
        setDraftsOpen(false);
        setRecording({ file: draft.file, id: draft.id, draft });
        setRecordingOpen(true);
      }} />}
    {!playlist && styles.length > 0 && <>
      <nav className="paper-styles vinyl-dj-genres" aria-label={ru ? 'Жанры коллекции' : 'Collection genres'}>{genreChoices}</nav>
      <details className="vinyl-dj-mobile-genres">
        <summary>{ru ? 'Жанры' : 'Genres'}{selectedStyles.length > 0 && ` · ${selectedStyles.length}`}</summary>
        <div className="paper-styles">{genreChoices}</div>
      </details>
    </>}
    {playlist && <>
      <nav className="vinyl-dj-playlists vinyl-dj-playlist-links" aria-label={playlistLabel}>
        <PlaylistRailItems continuePlaylist={playlist}>{playlistChoices}</PlaylistRailItems>
      </nav>
      <details className="vinyl-dj-mobile-genres">
        <summary>{playlistLabel}</summary>
        <nav className="vinyl-dj-playlist-links" aria-label={playlistLabel}>{playlistChoices}</nav>
      </details>
    </>}
    <div className="vinyl-dj-decks" ref={host} />
    <div className="vinyl-dj-library-region" ref={libraryRegion}>
      <div className="vinyl-dj-library-filters">
        <PlaylistTrackSort ru={ru} sort={sort} onChange={setSort}
          selectedKeys={keys} onKeysChange={setKeys} keyValues={keyValues} leading={<div ref={analysisHost} />} />
      </div>
      <div className="vinyl-dj-library-list">
        <div className="vinyl-dj-library-host" ref={libraryHost} />
        <DjPlaylistMenus navigation={navigation} lang={uiLang} />
        <CollectionNavigator releases={navigation.tracks} positions={navigation.positions}
          getScroller={() => libraryHost.current?.querySelector<HTMLElement>('.vinyl-dj-tracklist') ?? null}
          top={0} bottom={0} right={0} playing={false} ru={ru}
          labels={{navigation:ru ? 'Прокрутка треков' : 'Track scrolling',position:ru ? 'Позиция в списке треков' : 'Track list position'}} />
      </div>
    </div>
  </div>;
}
