'use client';

import { AudioLines, Headphones, Music2 } from 'lucide-react';
import { useState } from 'react';
import { updateAuthSettings } from '../lib/api';
import { normalizeDjLoadSettings } from '../lib/dj-settings';
import type { DjLoadSettings } from '../types';
import { ProfileToggle } from './profile-toggle';

type DjAdminOptions = DjLoadSettings & { allowGuestDj: boolean };
function normalizeDjAdminOptions(settings?: Partial<DjAdminOptions>): DjAdminOptions {
  return { ...normalizeDjLoadSettings(settings), allowGuestDj: settings?.allowGuestDj === true };
}

export function DjAdminSettings({ initial, ru }: { initial?: Partial<DjAdminOptions>; ru: boolean }) {
  const [saved, setSaved] = useState(() => normalizeDjAdminOptions(initial));
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'saved' | 'error' | null>(null);
  const patch: Partial<DjAdminOptions> = {};
  if (draft.allowGuestDj !== saved.allowGuestDj) patch.allowGuestDj = draft.allowGuestDj;
  if (draft.djAutoKeyLock !== saved.djAutoKeyLock) patch.djAutoKeyLock = draft.djAutoKeyLock;
  if (draft.djAutoGain !== saved.djAutoGain) patch.djAutoGain = draft.djAutoGain;
  if (draft.djAutoGainStrength !== saved.djAutoGainStrength) patch.djAutoGainStrength = draft.djAutoGainStrength;
  const changed = Object.keys(patch).length > 0;
  const keyLockLabel = ru ? 'KEY LOCK при загрузке' : 'KEY LOCK on load';

  const guestLabel = ru ? 'DJ без регистрации' : 'DJ without an account';

  function change(next: Partial<DjAdminOptions>) {
    setDraft(previous => ({ ...previous, ...next }));
    setResult(null);
  }

  async function save() {
    if (busy || !changed) return;
    setBusy(true);
    setResult(null);
    try {
      const next = normalizeDjAdminOptions(await updateAuthSettings(patch));
      setSaved(next);
      setDraft(next);
      setResult('saved');
    } catch {
      setResult('error');
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <div className="admin-setting-row">
      <Headphones size={21} aria-hidden="true" />
      <div><strong>{guestLabel}</strong><p>{ru ? 'Гости могут открыть DJ и загрузить свои файлы. Треки сайта остаются доступны только по действующим правилам прослушивания.' : 'Guests can open DJ and load their own files. Site tracks still follow the existing playback rules.'}</p></div>
      <ProfileToggle checked={draft.allowGuestDj} label={guestLabel} disabled={busy} onChange={() => change({ allowGuestDj: !draft.allowGuestDj })} />
    </div>
    <div className="admin-setting-row">
      <Music2 size={21} aria-hidden="true" />
      <div><strong>{keyLockLabel}</strong><p>{ru ? 'Сохранять исходную тональность при смене темпа. На деке настройку можно изменить вручную.' : 'Preserve the original pitch when changing tempo. You can override this on the deck.'}</p></div>
      <ProfileToggle checked={draft.djAutoKeyLock} label={keyLockLabel} disabled={busy} onChange={() => change({ djAutoKeyLock: !draft.djAutoKeyLock })} />
    </div>
    <div className="admin-setting-row">
      <AudioLines size={21} aria-hidden="true" />
      <div><strong>Auto Gain</strong><p>{ru ? 'Выравнивать громкость при загрузке трека. Если выключено, Gain начинается с 0 дБ.' : 'Adjust loudness when a track is loaded. When off, Gain starts at 0 dB.'}</p></div>
      <ProfileToggle checked={draft.djAutoGain} label="Auto Gain" disabled={busy} onChange={() => change({ djAutoGain: !draft.djAutoGain })} />
    </div>
    <div className="admin-shake-sensitivity">
      <div className="admin-shake-sensitivity__heading">
        <label htmlFor="dj-auto-gain-strength">{ru ? 'Сила Auto Gain' : 'Auto Gain strength'}</label>
        <output htmlFor="dj-auto-gain-strength">{draft.djAutoGainStrength}%</output>
      </div>
      <p id="dj-auto-gain-hint">{ru ? '50% применяет половину рассчитанной поправки в дБ. 0% не меняет громкость.' : '50% applies half the calculated dB adjustment. 0% leaves the loudness unchanged.'}</p>
      <input id="dj-auto-gain-strength" aria-describedby="dj-auto-gain-hint" type="range" min={0} max={100} step={1} value={draft.djAutoGainStrength} disabled={busy || !draft.djAutoGain} onChange={event => change({ djAutoGainStrength: Number(event.currentTarget.value) })} />
    </div>
    <button type="submit" className="profile-action-button" disabled={busy || !changed}>{busy ? (ru ? 'Сохраняем…' : 'Saving…') : (ru ? 'Сохранить' : 'Save')}</button>
    {result && <p className="muted" role={result === 'error' ? 'alert' : 'status'}>{result === 'saved'
      ? (ru ? 'Настройки сохранены. Если DJ-пульт уже открыт, обнови страницу.' : 'Settings saved. If the DJ workspace is already open, reload it.')
      : (ru ? 'Не удалось сохранить настройки.' : 'Could not save settings.')}</p>}
  </form>;
}
