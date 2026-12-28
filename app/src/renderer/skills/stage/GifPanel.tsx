import { useEffect, useMemo, useRef, useState } from 'react'
import type { GifResult } from '../../../shared/gif'
import { cutAt } from '../../../shared/skillStage'
import type { Backdrop } from '../../assets/character/stagePicture'
import { errorText } from '../../input'
import { Button, Spinner } from '../../ui'
import { drawGif, encodeAway, gifFrames, type GifCut, type Span } from './skillGif'
import { stateAt } from './skillFight'
import type { Camera, Cast } from './skillPicture'

const SCALES = [1, 2, 4] as const
interface Note { text: string; bad?: boolean; /** Without the room it can be saved. */ plain?: boolean }

/** Beside the GIF's picture: how large, with the room or not, and saving it. Its range is on the timeline. */
export function GifPanel({ cast, camera, times, room, flatShadows, targetLeft, hasRoom, onRoom, onClose }: {
  cast: Cast; camera: Camera; times: Span; room: Backdrop | null; flatShadows?: boolean; targetLeft: boolean
  hasRoom: boolean; onRoom: (on: boolean) => void; onClose: () => void
}) {
  const [scale, setScale] = useState<typeof SCALES[number]>(2)
  const [frames, setFrames] = useState<GifCut[] | null>(null)
  /** The save under way. */
  const [saving, setSaving] = useState<AbortController | null>(null), running = useRef<AbortController | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const { from, to } = times

  useEffect(() => {
    let gone = false
    setFrames(null)
    // The range is still being pulled.
    const wait = setTimeout(() => {
      void gifFrames((ctx, time) => drawGif(ctx, cast, time, camera, room, targetLeft, flatShadows), camera, { from, to }, () => gone).then((made) => { if (!gone) setFrames(made) })
    }, 150)
    return () => { gone = true; clearTimeout(wait) }
  }, [cast, camera, room, flatShadows, targetLeft, from, to])

  // What was said, and a save under way, hold until something is changed: the files being read again changes nothing.
  const shown = useMemo(() => JSON.stringify([cast.skill, cast.fight.scene, cast.target.view.name, cast.fight.states.find(({ targets }) => targets[0]?.status)?.targets[0].status?.look]), [cast])
  const withRoom = room !== null
  useEffect(() => {
    setNote(null)
    return () => { running.current?.abort(); running.current = null; setSaving(null) }
  }, [shown, withRoom, targetLeft, from, to, scale])

  const failed = async (result: Extract<GifResult, { ok: false }>, made: readonly GifCut[], stop: AbortSignal): Promise<Note> => {
    if (result.reason === 'duration') return { bad: true, text: '구간이 0.02초보다 짧아 저장할 수 없습니다. 구간을 넓혀 주세요.' }
    if (result.reason === 'alpha') return { bad: true, text: '반투명한 그림이 있어 저장할 수 없습니다.' }
    const clock = stateAt(cast.fight.states, made[result.frame].at).clock ?? -1, length = cast.durations.reduce((sum, ms) => sum + ms, 0)
    const where = clock < 0 ? '기다리는 동안' : clock >= length ? '동작이 끝난 뒤' : `${cutAt(cast.durations, clock) + 1}번 컷에서`
    const many = `${where} 한 그림의 색이 ${result.colors}개라 저장할 수 없습니다. GIF는 256개까지 담습니다.`
    if (!room) return { bad: true, text: `${many} 겹쳐 보이는 이펙트의 색이 많습니다.` }
    const plain = await gifFrames((ctx, time) => drawGif(ctx, cast, time, camera, null, targetLeft, flatShadows), camera, times, () => stop.aborted)
    if (plain && (await encodeAway(camera, plain, 1, stop))?.ok) return { bad: true, plain: true, text: `${many} 방 배경의 색이 많기 때문입니다. 배경을 빼면 저장할 수 있습니다.` }
    return { bad: true, text: `${many} 배경을 빼도 색이 넘칩니다. 겹쳐 보이는 이펙트의 색이 많습니다.` }
  }
  const save = async (made: GifCut[]): Promise<void> => {
    const run = new AbortController(), { signal } = run
    running.current = run
    setSaving(run)
    setNote(null)
    try {
      const result = await encodeAway(camera, made, scale, signal)
      if (!result) return
      if (!result.ok) {
        const why = await failed(result, made, signal)
        if (!signal.aborted) setNote(why)
        return
      }
      const saved = await window.wb.saveGif(`${cast.attacker.view.displayName ?? cast.attacker.view.name}-${cast.skill.name}-${scale}배`, result.bytes)
      if (saved) setNote({ text: `저장했습니다 · ${Math.ceil(result.bytes.length / 1024)}KB` })
    } catch (error) {
      if (!signal.aborted) setNote({ bad: true, text: errorText(error) })
    } finally {
      if (running.current === run) { running.current = null; setSaving(null) }
    }
  }

  return <aside className="ss-gif" aria-label="GIF로 저장">
    <header><h2>GIF로 저장</h2><Button variant="text" onClick={onClose}>닫기</Button></header>
    <div className="ss-gif-row"><span>크기</span><span className="ss-group" role="group" aria-label="크기">{SCALES.map((one) => <button key={one} type="button" aria-pressed={scale === one} onClick={() => setScale(one)}>{one}배</button>)}</span></div>
    {hasRoom && <div className="ss-gif-row"><span>방 배경</span><span className="ss-group" role="group" aria-label="방 배경">
      <button type="button" aria-pressed={room !== null} onClick={() => onRoom(true)}>넣기</button><button type="button" aria-pressed={room === null} onClick={() => onRoom(false)}>빼기</button></span></div>}
    <p>{camera.width * scale} × {camera.height * scale}px{frames && ` · 그림 ${frames.length}장`} · {((to - from) / 1000).toFixed(2)}초</p>
    <Button variant="primary" disabled={!frames || saving !== null} icon={saving ? <Spinner /> : undefined} onClick={() => { if (frames) void save(frames) }}>GIF로 저장</Button>
    {note && <p role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    {note?.plain && <Button onClick={() => onRoom(false)}>배경 빼기</Button>}
  </aside>
}
