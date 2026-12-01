import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Volume2 } from 'lucide-react';
import { publicResourceUrl } from '../publicResourceUrl';
import { cosmeticSoundGroups, type CosmeticSound, type CosmeticSoundGroup, type CosmeticSoundRow } from './cosmeticsHeroSounds';

type Playback = { key: string | null; playing: boolean };

function SoundRow({ row, playing, onToggle }: { row: CosmeticSoundRow; playing: boolean; onToggle: (row: CosmeticSoundRow) => void }) {
  const name = row.card ? `${row.label}: ${row.card}` : row.label;
  return <li className="cosmetics-sound" data-playing={playing ? 'true' : undefined}>
    <button type="button" className="cosmetics-sound__play" onClick={() => onToggle(row)}
      aria-label={`${playing ? 'Пауза' : 'Слушать'}: ${name}`}>
      {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
    </button>
    <div className="cosmetics-sound__text">
      <strong>{row.label}{row.card && <>: <span lang="en">{row.card}</span></>}</strong>
      {row.quote && <p lang={/[А-Яа-яЁё]/.test(row.quote) ? undefined : 'en'}>{row.quote}</p>}
    </div>
  </li>;
}

function SoundList({ group, playback, onToggle }: { group: CosmeticSoundGroup; playback: Playback; onToggle: (row: CosmeticSoundRow) => void }) {
  return <ul className="cosmetics-sounds">
    {group.rows.map(row => <SoundRow key={row.key} row={row} onToggle={onToggle}
      playing={playback.key === row.key && playback.playing} />)}
  </ul>;
}

/**
 * The voice lines of a hero skin, grouped, each with one compact play button. One audio element plays a line
 * at a time and receives a source only on the first press, so the page loads no audio by itself.
 */
export function CosmeticsHeroSounds({ sounds }: { sounds: CosmeticSound[] }) {
  const groups = useMemo(() => cosmeticSoundGroups(sounds), [sounds]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const keyRef = useRef<string | null>(null);
  const [playback, setPlayback] = useState<Playback>({ key: null, playing: false });

  // An Audio without a source requests nothing; it gets one only on the first press.
  useEffect(() => {
    const audio = new Audio();
    const onPlay = () => setPlayback({ key: keyRef.current, playing: true });
    const onStop = () => setPlayback(current => ({ ...current, playing: false }));
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onStop);
    audio.addEventListener('ended', onStop);
    audio.addEventListener('error', onStop);
    audioRef.current = audio;
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onStop);
      audio.removeEventListener('ended', onStop);
      audio.removeEventListener('error', onStop);
      audio.pause();
      audio.removeAttribute('src');
      audioRef.current = null;
    };
  }, []);

  const toggle = useCallback((row: CosmeticSoundRow) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (keyRef.current === row.key && !audio.paused) {
      audio.pause();
      return;
    }
    if (keyRef.current !== row.key) {
      keyRef.current = row.key;
      audio.src = publicResourceUrl(row.url);
      setPlayback({ key: row.key, playing: false });
    }
    void audio.play().catch(() => setPlayback(current => current.key === row.key ? { ...current, playing: false } : current));
  }, []);

  const total = groups.reduce((sum, group) => sum + group.rows.length, 0);
  if (!total) return null;
  return <section className="cosmetics-detail-section cosmetics-sound-board">
    <h2><Volume2 size={23} aria-hidden="true" /> Звуковые дорожки <span className="cosmetics-count">{total}</span></h2>
    {groups.map(group => group.id === 'unused'
      ? <details key={group.id} className="cosmetics-sound-group">
        <summary>{group.title} <span className="cosmetics-count">{group.rows.length}</span></summary>
        <SoundList group={group} playback={playback} onToggle={toggle} />
      </details>
      : <div key={group.id} className="cosmetics-sound-group">
        <h3>{group.title} <span className="cosmetics-count">{group.rows.length}</span></h3>
        <SoundList group={group} playback={playback} onToggle={toggle} />
      </div>)}
  </section>;
}
