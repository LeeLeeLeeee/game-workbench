import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RoomMusic } from '../../../shared/motionSounds'
import type { SoundEntry } from '../../../shared/sounds'
import { Button, Icon } from '../../ui'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { soundEdit } from '../sound/soundEdit'
import { SoundWave, VolumeBar, useSoundDrop } from '../sound/SoundParts'
import { useSoundAudio, type SoundAudio } from '../sound/useSoundAudio'
import '../sound/sound-parts.css'
import './room-music.css'

export const roomMusicDrag = 'application/x-workbench-room-music'
const NEW_VOLUME = 40
/** From one music to another, as in the game. */
const FADE_SECONDS = 0.5

export interface RoomMusicState {
  sounds: readonly SoundEntry[]
  audio: SoundAudio
  /** The sound that plays now. */
  playing: string | null
  play: (id: string, volume?: number) => void
  setVolume: (volume: number) => void
  stop: () => void
}

export function useRoomMusic(gameId: string, listed: boolean, music: RoomMusic | undefined): RoomMusicState {
  const { data } = useWorkbenchQuery((wb) => wb.listPlayAssets(gameId), [gameId], { gameId, scopes: ['assets'] })
  const all = useMemo(() => (data?.sounds ?? []).filter(({ sound }) => sound !== null), [data])
  const audio = useSoundAudio(gameId, listed ? all.map(({ id }) => id) : music ? [music.sound] : [])
  const [playing, setPlaying] = useState<string | null>(null)
  const wanted = useRef<number>(NEW_VOLUME)
  // Reading the sounds again stops them.
  useEffect(() => { if (playing !== null && !audio.loading && !audio.isPlaying() && !audio.play(playing, wanted.current, 1, true, 0)) setPlaying(null) })
  const lengthOf = (id: string): number => audio.items.get(id)?.analysis?.durationMs ?? 0
  return {
    // Music is long, so it comes first.
    sounds: [...all].sort((a, b) => lengthOf(b.id) - lengthOf(a.id)), audio, playing,
    play: (id, volume = NEW_VOLUME) => {
      wanted.current = volume
      audio.fade(FADE_SECONDS)
      audio.unlock()
      if (audio.play(id, volume, 1, true, 0)) setPlaying(id)
    },
    setVolume: (volume) => { wanted.current = volume; audio.setVolume(volume) },
    stop: () => { audio.fade(FADE_SECONDS); setPlaying(null) }
  }
}

/** 「음악」 among what is put in the room: pressed it is heard, dropped on the room it is the room's. */
export function RoomMusicList({ gameId, state, music, disabled, onPut, onNotice }: {
  gameId: string; state: RoomMusicState; music: RoomMusic | undefined; disabled: boolean
  onPut: (id: string) => void; onNotice: (text: string) => void
}) {
  const { sounds, audio, playing } = state
  const edit = soundEdit(gameId, () => undefined, onNotice)
  // Each file is a music of its own here.
  const { over, handlers } = useSoundDrop((files) => void (async () => { for (const file of files) await edit.make([file]) })(), () => onNotice('WAV나 OGG 파일만 넣을 수 있습니다'))
  return <div className="room-palette-list" data-over={over || undefined} {...handlers}>
    {sounds.map(({ id, sound }) => {
      const analysis = audio.items.get(id)?.analysis, on = playing === id, here = music?.sound === id
      return sound && <div key={id} className="room-music-card" data-here={here || undefined}>
        <button type="button" draggable={!disabled} aria-pressed={on} disabled={!analysis} aria-label={`${sound.name} ${on ? '멈추기' : '미리 듣기'}`} title={`${sound.name} · 끌어서 방에 놓기`}
          onClick={() => { if (on) state.stop(); else state.play(id, here ? music.volume : undefined) }}
          onDragStart={(event) => { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData(roomMusicDrag, id) }}>
          <SoundWave waveform={analysis?.waveform} width={63} height={28} />
          <span><strong>{sound.name}</strong><small>{analysis ? `${(analysis.durationMs / 1000).toFixed(1)}초 · ${on ? '듣는 중' : '누르면 듣기'}` : audio.items.get(id)?.problem ?? '읽는 중'}</small></span></button>
        <Button disabled={disabled || here} onClick={() => onPut(id)}>{here ? '이 방의 음악' : '이 방에 놓기'}</Button>
      </div>
    })}
    <button type="button" className="room-music-add" disabled={disabled} onClick={() => void edit.make(null)}>음악 파일을 끌어 넣거나 눌러서 고르세요</button>
  </div>
}

/** The room's music on the stage: heard with the place it has got to, how loud, and taken out. */
export function RoomMusicBar({ state, music, disabled, onChange }: {
  state: RoomMusicState; music: RoomMusic; disabled: boolean; onChange: (music: RoomMusic | undefined) => void
}): ReactNode {
  const { audio, sounds, playing } = state
  const on = playing === music.sound, item = audio.items.get(music.sound)
  const name = sounds.find(({ id }) => id === music.sound)?.sound?.name ?? item?.detail?.sound?.name
  const mark = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!on) return
    let frame = 0
    const tick = (): void => {
      if (mark.current) mark.current.style.left = `${(audio.position() ?? 0) * 100}%`
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [on, audio])
  return <div className="room-music" role="group" aria-label="이 방의 음악">
    <b>♪ {name ?? '없는 음악'}</b>
    {item?.analysis && <span className="room-music-wave"><SoundWave waveform={item.analysis.waveform} width={111} height={26} />{on && <i ref={mark} />}</span>}
    <Button icon={<Icon name={on ? 'pause' : 'play'} />} disabled={!item?.buffer} onClick={() => { if (on) state.stop(); else state.play(music.sound, music.volume) }}>{on ? '멈추기' : '듣기'}</Button>
    <VolumeBar label="음악 음량" value={music.volume} disabled={disabled} onPull={(volume) => { if (on) state.setVolume(volume) }} onValue={(volume) => onChange({ ...music, volume })} />
    <span className="room-music-volume">{music.volume}%</span>
    <Button disabled={disabled} onClick={() => { if (on) state.stop(); onChange(undefined) }}>빼기</Button>
  </div>
}

export const newRoomMusic = (sound: string, before: RoomMusic | undefined): RoomMusic => ({ sound, volume: before?.volume ?? NEW_VOLUME })
