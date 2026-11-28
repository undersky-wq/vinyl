'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { SquareCoverInput } from '../../components/square-cover-input';
import { createManualRelease } from '../../lib/api';
import type { SiteLang } from '../../lib/language';
import { saveRecordingDraft, type RecordingDraft } from './recording-drafts';

export function RecordingDialog({ file, id, lang, open, owner, canPublish, artistName, draft, onClose }: {
  file: File;
  id: string;
  lang: SiteLang;
  open: boolean;
  owner: string;
  canPublish: boolean;
  artistName: string;
  draft?: RecordingDraft;
  onClose: () => void;
}) {
  const ru = lang === 'ru';
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState('');
  const [artist, setArtist] = useState(draft?.artist ?? artistName);
  const [title, setTitle] = useState(draft?.title ?? '');
  const [cover, setCover] = useState<File | null>(draft?.cover ?? null);
  const [coverUrl, setCoverUrl] = useState('');
  const [editingCover, setEditingCover] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [releaseId, setReleaseId] = useState(draft?.releaseId ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(Boolean(draft));
  const [notice, setNotice] = useState('');
  const busy = saving || publishing;

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  useEffect(() => {
    if (!cover) { setCoverUrl(''); return; }
    const next = URL.createObjectURL(cover);
    setCoverUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [cover]);

  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  function currentDraft(publishedReleaseId?: string): RecordingDraft {
    return { id, file, artist: artist.trim(), title: title.trim(), cover, savedAt: Date.now(), releaseId: publishedReleaseId };
  }

  async function saveDraft() {
    if (busy || editingCover) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await saveRecordingDraft(owner, currentDraft());
      setSaved(true);
      setNotice(ru ? 'Черновик сохранён в этом браузере.' : 'Draft saved in this browser.');
    } catch {
      setError(ru ? 'Не удалось сохранить черновик. Скачайте запись, чтобы сохранить файл.' : 'Could not save the draft. Download the recording to keep the file.');
    } finally { setSaving(false); }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPublish || busy || editingCover || releaseId) return;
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
    setNotice('');
    setProgress(0);
    try {
      const release = await createManualRelease(form, setProgress);
      setReleaseId(release.id);
      if (saved) {
        await saveRecordingDraft(owner, currentDraft(release.id)).catch(() => {
          setNotice(ru ? 'Микс опубликован. Локальная запись осталась в списке черновиков.' : 'The mix was published. The local recording stayed in the draft list.');
        });
      }
    } catch {
      setError(ru ? 'Не удалось опубликовать микс. Попробуйте ещё раз.' : 'Could not publish the mix. Try again.');
    } finally { setPublishing(false); }
  }

  return <dialog ref={dialog} className="dj-recording-dialog" aria-labelledby="dj-recording-title"
    onClose={event => { event.currentTarget.querySelector('audio')?.pause(); onClose(); }}
    onCancel={event => { if (busy) event.preventDefault(); }}>
    <header>
      <h2 id="dj-recording-title">{ru ? 'Запись сета' : 'Recorded mix'}</h2>
      <button type="button" aria-label={ru ? 'Закрыть запись' : 'Close recording'} onClick={onClose} disabled={busy}>×</button>
    </header>
    {url && <><audio controls src={url} preload="metadata" />
      <a className="dj-recording-download" href={url} download={file.name}><Download size={15} />{ru ? 'Скачать запись' : 'Download recording'}</a></>}
    {!releaseId && <form onSubmit={publish} aria-busy={busy} onChange={() => setNotice('')}>
      <label>{ru ? 'Исполнитель' : 'Artist'}<input required maxLength={200} value={artist} disabled={busy} onChange={event => setArtist(event.target.value)} /></label>
      <label>{ru ? 'Название микса' : 'Mix title'}<input required maxLength={200} value={title} disabled={busy} onChange={event => setTitle(event.target.value)} /></label>
      <label htmlFor="dj-recording-cover">{ru ? 'Обложка' : 'Cover'}</label>
      {coverUrl && <img className="dj-recording-cover" src={coverUrl} width={96} height={96} alt={ru ? 'Обложка записи' : 'Recording cover'} />}
      <SquareCoverInput id="dj-recording-cover" lang={lang} disabled={busy} showResultPreview={false}
        onChange={next => { setCover(next); setNotice(''); }} onEditingChange={setEditingCover} />
      <div className="dj-recording-actions">
        <button type="button" onClick={() => void saveDraft()} disabled={busy || editingCover}>
          {ru ? 'Сохранить черновик' : 'Save draft'}
        </button>
        {canPublish && <button type="submit" disabled={busy || editingCover || !artist.trim() || !title.trim()}>
          {ru ? 'Опубликовать в «Миксах»' : 'Publish to Mixes'}
        </button>}
      </div>
      {publishing && <p role="status">{progress === 100
        ? (ru ? 'Сохраняем микс…' : 'Saving mix…')
        : (ru ? 'Загружаем запись…' : 'Uploading recording…') + (progress === null ? '' : ' ' + progress + '%')}</p>}
      {error && <p role="alert">{error}</p>}
    </form>}
    {releaseId && <p role="status"><Link href={'/mixes?focusRelease=' + encodeURIComponent(releaseId)}>{ru ? 'Открыть опубликованный микс' : 'Open published mix'}</Link></p>}
    {notice && <p role="status">{notice}</p>}
  </dialog>;
}
