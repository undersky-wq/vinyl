'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { SquareCoverInput } from '../../components/square-cover-input';
import { createManualRelease } from '../../lib/api';
import type { SiteLang } from '../../lib/language';

export function RecordingDialog({ file, id, lang, open, artistName, onClose }: {
  file: File;
  id: string;
  lang: SiteLang;
  open: boolean;
  artistName?: string;
  onClose: () => void;
}) {
  const ru = lang === 'ru';
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState('');
  const [artist, setArtist] = useState(artistName ?? '');
  const [title, setTitle] = useState('');
  const [cover, setCover] = useState<File | null>(null);
  const [editingCover, setEditingCover] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [releaseId, setReleaseId] = useState('');

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (artistName === undefined || publishing || editingCover || releaseId) return;
    const artistValue = artist.trim(), titleValue = title.trim();
    if (!artistValue || !titleValue) return;
    const form = new FormData();
    form.append('artist', artistValue);
    form.append('title', titleValue);
    form.append('isMix', 'true');
    form.append('djRecordingId', id);
    form.append('tracks', JSON.stringify([{ artist: artistValue, title: titleValue }]));
    form.append('audio-0', file);
    if (cover) form.append('cover', cover);
    setPublishing(true);
    setError('');
    setProgress(0);
    try {
      const release = await createManualRelease(form, setProgress);
      setReleaseId(release.id);
    } catch {
      setError(ru ? 'Не удалось опубликовать микс. Попробуйте ещё раз.' : 'Could not publish the mix. Try again.');
    } finally { setPublishing(false); }
  }

  return <dialog ref={dialog} className="dj-recording-dialog" aria-labelledby="dj-recording-title"
    onClose={event => { event.currentTarget.querySelector('audio')?.pause(); onClose(); }}
    onCancel={event => { if (publishing) event.preventDefault(); }}>
    <header>
      <h2 id="dj-recording-title">{ru ? 'Запись сета' : 'Recorded mix'}</h2>
      <button type="button" aria-label={ru ? 'Закрыть запись' : 'Close recording'} onClick={onClose} disabled={publishing}>×</button>
    </header>
    {url && <><audio controls src={url} preload="metadata" />
      <a className="dj-recording-download" href={url} download={file.name}>{ru ? 'Сохранить аудио' : 'Save audio'}</a></>}
    {artistName !== undefined && !releaseId && <form onSubmit={publish} aria-busy={publishing}>
      <label>{ru ? 'Исполнитель' : 'Artist'}<input required maxLength={200} value={artist} disabled={publishing} onChange={event => setArtist(event.target.value)} /></label>
      <label>{ru ? 'Название микса' : 'Mix title'}<input required maxLength={200} value={title} disabled={publishing} onChange={event => setTitle(event.target.value)} /></label>
      <label htmlFor="dj-recording-cover">{ru ? 'Обложка' : 'Cover'}</label>
      <SquareCoverInput id="dj-recording-cover" lang={lang} disabled={publishing} onChange={setCover} onEditingChange={setEditingCover} />
      <button type="submit" disabled={publishing || editingCover || !artist.trim() || !title.trim()}>
        {ru ? 'Опубликовать в «Миксах»' : 'Publish to Mixes'}
      </button>
      {publishing && <p role="status">{progress === 100
        ? (ru ? 'Сохраняем микс…' : 'Saving mix…')
        : (ru ? 'Загружаем запись…' : 'Uploading recording…') + (progress === null ? '' : ' ' + progress + '%')}</p>}
      {error && <p role="alert">{error}</p>}
    </form>}
    {releaseId && <p role="status"><Link href={'/mixes?focusRelease=' + encodeURIComponent(releaseId)}>{ru ? 'Открыть опубликованный микс' : 'Open published mix'}</Link></p>}
  </dialog>;
}
