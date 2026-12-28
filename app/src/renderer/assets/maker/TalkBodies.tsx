import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CharacterView, DirectionSet, MotionView } from '../../../shared/contracts/assets'
import { roomActorFoot, type roomFrame, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { compositeRoomImage, roomImage } from '../../../shared/maker/roomGround'
import { scaleRoomSprite } from '../../../shared/maker/roomLight'
import { directionChoice } from '../../../shared/motionUse'
import { frameAt } from '../../../shared/play/combatPrimitives'

export type Role = 'heroMotion' | 'speakerMotion'
type Actor = RoomPlacement['actors'][number]
type Frame = ReturnType<typeof roomFrame>

export function useBodies(gameId: string, hero: string | undefined, speaker: string) {
  const [bodies, set] = useState<Record<string, CharacterView>>({})
  useEffect(() => {
    let active = true
    const names = [...new Set(hero ? [hero, speaker] : [speaker])]
    void Promise.all(names.map(name => window.wb.getCharacter(gameId, name).catch(() => null))).then(views => {
      if (active) set(Object.fromEntries(views.flatMap((view, i) => view ? [[names[i], view]] : [])))
    })
    return () => { active = false }
  }, [gameId, hero, speaker])
  return bodies
}

export function bodyChoices(view?: CharacterView) {
  return view?.motions.filter(m => !m.unregistered && m.hasVisibleFrames && !m.dir && m.name !== '기준그림') ?? []
}

// As Directions.sector: in a quarter view the first sector starts at the south-east diagonal.
export function talkDirection(dx: number, dy: number, set: DirectionSet, roomView: RoomPlacement['view']) {
  const quarter = set === 'quarter'
  if (quarter && roomView === 'quarter' && Math.abs(dy) <= Math.abs(dx) * 0.25) return dx < 0 ? 'sw' : 'se'
  const sector = Math.atan2(dy, dx) / (Math.PI / 2) - (quarter ? 0.5 : 0)
  const order = quarter ? ['se', 'sw', 'nw', 'ne'] as const : ['e', 's', 'w', 'n'] as const
  return order[(4 + Math.sign(sector) * Math.round(Math.abs(sector))) % 4]
}

function facing(view: CharacterView, motion: MotionView, actor: Actor, dx: number, dy: number, roomView: RoomPlacement['view']) {
  const directions = view.directions
  if (roomView === 'side' || !directions || (!dx && !dy)) return { motion, flip: dx || dy ? dx < 0 : actor.facing === 'left' }
  const direction = talkDirection(dx, dy, directions.set, roomView)
  return directionChoice(view.motions.filter(m => !m.unregistered && m.hasVisibleFrames), motion, directions, direction, false, dx < 0)
}

export function bodyPose(map: RoomPlacement, room: RoomSnapshot, frame: Frame, view: CharacterView | undefined, who: Actor, other: Actor | undefined, name: string) {
  const original = bodyChoices(view).find(m => m.name === name)
  const picture = room.actors[who.asset]
  if (!view || !original || !picture) return
  // As in Pose.begin, face the other sprite after the floor has lifted it.
  const point = (actor: Actor) => frame.sprites.find(s => s.kind === 'actor' && map.actors[s.index] === actor)?.screenAt ?? actor.at
  const [x, y] = point(who), [ox, oy] = other ? point(other) : [x, y]
  const { motion, flip } = facing(view, original, who, ox - x, oy - y, map.view)
  const [ax, ay] = roomActorFoot(map, who.asset, picture.anchor)
  const anchor = ax + Math.floor((motion.sheet.frameWidth - picture.image.width) / 2)
  const ground = Object.hasOwn(map.feet, who.asset) ? ay : motion.partRig?.groundY ?? motion.groundY ?? ay
  return { motion, flip, ground, anchor, picture }
}

export function TalkBodies({ map, room, frame, actor, hero, bodies, heroMotion, speakerMotion, sx, sy, loop, standing }: {
  map: RoomPlacement; room: RoomSnapshot; frame: Frame; actor: Actor; hero?: Actor; bodies: Record<string, CharacterView>
  heroMotion?: string; speakerMotion?: string; loop?: boolean; standing?: boolean; sx: number; sy: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [width, height] = room.viewport
  useLayoutEffect(() => {
    const context = ref.current!.getContext('2d')!
    const poses = new Map<Frame['sprites'][number], (ms: number) => number>()
    const pending: Promise<void>[] = []
    function pose(who: Actor | undefined, other: Actor | undefined, name?: string) {
      if (!who || !name) return
      const action = bodyPose(map, room, frame, bodies[who.asset], who, other, name)
      const sprite = frame.sprites.find(s => s.kind === 'actor' && map.actors[s.index] === who)
      if (!action || !sprite) return
      const { motion, flip, ground, anchor, picture } = action
      const { frameWidth: w, frameHeight: h, frameCount } = motion.sheet
      const image = new Image()
      image.src = motion.sheet.image
      const durations = motion.durations ?? Array<number>(frameCount).fill(100)
      const repeat = loop && motion.loop !== false
      const period = durations.reduce((a, b) => a + b, 0)
      const x = Math.round(sprite.screenAt[0] - (flip ? w - anchor : anchor) * sprite.scale) - sx
      const y = Math.round(sprite.screenAt[1] - ground * sprite.scale) - sy
      pending.push(image.decode().then(() => {
        poses.set(sprite, ms => {
          const start = repeat && period ? Math.floor(ms / period) * period : 0
          const cut = frameAt(ms - start, durations)
          context.save()
          context.imageSmoothingEnabled = picture.display === 'smooth'
          context.translate(x + (flip ? Math.round(w * sprite.scale) : 0), y)
          if (flip) context.scale(-1, 1)
          context.drawImage(image, cut * w, 0, w, h, 0, 0, Math.round(w * sprite.scale), Math.round(h * sprite.scale))
          context.restore()
          return !repeat && cut === frameCount - 1 || frameCount === 1 ? Infinity : start + durations.slice(0, cut + 1).reduce((a, b) => a + b, 0)
        })
      }).catch(() => {}))
    }
    pose(hero, actor, heroMotion)
    pose(actor, standing ? undefined : hero, speakerMotion)
    let active = true, timer = 0
    // Cache only the visible layers either side of the two actors, preserving their depth.
    function start() {
      if (!active) return
      const draw: ((ms: number) => number)[] = []
      let layer = roomImage(width, height)
      compositeRoomImage(layer, frame.ground, -sx, -sy)
      function flush() {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(layer.data), width, height), 0, 0)
        draw.push(() => { context.drawImage(canvas, 0, 0); return Infinity })
      }
      for (const sprite of frame.sprites) {
        const play = poses.get(sprite)
        if (play) {
          flush()
          draw.push(play)
          layer = roomImage(width, height)
          continue
        }
        const { x, y, prop, width: w, height: h } = sprite
        if (x + w <= sx || y + h <= sy || x >= sx + width || y >= sy + height) continue
        compositeRoomImage(layer, scaleRoomSprite(prop.image, w, h, prop.display), x - sx, y - sy)
      }
      flush()
      const began = performance.now()
      function paint() {
        const ms = performance.now() - began
        context.clearRect(0, 0, width, height)
        const next = Math.min(...draw.map(fn => fn(ms)))
        if (Number.isFinite(next)) timer = window.setTimeout(paint, Math.ceil(next - ms))
      }
      paint()
    }
    void Promise.all(pending).then(start)
    return () => { active = false; window.clearTimeout(timer) }
  }, [actor, hero, map, room, frame, bodies, heroMotion, speakerMotion, width, height, sx, sy, loop, standing])
  return <canvas ref={ref} width={width} height={height} />
}
