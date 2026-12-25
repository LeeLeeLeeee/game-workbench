import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { CharacterSettings } from '../../../shared/characterSettings'
import { hitBox, plainTrail, setTrail, trailChosen, trailWay } from '../../../shared/characterStage'
import type { WalkTrail } from '../../../shared/snakeTrail'
import type { CharacterView } from '../../../shared/types'
import { Button, Icon } from '../../ui'
import { StageNumber, arrowKeys } from './pointer'
import { roadLength, roundRoad, type Point, type Road } from './trailPath'
import { BOTTOM, HitCorners, TOP, drawLine, floorOf, inside, nearBox, onScreen, paintBox, paintFloor, paintPart, strokeWay, useFrames, usePictures, type Commit, type Pull } from './tryFloor'
import { TICK, cellAt, cellCorners, farthestOf, flat, footInAir, homeOf, limitOf, openOf, pointOn, sameCell, seen, settled, standAt, stretchOf, strideOf, tick, walkPose, walkerOf, type Cell, type Gait } from './walkGait'

type Trail = Extract<NonNullable<CharacterView['trail']>, WalkTrail>

/** How many ticks before the place it stands are walked again when something changes there. */
const AGAIN_TICKS = 1500
/** Steps of each foot that leave a mark. */
const MARKS = 4

/** 「이동 미리보기」 of a body on its feet, seen from above or in a quarter room. Its stride and where it is hit are pulled on it, and a cell of the floor is closed by a press. */
export function WalkTry({ size, cell, quarter, trail, scale, speed, settings, road, onRoad, blocks, onBlocks, onTurn, commit, pull, say }: {
  size: { width: number; height: number }
  cell: number
  quarter: boolean
  trail: Trail
  scale: number
  speed: number
  settings: CharacterSettings
  /** The way drawn here and the cells closed here, from the middle of the stage: only to try it on, neither saved nor among the steps back. */
  road: Road | null
  onRoad: (road: Road | null) => void
  blocks: readonly Cell[]
  onBlocks: (blocks: readonly Cell[]) => void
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
  const line = useRef<Point[] | null>(null)
  /** A road just drawn is tried at once. */
  const fresh = useRef(false)
  const on = settings.trail?.enabled === true
  const stride = settings.trail?.stride ?? trail.stride, box = hitBox(settings, trail)

  const walker = useMemo(() => walkerOf(trail, scale, quarter), [trail, scale, quarter])
  /** Drawn larger than a snake, so that its joints can be seen. */
  const tall = Math.max(trail.body.height * scale / 2 + walker.rise, ...walker.homes.map((home) => Math.abs(seen(home, quarter)[1]))), unit = Math.max(cell * 0.7, tall * 1.2)
  const floor = floorOf(size, cell, unit, quarter), { zoom } = floor, px = scale * zoom
  const plain = useMemo(() => roundRoad(size.width * 0.62 / zoom, Math.max(unit, (size.height - TOP - BOTTOM) * 0.56 / zoom)), [size.width, size.height, zoom, unit])
  const way = road ?? plain, whole = roadLength(way)
  const start = road?.lead ? roadLength({ points: road.points.slice(0, road.lead + 1), closed: false }) : 0
  /** On the plain road it shows itself along the far side, where it looks right. */
  const rest = road ? whole : plain.points[0][1] * 2 + plain.points[2][0] * 0.6
  const open = useMemo(() => openOf(blocks, cell, quarter), [blocks, cell, quarter])
  /** The road is as it is seen; the walk is on the floor as it is, which in a quarter room is twice as deep. */
  const openSeen = (at: Point): boolean => open(flat(at, quarter)), onRoadAt = (gone: number): Point => flat(pointOn(way, gone), quarter)

  /** Where it is on the road, how far it can go there, and how it stands. */
  const run = useRef<{ gone: number; begin: number; end: number; gait: Gait; marks: Point[]; late: number } | null>(null)
  /** One tick along the road, or on the spot at its end. */
  const step = (now: NonNullable<typeof run.current>): void => {
    now.gone = Math.min(now.end, now.gone + speed * TICK)
    const to = onRoadAt(now.gone), before = now.gait
    now.gait = tick(walker, stride, before, to, [to[0] - before.at[0], to[1] - before.at[1]], open)
    const { feet } = now.gait
    feet.forEach((foot, leg) => {
      if (footInAir(now.gait, feet.length, leg) || now.marks.some((mark) => Math.hypot(mark[0] - foot[0], mark[1] - foot[1]) < scale)) return
      now.marks = [...now.marks, foot].slice(-MARKS * feet.length)
    })
  }
  /** Walks to `gone` as the game would have, so that a new stride or a closed cell shows at once. */
  const walkTo = (gone: number): void => {
    const { begin, end } = stretchOf(way, gone, openSeen, start), last = Math.min(gone, end)
    const from = Math.max(begin, last - AGAIN_TICKS * speed * TICK), at = onRoadAt(from), ahead = onRoadAt(from + 0.5)
    const now = { gone: from, begin, end, gait: standAt(walker, at, Math.atan2(ahead[1] - at[1], ahead[0] - at[0]), open), marks: [], late: 0 }
    for (let left = AGAIN_TICKS; left > 0 && now.gone < last; left--) step(now)
    run.current = now
    redraw()
  }
  useLayoutEffect(() => {
    walkTo(fresh.current ? start : rest)
    setPlaying(fresh.current)
    fresh.current = false
  }, [road, plain])
  const shown = useRef({ walker, stride, open })
  useLayoutEffect(() => {
    const { current } = shown
    shown.current = { walker, stride, open }
    if (run.current && (current.walker !== walker || current.stride !== stride || current.open !== open)) walkTo(run.current.gone)
  }, [walker, stride, open])

  const now = run.current
  const parts = now ? walkPose(walker, stride, now.gait) : [], bodyAt = onScreen(floor, seen(now?.gait.at ?? [0, 0], quarter))
  /** Where the front foot rests, and where the same foot comes down next: as far away as the stride. */
  const look = now?.gait ?? { angle: 0, over: 1 as const }, { angle, over } = look, [cos, sin] = seen([Math.cos(angle), Math.sin(angle)], quarter)
  const [homeX, homeY] = seen(homeOf(walker, over === 1 && !quarter ? 0 : 1, angle, over), quarter), far = strideOf(walker, stride, look)
  const footAt: Point = [bodyAt[0] + homeX * zoom, bodyAt[1] + homeY * zoom]
  const nextAt: Point = [footAt[0] + cos * far * zoom, footAt[1] + sin * far * zoom]
  const pxOf = (limit: number): number => Math.max(1, Math.floor(limit / scale + 1e-6))
  /** How far the legs reach the way it looks, and the way they reach farthest: in a quarter room not the same. */
  const here = pxOf(limitOf(walker, angle, over)), most = useMemo(() => pxOf(farthestOf(walker)), [walker])

  const paint = (): void => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || size.width === 0) return
    paintFloor(ctx, floor, way)
    const side = cell * zoom
    for (const [x, y] of blocks) {
      ctx.fillStyle = '#33445c'
      ctx.strokeStyle = '#6d86a8'
      ctx.lineWidth = 2
      if (quarter) {
        ctx.beginPath()
        for (const corner of cellCorners([x, y], cell, true)) ctx.lineTo(...onScreen(floor, corner) as [number, number])
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        continue
      }
      const [left, top] = onScreen(floor, [x * cell, y * cell])
      ctx.fillRect(left, top, side, side)
      ctx.strokeRect(left + 1, top + 1, side - 2, side - 2)
    }
    ctx.fillStyle = 'rgba(88, 196, 168, 0.45)'
    for (const mark of now?.marks ?? []) {
      const [x, y] = onScreen(floor, seen(mark, quarter))
      ctx.beginPath()
      ctx.arc(x, y, Math.max(2, 1.5 * px), 0, Math.PI * 2)
      ctx.fill()
    }
    if (pictures) {
      ctx.save()
      for (const part of parts) {
        ctx.filter = part.light !== undefined && part.light < 1 ? `brightness(${part.light})` : 'none'
        paintPart(ctx, floor, pictures, trail, part, px)
      }
      ctx.restore()
    }
    paintBox(ctx, bodyAt, box, px)
    if (!playing) {
      ctx.strokeStyle = '#58c4a8'
      ctx.lineWidth = 2
      ctx.setLineDash([5, 5])
      ctx.beginPath()
      ctx.moveTo(...footAt)
      ctx.lineTo(...nextAt)
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (line.current) strokeWay(ctx, floor, line.current, false, '#f2c94c', 4)
  }
  useLayoutEffect(paint)
  useFrames(playing, (dt) => {
    if (!now) return
    now.late += dt / 1000
    while (now.late >= TICK) { step(now); now.late -= TICK }
    if (now.gone >= now.end && settled(walker, stride, now.gait, open)) {
      setPlaying(false)
      if (!road || now.end < whole) say('장애물에 막혀 멈췄습니다')
    }
    redraw()
  })

  const press = (event: ReactPointerEvent): void => {
    if (playing) { setPlaying(false); return }
    const area = event.currentTarget.getBoundingClientRect()
    if (nearBox(event.clientX - area.left, event.clientY - area.top, bodyAt, box, px)) return
    drawLine(event, floor, {
      line: (points) => { line.current = points; redraw() },
      short: () => say('길을 조금 더 길게 그려 주세요'),
      road: (points) => {
        if (!openSeen(points[0])) { say('장애물 밖에서부터 그려 주세요'); return }
        fresh.current = true
        onRoad({ points, closed: false })
      },
      press: (at) => {
        const here = cellAt(flat(at, quarter), cell, quarter), kept = blocks.filter((block) => !sameCell(block, here))
        if (kept.length < blocks.length) { onBlocks(kept); return }
        if (now && sameCell(cellAt(now.gait.at, cell, quarter), here) || road && sameCell(cellAt(onRoadAt(start), cell, quarter), here)) { say('몸이 서 있거나 길이 시작하는 칸에는 놓을 수 없습니다'); return }
        onBlocks([...blocks, here])
      },
    })
  }
  const withStride = (current: CharacterSettings, value: number): CharacterSettings => setTrail(current, trail, { stride: Math.min(most, value) })
  const set = Math.min(stride, most)
  /** From where a drawn road starts, which is never closed; on the plain one from behind the last closed cell. */
  const again = (): void => { if (now) walkTo(road ? start : now.begin); setPlaying(true) }
  const play = (): void => { if (!playing && now && now.gone >= now.end) again(); else setPlaying(!playing) }

  return <>
    <canvas ref={canvas} className="cs-canvas cs-road" data-playing={playing || undefined} role="img" aria-label="이동 미리보기, 빈 바닥을 끌면 길을 그리고 누르면 장애물을 놓습니다" onPointerDown={press} />
    {!playing && <>
      <button type="button" className="cs-grip-jump cs-handle cs-tail" style={{ left: nextAt[0], top: nextAt[1] }} aria-label={`다음에 디딜 자리, 보폭 ${set}px, 끌어서 바꾸기`}
        onPointerDown={(event) => pull(event, (current, dx, dy) => withStride(current, Math.min(set, here) + (dx * cos + dy * sin) / (cos * cos + sin * sin) / px))}
        onKeyDown={arrowKeys((dx, dy) => commit((current) => withStride(current, set + (dx || -dy))))} />
      <div className="cs-jump-chip" style={{ left: inside(nextAt[0] + over * sin * 34, 70, size.width), top: inside(nextAt[1] - over * cos * 26, 20, size.height - BOTTOM) }}>
        <StageNumber text={`보폭 ${set}px${set > here ? ` · 이쪽으로는 ${here}px까지 닿음` : set === most ? ' · 다리가 닿는 끝' : ''}`} value={set} label="보폭" plain={settings.trail?.stride === undefined} onValue={(value) => commit((current) => withStride(current, value))} /></div>
    </>}
    <HitCorners trail={trail} settings={settings} floor={floor} at={bodyAt} px={px} textY={bodyAt[1] + Math.max(box[3] * px, tall * zoom) + 24} pull={pull} commit={commit} onTake={() => setPlaying(false)} />
    {!road && !playing && !line.current && !blocks.length && <span className="cs-road-hint" style={{ left: floor.middle[0], top: floor.middle[1] }}>빈 바닥을 끌면 그 길을 걷고, 누르면 장애물이 놓입니다</span>}
    <div className="cs-keys cs-jump" role="group" aria-label="이동 미리보기">
      <div>
        <Button icon={<Icon name={playing ? 'pause' : 'play'} />} onClick={play}>{playing ? '멈추기' : '움직이기'}</Button>
        <Button onClick={again}>처음부터</Button>
        <Button disabled={!road} onClick={() => onRoad(null)}>기본 길</Button>
        <Button disabled={!blocks.length} onClick={() => onBlocks([])}>장애물 치우기</Button>
        <Button disabled={!trailChosen(settings, trail)} onClick={() => commit((current) => plainTrail(current, trail))}>처음 값으로</Button>
      </div>
      <div role="group" aria-label="게임에서 움직이는 방식">
        <Button pressed={!on} onClick={(event) => { if (on) onTurn(false, event.currentTarget) }}>기본 동작</Button>
        <Button pressed={on} onClick={(event) => { if (!on) onTurn(true, event.currentTarget) }}>{trailWay(trail)}</Button>
      </div>
    </div>
  </>
}
