import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { roomSoundSettings, type RoomLinkRoom, type RoomPlacement, type RoomSoundSettings } from '../../../shared/maker/room'
import { pickupSteps, type RoomMusic } from '../../../shared/motionSounds'
import type { SoundEntry } from '../../../shared/sounds'
import { Button, Icon } from '../../ui'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { soundEdit } from '../sound/soundEdit'
import { SoundWave, VolumeBar, useSoundDrop } from '../sound/SoundParts'
import { useSoundAudio, type SoundAudio } from '../sound/useSoundAudio'
import '../sound/sound-parts.css'
import './room-music.css'

export const roomSoundDrag = 'application/x-workbench-room-sound'
/** From one music to another, as in the game. */
const FADE_SECONDS = 0.5

/** What a sound is to a room, by its name in map.json. `to`: 「…으로 놓기」. `volume`: of one newly put. */
export const roomSoundRoles = {
  music: { name: '음악', to: '음악으로', hint: '방에 있는 동안 계속 나와요', volume: 40, loop: true },
  ambience: { name: '환경음', to: '환경음으로', hint: '음악과 따로, 함께 계속 나와요', volume: 40, loop: true },
  pickupSound: { name: '줍는 소리', to: '줍는 소리로', hint: '아이템을 주울 때마다 한 번 나요', volume: 60, loop: false }
} as const
export type RoomSoundRole = keyof typeof roomSoundRoles
const roles = Object.keys(roomSoundRoles) as RoomSoundRole[]

export interface RoomSoundState {
  sounds: readonly SoundEntry[]
  audio: SoundAudio
  /** The sound that plays on and on now; one heard once is never here. */
  playing: string | null
  play: (id: string, volume?: number) => void
  setVolume: (volume: number) => void
  stop: () => void
}

function useRoomSound(gameId: string, all: readonly SoundEntry[], role: RoomSoundRole, listed: boolean, here: RoomMusic | undefined): RoomSoundState {
  const { loop, volume: newVolume } = roomSoundRoles[role]
  const audio = useSoundAudio(gameId, listed ? all.map(({ id }) => id) : here ? [here.sound] : [])
  const [playing, setPlaying] = useState<string | null>(null)
  const wanted = useRef<number>(newVolume)
  // Reading the sounds again stops them.
  useEffect(() => { if (playing !== null && !audio.loading && !audio.isPlaying() && !audio.play(playing, wanted.current, 1, true, 0)) setPlaying(null) })
  const lengthOf = (id: string): number => audio.items.get(id)?.analysis?.durationMs ?? 0
  return {
    // Music and ambience are long and what is heard once is short: the likely ones come first.
    sounds: [...all].sort((a, b) => (lengthOf(b.id) - lengthOf(a.id)) * (loop ? 1 : -1)), audio, playing,
    play: (id, volume = newVolume) => {
      wanted.current = volume
      if (loop) audio.fade(FADE_SECONDS)
      else audio.stop()
      audio.unlock()
      if (audio.play(id, volume, 1, loop, loop ? 0 : undefined) && loop) setPlaying(id)
    },
    setVolume: (volume) => { wanted.current = volume; audio.setVolume(volume) },
    stop: () => { audio.fade(FADE_SECONDS); setPlaying(null) }
  }
}

/** Each on its own, so the ambience can be heard under the music. `listed`: the one whose list is on show. */
export function useRoomSounds(gameId: string, listed: RoomSoundRole | null, map: Pick<RoomPlacement, RoomSoundRole>): Record<RoomSoundRole, RoomSoundState> {
  const { data } = useWorkbenchQuery((wb) => wb.listPlayAssets(gameId), [gameId], { gameId, scopes: ['assets'] })
  const all = useMemo(() => (data?.sounds ?? []).filter(({ sound }) => sound !== null), [data])
  return {
    music: useRoomSound(gameId, all, 'music', listed === 'music', map.music),
    ambience: useRoomSound(gameId, all, 'ambience', listed === 'ambience', map.ambience),
    pickupSound: useRoomSound(gameId, all, 'pickupSound', listed === 'pickupSound', map.pickupSound)
  }
}

/** 「소리」 among what is put in the room: pressed it is heard, dropped on the room it is the room's. */
export function RoomSoundList({ pickupEffect, gameId, role, states, map, rooms, disabled, onRole, onPut, onNotice, onImport }: {
  pickupEffect: ReactNode; gameId: string; role: RoomSoundRole; states: Record<RoomSoundRole, RoomSoundState>; map: RoomPlacement; disabled: boolean
  rooms: RoomLinkRoom[]; onImport: (sounds: RoomSoundSettings) => void
  onRole: (role: RoomSoundRole) => void; onPut: (id: string) => void; onNotice: (text: string) => void
}) {
  const [importing, setImporting] = useState(false)
  const state = states[role], here = map[role]
  const { sounds, audio, playing } = state
  const { name, to, hint } = roomSoundRoles[role]
  const edit = soundEdit(gameId, () => undefined, onNotice)
  // Each file is a sound of its own here.
  const { over, handlers } = useSoundDrop((files) => void (async () => { for (const file of files) await edit.make([file]) })(), () => onNotice('WAV나 OGG 파일만 넣을 수 있습니다'))
  return <>
    <div className="room-seg room-palette-tabs" role="group" aria-label="소리를 쓸 곳">
      {roles.map((id) => <button key={id} type="button" aria-pressed={id === role} title={roomSoundRoles[id].hint} onClick={() => onRole(id)}>{roomSoundRoles[id].name}</button>)}
      {rooms.length > 0 && <button type="button" disabled={disabled} onClick={() => {
        for (const other of Object.values(states)) other.stop()
        setImporting(true)
      }}>다른 방에서 가져오기</button>}
    </div>
    {importing && <RoomSoundImport rooms={rooms} map={map} audio={audio} disabled={disabled} onImport={onImport} onClose={() => setImporting(false)} />}
    <div className="room-palette-list" data-over={over || undefined} {...handlers}>
      <p className="room-sound-hint">{hint}</p>
      {role === 'pickupSound' && pickupEffect}
      {sounds.map(({ id, sound }) => {
        const analysis = audio.items.get(id)?.analysis, on = playing === id, chosen = here?.sound === id
        return sound && <div key={id} className="room-sound-card" data-here={chosen || undefined}>
          <button type="button" draggable={!disabled} aria-pressed={on} disabled={!analysis} aria-label={`${sound.name} ${on ? '멈추기' : '미리 듣기'}`} title={`${sound.name} · 끌어서 방에 놓기`}
            onClick={() => { if (on) state.stop(); else state.play(id, chosen ? here.volume : undefined) }}
            onDragStart={(event) => { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData(roomSoundDrag, id) }}>
            <SoundWave waveform={analysis?.waveform} width={63} height={28} />
            <span><strong>{sound.name}</strong><small>{analysis ? `${(analysis.durationMs / 1000).toFixed(1)}초 · ${on ? '듣는 중' : '누르면 듣기'}` : audio.items.get(id)?.problem ?? '읽는 중'}</small></span></button>
          <Button disabled={disabled || chosen} onClick={() => onPut(id)}>{chosen ? `이 방의 ${name}` : `${to} 놓기`}</Button>
        </div>
      })}
      <button type="button" className="room-sound-add" disabled={disabled} onClick={() => void edit.make(null)}>소리 파일을 끌어 넣거나 눌러서 고르세요</button>
    </div>
  </>
}

/** The room's sounds on the stage, a line each. */
export function RoomSoundBars({ states, map, disabled, onChange }: {
  states: Record<RoomSoundRole, RoomSoundState>; map: Pick<RoomPlacement, RoomSoundRole>; disabled: boolean
  onChange: (role: RoomSoundRole, sound: RoomMusic | undefined) => void
}): ReactNode {
  if (!roles.some((role) => map[role])) return null
  return <div className="room-sounds">
    {roles.map((role) => {
      const here = map[role]
      return here && <RoomSoundBar key={role} pickup={role === 'pickupSound'} label={roomSoundRoles[role].name} state={states[role]} here={here} disabled={disabled} onChange={(sound) => onChange(role, sound)} />
    })}
  </div>
}

/** One of them: heard with the place it has got to, how loud, and taken out. */
export function RoomSoundBar({ label, state, here, disabled, onChange, pickup }: {
  pickup?: boolean
  label: string; state: RoomSoundState; here: RoomMusic; disabled: boolean; onChange: (sound: RoomMusic | undefined) => void
}): ReactNode {
  const { audio, sounds, playing } = state
  const on = playing === here.sound, item = audio.items.get(here.sound)
  const name = sounds.find(({ id }) => id === here.sound)?.sound?.name ?? item?.detail?.sound?.name ?? '없는 소리'
  const [step, setStep] = useState(0)
  const rising = pickup && here.rising
  useEffect(() => setStep(0), [here.sound, rising])
  function listen() {
    if (on) return state.stop()
    if (!rising) return state.play(here.sound, here.volume)
    audio.stop()
    audio.unlock()
    if (audio.play(here.sound, here.volume, 2 ** (pickupSteps[step] / 12), false, undefined, true))
      setStep((step + 1) % pickupSteps.length)
  }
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
  return <div role="group" aria-label={`이 방의 ${label}`}>
    <span className="room-sound-role">{label}</span>
    <b title={name}>{name}</b>
    <span className="room-sound-wave">{item?.analysis && <SoundWave waveform={item.analysis.waveform} width={111} height={26} />}{on && <i ref={mark} />}</span>
    <Button icon={<Icon name={on ? 'pause' : 'play'} />} disabled={!item?.buffer} onClick={listen}>{on ? '멈추기' : rising ? `${step + 1}번째 듣기` : '듣기'}</Button>
    <VolumeBar label={`${label} 음량`} value={here.volume} disabled={disabled} onPull={state.setVolume} onValue={(volume) => onChange({ ...here, volume })} />
    <span className="room-sound-volume">{here.volume}%</span>
    <Button disabled={disabled} onClick={() => { state.stop(); onChange(undefined) }}>빼기</Button>
    {pickup && <label title="첫 번째는 원래 음으로, 여덟 번째부터는 한 옥타브 높게 들립니다.">
      <input type="checkbox" checked={!!rising} disabled={disabled} onChange={e => onChange({ ...here, rising: e.target.checked })} />
      주울수록 음 높이기
    </label>}
  </div>
}

export const newRoomSound = (role: RoomSoundRole, sound: string, before: RoomMusic | undefined): RoomMusic => ({ ...before, sound, volume: before?.volume ?? roomSoundRoles[role].volume })

const importRoles = [...roles, 'collectedSound'] as const
type ImportRole = typeof importRoles[number]

/** Compare only the four sounds. Neither the other room nor its goal is opened for editing. */
function RoomSoundImport({ rooms, map, audio, disabled, onImport, onClose }: {
  rooms: RoomLinkRoom[]; map: RoomPlacement; audio: SoundAudio; disabled: boolean
  onImport: (sounds: RoomSoundSettings) => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [source, setSource] = useState(() => rooms.find(room => importRoles.some(role => room.sounds?.[role]))?.name ?? rooms[0].name)
  const [skip, setSkip] = useState<ImportRole[]>([])
  const [looping, setLooping] = useState<string | null>(null)
  const [steps, setSteps] = useState<Record<string, number>>({})
  const here = roomSoundSettings(map), from = rooms.find(room => room.name === source)?.sounds
  useEffect(() => {
    dialog.current?.showModal()
    return () => audio.stop()
  }, [audio])

  function listen(key: string, role: ImportRole, sound: RoomMusic) {
    audio.stop()
    setLooping(null)
    if (looping === key) return
    audio.unlock()
    const loop = role !== 'collectedSound' && roomSoundRoles[role].loop
    const step = steps[key] ?? 0
    const rising = role === 'pickupSound' && sound.rising
    if (!audio.play(sound.sound, sound.volume, rising ? 2 ** (pickupSteps[step] / 12) : 1, loop, loop ? 0 : undefined, rising)) return
    if (loop) setLooping(key)
    if (rising) setSteps({ ...steps, [key]: (step + 1) % pickupSteps.length })
  }

  function sample(role: ImportRole, label: string, sound: RoomMusic | undefined, side: string) {
    if (!sound) return <span className="caption">없음</span>
    const item = audio.items.get(sound.sound)
    const name = item?.detail?.sound?.name ?? sound.sound
    const key = side + role, playing = looping === key
    const rising = role === 'pickupSound' && sound.rising
    const action = playing ? '멈추기' : rising ? `${(steps[key] ?? 0) + 1}번째 듣기` : '듣기'
    return <div className="room-import-sample">
      <Button variant="icon" icon={<Icon name={playing ? 'pause' : 'play'} />} aria-label={`${side} ${label} ${action}`} title={action}
        disabled={!item?.buffer || !sound.volume} onClick={() => listen(key, role, sound)} />
      <span><b title={name}>{name}</b><small>{sound.volume}%{rising && ' · 주울수록 음 높이기'}</small></span>
    </div>
  }

  const chosen: RoomSoundSettings = {}
  const rows = importRoles.map(role => {
    const label = role === 'collectedSound' ? '다 모은 소리' : roomSoundRoles[role].name
    const before = here[role], after = from?.[role]
    const same = before && after && before.sound === after.sound && before.volume === after.volume && !!before.rising === !!after.rising
    const problem = !after ? '그대로' : role === 'collectedSound' && !map.goal?.item ? '수집 목표 필요'
      : same ? '같은 설정' : audio.loading ? '읽는 중' : !audio.items.get(after.sound)?.buffer ? '파일 확인 필요' : null
    const checked = !problem && !skip.includes(role)
    if (checked && after) chosen[role] = { ...after }
    return <div className="room-import-row" key={role} data-checked={checked}>
      <label><input type="checkbox" disabled={!!problem} checked={checked}
        onChange={() => setSkip(checked ? [...skip, role] : skip.filter(id => id !== role))} />{label}</label>
      {sample(role, label, before, '이 방')}
      <span className="caption">{checked && '→'}</span>
      {sample(role, label, after, '다른 방')}
      <span className="caption" data-replace={checked && !!before}>{problem ?? (!checked ? '그대로' : before ? '덮어쓰기' : '추가')}</span>
    </div>
  })
  const count = Object.keys(chosen).length
  return <dialog className="mk-manage-dialog room-import-sounds" ref={dialog} aria-label="다른 방에서 소리 가져오기" onClose={onClose}>
    <header><h2 className="h-card">다른 방에서 소리 가져오기</h2>
      <select aria-label="가져올 방" value={source} onChange={e => {
        audio.stop()
        setLooping(null)
        setSteps({})
        setSource(e.target.value)
        setSkip([])
      }}>
        {rooms.map(room => <option key={room.name} value={room.name}>{room.title}</option>)}
      </select>
    </header>
    <div className="room-import-row caption"><span>가져올 소리</span><span>이 방</span><span /><span>고른 방</span></div>
    {rows}
    <div className="mk-manage-footer">
      <Button onClick={() => dialog.current?.close()}>취소</Button>
      <Button variant="primary" disabled={disabled || !count} onClick={() => { onImport(chosen); dialog.current?.close() }}>{count}개 가져오기</Button>
    </div>
  </dialog>
}
