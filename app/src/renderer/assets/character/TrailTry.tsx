import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { CharacterSettings } from '../../../shared/characterSettings'
import { TRAIL_BODIES, hitBox, plainTrail, setTrail, trailChosen } from '../../../shared/characterStage'
import type { SnakeTrail } from '../../../shared/snakeTrail'
import type { CharacterView } from '../../../shared/types'
import { Button, Icon } from '../../ui'
import { dataUrlToBlob } from '../sprite'
import { StageNumber, arrowKeys } from './pointer'
import { SWING_MS, drawnRoad, roadLength, roundRoad, swingLeft, tailTip, trailLength, trailPose, wayBehind, type Point, type Road } from './trailPath'
import { BOTTOM, HitCorners, TOP, drawLine, floorOf, inside, nearBox, onScreen, paintBox, paintFloor, strokeWay, useFrames, type Commit, type Pull } from './tryFloor'

export type Trail = Extract<NonNullable<CharacterView['trail']>, SnakeTrail>
type Pictures = Record<'head' | 'body' | 'tail', ImageBitmap>

/** 「이동 미리보기」: a snake seen from above follows its head round corners. Its length and where it is hit are pulled on it. */
export function TrailTry({ size, cell, trail, scale, speed, settings, road, onRoad, onTurn, commit, pull, say }: {
  size: { width: number; height: number }
  cell: number
  trail: Trail
  scale: number
  speed: number
  settings: CharacterSettings
  /** The way drawn here, from the middle of the stage; null goes round the plain one. It is neither saved nor among the steps back. */
  road: Road | null
  onRoad: (road: Road | null) => void
  /** Makes the game move it so, or no longer. */
  onTurn: (on: boolean, node: Element) => void
  commit: Commit
  pull: Pull
  say: (text: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [pictures, setPictures] = useState<Pictures | null>(null)
  const [playing, setPlaying] = useState(false)
  /** The handles go with the parts, so every move of the snake is a render. */
  const [, moved] = useState(0)
  const gone = useRef(0)
  /** The part of a sharp turn the head swung at the end of a road, after the snake stopped there by itself. */
  const stood = useRef(0)
  /** The line being drawn. */
  const line = useRef<Point[] | null>(null)
  /** A road just drawn is tried at once. */
  const fresh = useRef(false)
  const on = settings.trail?.enabled === true
  const count = settings.trail?.count ?? trail.count, box = hitBox(settings, trail)

  const { head, body, tail } = trail.images
  useEffect(() => {
    let alive = true
    const read = (image: string): Promise<ImageBitmap> => createImageBitmap(dataUrlToBlob(image), { colorSpaceConversion: 'none' })
    setPictures(null)
    void Promise.all([read(head), read(body), read(tail)]).then(([head, body, tail]) => { if (alive) setPictures({ head, body, tail }) },
      () => { if (alive) say('뱀 그림을 열지 못했습니다') })
    return () => { alive = false }
  }, [head, body, tail])

  const unit = Math.max(cell, trail.head.height * scale)
  const floor = floorOf(size, cell, unit), { zoom, half } = floor
  const plain = useMemo(() => roundRoad(size.width * 0.62 / zoom, Math.max(unit, (size.height - TOP - BOTTOM) * 0.56 / zoom)), [size.width, size.height, zoom, unit])
  const way = road ?? plain, whole = roadLength(way)
  const start = road?.lead ? roadLength({ points: road.points.slice(0, road.lead + 1), closed: false }) : 0
  /** Where the plain road shows a body round its first corner. */
  const rest = road ? whole : Math.min(whole, plain.points[0][1] * 2 + trailLength(trail, trail.count, scale) * 0.6)
  useLayoutEffect(() => {
    if (fresh.current || !road) stood.current = 0
    gone.current = fresh.current ? start : rest
    setPlaying(fresh.current)
    fresh.current = false
    moved((count) => count + 1)
  }, [road, plain])

  const behind = (bodies: number): Point[] => wayBehind(way, gone.current, trailLength(trail, bodies, scale))
  const poseOf = (bodies: number) => trailPose(trail, bodies, scale, behind(bodies), stood.current)
  const parts = poseOf(count), headAt = onScreen(floor, parts[parts.length - 1].at), tip = tailTip(trail, scale, parts), tipAt = onScreen(floor, tip)
  const px = scale * zoom

  const paint = (): void => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || size.width === 0) return
    paintFloor(ctx, floor, way)
    if (pictures) for (const { part, on, at, angle, long } of parts) {
      const [x, y] = onScreen(floor, at)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      ctx.scale(px * long, px)
      ctx.imageSmoothingEnabled = px < 1
      ctx.drawImage(pictures[part], -on[0], -on[1])
      ctx.restore()
    }
    paintBox(ctx, headAt, box, px)
    if (line.current) strokeWay(ctx, floor, line.current, false, '#f2c94c', 4)
  }
  useLayoutEffect(paint)
  useFrames(playing, (dt) => {
    const ended = road !== null && gone.current >= whole
    if (ended) stood.current += dt / SWING_MS
    else gone.current += speed * dt / 1000
    if (road && gone.current >= whole) {
      gone.current = whole
      if (swingLeft(trail, scale, behind(count)) <= stood.current) setPlaying(false)
    }
    moved((count) => count + 1)
  })

  const drawRoad = (event: ReactPointerEvent): void => {
    if (playing) { setPlaying(false); return }
    const area = event.currentTarget.getBoundingClientRect()
    if (nearBox(event.clientX - area.left, event.clientY - area.top, headAt, box, px)) return
    drawLine(event, floor, {
      line: (points) => { line.current = points; moved((count) => count + 1) },
      short: () => say('길을 조금 더 길게 그려 주세요'),
      road: (points) => {
        fresh.current = true
        onRoad(drawnRoad(points, trailLength(trail, TRAIL_BODIES.max, scale), half))
      },
    })
  }
  const withCount = (current: CharacterSettings, bodies: number): CharacterSettings => setTrail(current, trail, { count: bodies })
  /** As many bodies as bring the end of the tail to the pointer, one more or less at a time: where the way crosses itself the tail stays on its own stretch. */
  const pullTail = (event: ReactPointerEvent): void => {
    setPlaying(false)
    const ends = Array.from({ length: TRAIL_BODIES.max + 1 }, (_, bodies) => bodies < TRAIL_BODIES.min ? null : tailTip(trail, scale, poseOf(bodies)))
    let bodies = count
    pull(event, (current, dx, dy) => {
      const far = (at: number): number => { const end = ends[at]; return end ? Math.hypot(end[0] - tip[0] - dx / zoom, end[1] - tip[1] - dy / zoom) : Infinity }
      while (far(bodies + 1) < far(bodies)) bodies++
      while (far(bodies - 1) < far(bodies)) bodies--
      return withCount(current, bodies)
    })
  }
  const again = (): void => { gone.current = start; stood.current = 0; moved((count) => count + 1); setPlaying(true) }
  const play = (): void => { if (road && gone.current >= whole) again(); else setPlaying(!playing) }
  /** The number stands past the end of the tail, on the stage. */
  const { angle } = parts.find(({ part }) => part === 'tail') ?? parts[0]

  return <>
    <canvas ref={canvas} className="cs-canvas cs-road" data-playing={playing || undefined} role="img" aria-label="이동 미리보기, 빈 바닥을 끌면 길을 그립니다" onPointerDown={drawRoad} />
    <button type="button" className="cs-grip-jump cs-handle cs-tail" style={{ left: tipAt[0], top: tipAt[1] }} aria-label={`꼬리, 몸통 ${count}마디, 끌어서 바꾸기`}
      onPointerDown={pullTail} onKeyDown={arrowKeys((dx, dy) => { setPlaying(false); commit((current) => withCount(current, count + (dx || -dy))) })} />
    <div className="cs-jump-chip" style={{ left: inside(tipAt[0] - Math.cos(angle) * 58, 50, size.width), top: inside(tipAt[1] - Math.sin(angle) * 34, 20, size.height - BOTTOM) }}>
      <StageNumber text={`몸통 ${count}마디`} value={count} label="몸통 수" plain={settings.trail?.count === undefined} onValue={(value) => commit((current) => withCount(current, value))} /></div>
    <HitCorners trail={trail} settings={settings} floor={floor} at={headAt} px={px} pull={pull} commit={commit} onTake={() => setPlaying(false)} />
    {!road && !playing && !line.current && <span className="cs-road-hint" style={{ left: floor.middle[0], top: floor.middle[1] }}>빈 바닥을 끌면 그 길을 따라가 봅니다</span>}
    <div className="cs-keys cs-jump" role="group" aria-label="이동 미리보기">
      <div>
        <Button icon={<Icon name={playing ? 'pause' : 'play'} />} onClick={play}>{playing ? '멈추기' : '움직이기'}</Button>
        <Button onClick={again}>처음부터</Button>
        <Button disabled={!road} onClick={() => onRoad(null)}>기본 길</Button>
        <Button disabled={!trailChosen(settings, trail)} onClick={() => commit((current) => plainTrail(current, trail))}>처음 크기로</Button>
      </div>
      <div role="group" aria-label="게임에서 움직이는 방식">
        <Button pressed={!on} onClick={(event) => { if (on) onTurn(false, event.currentTarget) }}>기본 동작</Button>
        <Button pressed={on} onClick={(event) => { if (!on) onTurn(true, event.currentTarget) }}>지나온 길 따라가기</Button>
      </div>
    </div>
  </>
}
