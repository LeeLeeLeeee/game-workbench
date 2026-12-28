import { useEffect, useMemo, useState } from 'react'
import type { MotionView } from '../../../shared/contracts/assets'
import type { RoomPropLayer } from '../../../shared/maker/propLayers'
import { roomActorFoot, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { bodyChoices } from './TalkBodies'

async function decode(motion: MotionView, flip: boolean): Promise<RoomPropLayer> {
  const { frameWidth: w, frameHeight: h, frameCount, image } = motion.sheet
  const source = new Image()
  source.src = image
  await source.decode()
  const canvas = document.createElement('canvas')
  canvas.width = w * frameCount
  canvas.height = h
  const context = canvas.getContext('2d')!
  if (flip) context.scale(-1, 1)
  for (let i = 0; i < frameCount; i++) context.drawImage(source, i * w, 0, w, h, flip ? -(i + 1) * w : i * w, 0, w, h)
  const data = new Uint8Array(context.getImageData(0, 0, canvas.width, h).data.buffer)
  return { sheet: { width: canvas.width, height: h, data }, cellWidth: w, cellHeight: h, columns: frameCount,
    durations: motion.durations ?? Array<number>(frameCount).fill(100), blend: 'normal', x: 0, y: 0 }
}

type Request = [string, string, boolean]
type Idle = { layer: RoomPropLayer; ground?: number }

// Load only chosen sheets. Moving or copying a character keeps its decoded picture.
export function useRoomIdles(gameId: string, map: RoomPlacement, room: RoomSnapshot) {
  const keys = useMemo(() => map.actors.map(a => a.idleMotion && JSON.stringify([a.asset, a.idleMotion, a.facing === 'left'])), [map.actors])
  const requests = JSON.stringify([...new Set(keys.filter(Boolean))].sort())
  const [pictures, set] = useState(new Map<string, Idle>())
  useEffect(() => {
    let active = true
    const selected: string[] = JSON.parse(requests)
    const next = new Map<string, Idle>()
    if (!selected.length) {
      set(next)
      return
    }
    const assets = new Map<string, ReturnType<typeof window.wb.getCharacter>>()
    void Promise.allSettled(selected.map(async key => {
      const [asset, name, flip]: Request = JSON.parse(key)
      const view = assets.get(asset) ?? window.wb.getCharacter(gameId, asset)
      assets.set(asset, view)
      const motion = bodyChoices(await view ?? undefined).find(m => m.name === name)
      if (!motion) return
      next.set(key, { layer: await decode(motion, flip), ground: motion.partRig?.groundY ?? motion.groundY })
    })).then(() => { if (active) set(next) })
    return () => { active = false }
  }, [gameId, requests, room])

  return useMemo(() => {
    let ordinal = 0
    return keys.map((key, index) => {
      if (!key) return
      const phase = ordinal++ * 0.38196601125 % 1 // Same spacing as RoomTalk.setup.
      const idle = pictures.get(key)
      const actor = map.actors[index], picture = room.actors[actor.asset]
      if (!idle || !picture) return
      const { layer, ground } = idle
      const [, foot] = roomActorFoot(map, actor.asset, picture.anchor)
      const extra = layer.cellWidth - picture.image.width
      const x = actor.facing === 'left' ? Math.floor(extra / 2) - extra : -Math.floor(extra / 2)
      const y = Object.hasOwn(map.feet, actor.asset) ? 0 : foot - (ground ?? foot)
      return { layers: [{ ...layer, x, y }], offsetMs: phase * layer.durations.reduce((a, b) => a + b, 0) }
    })
  }, [keys, map.actors, map.feet, room, pictures])
}
