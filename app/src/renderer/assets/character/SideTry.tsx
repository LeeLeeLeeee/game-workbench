import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { CharacterSettings } from '../../../shared/characterSettings'
import { TRAIL_BODIES, hitBox, plainTrail, setTrail, sideRise, trailChosen, trailWay } from '../../../shared/characterStage'
import type { CharacterView } from '../../../shared/types'
import { Button, Icon } from '../../ui'
import { StageNumber, arrowKeys, drag } from './pointer'
import { sidePose, sideStand, sideStride, sideSwings, sideTick, sideWalkerOf, type SideGait, type SideWalker } from './sideGait'
import { DEEP, changeCell, passOf, roomOf, stepBody, type Body, type Land } from './sideRun'
import { sideSnakePose, snakeGoes, snakeLies, snakeRests, snakeTick, type SideSnake, type SnakeWay } from './sideSnake'
import { bodyLength, type Overs, type Point, type TrailPart } from './trailPath'
import { BOTTOM, HitCorners, floorOf, inside, nearBox, onScreen, paintBox, paintFloor, paintPart, useFrames, usePictures, type Commit, type Floor, type Pull } from './tryFloor'
import { TICK, cellAt } from './walkGait'

type Trail = NonNullable<CharacterView['trail']>
/** What was done in one tick, to do it again with another stride. */
interface Moment { to: Point; walk: number; face: 1 | -1; floored: boolean; vy: number }
/** Moments that are kept, and steps of each foot that leave a mark. */
const KEPT = 600, MARKS = 4
/** How many cells 「떨어뜨리기」 lifts it. */
const LIFTED = 3

type Mover = { kind: 'walk'; walker: SideWalker; gait: SideGait } | { kind: 'snake'; snake: SideSnake; way: SnakeWay }
interface Run {
  body: Body
  mover: Mover
  track: Moment[]
  marks: Point[]
  late: number
  /** Where it is held by the pointer. */
  held: Point | null
  /** It was let fall while it stood still, and stops again when it is down. */
  drops: boolean
}

/** 「이동 미리보기」 in a side room: a body on its feet or a snake walks to and fro on a floor whose cells are changed by a press, and is lifted and let fall. */
export function SideTry({ size, cell, trail, scale, speed, tall, settings, land, onLand, onTurn, commit, pull, say }: {
  size: { width: number; height: number }
  cell: number
  trail: Trail
  scale: number
  speed: number
  /** How high the character's own picture is, in game px. */
  tall: number
  settings: CharacterSettings
  /** The cells changed here: only to try it on, neither saved nor among the steps back. */
  land: Land
  onLand: (land: Land) => void
  onTurn: (on: boolean, node: Element) => void
  commit: Commit
  pull: Pull
  say: (text: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pictures = usePictures(trail, say)
  const [playing, setPlaying] = useState(false)
  const [, moved] = useState(0)
  const redraw = (): void => moved((count) => count + 1)
  const on = settings.trail?.enabled === true, flies = settings.fly === true, walks = trail.kind === 'walk'
  const box = hitBox(settings, trail), rise = sideRise(trail) * scale
  const stride = settings.trail?.stride ?? (trail.kind === 'walk' ? trail.stride : 0), count = settings.trail?.count ?? trail.count

  const hit = trail.kind === 'walk' ? trail.body : trail.head, unit = Math.max(cell * 0.7, rise + hit.height * scale / 2)
  const plain = floorOf(size, cell, unit), { zoom } = plain, px = scale * zoom
  const floor: Floor = { ...plain, middle: [size.width / 2, size.height - BOTTOM - Math.min(1.5 * cell * zoom, 90)] }
  const cols = Math.max(4, Math.floor(size.width / 2 / zoom / cell))
  const ground = useMemo(() => roomOf(land, cols, cell), [land, cols, cell])
  const rules = { speed, tall, flies }

  const stands = (body: Body, look: 1 | -1): Mover => {
    if (trail.kind === 'walk') { const walker = sideWalkerOf(trail, scale); return { kind: 'walk', walker, gait: sideStand(walker, ground, body.at, look, flies) } }
    const snake: SideSnake = { trail, scale, most: TRAIL_BODIES.max, flies }
    return { kind: 'snake', snake, way: snakeLies(snake, ground, body.at, look) }
  }
  /** The parts go on by one tick, from where the body was. */
  const follow = (mover: Mover, from: Point, { to, walk, face, floored, vy }: Moment): Mover => {
    if (mover.kind === 'walk') return { ...mover, gait: sideTick(mover.walker, stride, ground, mover.gait, to, walk, face, floored, vy) }
    const { snake } = mover, carried = snakeGoes(snake, ground, mover.way, [walk ? from[0] : to[0], to[1]], false)
    return { ...mover, way: snakeTick(snake, ground, walk ? snakeGoes(snake, ground, carried, to, true) : carried, walk !== 0, face, floored, vy) }
  }
  const step = (now: Run): void => {
    const from = now.body.at, { body, walk } = now.held ? { body: { ...now.body, at: now.held, vy: 0, floored: false }, walk: 0 } : stepBody(now.body, ground, now.drops ? { ...rules, speed: 0 } : rules)
    const moment: Moment = { to: body.at, walk, face: now.drops ? now.body.dir : body.dir, floored: body.floored, vy: body.vy }
    now.body = { ...body, dir: moment.face }
    now.mover = follow(now.mover, from, moment)
    now.track = [...now.track.slice(1 - KEPT), moment]
    if (now.mover.kind !== 'walk' || now.mover.gait.air) return
    const { walker, gait } = now.mover, { feet } = gait
    feet.forEach((foot, leg) => {
      if (sideSwings(walker, gait, leg) || now.marks.some((mark) => Math.hypot(mark[0] - foot[0], mark[1] - foot[1]) < scale)) return
      now.marks = [...now.marks, foot].slice(-MARKS * feet.length)
    })
  }
  const run = useRef<Run | null>(null)
  /** From the left end of the room to a little past its middle, or to where it is stopped. */
  const begin = (walked: boolean): void => {
    const x = (1 - cols) * cell, at: Point = [x, flies ? -LIFTED * cell : ground.under([x, -20 * cell])], body: Body = { at, vy: 0, dir: 1, floored: !flies }
    const now: Run = { body, mover: stands(body, 1), track: [], marks: [], late: 0, held: null, drops: false }
    if (walked) for (let left = 6000; left > 0 && now.body.at[0] < cell * cols / 6 && now.body.dir === 1; left--) step(now)
    run.current = now
    redraw()
  }
  useLayoutEffect(() => { begin(true); setPlaying(false) }, [trail, scale, cols, cell, flies])
  const shown = useRef({ stride, ground })
  useLayoutEffect(() => {
    const { current: before } = shown, now = run.current
    shown.current = { stride, ground }
    if (!now || before.stride === stride && before.ground === ground) return
    if (before.ground !== ground) {
      // Nothing holds it any more: it falls at once.
      if (now.mover.kind === 'snake') now.mover = { ...now.mover, way: { ...now.mover.way, loose: !flies } }
      if (!flies && ground.holds(now.body.at) === null && !playing) { now.drops = true; setPlaying(true) }
      else if (!playing && now.mover.kind === 'walk') now.mover = stands(now.body, now.body.dir)
    } else if (now.mover.kind === 'walk' && now.track.length) {
      // The same way again, by the new stride.
      const [first, ...others] = now.track
      let from = first.to
      now.mover = stands({ ...now.body, at: first.to }, first.face)
      for (const moment of others) { now.mover = follow(now.mover, from, moment); from = moment.to }
    }
    redraw()
  }, [stride, ground])

  const now = run.current, overs = useRef<Overs>(new Map())
  const snakeParts = (bodies: number): TrailPart[] => now?.mover.kind === 'snake' ? sideSnakePose(now.mover.snake, bodies, now.mover.way, overs.current) : []
  const pieces = snakeParts(count)
  for (const { piece, over } of pieces) overs.current.set(piece, over)
  const legs = now?.mover.kind === 'walk' ? now.mover : null, most = legs ? Math.max(1, Math.floor(legs.walker.limit / scale + 1e-6)) : 1, set = Math.min(stride, most)
  const at = now?.body.at ?? [0, 0], side = legs?.gait.side ?? (now?.mover.kind === 'snake' ? now.mover.way.side : 1), feetAt = onScreen(floor, at)
  /** Where it is hit is over the floor as high as it stands, however it leans or bends its knees. */
  const hitAt: Point = [feetAt[0], feetAt[1] - rise * zoom], drawnBox: typeof box = side === 1 ? box : [-box[2], box[1], -box[0], box[3]]
  /** Where the near front foot rests, and where it comes down next. */
  const footAt: Point = [feetAt[0] + (legs ? legs.walker.homes[1] : 0) * side * zoom, feetAt[1]], nextAt: Point = [footAt[0] + side * (legs ? sideStride(legs.walker, stride) : 0) * zoom, feetAt[1]]
  const lies = !playing && now !== null && (flies || now.body.floored)

  const paint = (): void => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || size.width === 0) return
    paintFloor(ctx, floor)
    const pass = passOf(land, cols), one = cell * zoom, first = cellAt([-floor.middle[0] / zoom, -floor.middle[1] / zoom], cell), last = cellAt([(size.width - floor.middle[0]) / zoom, (size.height - floor.middle[1]) / zoom], cell)
    for (let x = first[0]; x <= last[0]; x++) for (let y = first[1]; y <= last[1]; y++) {
      const kind = pass(x, y), [left, top] = onScreen(floor, [x * cell, y * cell])
      if (kind === 'walk') continue
      ctx.fillStyle = kind === 'block' ? '#263549' : '#4a6284'
      ctx.fillRect(left, top, one, kind === 'block' ? one : Math.max(3, one / 5))
      if (kind === 'block' && pass(x, y - 1) === 'block') continue
      ctx.fillStyle = '#7d98ad'
      ctx.fillRect(left, top, one, 2)
    }
    ctx.fillStyle = 'rgba(88, 196, 168, 0.45)'
    for (const mark of now?.marks ?? []) {
      const [x, y] = onScreen(floor, mark)
      ctx.beginPath()
      ctx.arc(x, y, Math.max(2, 1.5 * px), 0, Math.PI * 2)
      ctx.fill()
    }
    if (pictures && legs) {
      ctx.save()
      for (const part of sidePose(legs.walker, stride, ground, legs.gait)) {
        ctx.filter = part.leg >= 0 && part.leg % 2 === 0 ? 'brightness(72%)' : 'none'
        paintPart(ctx, floor, pictures, trail, part, px)
      }
      ctx.restore()
    } else if (pictures) for (const part of pieces) paintPart(ctx, floor, pictures, trail, part, px)
    paintBox(ctx, hitAt, drawnBox, px)
    if (!lies || !legs || flies) return
    ctx.strokeStyle = '#58c4a8'
    ctx.lineWidth = 2
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    ctx.moveTo(...footAt)
    ctx.lineTo(...nextAt)
    ctx.stroke()
    ctx.setLineDash([])
  }
  useLayoutEffect(paint)
  useFrames(playing, (dt) => {
    if (!now) return
    now.late += dt / 1000
    while (now.late >= TICK) { step(now); now.late -= TICK }
    const { mover } = now, rests = mover.kind === 'walk' ? !mover.gait.air && mover.gait.dip === 0 && mover.gait.load === 0 && !mover.gait.up : snakeRests(mover.snake, mover.way)
    if (now.drops && !now.held && now.body.floored && rests) { now.drops = false; setPlaying(false) }
    redraw()
  })

  /** Holds it here; let go, it falls, and stops again if it stood still before. */
  const hold = (to: Point | null): void => {
    if (!now) return
    if (!playing) { now.drops = true; setPlaying(true) }
    // Where it was pulled last, though no frame came since.
    if (!to) step(now)
    now.held = to && ground.out([inside(to[0], (0.5 - cols) * cell, 0), Math.min(0, Math.max(to[1], (40 - floor.middle[1]) / zoom))])
    if (flies && !to) { now.drops = false; if (!playing) setPlaying(false) }
  }
  const press = (event: ReactPointerEvent): void => {
    const area = event.currentTarget.getBoundingClientRect(), x = event.clientX - area.left, y = event.clientY - area.top
    if (nearBox(x, y, hitAt, drawnBox, px)) {
      const from = at
      drag(event, { move: (dx, dy) => hold([from[0] + dx / zoom, from[1] + dy / zoom]), end: () => hold(null), click: () => { if (playing) setPlaying(false) } })
      return
    }
    if (playing) { setPlaying(false); return }
    drag(event, { click: () => {
      const spot = cellAt([(x - floor.middle[0]) / zoom, (y - floor.middle[1]) / zoom], cell)
      if (spot[1] >= DEEP || spot[0] < -cols || spot[0] >= cols) { say('맨 아래 바닥과 양쪽 벽은 바꿀 수 없습니다'); return }
      const next = changeCell(land, spot, cols), [left, right] = [at[0] - cell / 4, at[0] + cell / 4].map((edge) => Math.floor(edge / cell))
      if (passOf(next, cols)(...spot) !== 'walk' && spot[0] >= left && spot[0] <= right && spot[1] * cell < at[1] - 0.01 && (spot[1] + 1) * cell > at[1] - tall) { say('몸이 있는 칸에는 놓을 수 없습니다'); return }
      onLand(next)
    } })
  }
  const lift = (): void => {
    if (!now) return
    now.body = { ...now.body, at: ground.out([inside(at[0], (0.5 - cols) * cell, 0), at[1] - LIFTED * cell]), vy: 0, floored: false }
    now.mover = stands(now.body, now.body.dir)
    now.marks = []
    now.track = []
    if (!playing) { now.drops = true; setPlaying(true) }
  }

  const withStride = (current: CharacterSettings, value: number): CharacterSettings => setTrail(current, trail, { stride: Math.min(most, value) })
  const withCount = (current: CharacterSettings, bodies: number): CharacterSettings => setTrail(current, trail, { count: bodies })
  /** The end of what is drawn of it: the tail, or the last body where there is no room for one. */
  const tipOf = ([back]: readonly TrailPart[]): Point => {
    if (!back || trail.kind !== 'snake') return [0, 0]
    const far = (back.part === 'tail' ? trail.tail.front[0] : back.part === 'body' ? bodyLength(trail) : 0) * scale * back.long
    return [back.at[0] - Math.cos(back.angle) * far, back.at[1] - Math.sin(back.angle) * far]
  }
  const tip = tipOf(pieces), tipAt = onScreen(floor, tip)
  /** As many bodies as bring the end of the tail to the pointer, one more or less at a time. */
  const pullTail = (event: ReactPointerEvent): void => {
    setPlaying(false)
    const ends = Array.from({ length: TRAIL_BODIES.max + 1 }, (_, bodies) => bodies < TRAIL_BODIES.min ? null : tipOf(snakeParts(bodies)))
    let bodies = count
    pull(event, (current, dx, dy) => {
      const far = (one: number): number => { const end = ends[one]; return end ? Math.hypot(end[0] - tip[0] - dx / zoom, end[1] - tip[1] - dy / zoom) : Infinity }
      while (far(bodies + 1) < far(bodies)) bodies++
      while (far(bodies - 1) < far(bodies)) bodies--
      return withCount(current, bodies)
    })
  }

  return <>
    <canvas ref={canvas} className="cs-canvas cs-road" data-playing={playing || undefined} role="img" aria-label={`이동 미리보기, 칸을 누르면 막힌 칸, 발판, 빈칸으로 바뀌고 몸을 끌면 ${flies ? '옮겨집니다' : '들었다 놓습니다'}`} onPointerDown={press} />
    {walks && lies && !flies && <>
      <button type="button" className="cs-grip-jump cs-handle cs-tail" style={{ left: nextAt[0], top: nextAt[1] }} aria-label={`다음에 디딜 자리, 보폭 ${set}px, 끌어서 바꾸기`}
        onPointerDown={(event) => pull(event, (current, dx) => withStride(current, set + dx * side / px))}
        onKeyDown={arrowKeys((dx, dy) => commit((current) => withStride(current, set + (dx || -dy))))} />
      <div className="cs-jump-chip" style={{ left: inside(nextAt[0] + side * 40, 70, size.width), top: nextAt[1] + 30 }}>
        <StageNumber text={`보폭 ${set}px${set === most ? ' · 다리가 닿는 끝' : ''}`} value={set} label="보폭" plain={settings.trail?.stride === undefined} onValue={(value) => commit((current) => withStride(current, value))} /></div>
    </>}
    {!walks && pieces.length > 0 && <>
      <button type="button" className="cs-grip-jump cs-handle cs-tail" style={{ left: tipAt[0], top: tipAt[1] }} aria-label={`꼬리, 몸통 ${count}마디, 끌어서 바꾸기`}
        onPointerDown={pullTail} onKeyDown={arrowKeys((dx, dy) => { setPlaying(false); commit((current) => withCount(current, count + (dx || -dy))) })} />
      <div className="cs-jump-chip" style={{ left: inside(tipAt[0], 50, size.width), top: tipAt[1] + 34 }}>
        <StageNumber text={`몸통 ${count}마디`} value={count} label="몸통 수" plain={settings.trail?.count === undefined} onValue={(value) => commit((current) => withCount(current, value))} /></div>
    </>}
    <HitCorners trail={trail} settings={settings} floor={floor} at={hitAt} px={px} side={side} note="보는 쪽으로 뒤집힘" pull={pull} commit={commit} onTake={() => setPlaying(false)} />
    {!playing && !land.size && <span className="cs-road-hint" style={{ left: floor.middle[0], top: 96 }}>칸을 누르면 막힌 칸, 발판, 빈칸으로 바뀌고, 몸을 끌어 올렸다 놓으면 {flies ? '그 높이로 옮겨집니다' : '떨어져 착지합니다'}</span>}
    <div className="cs-keys cs-jump" role="group" aria-label="이동 미리보기">
      <div>
        <Button icon={<Icon name={playing ? 'pause' : 'play'} />} onClick={() => { if (now) now.drops = false; setPlaying(!playing) }}>{playing ? '멈추기' : '움직이기'}</Button>
        <Button onClick={() => { begin(false); setPlaying(true) }}>처음부터</Button>
        {!flies && <Button onClick={lift}>떨어뜨리기</Button>}
        <Button disabled={!land.size} onClick={() => onLand(new Map())}>바닥 되돌리기</Button>
        <Button disabled={!trailChosen(settings, trail)} onClick={() => commit((current) => plainTrail(current, trail))}>{walks ? '처음 값으로' : '처음 크기로'}</Button>
      </div>
      <div role="group" aria-label="게임에서 움직이는 방식">
        <Button pressed={!on} onClick={(event) => { if (on) onTurn(false, event.currentTarget) }}>기본 동작</Button>
        <Button pressed={on} onClick={(event) => { if (!on) onTurn(true, event.currentTarget) }}>{trailWay(trail)}</Button>
      </div>
    </div>
  </>
}
