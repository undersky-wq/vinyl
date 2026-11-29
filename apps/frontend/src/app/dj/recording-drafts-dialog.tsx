'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { SiteLang } from '../../lib/language';
import { listRecordingDrafts, type RecordingDraft } from './recording-drafts';

export function RecordingDraftsDialog({ owner, lang, onSelect, onClose }: {
  owner: string;
  lang: SiteLang;
  onSelect: (draft: RecordingDraft) => void;
  onClose: () => void;
}) {
  const ru = lang === 'ru';
  const dialog = useRef<HTMLDialogElement>(null);
  const [drafts, setDrafts] = useState<RecordingDraft[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    let mounted = true;
    void listRecordingDrafts(owner).then(result => {
      if (mounted) setDrafts(result);
    }).catch(() => {
      if (mounted) setFailed(true);
    });
    return () => { mounted = false; };
  }, [owner]);

  return <dialog ref={dialog} className="dj-recording-dialog" aria-labelledby="dj-drafts-title" onClose={onClose}>
    <header>
      <h2 id="dj-drafts-title">{ru ? 'Сохранённые записи' : 'Saved recordings'}</h2>
      <button type="button" className="dj-recording-close" onClick={onClose} aria-label={ru ? 'Закрыть записи' : 'Close saved recordings'}>
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    {failed ? <p role="alert">{ru ? 'Не удалось открыть сохранённые записи.' : 'Could not open saved recordings.'}</p>
      : drafts === null ? <p role="status">{ru ? 'Загружаем записи…' : 'Loading recordings…'}</p>
      : drafts.length === 0 ? <p>{ru ? 'В этом браузере пока нет сохранённых записей.' : 'There are no saved recordings in this browser.'}</p>
      : <ul className="dj-recording-drafts">
        {drafts.map(draft => <li key={draft.id}><button type="button" onClick={() => onSelect(draft)}>
          <span>{draft.title || draft.file.name}</span>
          {draft.releaseId && <small>{ru ? 'Опубликовано' : 'Published'}</small>}
        </button></li>)}
      </ul>}
  </dialog>;
}
