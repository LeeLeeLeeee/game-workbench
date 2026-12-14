import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { GymInputResult, GymInputRunResult } from '../../shared/gymInput'
import { runBadge, runLogSummary } from '../../shared/gymStatus'
import type { ActionResult, InputPress } from '../../shared/types'
import { errorText } from '../input'
import { Badge, Button } from '../ui'
import './inputTable.css'

const PAGE = 60
const LABELS: Record<string, string> = { move_left: '왼쪽', move_right: '오른쪽', move_up: '위', move_down: '아래', attack: '공격', jump: '점프' }

interface Props {
  gameId: string
  item: string
  name: string
  onFork: (name: string) => void
}

export function InputTable(props: Props) {
  const { gameId, item, name } = props
  const [source, setSource] = useState<GymInputResult | null>(null)
  const [read, reread] = useState(0)
  useEffect(() => {
    let active = true
    void window.wb.getGymInput(gameId, item, name).then((result) => {
      if (active) setSource(result)
    }, (error: unknown) => {
      if (active) setSource({ ok: false, message: errorText(error) })
    })
    return () => { active = false }
  }, [gameId, item, name, read])

  const reload = (): void => { setSource(null); reread((n) => n + 1) }
  return <section className="gym-input-table" aria-label="입력 표">
    {!source && <p role="status" className="caption">입력 기록 읽는 중…</p>}
    {source && !source.ok && <div className="gym-input-tools"><p role="alert">{source.message}</p><Button onClick={reload}>다시 읽기</Button></div>}
    {source?.ok && <InputEditor {...props} source={source} reload={reload} />}
  </section>
}

function setCell(presses: InputPress[], action: string, frame: number, on: boolean): InputPress[] {
  const held = presses.findIndex(([a, start, end]) => a === action && start <= frame && frame < end)
  if (on === (held >= 0)) return presses
  if (!on) {
    const [, start, end] = presses[held]
    const next = presses.filter((_, index) => index !== held)
    if (start < frame) next.push([action, start, frame])
    if (frame + 1 < end) next.push([action, frame + 1, end])
    return next
  }
  const before = presses.findIndex(([a, , end]) => a === action && end === frame)
  const after = presses.findIndex(([a, start]) => a === action && start === frame + 1)
  const next = presses.filter((_, index) => index !== before && index !== after)
  next.push([action, presses[before]?.[1] ?? frame, presses[after]?.[2] ?? frame + 1])
  return next
}

const held = (presses: InputPress[], action: string, frame: number): boolean =>
  presses.some(([a, start, end]) => a === action && start <= frame && frame < end)

/** Game frames before `frame` where the draft differs from the saved record: a fork starts at `frame` and drops them. */
function editedBefore(saved: InputPress[], draft: InputPress[] | null, actions: readonly string[], frame: number): number {
  if (!draft) return 0
  let count = 0
  for (let f = 0; f < frame; f++) if (actions.some((action) => held(saved, action, f) !== held(draft, action, f))) count++
  return count
}

function InputEditor({ gameId, item, name, onFork, source, reload }: Props & { source: Extract<GymInputResult, { ok: true }>; reload: () => void }) {
  const { input, sourceHash, sceneChanged, maxFrames } = source
  const [frame, setFrame] = useState(input.baseInput?.frame ?? 0)
  const [draft, setDraft] = useState<InputPress[] | null>(null)
  const [run, setRun] = useState<Extract<GymInputRunResult, { ok: true }> | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const drag = useRef<{ action: string; frame: number } | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const presses = draft ?? input.presses
  const judgeFrame = run?.result.judgeFrame ?? null
  const resultBadge = run ? runBadge(run.outcome) : null
  const logSummary = runLogSummary(run?.logCounts)
  const dropped = editedBefore(input.presses, draft, input.actions, frame)
  const start = Math.floor(frame / PAGE) * PAGE
  const frames = Array.from({ length: Math.min(PAGE, input.frames - start) }, (_, i) => start + i)
  useEffect(() => {
    if (scroll.current) scroll.current.querySelector('thead [data-cursor="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [frame])

  const paint = (action: string, from: number, to: number, on: boolean): void => {
    setFrame(to)
    setDraft((current) => {
      let next = current ?? input.presses
      for (let f = Math.min(from, to); f <= Math.max(from, to); f++) next = setCell(next, action, f, on)
      return next
    })
    setRun(null)
    setProblem(null)
  }

  const dragMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const previous = drag.current
    if (!previous) return
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('button[data-action]')
    if (!cell || !event.currentTarget.contains(cell) || cell.dataset.action !== previous.action) return
    const next = Number(cell.dataset.frame)
    if (next === previous.frame) return
    // Dragging paints on, including the anchor if the pointer started on an already-held cell.
    paint(previous.action, previous.frame, next, true)
    drag.current = { action: previous.action, frame: next }
  }

  const act = async (action: () => Promise<ActionResult>): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      const outcome = await action()
      if (!outcome.ok) setProblem(outcome.message)
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="gym-input-tools">
      <h3 className="h-card">입력 표 · {name}</h3>
      {input.baseInput && <span className="caption">{input.baseInput.name}에서 게임 프레임 {input.baseInput.frame}에 갈라짐</span>}
    </div>
    {sceneChanged && <p className="caption">장면이 바뀌기 전 기록 · 결과가 다를 수 있음</p>}
    <div className="gym-input-tools">
      <label className="caption">게임 프레임 <input className="input gym-input-frame" type="number" min={0} max={input.frames - 1} value={frame} disabled={busy}
        onChange={(event) => { if (event.target.value !== '') setFrame(Math.min(input.frames - 1, Math.max(0, Math.trunc(Number(event.target.value))))) }} /></label>
      {input.frames > PAGE && <>
        <Button disabled={busy || start === 0} onClick={() => setFrame(start - PAGE)}>이전 {PAGE}프레임</Button>
        <Button disabled={busy || start + PAGE >= input.frames} onClick={() => setFrame(start + PAGE)}>다음 {PAGE}프레임</Button>
      </>}
    </div>
    <div ref={scroll} className="gym-input-grid-scroll" onPointerMove={dragMove}
      onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }}>
      <table className="gym-table gym-input-grid" aria-label="버튼별 게임 프레임">
        <thead><tr><th scope="col">버튼</th>{frames.map((f) => <th key={f} scope="col" data-cursor={f === frame}>
          <button type="button" disabled={busy} aria-label={`게임 프레임 ${f} 고르기`} aria-pressed={f === frame} onClick={() => setFrame(f)}>{f % 10 === 0 ? f : '·'}</button>
        </th>)}</tr></thead>
        <tbody>{input.actions.map((action) => {
          const ranges = presses.filter(([a]) => a === action)
          const label = Object.hasOwn(LABELS, action) ? LABELS[action] : action
          return <tr key={action}><th scope="row" title={action}>{label}</th>{frames.map((f) => {
            const on = ranges.some(([, from, to]) => from <= f && f < to)
            return <td key={f} data-cursor={f === frame}><button type="button" data-action={action} data-frame={f} disabled={busy}
              title={`${label} · 게임 프레임 ${f}`} aria-label={`${label} · 게임 프레임 ${f}`} aria-pressed={on}
              onPointerDown={(event) => {
                if (event.button !== 0 || event.pointerType === 'touch' || !scroll.current) return
                scroll.current.setPointerCapture(event.pointerId)
                drag.current = { action, frame: f }
                paint(action, f, f, !on)
              }}
              onClick={(event) => { if (event.detail === 0 || (event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch')) paint(action, f, f, !on) }}>{on ? label.slice(0, 1) : ''}</button>
            </td>
          })}</tr>
        })}
        <tr><th scope="row">판정</th>{frames.map((f) => <td key={f} data-cursor={f === frame} data-judged={judgeFrame === f}
          aria-label={judgeFrame === f && resultBadge ? `게임 프레임 ${f} · ${resultBadge.text}` : undefined} />)}</tr>
        </tbody>
      </table>
    </div>
    <p role="status" className="gym-input-tools caption">
      {resultBadge ? <><Badge {...resultBadge} />{judgeFrame !== null && `게임 프레임 ${judgeFrame}`}{logSummary && <span>{logSummary}</span>}</>
        : draft ? '고친 뒤 돌리기 전' : '돌리기 전'}
    </p>
    <div className="gym-input-tools">
      <Button disabled={busy} onClick={() => void act(async () => {
        const saved = await window.wb.gymForkInput(gameId, item, name, frame, presses, sourceHash)
        if (saved.ok) onFork(saved.name)
        return saved
      })}>여기서 갈라 새 기록</Button>
      {dropped > 0 && <span className="caption">게임 프레임 {frame} 앞 수정 {dropped}프레임은 새 기록에서 빠짐</span>}
      <Button disabled={busy} onClick={() => void act(async () => {
        setRun(null)
        const run = await window.wb.gymRunInput(gameId, item, name, presses, sourceHash)
        if (run.ok) setRun(run)
        return run
      })}>앱에서 검사</Button>
      <Button disabled={busy || frame >= maxFrames} onClick={() => void act(() => window.wb.gymReplayInput(gameId, item, name, frame, presses, sourceHash))}>Godot에서 재생</Button>
      <span className="caption">{busy ? '처리 중…' : frame >= maxFrames ? `마지막 게임 프레임 ${maxFrames - 1}` : ''}</span>
    </div>
    {problem && <div className="gym-input-tools"><p role="alert">{problem}</p><Button onClick={reload}>다시 읽기</Button></div>}
  </>
}
