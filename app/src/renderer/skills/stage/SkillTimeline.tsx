import { smoothSheet } from '../../assets/sprite'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { attackBoxes, boxEnd, castLead, castLength, deliveryOf, shotsOf } from '../../../shared/play/combatPrimitives'
import { DEFAULT_COMBAT, type CombatBox } from '../../../shared/play/types'
import { effectNeedsContact, type EffectFile, type SkillFile } from '../../../shared/playAssets'
import { isSkillGuidePath, skillPathRange, type SkillPathLink } from '../../../shared/paths'
import type { PlayAssetList } from '../../../shared/types'
import { eventBase, eventWord, FEEDBACK_LABEL, fires, pieceLength, RESULT_LABEL, TRIGGER_LABEL, triggerText, type Feedback, type FeedbackTrigger, type MotionEvent } from '../../../shared/skillFeedback'
import { skippedFlashes } from '../../../shared/screenFeel'
import * as edit from '../../../shared/skillStage'
import { FOLD_WIDTH, foldClock, foldX, MOVE_WORDS, nextMove, setDot, setMs, statusWord, type Fold } from '../../../shared/skillStatus'
import { STATUS_END_MS, STATUS_LIMITS, STATUS_STOP_LIMIT, statusRamp, type SkillStatus } from '../../../shared/status/status'
import type { Art } from '../../assets/character/characterArt'
import { arrowKeys, drag, StageNumber } from '../../assets/character/pointer'
import type { WeaponCuts } from './weaponCuts'
import { dragEffect, nextCastMs, stateAt, testShot, type Fight } from './skillFight'
import { EffectCuts } from './EffectCuts'
import { pullStop, type Span } from './skillGif'
import { setStaging, type TimelinePick } from './skillPops'
import type { Pressed, Pull } from './SkillStage'

const NAMES = 92, CUTS = 52
const COLOR = { warn: '#f2784b', dash: '#8fd0ff', hit: '#e8506a', shot: '#ffb35c', area: '#c98af0', safe: '#7ee0a8', guard: '#e9c277', trail: '#a9b8ff', shake: '#b9c4d3', touch: '#ffffff', cue: '#ffb35c', sound: '#9fe7ff', event: '#d4d4d5' }
const WINDOWS: readonly [edit.WindowKey, string][] = [['warn', '예고'], ['safe', '안 맞음'], ['guard', '막음'], ['trail', '잔상']]
/** Another view of what is under the bar. `open` changes when it should come up by itself. */
export interface UnderTab { id: string; label: string; body: (fight: Fight, go: (time: number) => void) => ReactNode; open?: unknown }
type Chip = edit.WindowKey | 'hit' | 'shake' | 'effect' | 'sound' | 'event'

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
const seconds = (ms: number): string => `${Math.round(ms / 10) / 100}초`
const same = (a: TimelinePick | null, b: TimelinePick): boolean => JSON.stringify(a) === JSON.stringify(b)

/** What the hit leaves, and how the lane changes it. */
export interface StatusLane {
  look: SkillStatus; name: string | null
  change: (edit: (now: SkillStatus) => SkillStatus) => void
  pull: (event: ReactPointerEvent, make: (from: SkillStatus, dx: number, dy: number) => SkillStatus, click?: () => void) => void
  drop: () => void
}
/** Room after the band for 「3초 · 멈춤 · 초당 2 · 보스와 주인공은 2초까지」. */
const RULES_WIDTH = 270

interface Cue {
  what: TimelinePick; label: string; at: number; length: number | null; color: string; off: boolean
  move: (from: SkillFile, by: number) => SkillFile
  /** Its end, when it lasts. */
  grow?: (from: SkillFile, by: number) => SkillFile
  drop: (from: SkillFile) => SkillFile
}

export function SkillTimeline({ tips, sheets, skill, saved, locked, durations, attack, fight, lead, enemy, plays, effects, guides, guide, onGuideStart, tabs, go, change, pull, press, seek, picked, box, onBox, test, onNewEvent, newBox, bar, undo, status, range }: {
  /** As shown now, also while something is dragged; `saved` keeps the scale still meanwhile. */
  skill: SkillFile; saved: SkillFile; locked: boolean
  tips: WeaponCuts; durations: number[]; attack: Art | null; fight: Fight; lead: number; enemy: boolean
  sheets: ReadonlyMap<string, ImageBitmap>
  plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>
  guides: boolean; guide?: SkillPathLink; onGuideStart: ((frame: number) => void) | null; tabs: readonly UnderTab[]; go: (time: number) => void
  change: (next: (now: SkillFile) => SkillFile) => void; pull: Pull
  press: (what: Pressed, label: string, at: Element | { x: number; y: number }) => void
  seek: (clock: number) => void
  picked: Pressed | null; box: string | null; onBox: (id: string) => void
  test: { at: number; set: (at: number) => void } | null
  onNewEvent: (frame: number) => void
  newBox: () => CombatBox
  bar: ReactNode; undo: ReactNode
  status: StatusLane | null
  /** The part to save as a GIF. Its ends stick to the stops. */
  range: { stops: readonly number[]; span: Span; set: (span: Span) => void; look: (clock: number | null) => void } | null
}) {
  const [chosenTab, setTab] = useState('time'), under = range ? undefined : tabs.find(({ id }) => id === chosenTab)
  const calls = tabs.map(({ open }) => open), called = useRef(calls)
  useEffect(() => {
    const at = calls.findIndex((open, index) => open && open !== called.current[index])
    called.current = calls
    if (at >= 0) setTab(tabs[at].id)
  })
  const [carry, setCarry] = useState<{ chip: Chip; x: number; y: number; at: number | null } | null>(null)
  /** The piece on its way to another moment, and the moment under the pointer. */
  const [hanging, setHanging] = useState<{ index: number; over: string | null } | null>(null)
  const tracks = useRef<HTMLDivElement>(null), slots = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(900)
  useEffect(() => {
    const node = tracks.current
    if (!node) return
    const observer = new ResizeObserver(() => setWide(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // ── The axis: the cast's own clock ──
  const combat = skill.combat ?? DEFAULT_COMBAT, delivery = deliveryOf(skill), way = delivery?.kind ?? 'melee'
  const starts = edit.cutStarts(durations), motionEnd = starts[starts.length - 1]
  const endOf = (of: SkillFile): number => castLength(of, durations) + (of.combat ?? DEFAULT_COMBAT).recoveryMs
  const againOf = (of: SkillFile): number => Math.max(of.cooldownMs - castLead(of), endOf(of))
  const pinned = againOf(saved) > endOf(saved) + 1200
  const span = castLead(saved) + (pinned ? endOf(saved) + 400 : againOf(saved)) + 120
  const scale = clamp((wide - NAMES - 80 - (status ? FOLD_WIDTH + RULES_WIDTH - 40 : 0)) / span, 0.2, 1.1), rest = castLead(saved)
  const plainX = (clock: number): number => NAMES + (clock + rest) * scale, plainClock = (x: number): number => (x - NAMES) / scale - rest
  let fold: Fold | null = null
  const X = (clock: number): number => foldX(fold, clock, plainX)
  /** Beside the end of the recovery when it comes no later, so both can be taken hold of. */
  const againX = pinned ? X(endOf(saved) + 400) : Math.max(X(againOf(skill)), X(endOf(skill)) + 16)
  const touch = fight.hitAt ?? starts[Math.min(skill.hitFrame, durations.length - 1)], hitEnd = status ? touch + status.look.ms : 0
  if (status) {
    // Folded past the cast and past what a late shot does as it lands, so that the longest status still fits.
    const x = Math.max(againX, plainX(touch + Math.max(saved.staging.hitstop, saved.staging.shakeMs)) + 12), clock = plainClock(x)
    fold = { clock, x, scale: FOLD_WIDTH / Math.max(1, touch + STATUS_LIMITS.ms.max - clock) }
  }
  const total = Math.max(wide, X(endOf(skill)) + 60, againX + 140, fold ? fold.x + FOLD_WIDTH + RULES_WIDTH : 0, range ? X(range.stops[range.stops.length - 1]) + 24 : 0)
  const toClock = (clientX: number): number => foldClock(fold, clientX - (tracks.current?.getBoundingClientRect().left ?? 0) + (tracks.current?.scrollLeft ?? 0), plainClock)
  const ms = (dx: number): number => dx / scale

  const lane = (key: string, name: string, color: string, content: ReactNode): ReactNode => <div key={key} className="st-row" style={{ color }}><span className="st-name">{name}</span>{content}</div>
  const keysOf = (what: TimelinePick, label: string, step: (from: SkillFile, by: number) => SkillFile, drop?: (from: SkillFile) => SkillFile) => (event: ReactKeyboardEvent<HTMLElement>): void => {
    if ((event.key === 'Delete' || event.key === 'Backspace') && drop) { event.preventDefault(); change(drop); return }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); press(what, label, event.currentTarget); return }
    arrowKeys((dx, dy) => change((from) => step(from, dx || -dy)))(event)
  }
  /** A band: its middle moves it, its ends change when it begins and stops. */
  const band = ({ key, what, label, from, to, color, move, start, stop, step, stepStart, stepStop, drop, height = 18, look, top, limited }: {
    limited?: number; key: string; what: TimelinePick; label: string; from: number; to: number; color: string; height?: number
    move: (now: SkillFile, by: number) => SkillFile; start?: (now: SkillFile, by: number) => SkillFile; stop?: (now: SkillFile, by: number) => SkillFile
    /** One press of an arrow key. */
    step: (now: SkillFile, by: number) => SkillFile; stepStart?: (now: SkillFile, by: number) => SkillFile; stepStop?: (now: SkillFile, by: number) => SkillFile
    drop?: (now: SkillFile) => SkillFile; look?: 'from' | 'to'; top?: (now: SkillFile, dy: number) => SkillFile
  }): ReactNode => {
    const pressed = (at: Element): void => { if (what.kind === 'box') onBox(what.id); press(what, label, at) }
    const grip = (side: 'start' | 'stop', at: number, make: (now: SkillFile, by: number) => SkillFile, by: (now: SkillFile, by: number) => SkillFile): ReactNode =>
      <button type="button" className="st-grip"
        title={what.kind === 'box' ? side === 'stop' ? '끌면 ms 단위로 조절 · 컷 경계에 붙음 · 방향키로 한 컷씩' : '시작 컷 바꾸기' : undefined} data-grip={`${key}-${side}`} aria-label={`${label} ${side === 'start' ? '시작' : '끝'}`} style={{ left: X(at) }}
        onPointerDown={(event) => pull(event, (now, dx) => make(now, ms(dx)))} onKeyDown={arrowKeys((dx, dy) => change((now) => by(now, dx || -dy)))} />
    return <>
      <button type="button" className="st-band" title={what.kind === 'box' ? '눌러서 맞는 시간 입력 · 끌어서 컷 이동 · 오른쪽 끝은 ms 단위' : undefined} data-band={key} data-on={same(picked as TimelinePick | null, what) || (what.kind === 'box' && box === what.id) || undefined} aria-label={`${label} ${seconds(from)}부터 ${seconds(to)}까지`}
        style={{ left: X(from), width: Math.max(6, X(to) - X(from)), height, background: color }}
        onPointerDown={(event) => { const node = event.currentTarget, high = top && event.clientY - node.getBoundingClientRect().top < 7; pull(event, (now, dx, dy) => high ? top(now, dy) : move(now, ms(dx)), { click: () => pressed(node), look: look ? () => (look === 'from' ? from : to) : undefined }) }}
        onKeyDown={(event) => {
          if (top && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); change((now) => top(now, event.key === 'ArrowUp' ? -6 : 6)); return }
          if (event.key === 'Enter' && what.kind === 'box') onBox(what.id)
          keysOf(what, label, step, drop)(event)
        }} />
      {start && grip('start', from, start, stepStart ?? start)}
      {stop && grip('stop', to, stop, stepStop ?? stop)}
      <span className="st-ms" style={{ left: X(Math.max(to, from + 6 / scale)) + 10 }}>{what.kind === 'box' ? `${to - from}ms${limited ? ` · ${limited}ms 중 컷 끝까지만` : ''}` : seconds(to - from)}</span>
    </>
  }

  // ── Bands ──
  const cuts = durations.length, startClock = starts[skill.activeStart] ?? 0
  const snap = (index: number, by: number): number => edit.nearestEdge(durations, starts[index] + by)
  const windowLane = ([key, name]: typeof WINDOWS[number]): ReactNode => {
    const at = skill.combat?.[key]
    if (!at) return null
    return lane(key, name, COLOR[key], band({ key, what: { kind: 'window', key }, label: name, from: at.fromMs, to: at.toMs, color: COLOR[key],
      move: (now, by) => edit.dragWindow(now, key, 'both', by), start: (now, by) => edit.dragWindow(now, key, 'from', by), stop: (now, by) => edit.dragWindow(now, key, 'to', by),
      step: (now, by) => edit.dragWindow(now, key, 'both', by * 10), stepStart: (now, by) => edit.dragWindow(now, key, 'from', by * 10), stepStop: (now, by) => edit.dragWindow(now, key, 'to', by * 10),
      drop: (now) => edit.setWindow(now, key, null) }))
  }
  const boxes = attackBoxes(skill)
  const boxLanes = way !== 'melee' && way !== 'dash' ? null : boxes.map(({ id }, index) => {
    const entry = (now: SkillFile): { from: number; to: number } => attackBoxes(now).find((one) => one.id === id) ?? boxes[index]
    const { from, to, hitMs } = boxes[index], name = boxes.length > 1 ? `맞는 시간 ${index + 1}` : '맞는 시간'
    const slide = (now: SkillFile, cut: number): SkillFile => { const at = entry(now), long = at.to - at.from, first = clamp(cut, 0, cuts - 1 - long); return edit.setBoxCuts(now, id, first, first + long, cuts) }
    const open = (now: SkillFile, cut: number): SkillFile => { const at = entry(now); return edit.setBoxCuts(now, id, clamp(cut, 0, at.to), at.to, cuts) }
    const shut = (now: SkillFile, edge: number): SkillFile => { const at = entry(now); return edit.setHitMs(edit.setBoxCuts(now, id, at.from, clamp(edge - 1, at.from, cuts - 1), cuts), id, null) }
    return lane(`box-${id}`, name, COLOR.hit, band({ key: `box-${index}`, what: { kind: 'box', id }, label: name, from: starts[from], to: boxEnd(boxes[index], starts), color: COLOR.hit,
      limited: hitMs && hitMs > starts[to + 1] - starts[from] ? hitMs : undefined,
      move: (now, by) => slide(now, snap(entry(now).from, by)), start: (now, by) => open(now, snap(entry(now).from, by)), stop: (now, by) => edit.dragHitEnd(now, id, durations, by, 6 / scale),
      step: (now, by) => slide(now, entry(now).from + by), stepStart: (now, by) => open(now, entry(now).from + by), stepStop: (now, by) => shut(now, entry(now).to + 1 + by),
      drop: boxes.length > 1 || way === 'dash' ? (now) => edit.removeBox(now, id) : undefined }))
  })
  const goAt = (now: SkillFile, by: number): SkillFile => edit.setStart(now, Math.min(cuts - 1, snap(now.activeStart, by)), cuts)
  const goStep = (now: SkillFile, by: number): SkillFile => edit.setStart(now, now.activeStart + by, cuts)
  const lasting = (now: SkillFile, by: number): SkillFile => way === 'dash' ? edit.setCombat(now, { dashMs: clamp(Math.round(((now.combat ?? DEFAULT_COMBAT).dashMs + by) / 10) * 10, 10, 2000) })
    : edit.setDelivery(now, { lifetimeMs: clamp(Math.round(((deliveryOf(now)?.lifetimeMs ?? 400) + by) / 10) * 10, 40, 6000) })
  const goLane = (key: 'dash' | 'area', name: string, long: number): ReactNode => lane(key, name, COLOR[key], band({ key, what: { kind: 'hit' }, label: name, from: startClock, to: startClock + long, color: COLOR[key],
    move: goAt, start: goAt, stop: lasting, step: goStep, stepStop: (now, by) => lasting(now, by * 10) }))
  const shots = shotsOf(skill)
  const shotLane = way === 'projectile' && lane('shots', '쏘는 때', COLOR.shot, <>
    {Array.from({ length: shots.count }, (_, index) => {
      const gapBy = (now: SkillFile, by: number): SkillFile => edit.setShots(now, { gapMs: Math.round((shotsOf(now).gapMs + by) / 10) * 10 })
      return <button key={index} type="button" className="st-shot" data-shot={index} aria-label={index ? `${index + 1}번째 탄, 끌면 사이가 벌어집니다` : '첫 탄, 끌면 쏘는 컷이 바뀝니다'}
        style={{ left: X(startClock + index * shots.gapMs) + (shots.gapMs ? 0 : index * 9), zIndex: 20 - index }}
        onPointerDown={(event) => pull(event, (now, dx) => index ? gapBy(now, ms(dx) / index) : goAt(now, ms(dx)))} onKeyDown={arrowKeys((dx, dy) => change((now) => index ? gapBy(now, (dx || -dy) * 10) : goStep(now, dx || -dy)))} />
    })}
    {shots.count > 1 && <span className="st-ms" style={{ left: X(startClock + (shots.count - 1) * shots.gapMs) + (shots.gapMs ? 14 : shots.count * 9 + 10) }}>
      <StageNumber text={shots.gapMs ? `${shots.gapMs / 1000}초 사이로 이어 쏨` : '한꺼번에'} value={shots.gapMs / 1000} label="이어 쏘는 사이 초" onValue={(value) => change((now) => edit.setShots(now, { gapMs: value * 1000 }))} /></span>}
  </>)

  const { staging } = skill
  const hitName = fight.outcome === 'block' ? '막으면' : '맞으면'
  const ready = nextCastMs(skill, fight)
  const againText = (way === 'dash' && !boxes.length) || ready === skill.cooldownMs ? `${ready / 1000}초마다` : `${fight.outcome === 'miss' ? '빗나가면' : hitName} ${seconds(ready)}`
  const stopBy = (now: SkillFile, by: number): SkillFile => setStaging(now, { hitstop: clamp(Math.round(now.staging.hitstop + by), 0, 200) })
  const still = (now: SkillFile): SkillFile => now
  const hits = boxes.length > 0 || way === 'projectile' || way === 'area'
  const touchLane = hits && lane('touch', hitName, COLOR.touch, band({ key: 'touch', what: { kind: 'hit' }, label: hitName, from: touch, to: touch + staging.hitstop, color: '#d4d4d5', move: still, stop: stopBy, step: still, stepStop: (now, by) => stopBy(now, by * 10) }))
  const shakeBy = (now: SkillFile, by: number): SkillFile => setStaging(now, { shakeMs: clamp(Math.round((now.staging.shakeMs + by) / 10) * 10, 0, 400) })
  const shakeLane = hits && staging.shake > 0 && lane('shake', '흔들림', COLOR.shake, band({ key: 'shake', what: { kind: 'shake' }, label: '흔들림', from: touch, to: touch + staging.shakeMs, color: COLOR.shake, height: 6 + staging.shake,
    move: still, stop: shakeBy, step: still, stepStop: (now, by) => shakeBy(now, by * 10), drop: (now) => setStaging(now, { shake: 0 }),
    top: (now, dy) => setStaging(now, { shake: clamp(Math.round(now.staging.shake - dy / 6), 1, 12) }) }))

  const skipped = [...new Set(skippedFlashes(fight.events, staging, combat).map(({ time }) => stateAt(fight.states, time).clock ?? 0))]
  const skippedLane = skipped.length > 0 && lane('skipped-flash', '번쩍임', COLOR.touch, <>
    {skipped.map((at) => <i key={at} className="st-skip" style={{ left: X(at) }} />)}
    <span className="st-ms" style={{ left: X(Math.max(...skipped)) + 14 }}>{skipped.length}번 건너뜀 · 1초에 세 번까지</span></>)

  const statusLane = (): ReactNode => {
    if (!status || !hits) return null
    const { look, name } = status, color = statusRamp(look)[3], label = name ?? statusWord(look), what = { kind: 'status' } as const
    const longer = (dx: number) => (from: SkillStatus): SkillStatus => setMs(from, foldClock(fold, foldX(fold, touch + from.ms, plainX) + dx, plainClock) - touch)
    return lane('status', label, color, <>
      <button type="button" className="st-band" data-band="status" data-on={picked?.kind === 'status' || undefined} data-off={fight.outcome !== 'hit' || undefined}
        aria-label={`${label} ${seconds(look.ms)}${fight.outcome === 'hit' ? '' : `, ${RESULT_LABEL[fight.outcome]}에서는 걸리지 않음`}`} style={{ left: X(touch), width: Math.max(6, X(hitEnd) - X(touch)), height: 18, backgroundColor: color }}
        onClick={(event) => press(what, label, event.currentTarget)}
        onKeyDown={(event) => { if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); status.drop() } else arrowKeys((dx, dy) => status.change((now) => setMs(now, now.ms + (dx || -dy) * STATUS_LIMITS.ms.step)))(event) }} />
      <button type="button" className="st-grip" data-grip="status-stop" aria-label={`${label} 끝`} style={{ left: X(hitEnd) }} onPointerDown={(event) => status.pull(event, (from, dx) => longer(dx)(from))}
        onKeyDown={arrowKeys((dx, dy) => status.change((now) => setMs(now, now.ms + (dx || -dy) * STATUS_LIMITS.ms.step)))} />
      {fold && hitEnd > fold.clock && <i className="st-fold" style={{ left: fold.x }} />}
      <span className="st-rules" style={{ left: Math.max(X(hitEnd), fold?.x ?? 0) + 14 }}>
        <StageNumber text={`${look.ms / 1000}초`} value={look.ms / 1000} label="걸려 있는 시간 초" onValue={(value) => status.change((now) => setMs(now, value * 1000))} />
        <button type="button" aria-label={`움직임 ${MOVE_WORDS[look.move]}`} title="누르면 바뀝니다" onClick={() => status.change(nextMove)}>{MOVE_WORDS[look.move]}</button>
        <StageNumber text={look.damagePerSecond ? `초당 ${look.damagePerSecond}` : '피해 없음'} value={look.damagePerSecond} label="초당 피해" onValue={(value) => status.change((now) => setDot(now, value))} />
        {look.move === 'stop' && look.ms > STATUS_STOP_LIMIT.stopMs && <small>보스와 주인공은 {STATUS_STOP_LIMIT.stopMs / 1000}초까지</small>}
      </span></>)
  }

  // ── Marks ──
  const events = skill.motionEvents ?? [], hitClock = fight.hitAt
  const refAt = ({ at, frame }: { at: string; frame: number }): number => at === 'start' ? 0 : at === 'hit' ? touch : starts[Math.min(frame, cuts - 1)]
  const effectAt = (ref: SkillFile['effects'][number]) => refAt(ref) + (ref.delayMs ?? 0)
  const misses = fight.outcome === 'miss'
  const take = <T,>(list: readonly T[] | undefined, index: number): T[] => (list ?? []).filter((_, at) => at !== index)
  const soundName = (id: string): string => plays.sounds?.find((entry) => entry.id === id)?.sound?.name ?? id
  const setPiece = (now: SkillFile, index: number, patch: (piece: Feedback) => Partial<Feedback>): SkillFile => ({ ...now, feedbacks: now.feedbacks?.map((piece, at) => at === index ? { ...piece, ...patch(piece) } as Feedback : piece) })
  const triggers: { key: string; trigger: FeedbackTrigger }[] = [...(['cast', 'hit', 'block', 'kill', 'miss'] as const).map((kind) => ({ key: kind, trigger: { kind } })),
    ...events.map(({ id }) => ({ key: `motion:${id}`, trigger: { kind: 'motion' as const, id } }))]
  const keyOf = (trigger: FeedbackTrigger): string => trigger.kind === 'motion' ? `motion:${trigger.id}` : trigger.kind
  /** Sideways a piece waits longer; let go on a moment above the cuts it hangs on that one. */
  const pullPiece = (event: ReactPointerEvent, cue: Cue, index: number, click: () => void): void => pull(event, (now, dx, _dy, { clientX, clientY }) => {
    const over = [...slots.current?.querySelectorAll<HTMLElement>('[data-slot]') ?? []].find((node) => { const at = node.getBoundingClientRect(); return clientX >= at.left && clientX <= at.right && clientY >= at.top - 6 && clientY <= at.bottom + 4 })?.dataset.slot ?? null
    setHanging((was) => was?.index === index && was.over === over ? was : { index, over })
    const found = triggers.find(({ key }) => key === over)
    return found ? setPiece(now, index, () => ({ trigger: found.trigger })) : cue.move(now, ms(dx))
  }, { click, done: () => setHanging(null) })
  const cues: Cue[] = [
    ...skill.effects.map((ref, index): Cue => ({ what: { kind: 'effect', index }, label: effects.get(ref.effect)?.name ?? `없는 이펙트 ${ref.effect}`, at: effectAt(ref), length: null, color: COLOR.cue, off: misses && effectNeedsContact(skill, ref),
      move: (now, by) => ({ ...now, effects: now.effects.map((one, at) => at === index ? dragEffect(now, one, effectAt(one) + by, durations, fight, effects.get(one.effect)) : one) }), drop: (now) => ({ ...now, effects: take(now.effects, index) }) })),
    ...(skill.sounds ?? []).map((ref, index): Cue => ({ what: { kind: 'sound-ref', index }, label: `♪ ${soundName(ref.sound)}`, at: refAt(ref), length: null, color: COLOR.sound, off: misses && (ref.when === 'hit' || ref.at === 'hit'),
      move: (now, by) => ({ ...now, sounds: now.sounds?.map((one, at) => at === index ? edit.moveCue(one, refAt(one) + by, durations, hitClock, now.hitFrame) : one) }), drop: (now) => ({ ...now, sounds: take(now.sounds, index) }) })),
    ...events.map((event: MotionEvent, index): Cue => ({ what: { kind: 'event', index }, label: `◆ ${eventWord(event)}`, at: starts[Math.min(event.frame, cuts - 1)], length: null, color: COLOR.event, off: false,
      move: (now, by) => ({ ...now, motionEvents: now.motionEvents?.map((one, at) => at === index ? { ...one, frame: Math.min(cuts - 1, snap(Math.min(one.frame, cuts - 1), by)) } : one) }),
      // What hangs on it would lose its moment; its own choices say so.
      drop: (now) => now.feedbacks?.some(({ trigger }) => trigger.kind === 'motion' && trigger.id === event.id) ? now : { ...now, motionEvents: take(now.motionEvents, index) } })),
    ...(skill.feedbacks ?? []).map((piece, index): Cue => {
      const base = piece.trigger.kind === 'cast' ? -lead : piece.trigger.kind === 'motion' ? eventBase(piece.trigger, durations, skill.hitFrame, events) ?? 0 : touch
      const name = piece.kind === 'effect' ? effects.get(piece.effect)?.name ?? piece.effect : piece.kind === 'sound' ? `♪ ${soundName(piece.sound)}` : FEEDBACK_LABEL[piece.kind]
      return { what: { kind: 'piece', index }, label: `${name} · ${triggerText(piece.trigger, events)}`, at: base + piece.delayMs, length: pieceLength(piece), color: piece.kind === 'sound' ? COLOR.sound : COLOR.cue, off: !fires(piece.trigger, fight.outcome, events),
        move: (now, by) => setPiece(now, index, (one) => ({ delayMs: clamp(Math.round((one.delayMs + by) / 10) * 10, 0, 10000) })),
        grow: pieceLength(piece) === null ? undefined : (now, by) => setPiece(now, index, (one) => ({ ms: clamp(Math.round((pieceLength(one) ?? 0) + by), 1, one.kind === 'hitstop' ? 1000 : 2000) })),
        drop: (now) => ({ ...now, feedbacks: take(now.feedbacks, index) }) }
    })
  ]
  const stepOf = (what: TimelinePick): number => what.kind === 'piece' ? 10 : 0
  /** Marks that stick to cuts go one cut at a time. */
  const stepCue = (cue: Cue) => (now: SkillFile, by: number): SkillFile => {
    if (stepOf(cue.what)) return cue.move(now, by * 10)
    const stops = [...new Set([...starts.slice(0, -1), ...(cue.what.kind === 'event' || hitClock === null ? [] : [hitClock])])].sort((a, b) => a - b)
    const here = stops.reduce((best, at, index) => Math.abs(at - cue.at) < Math.abs(stops[best] - cue.at) ? index : best, 0)
    return cue.move(now, stops[clamp(here + by, 0, stops.length - 1)] - cue.at)
  }
  // Laid in as few rows as they fit in. A name is about 12px a letter.
  const rows: { cue: Cue; index: number }[][] = [], ends: number[] = []
  cues.map((cue, index) => ({ cue, index })).sort((a, b) => a.cue.at - b.cue.at).forEach((entry) => {
    const left = X(entry.cue.at), width = Math.max(Math.min(190, [...entry.cue.label].length * 11 + 24), (entry.cue.length ?? 0) * scale)
    const row = ends.findIndex((end) => end <= left), at = row < 0 ? ends.length : row
    ends[at] = left + width + 6;
    (rows[at] ??= []).push(entry)
  })
  const cueLanes = rows.map((entries, row) => lane(`cues-${row}`, row ? '' : '이펙트·소리', COLOR.cue, entries.map(({ cue, index }) => <span key={index} style={{ color: cue.color }}>
    {cue.length !== null && <i className="st-long" style={{ left: X(cue.at), width: Math.max(2, X(cue.at + cue.length) - X(cue.at)) }} />}
    <button type="button" className="st-cue" data-cue={`${cue.what.kind}:${'index' in cue.what ? cue.what.index : ''}`} data-off={cue.off || undefined} data-on={same(picked as TimelinePick | null, cue.what) || undefined}
      aria-label={`${cue.label} ${seconds(cue.at)}${cue.off ? `, ${RESULT_LABEL[fight.outcome]}에서는 나오지 않음` : ''}`} style={{ left: X(cue.at) }}
      onPointerDown={(event) => { const node = event.currentTarget, click = (): void => press(cue.what, cue.label, node)
        if (cue.what.kind === 'piece') pullPiece(event, cue, cue.what.index, click)
        else pull(event, (now, dx) => cue.move(now, ms(dx)), { click }) }}
      onKeyDown={keysOf(cue.what, cue.label, stepCue(cue), cue.drop)}>{cue.label}</button>
    {cue.grow && cue.length !== null && <button type="button" className="st-grip" aria-label={`${cue.label} 끝`} style={{ left: X(cue.at + cue.length) }} onPointerDown={(event) => pull(event, (now, dx) => cue.grow!(now, ms(dx)))}
      onKeyDown={arrowKeys((dx, dy) => change((now) => cue.grow!(now, (dx || -dy) * 10)))} />}
  </span>)))

  const guideLane = (): ReactNode => {
    if (!guide || !isSkillGuidePath(guide.path)) return null
    const from = starts[guide.startFrame] ?? 0, { end, clipped } = skillPathRange(guide.path, from, motionEnd)
    return lane('guide', '참고선', '#76e3ff', <><i className="st-long st-guide" style={{ left: X(from), width: Math.max(2, (end - from) * scale) }} />
      {onGuideStart && <button type="button" className="st-grip" data-grip="guide" aria-label={`참고선이 시작하는 컷 ${guide.startFrame + 1}번`} style={{ left: X(from) }}
        onPointerDown={(event) => drag(event, { move: (_dx, _dy, at) => onGuideStart(edit.cutAt(durations, toClock(at.clientX))) })} onKeyDown={arrowKeys((dx, dy) => onGuideStart(clamp(guide.startFrame + (dx || -dy), 0, cuts - 1)))} />}
      <span className="st-ms" style={{ left: X(end) + 10 }}><span>{guide.path.meaning}</span>{clipped > 0 && <span> · 동작 끝에서 {clipped}ms 잘림</span>}</span></>)
  }

  // ── Pieces to put on ──
  // The old format holds one box and its effects only.
  const chips: (readonly [Chip, string, string])[] = skill.version === 1 ? [['effect', '이펙트', COLOR.cue]] : [
    ...(way === 'melee' || way === 'dash' ? [['hit', '때리기', COLOR.hit] as const] : []),
    ...WINDOWS.filter(([key]) => !skill.combat?.[key] && (key !== 'guard' || enemy)).sort((a, b) => enemy ? 0 : Number(a[0] === 'warn') - Number(b[0] === 'warn')).map(([key, name]) => [key, name, COLOR[key]] as const),
    ...(staging.shake || !hits ? [] : [['shake', '흔들림', COLOR.shake] as const]),
    ['effect', '이펙트', COLOR.cue], ['sound', '소리', COLOR.sound], ['event', '동작 사건', COLOR.event]]
  const add = (chip: Chip, at: number | null, where: Element | { x: number; y: number }): void => {
    const cut = at === null ? Math.min(cuts - 1, boxes.length ? Math.max(...boxes.map(({ to }) => to)) + 1 : skill.activeStart) : edit.cutAt(durations, at)
    if (chip === 'hit') change((now) => edit.addBox(now, newBox(), cut))
    else if (chip === 'shake') change((now) => setStaging(now, { shake: 2, shakeMs: now.staging.shakeMs || 160 }))
    else if (chip === 'event') onNewEvent(at === null ? edit.cutAt(durations, touch) : cut)
    else if (chip === 'effect' || chip === 'sound') press({ kind: 'add', what: chip, at }, chip === 'effect' ? '이펙트 붙이기' : '소리 붙이기', where)
    else change((now) => edit.setWindow(now, chip, edit.newWindow(now, chip, durations, at)))
  }
  const over = (event: PointerEvent): number | null => {
    const area = tracks.current?.getBoundingClientRect()
    return area && event.clientX > area.left && event.clientX < area.right && event.clientY > area.top - 12 && event.clientY < area.bottom ? Math.max(-lead, toClock(event.clientX)) : null
  }
  const lastClock = status && fight.outcome === 'hit' ? Math.max(endOf(skill), hitEnd + STATUS_END_MS) : endOf(skill)
  const scrub = (event: ReactPointerEvent): void => { const go = (clientX: number): void => seek(clamp(toClock(clientX), -lead, lastClock)); go(event.clientX); drag(event, { move: (_dx, _dy, at) => go(at.clientX) }) }

  // ── Again ──
  const againBy = (now: SkillFile, by: number): SkillFile => ({ ...now, cooldownMs: clamp(Math.round((againOf(now) + castLead(now) + by) / 10) * 10, 0, 60000) })
  const recoverBy = (now: SkillFile, by: number): SkillFile => edit.setCombat(now, { recoveryMs: clamp(Math.round(((now.combat ?? DEFAULT_COMBAT).recoveryMs + by) / 10) * 10, 0, 3000) })
  const motionStop = castLength(skill, durations)
  const testLine = test && <button type="button" className="st-test" data-out={testShot(skill, test.at)} aria-label={`시험 탄이 닿는 때 ${seconds(test.at)}, ${{ safe: '지나감', guard: '막음', hit: '맞음' }[testShot(skill, test.at)]}`}
    title="시험 탄이 몸에 닿는 때입니다. 띠 안과 밖으로 끌어 견줍니다" style={{ left: X(test.at) }}
    onPointerDown={(event) => { const from = test.at; drag(event, { move: (dx) => { const at = clamp(Math.round((from + ms(dx)) / 10) * 10, 0, endOf(skill)); test.set(at); seek(at) } }) }}
    onKeyDown={arrowKeys((dx, dy) => test.set(clamp(test.at + (dx || -dy) * 10, 0, endOf(skill))))}><span>시험 탄 · {{ safe: '지나감', guard: '막음', hit: '맞음' }[testShot(skill, test.at)]}</span></button>

  const rangeEnd = (end: keyof Span, name: string): ReactNode => {
    if (!range) return null
    const { stops, span, set, look } = range, at = span[end], go = (clock: number): void => set(pullStop(stops, span, end, clock))
    return <button type="button" role="slider" className="st-range-end" data-range={end} aria-label={`GIF ${name}`} aria-valuemin={stops[0]} aria-valuemax={stops[stops.length - 1]} aria-valuenow={at} aria-valuetext={seconds(at)} style={{ left: X(at) }}
      onPointerDown={(event) => drag(event, { move: (_dx, _dy, moved) => { const next = pullStop(stops, span, end, toClock(moved.clientX)); set(next); look(next[end]) }, end: () => look(null) })}
      onKeyDown={arrowKeys((dx, dy) => { const by = dx || -dy, here = stops.indexOf(at); go(stops[clamp(here + by, 0, stops.length - 1)]) })} />
  }

  return <section className="st-root" aria-label="시간줄">
    <div className="st-bar">{bar}<span className="ss-grow-space" />
      <span className="ss-group" role="group" aria-label="아래 보기">{[{ id: 'time', label: '시간줄' }, ...tabs].map(({ id, label }) => <button key={id} type="button" aria-pressed={(under?.id ?? 'time') === id} onClick={() => setTab(id)}>{label}</button>)}</span>{undo}</div>
    {/* What is under the bar keeps its height, so another view of it never moves the stage. */}
    <div className="st-body"><div className="st-time" data-off={under !== undefined || undefined}>
    {hanging ? <div ref={slots} className="st-chips" aria-label="붙는 때"><span>여기에 놓으면</span>
      {triggers.map(({ key, trigger }) => { const piece = skill.feedbacks?.[hanging.index]
        return <span key={key} className="st-slot" data-slot={key} data-hot={hanging.over === key || undefined} data-on={(piece && keyOf(piece.trigger) === key) || undefined}>{trigger.kind === 'motion' ? `◆ ${triggerText(trigger, events)}` : TRIGGER_LABEL[trigger.kind]}</span> })}
      <span>에 붙습니다</span></div>
    : <div className="st-chips" role="group" aria-label="시간줄에 끌어 놓기" inert={locked}>
      <span>끌어 놓기</span>
      {chips.map(([chip, name, color]) => <button key={chip} type="button" className="st-chip" data-chip={chip} style={{ color }}
        onPointerDown={(event) => { const node = event.currentTarget; drag(event, {
          move: (_dx, _dy, at) => setCarry({ chip, x: at.clientX, y: at.clientY, at: over(at) }),
          end: (at, cancelled) => { setCarry(null); const spot = over(at); if (!cancelled && spot !== null) add(chip, spot, { x: at.clientX, y: at.clientY }) },
          click: () => add(chip, null, node) }) }}
        onClick={(event) => { if (event.detail === 0) add(chip, null, event.currentTarget) }}>{name}</button>)}
      <span className="ss-grow-space" />
      {plays.effectSets?.length ? <button type="button" className="st-plain" onClick={(event) => press({ kind: 'set' }, '그림 묶음', event.currentTarget)}>그림 묶음</button> : null}
      {guides && <button type="button" className="st-plain" onClick={(event) => press({ kind: 'guide' }, '미리 보기 참고선', event.currentTarget)}>참고선{guide ? ` · ${guide.path.name}` : ''}</button>}
    </div>}
    <div ref={tracks} className="st-tracks" data-hot={carry?.at != null || undefined}><div className="st-inner" style={{ width: total }} inert={locked}>
      <div className="st-cuts" onPointerDown={(event) => { if (event.target === event.currentTarget) scrub(event) }}>
        <span className="st-name">{attack ? `컷 ${cuts}` : '동작 없음'}</span>
        {lead > 0 && <div className="st-wait" style={{ left: X(-lead), width: lead * scale }}>{lead * scale > 70 ? `${lead / 1000}초 기다림` : ''}</div>}
        {durations.map((long, frame) => <button key={frame} type="button" className="st-cut" data-frame={frame} data-hit={(hits && frame === skill.hitFrame) || undefined} aria-label={`${frame + 1}번 컷${frame === skill.hitFrame ? ', 대표 컷' : ''}`} style={{ left: X(starts[frame]), width: Math.max(4, long * scale - 2) }}
          onPointerDown={(event) => { const node = event.currentTarget; drag(event, { move: (_dx, _dy, at) => seek(clamp(toClock(at.clientX), -lead, lastClock)), click: () => { seek(starts[frame]); press({ kind: 'cut', frame }, `${frame + 1}번 컷`, node) } }) }}
          onContextMenu={(event) => { event.preventDefault(); if (!locked) onNewEvent(frame) }}
          onClick={(event) => { if (event.detail === 0) { seek(starts[frame]); press({ kind: 'cut', frame }, `${frame + 1}번 컷`, event.currentTarget) } }}>{attack && <CutPicture art={attack} frame={frame} width={long * scale - 2} />}</button>)}
        <div className="st-rest" style={{ left: X(motionStop), width: Math.max(2, combat.recoveryMs * scale) }}>{combat.recoveryMs * scale > 44 ? '회복' : ''}</div>
        <button type="button" className="st-grip st-tall" data-grip="recovery" aria-label={`회복 ${seconds(combat.recoveryMs)}`} style={{ left: X(endOf(skill)), color: '#8f8f8f' }} onPointerDown={(event) => pull(event, (now, dx) => recoverBy(now, ms(dx)))} onKeyDown={arrowKeys((dx, dy) => change((now) => recoverBy(now, (dx || -dy) * 10)))} />
        <button type="button" className="st-again" data-grip="again" aria-label="다시 쓰기까지" style={{ left: againX }} onPointerDown={(event) => pull(event, (now, dx) => againBy(now, pinned ? dx * 20 : ms(dx)))} onKeyDown={arrowKeys((dx, dy) => change((now) => againBy(now, (dx || -dy) * 50)))} />
        <span className="st-again-text" style={{ left: againX }}><StageNumber text={againText} value={skill.cooldownMs / 1000} label="다시 쓰기까지 초" onValue={(value) => change((now) => ({ ...now, cooldownMs: clamp(Math.round(value * 1000), 0, 60000) }))} /></span>
      </div>
      {tips && <div className="st-tip-row">
        <span className="st-name">이동(px){tips.cuts.some(cut => cut?.body) && <><br />상대까지</>}</span>
        {tips.cuts.map((cut, frame) => cut && <button type="button" key={frame} data-warn={!!tips.warn && frame === skill.hitFrame || undefined}
          data-best={frame === tips.suggest || undefined} style={{ left: X(starts[frame]), width: Math.max(4, durations[frame] * scale - 2) }}
          title={`${frame + 1}번 컷 · 움직인 거리 ${cut.travel}px${cut.body ? ` · 상대까지 ${cut.body.gap}px` : ''}`} onClick={() => seek(starts[frame])}>
          <i style={{ height: Math.min(14, cut.travel / 2) }} />{cut.travel}{cut.body && <><br />{cut.body.gap}</>}
        </button>)}
      </div>}
      {windowLane(WINDOWS[0])}
      {way === 'dash' && goLane('dash', '돌진', combat.dashMs)}
      {boxLanes}{shotLane}
      {delivery?.kind === 'area' && goLane('area', '바닥', delivery.lifetimeMs)}
      {WINDOWS.slice(1).map(windowLane)}
      {touchLane}{skippedLane}{statusLane()}{shakeLane}{cueLanes}
      {skill.effects.map((ref, index) => <EffectCuts key={index} effect={effects.get(ref.effect)} sheets={sheets} skill={skill} index={index} fight={fight}
        left={X(effectAt(ref))} scale={scale} cuts={cuts} locked={locked} change={change} />)}
      {guideLane()}
      {testLine}
      {range && <><i className="st-range" style={{ left: X(range.span.from), width: X(range.span.to) - X(range.span.from) }} />{rangeEnd('from', '시작')}{rangeEnd('to', '끝')}</>}
      <i className="st-head" style={{ '--from': `${NAMES + rest * scale}px`, '--scale': `${scale}px`, ...(fold && { '--fold': fold.clock, '--fold-scale': `${fold.scale}px` }) } as CSSProperties} />
    </div></div></div>
    {under && <div className="st-other">{under.body(fight, go)}</div>}</div>
    {carry && <span className="st-ghost" data-ok={carry.at !== null || undefined} style={{ left: carry.x, top: carry.y }}>{chips.find(([chip]) => chip === carry.chip)?.[1]}{carry.at !== null && ` · ${seconds(carry.at)}`}</span>}
  </section>
}

/** One cut, standing at the bottom of its slot. */
function CutPicture({ art: { bitmap, box, motion }, frame, width }: { art: Art; frame: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null), wide = Math.max(4, Math.round(width)), high = CUTS - 6
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1, w = box.x1 - box.x0, h = box.y1 - box.y0
    ctx.canvas.width = wide * dpr
    ctx.canvas.height = high * dpr
    const fit = Math.min(ctx.canvas.width / w, ctx.canvas.height / h), scale = fit >= 1 ? Math.floor(fit) : fit
    ctx.imageSmoothingEnabled = scale < 1
    smoothSheet(ctx, motion.sheet)
    ctx.drawImage(bitmap, frame * motion.sheet.frameWidth + box.x0, box.y0, w, h, Math.round((ctx.canvas.width - w * scale) / 2), Math.round(ctx.canvas.height - h * scale), Math.round(w * scale), Math.round(h * scale))
  }, [bitmap, box, motion, frame, wide, high])
  return <canvas ref={canvas} aria-hidden="true" style={{ width: wide, height: high }} />
}
