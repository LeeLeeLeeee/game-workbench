import type { EffectEntry } from '../../../shared/contracts/assets'
import { useLandingEffect } from './landingEffect'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { CharacterSettings } from '../../../shared/characterSettings'
import { EASY_JUMP, JUMP_LIMITS, jumpRule, type CharacterJump } from '../../../shared/jump'
import type { SideGround } from '../../../shared/sideGround'
import { stageBody, stepStage, type StageFighter, type StageWorld } from '../../../shared/stageFight'
import { MotionThumb, type CharacterArt } from './characterArt'
import { demoOf, type Demo, type Ease } from './jumpDemo'
import { around, boxAround, dropBelow, floorRuns, placeAll, type Placed, type Rect } from './jumpLayout'
import { JUMP_COLORS, TEXT_HEIGHT, drawJump, drawJumpRoom, drawText, textWidth, type JumpPath, type JumpView } from './jumpPicture'
import { JUMP_STARTS, beforeLanding, changeJump, fitting, isStart, jumpPath, landingPath, latePath, msFromHeight, pullPath, topOf } from './jumpValues'
import { StageNumber, arrowKeys } from './pointer'
import { runningWay, type Running } from './running'
import { drawBody, pictureOf, type Backdrop, type InHand, type Picture, type PictureClock, type StatePictures } from './stagePicture'

const EASES: { kind: Ease; key: 'lateMs' | 'earlyMs' | 'lowCells'; title: string; handle: string }[] = [
  { kind: 'late', key: 'lateMs', title: '벗어난 뒤에도 뛰기', handle: '발판을 벗어난 뒤 뛸 수 있는 시간' },
  { kind: 'early', key: 'earlyMs', title: '착지 직전에 받기', handle: '착지 전에 누른 점프를 받는 시간' },
  { kind: 'low', key: 'lowCells', title: '짧게 누르면 낮게', handle: '짧게 눌렀을 때의 높이' }]

/** For a game without a room: a flat floor and one ledge, 3 cells up. */
const PLAIN = ['.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '=', '.', '.', '#', '#', '#', '#', '#', '#']
  .map((mark) => mark === '=' ? `${'.'.repeat(15)}${'='.repeat(6)}${'.'.repeat(9)}` : mark.repeat(30))
const PLAIN_FLOOR = 13
/** The body's half that stands on a floor's end, in cells (sideGround.ts). */
const HALF_BODY = 0.25
/** A press missed by more than this was not meant for that jump. */
const NEAR_MS = 260
const MARK_MS = 3500
/** From the floor to the panel: how far a jump goes, and the speed. */
const BELOW = 122
/** The speed's arrow under the floor, and how high it is with its text. */
const SPEED_ROW = 44
const SPEED_TALL = 48
const ABOVE = 118

interface Place { ground: SideGround; tile: number; start: number; picture: Parameters<typeof drawJumpRoom>[4] }
type Pull = (event: ReactPointerEvent, change: (current: CharacterSettings, dx: number, dy: number) => CharacterSettings) => void

const seconds = (ms: number): string => String(Math.round(ms / 10) / 100)

function placeOf(room: Backdrop | null, cell: number): Place {
  if (!room?.ground) return { ground: { pass: PLAIN, left: 0, top: -PLAIN_FLOOR * cell }, tile: cell, start: 9 * cell, picture: null }
  const { pass, tile, at } = room.ground
  return { ground: { pass, left: 0, top: at[1] - room.at[1] }, tile, start: room.at[0] - at[0], picture: { backdrop: room, left: -at[0], top: -room.at[1] } }
}

/** 「뛰어 보기」: the hero runs and jumps in the room behind it, and its jump is set by dragging on the curve it makes. */
export function JumpTry({ landingEffect, stage, size, cell, room, art, pictures, fighter, other, fit, fitRow, running, onRun, held, asked, letGo, frozen, arrow, inHand, commit, pull, say, hear }: {
  landingEffect?: EffectEntry
  stage: RefObject<HTMLDivElement | null>
  size: { width: number; height: number }
  cell: number
  room: Backdrop | null
  art: CharacterArt
  pictures: StatePictures
  fighter: StageFighter
  /** The stage wants two; this one only sleeps out of sight. */
  other: StageFighter
  /** The speed its walk was drawn for, and how high the row naming it is. */
  fit: number | null
  fitRow: number
  running: RefObject<Running | null>
  onRun: (on: boolean) => void
  held: RefObject<Set<string>>
  asked: RefObject<{ jump: boolean; skill: string | null }>
  /** Space is up again. */
  letGo: RefObject<boolean>
  frozen: RefObject<boolean>
  arrow: RefObject<{ way: number; scale: number }>
  inHand: (motion: string, cut: number) => InHand | null
  commit: (change: (current: CharacterSettings) => CharacterSettings) => void
  pull: Pull
  say: (text: string) => void
  /** The sounds on the cuts it shows, once for every step. */
  hear: (picture: Picture, now: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null), panel = useRef<HTMLDivElement>(null), chip = useRef<HTMLDivElement>(null)
  const grips = useRef<Partial<Record<Ease | 'top', HTMLButtonElement | null>>>({})
  /** The room has no end of a floor to run off, so that is shown on the plain one. */
  const [plain, setPlain] = useState(false)
  const place = useMemo(() => placeOf(plain ? null : room, cell), [plain, room, cell])
  const { ground, tile } = place
  const floors = useMemo(() => floorRuns(ground.pass, tile), [ground, tile])
  const { jump } = fighter.settings, { speed } = fighter.stats, rule = jumpRule(jump)
  const curves = useMemo(() => {
    const full = jumpPath(jump, tile, speed)
    return { full, top: topOf(full), tap: jump?.lowCells === undefined ? null : jumpPath(jump, tile, speed, true), late: jump?.lateMs === undefined ? null : latePath(jump, tile, speed) }
  }, [jump, tile, speed])
  /** What a kind of forgiveness was set to before it was turned off here. */
  const kept = useRef<CharacterJump>({})
  const demo = useRef<Demo | null>(null)
  const world = useRef<{ at: StageWorld; place: Place } | null>(null)
  const time = useRef({ now: 0, rest: 0, level: 0, zoom: 0, clock: { name: '', since: 0 } as PictureClock, state: '' })
  /** The last floor it stood on: the curves start there. */
  const prediction = useRef<{ x: number; y: number; way: number; ground: SideGround; curves: typeof curves; path: JumpPath | null } | null>(null)
  const from = useRef({ x: 0, y: 0 })
  const trail = useRef<[number, number][]>([])
  const pressedAt = useRef<[number, number] | null>(null)
  const mark = useRef<{ text: string; good: boolean; at: readonly [number, number]; since: number } | null>(null)
  const spots = useRef(new Map<string, number>())
  /** The late end shown: which way its floor ends. */
  const lateWay = useRef<1 | -1>(1)

  const drawLanding = useLandingEffect(landingEffect)
  const fall = useRef(0)
  const dust = useRef<{ x: number; y: number; start: number } | null>(null)
  const putAt = (x: number, y: number, facing: 1 | -1): StageWorld => {
    const hero = stageBody(fighter, x, facing)
    hero.y = y
    from.current = { x, y }
    time.current.level = y
    fall.current = 0
    dust.current = null
    trail.current = []
    pressedAt.current = null
    mark.current = null
    return { view: 'side', tile, width: ground.pass[0].length * tile, hero, enemy: stageBody(other, x, -1), awake: false, still: true, ground }
  }
  if (world.current?.place !== place) world.current = { at: putAt(place.start, 0, 1), place }
  world.current.at.hero.fighter = fighter

  /** What was pressed, and whether it was taken, where it happened. */
  const tell = (now: number, pressed: boolean): void => {
    const body = world.current?.at.hero
    if (!body) return
    const { news } = body, put = (text: string, good: boolean, at: readonly [number, number]): void => { mark.current = { text, good, at, since: now } }
    if (news?.kind === 'jump') { trail.current = []; if (news.how === 'late') put(`${seconds(news.ms)}초 늦었지만 뛰었습니다`, true, [body.x, body.y]) }
    if (news?.kind === 'miss' && news.how === 'late' && news.ms < NEAR_MS) put(`${seconds(news.ms)}초 늦어서 못 뛰었습니다`, false, [body.x, body.y])
    if (news?.how === 'early' && pressedAt.current && news.ms < NEAR_MS) {
      put(`착지 ${seconds(news.ms)}초 전 · ${news.kind === 'jump' ? '받았습니다' : '안 받았습니다'}`, news.kind === 'jump', pressedAt.current)
    }
    if (pressed && news?.kind !== 'jump') pressedAt.current = [body.x, body.y]
    else if (news) pressedAt.current = null
  }

  const step = (at: StageWorld, now: number): void => {
    const { hero } = at, run = running.current
    const dx = Number(held.current.has('ArrowRight')) - Number(held.current.has('ArrowLeft'))
    if (dx || asked.current.jump) demo.current = null
    const shown = demo.current?.keys({ floored: hero.floored, airMs: hero.airMs, vy: hero.vy, drop: dropBelow(floors, hero.x, hero.y - ground.top, HALF_BODY * tile) })
    if (shown?.done) demo.current = null
    const under = floors.find((floor) => Math.abs(floor.y + ground.top - from.current.y) < 1 && floor.from <= from.current.x + HALF_BODY * tile && from.current.x - HALF_BODY * tile <= floor.to)
    const edge = Math.min(tile, under ? (under.to - under.from) / 2 : 0)
    const runs = run && under ? hero.floored ? runningWay(run, hero.x, under.from + edge, under.to - edge) : run.restMs > 0 ? 0 : run.dir : 0
    const jumps = shown ? shown.jump : asked.current.jump
    const y = hero.y
    stepStage(at, { dx: shown ? shown.dx : dx || runs, jump: jumps, held: shown ? shown.held : !letGo.current, skill: null })
    asked.current = { jump: false, skill: null }
    fall.current = Math.max(0, fall.current + hero.y - y)
    if (hero.floored && landingEffect && fall.current >= tile * 1.5) dust.current = { x: hero.x, y: hero.y, start: now }
    if (hero.floored) fall.current = 0
    tell(now, jumps)
    hear(pictureOf(hero, art, pictures, now, time.current.clock, true), now)
    if (hero.floored) from.current = { x: hero.x, y: hero.y }
    else if (hero.jumped && now % 12 === 0) trail.current.push([hero.x, hero.y])
  }

  const tick = useRef<(dt: number) => void>(() => undefined)
  tick.current = (dt) => {
    const at = world.current?.at, node = stage.current, ctx = canvas.current?.getContext('2d')
    if (!at || !node || !ctx || !panel.current || size.width === 0) return
    const clock = time.current, { hero } = at
    const holds = frozen.current || running.current !== null && node.querySelector('.cs-grip-jump:hover') !== null
    if (!holds) {
      clock.rest += dt
      for (; clock.rest >= 1; clock.rest--) step(at, ++clock.now)
    }

    // ── Where the room is on the screen ──
    const floorAt = panel.current.offsetTop - BELOW - fitRow
    if (!frozen.current || clock.zoom === 0) {
      const large = Math.max(1, Math.round(64 / tile)), room = floorAt - ABOVE - 50
      clock.zoom = [1, 0.75, 0.5, 0.375].map((part) => part * large).find((zoom) => rule.cells * tile * zoom <= room) ?? large / 4
    }
    const { zoom } = clock, way = hero.facing
    if (hero.floored) clock.level += (hero.y - clock.level) * Math.min(1, dt / 140)
    // A fall below the floor it left is followed at once.
    clock.level = Math.max(clock.level, hero.y)
    const lift = Math.max(0, ABOVE - (floorAt + (hero.y - clock.level - art.tall) * zoom))
    const layout = { width: size.width, height: size.height, floor: Math.round(floorAt - clock.level * zoom + lift), zoom }
    const wide = at.width * zoom
    const camera = Math.round(wide <= size.width ? (wide - size.width) / 2 : Math.max(0, Math.min(wide - size.width, hero.x * zoom - size.width / 2)))
    const view: JumpView = { width: size.width, height: size.height, zoom, x: (x) => x * zoom - camera, y: (y) => layout.floor + y * zoom }

    const dpr = window.devicePixelRatio || 1
    if (ctx.canvas.width !== Math.round(size.width * dpr) || ctx.canvas.height !== Math.round(size.height * dpr)) {
      ctx.canvas.width = Math.round(size.width * dpr)
      ctx.canvas.height = Math.round(size.height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawJumpRoom(ctx, { ...view, y: (y) => view.y(y + (place.picture ? 0 : ground.top)) }, tile, ground.pass, place.picture)
    const shown = pictureOf(hero, art, pictures, clock.now, clock.clock, true)
    drawBody(ctx, hero, art, shown, layout, camera, inHand(shown.art.motion.name, shown.frame))

    const puff = dust.current
    if (puff) drawLanding(ctx, clock.now - puff.start, view.x(puff.x), view.y(puff.y), zoom)

    // ── The curves ──
    const start = from.current, { full, tap, late } = curves, far = full[full.length - 1][0]
    const on = ([x, y]: readonly [number, number]): [number, number] => [view.x(start.x + way * x), view.y(start.y + y)]
    const last = prediction.current
    if (!last || last.x !== start.x || last.y !== start.y || last.way !== way || last.ground !== ground || last.curves !== curves) {
      prediction.current = { ...start, way, ground, curves, path: landingPath(jump, tile, speed, ground, start, way) }
    }
    const landing = prediction.current?.path ?? null
    const early = jump?.earlyMs === undefined || !landing ? null : landing[Math.max(0, landing.length - 1 - jump.earlyMs)]
    const ends = floors.flatMap((floor) => [...floor.openLeft ? [{ x: floor.from - HALF_BODY * tile, y: floor.y + ground.top, way: -1 as const }] : [],
      ...floor.openRight ? [{ x: floor.to + HALF_BODY * tile, y: floor.y + ground.top, way: 1 as const }] : []])
    drawJump(ctx, view, tile, { from: { ...start, way }, jump: full, landing, top: full[curves.top], tap, earlyMs: jump?.earlyMs, late: late && { path: late, ends }, trail: trail.current })

    // ── The speed under the feet, as on the stage without a room ──
    const feet = view.x(start.x), space = Math.max(24, (way > 0 ? size.width - feet : feet) - 24)
    arrow.current = { way, scale: Math.min(zoom, space / Math.max(speed, fit ?? 0, 1)) }
    for (const [name, value] of [['--goes', way], ['--long', `${speed * arrow.current.scale}px`], ['--fit', `${(fit ?? 0) * arrow.current.scale}px`],
      ['--floor', `${view.y(start.y)}px`], ['--x', `${feet}px`], ['--lift', `${(hero.y - start.y) * zoom}px`],
      // The view goes down with a high jump; the speed stays above the panel.
      ['--row', `${Math.min(view.y(start.y) + SPEED_ROW + fitRow, panel.current.offsetTop - SPEED_TALL)}px`]] as const) node.style.setProperty(name, String(value))

    // ── Handles and texts, none over another ──
    const area: Rect = { x: 8, y: ABOVE, w: size.width - 16, h: panel.current.offsetTop - ABOVE - 4 }
    const inside = ([x, y]: readonly [number, number]): [number, number] => [Math.max(area.x + 20, Math.min(area.x + area.w - 20, x)), Math.max(area.y + 20, Math.min(area.y + area.h - 20, y))]
    const origin = node.getBoundingClientRect()
    const taken = [...node.querySelectorAll('.cs-run, .cs-sound-on, .cs-speed, .cs-speed-text, .cs-fit-text')].map((item): Rect => {
      const box = item.getBoundingClientRect()
      return { x: box.x - origin.x, y: box.y - origin.y, w: box.width, h: box.height }
    })
    const along = (path: JumpPath, index: number, ways: readonly number[]): [number, number][] => ways.map((ms) => on(path[Math.max(0, Math.min(path.length - 1, index + ms))]))
    const lateEnd = late?.at(-1)
    const near = lateEnd && ends.map((end) => ({ end, spot: [view.x(end.x + end.way * lateEnd[0]), view.y(end.y + lateEnd[1])] as [number, number] }))
      .filter(({ spot: [x, y] }) => x > area.x + 20 && x < area.x + area.w - 20 && y > area.y + 20 && y < area.y + area.h - 20)
      .sort((a, b) => Math.hypot(a.end.x - start.x, (a.end.y - start.y) * 2) - Math.hypot(b.end.x - start.x, (b.end.y - start.y) * 2))[0]
    if (near && !frozen.current) lateWay.current = near.end.way
    const grip = (id: string, places: [number, number][]): Placed => ({ id, w: 30, h: 30, spots: places })
    const topAt = inside(on(full[curves.top]))
    const handles = placeAll([grip('top', [topAt]),
      ...tap ? [grip('low', along(tap, topOf(tap), [0, -60, 60, -120, 120, -180]).map(inside))] : [],
      ...early ? [grip('early', [0, 36, -36, 72, -72].map((aside) => { const [x, y] = on(early); return inside([x + aside, y]) }))] : [],
      ...near ? [grip('late', [0, 34, -34, 68].map((down) => [near.spot[0], near.spot[1] + down]))] : []], [], area, spots.current)
    for (const id of ['top', 'low', 'early', 'late'] as const) {
      const button = grips.current[id], spot = handles.get(id)
      if (!button) continue
      button.style.visibility = spot ? 'visible' : 'hidden'
      if (spot) { button.style.left = `${spot[0]}px`; button.style.top = `${spot[1]}px` }
    }
    const told = mark.current && clock.now - mark.current.since < MARK_MS ? mark.current : null
    const text = (id: string, words: string, color: string, spot: readonly [number, number], alpha = 1): Placed & { words: string; color: string; alpha: number } => ({ id, words, color, alpha, w: textWidth(ctx, words) + 4, h: TEXT_HEIGHT + 4, spots: around(inside(spot)) })
    const [endX, endY] = on([far, 0])
    const texts = [
      text('far', `평지 기준 ${Math.round(far / tile * 10) / 10}칸 · ${Math.round(far)}px`, '#fff', [endX + way * 30, endY + 28]),
      ...told ? [text('told', told.text, told.good ? '#a5f0b8' : '#ff9a8f', [view.x(told.at[0]), view.y(told.at[1]) - 16], Math.min(1, (MARK_MS - (clock.now - told.since)) / 600))] : [],
      ...tap && handles.has('low') ? [text('low', `짧게 누르면 ${Math.min(rule.lowCells, rule.cells)}칸`, '#ffe08a', [handles.get('low')![0] - way * 30, handles.get('low')![1] - 30])] : [],
      ...early && handles.has('early') ? [text('early', `착지 ${seconds(rule.earlyMs)}초 전부터 받음`, '#e0cbff', [on(early)[0] + way * 125, on(early)[1]])] : [],
      ...near && lateEnd && handles.has('late') ? [text('late', `발판 끝을 지나 ${Math.round(lateEnd[0] + HALF_BODY * tile)}px까지 · ${seconds(rule.lateMs)}초`, '#b9dcff', [near.spot[0] + near.end.way * 30, near.spot[1] + 36])] : [],
    ]
    // Beside other texts this one goes above its handle or to its other side before it goes far.
    for (const item of texts) if (item.id === 'late' && near) item.spots = [item.spots[0], [near.spot[0] - near.end.way * 60, near.spot[1] + 36], [near.spot[0], near.spot[1] - 32], ...item.spots]
    const numbers = chip.current
    const labels = placeAll([...numbers ? [{ id: 'chip', w: numbers.offsetWidth + 4, h: numbers.offsetHeight + 4, spots: around([topAt[0], topAt[1] - 34]) }] : [], ...texts],
      [...taken, ...[...handles.values()].map((spot) => boxAround(spot, 30, 30))], area, spots.current)
    for (const { id, words, color, alpha } of texts) {
      const spot = labels.get(id)
      if (spot) drawText(ctx, words, spot, color, alpha)
    }
    const chipAt = labels.get('chip')
    if (numbers && chipAt) { numbers.style.left = `${chipAt[0]}px`; numbers.style.top = `${chipAt[1]}px` }

    const state = shown.state ?? ''
    if (clock.state === state) return
    clock.state = state
    for (const item of node.querySelectorAll<HTMLElement>('[data-state]')) item.toggleAttribute('data-now', item.dataset.state === state)
  }
  useLayoutEffect(() => tick.current(0), [])
  useEffect(() => {
    let id = 0, last = performance.now()
    const frame = (now: number): void => {
      tick.current(Math.max(0, Math.min(50, now - last)))
      last = now
      id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [])
  // Space jumps, also right after a button was pressed. Tab goes on from that button.
  useEffect(() => {
    const node = stage.current
    if (!node) return
    const leave = (): void => { if (document.activeElement instanceof HTMLButtonElement && node.contains(document.activeElement)) document.activeElement.blur() }
    leave()
    node.addEventListener('click', leave)
    window.addEventListener('pointerup', leave)
    return () => { node.style.removeProperty('--row'); node.removeEventListener('click', leave); window.removeEventListener('pointerup', leave) }
  }, [stage])

  const set = (key: keyof CharacterJump, value: number) => (current: CharacterSettings): CharacterSettings => changeJump(current, { [key]: fitting(key, value) })
  const showDemo = (kind: Ease): void => {
    const ms = kind === 'late' ? jump?.lateMs : jump?.earlyMs
    const found = demoOf(kind, ms, floors, speed, HALF_BODY * tile)
    onRun(false)
    if (!found) { setPlain(true); say('이 방에는 떨어지는 끝이 없어 연습 바닥으로 옮겼습니다 · 「보기」를 다시 누르세요'); return }
    if (world.current) world.current.at = putAt(found.at.x, found.at.y + ground.top, found.facing)
    demo.current = found
  }
  const turn = (key: typeof EASES[number]['key']): void => {
    const now = jump?.[key]
    if (now !== undefined) kept.current[key] = now
    commit((current) => changeJump(current, { [key]: now === undefined ? kept.current[key] ?? EASY_JUMP[key] : undefined }))
  }
  const facing = (): number => world.current?.at.hero.facing ?? 1
  const pullEase = (event: ReactPointerEvent, kind: Ease): void => {
    const { zoom } = time.current
    if (kind === 'late') { const way = lateWay.current; pull(event, (current, dx) => set('lateMs', rule.lateMs + way * dx / zoom / speed * 1000)(current)) }
    if (kind === 'low') pull(event, (current, _dx, dy) => set('lowCells', Math.min(rule.cells, Math.min(rule.lowCells, rule.cells) - dy / zoom / tile))(current))
    if (kind !== 'early') return
    const path = pullPath(curves.full, prediction.current?.path), y = path[beforeLanding(path, rule.earlyMs)][1]
    pull(event, (current, _dx, dy) => set('earlyMs', msFromHeight(path, y + dy / zoom))(current))
  }
  const nudge = (kind: Ease, dx: number, dy: number): void => {
    if (kind === 'late') commit(set('lateMs', rule.lateMs + (lateWay.current * dx || -dy) * JUMP_LIMITS.lateMs.step))
    if (kind === 'early') commit(set('earlyMs', rule.earlyMs + (dx || -dy) * JUMP_LIMITS.earlyMs.step))
    if (kind === 'low') commit(set('lowCells', Math.min(rule.cells, rule.lowCells + (dx || -dy) * JUMP_LIMITS.lowCells.step)))
  }

  return <>
    <canvas ref={canvas} className="cs-canvas" role="img" aria-label="점프를 맞추는 방" />
    <button ref={(node) => { grips.current.top = node }} type="button" className="cs-grip-jump cs-handle" style={{ '--c': JUMP_COLORS.top, cursor: 'move' } as CSSProperties}
      aria-label={`점프 높이 ${rule.cells}칸, 오르는 시간 ${seconds(rule.riseMs)}초, 끌어서 바꾸기`}
      onPointerDown={(event) => { const { zoom } = time.current, way = facing(); pull(event, (current, dx, dy) => changeJump(current, { cells: fitting('cells', rule.cells - dy / zoom / tile), riseMs: fitting('riseMs', rule.riseMs + way * dx / zoom / speed * 1000) })) }}
      onKeyDown={arrowKeys((dx, dy) => commit((current) => changeJump(current, { cells: fitting('cells', rule.cells - dy * JUMP_LIMITS.cells.step), riseMs: fitting('riseMs', rule.riseMs + dx * JUMP_LIMITS.riseMs.step) })))} />
    {EASES.filter(({ key }) => jump?.[key] !== undefined).map(({ kind, key, handle }) => <button key={kind} ref={(node) => { grips.current[kind] = node }} type="button" className="cs-grip-jump cs-handle"
      style={{ '--c': JUMP_COLORS[kind], cursor: kind === 'late' ? 'ew-resize' : 'ns-resize' } as CSSProperties}
      aria-label={`${handle} ${key === 'lowCells' ? `${Math.min(rule.lowCells, rule.cells)}칸` : `${seconds(rule[key])}초`}, 끌어서 바꾸기`}
      onPointerDown={(event) => pullEase(event, kind)} onKeyDown={arrowKeys((dx, dy) => nudge(kind, dx, dy))} />)}
    <div ref={chip} className="cs-jump-chip">
      <StageNumber text={`${rule.cells}칸`} value={rule.cells} label="점프 높이" plain={!rule.exact} onValue={(value) => commit(set('cells', value))} />
      <StageNumber text={`${(rule.riseMs / 1000).toFixed(2)}초`} value={rule.riseMs / 1000} label="오르는 시간" plain={!rule.exact} onValue={(value) => commit(set('riseMs', value * 1000))} />
    </div>
    <div ref={panel} className="cs-keys cs-jump" role="group" aria-label="점프">
      <div role="group" aria-label="출발값">{JUMP_STARTS.map(({ name, cells, riseMs }) => <button key={name} type="button" className="cs-start" aria-pressed={isStart(jump, { cells, riseMs })}
        onClick={() => commit((current) => changeJump(current, { cells, riseMs }))}><StartCurve jump={{ cells, riseMs }} />{name}</button>)}</div>
      <div role="group" aria-label="너그러운 점프">{EASES.map(({ kind, key, title }) => <div key={kind} className="cs-ease" data-on={jump?.[key] !== undefined || undefined} style={{ '--c': JUMP_COLORS[kind] } as CSSProperties}>
        <button type="button" aria-pressed={jump?.[key] !== undefined} onClick={() => turn(key)}>{title}</button>
        <button type="button" aria-label={`${title} 보기`} onClick={() => showDemo(kind)}>▷ 보기</button></div>)}</div>
      {size.width > 1000 && <div className="cs-jump-keys" aria-hidden="true"><span className="cs-key cs-space"><span>Space</span><MotionThumb art={pictures.jump} width={32} height={28} /></span>
        {['←', '→'].map((key) => <span key={key} className="cs-key"><span>{key}</span><MotionThumb art={pictures.move ?? art.base} width={32} height={28} /></span>)}</div>}
    </div>
  </>
}

/** A start's own curve, all three to one scale. */
function StartCurve({ jump }: { jump: CharacterJump }) {
  const path = jumpPath(jump, 1, 5).filter((_, index) => index % 40 === 0)
  const wide = path.at(-1)?.[0] ?? 0
  return <svg width="60" height="30" viewBox="-3 -4.2 6 4.4" aria-hidden="true"><polyline fill="none" stroke="currentColor" strokeWidth="0.2" points={path.map(([x, y]) => `${x - wide / 2},${y}`).join(' ')} /></svg>
}
