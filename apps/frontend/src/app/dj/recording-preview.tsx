'use client';

import { useRef, useState, type CSSProperties } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { SiteLang } from '../../lib/language';

function timeLabel(value: number) {
  const seconds = Math.floor(value);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const tail = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`;
}

export function RecordingPreview({ src, lang }: { src: string; lang: SiteLang }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const ru = lang === 'ru';
  const playLabel = playing ? (ru ? 'Пауза' : 'Pause') : (ru ? 'Воспроизвести запись' : 'Play recording');
  const volumeLabel = ru ? 'Громкость' : 'Volume';

  function updateTime(media: HTMLAudioElement) {
    setCurrent(media.currentTime);
    const end = Number.isFinite(media.duration) ? media.duration : media.seekable.length ? media.seekable.end(media.seekable.length - 1) : 0;
    setDuration(Number.isFinite(end) ? end : 0);
  }

  async function togglePlayback() {
    const media = audio.current;
    if (!media) return;
    if (!media.paused) { media.pause(); return; }
    setFailed(false);
    try { await media.play(); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(true);
    }
  }

  return <>
    <audio ref={audio} src={src} preload="metadata" hidden
      onLoadedMetadata={event => updateTime(event.currentTarget)}
      onDurationChange={event => updateTime(event.currentTarget)}
      onTimeUpdate={event => updateTime(event.currentTarget)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onEnded={() => setPlaying(false)} onError={() => setFailed(true)} />
    <div className="dj-preview" role="group" aria-label={ru ? 'Плеер записи' : 'Recording player'}>
      <button type="button" className="dj-preview__play" aria-label={playLabel} data-site-tooltip={playLabel} onClick={() => void togglePlayback()}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
      <div className="dj-preview__timeline">
        <input className="dj-preview__range" type="range" min={0} max={duration || 1} step="any" disabled={!duration}
          aria-label={ru ? 'Перемотка записи' : 'Seek recording'}
          aria-valuetext={`${timeLabel(current)} / ${timeLabel(duration)}`}
          value={Math.min(current, duration)} style={{ '--dj-range-value': `${duration ? Math.min(100, current / duration * 100) : 0}%` } as CSSProperties}
          onChange={event => {
            if (!audio.current || !duration) return;
            audio.current.currentTime = Number(event.currentTarget.value);
            setCurrent(audio.current.currentTime);
          }} />
        <div className="dj-preview__times" aria-hidden="true"><span>{timeLabel(current)}</span><span>{timeLabel(duration)}</span></div>
      </div>
      <details className="dj-preview__volume">
        <summary aria-label={volumeLabel} data-site-tooltip={volumeLabel}>
          {volume ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
        </summary>
        <div>
          <input className="dj-preview__range" type="range" min={0} max={100} step={1} value={Math.round(volume * 100)}
            aria-label={volumeLabel} style={{ '--dj-range-value': `${volume * 100}%` } as CSSProperties}
            onChange={event => {
              const level = Number(event.currentTarget.value) / 100;
              if (audio.current) audio.current.volume = level;
              setVolume(level);
            }} />
        </div>
      </details>
    </div>
    {failed && <p role="alert">{ru ? 'Не удалось воспроизвести запись.' : 'Could not play the recording.'}</p>}
  </>;
}
