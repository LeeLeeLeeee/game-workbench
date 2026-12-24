import { useEffect, useRef, useState } from 'react'
import type { CombatBox, CombatView } from '../../../shared/play/types'
import { boxForBody, paintedReach } from '../../../shared/skillStage'
import { motionMs } from '../../../shared/characterStage'
import { isBasePicture } from '../../../shared/animation'
import { idleMotion } from '../../../shared/motionUse'
import type { CharacterView, MotionView } from '../../../shared/types'
import { itemHandFrame, type ItemHold } from '../../../shared/weapon'
import { dataUrlToBlob, readPixels } from '../sprite'
import { solesOf, type Sole } from './footprints'

/** One motion ready to draw: where its painted pixels are in any frame, and the row its feet stand on. */
export interface Art {
  motion: MotionView
  bitmap: ImageBitmap
  ms: number[]
  box: { x0: number; y0: number; x1: number; y1: number }
  feet: number
  /** Per frame, where feet stand on the floor: from this column up to that one. */
  soles: Sole[][]
}
export interface CharacterArt {
  view: CharacterView
  scale: number
  all: ReadonlyMap<string, Art>
  base: Art
  /** Above the feet, and from the middle to the farther side of any motion, in game px. */
  tall: number
  half: number
  shadow: { rx: number; ry: number }
}

function painted(data: Uint8ClampedArray | null, bitmap: ImageBitmap, motion: MotionView): Art['box'] {
  const { frameWidth, frameHeight, frameCount } = motion.sheet
  const box = { x0: frameWidth, y0: frameHeight, x1: 0, y1: 0 }
  for (let y = 0; data && y < Math.min(frameHeight, bitmap.height); y++) {
    for (let x = 0; x < Math.min(frameWidth * frameCount, bitmap.width); x++) {
      if (data[(y * bitmap.width + x) * 4 + 3] === 0) continue
      const at = x % frameWidth
      if (at < box.x0) box.x0 = at
      if (at >= box.x1) box.x1 = at + 1
      if (y < box.y0) box.y0 = y
      box.y1 = y + 1
    }
  }
  return box.x1 > box.x0 ? box : { x0: 0, y0: 0, x1: frameWidth, y1: frameHeight }
}

/** The same ellipse the game draws: from how wide the lowest quarter of the base picture is painted. */
function shadowOf(base: Art, scale: number): CharacterArt['shadow'] {
  const { box, bitmap, motion } = base
  const data = readPixels(bitmap)
  let left = Infinity, right = -Infinity
  for (let y = Math.floor(box.y1 - (box.y1 - box.y0) / 4); data && y < box.y1; y++) {
    for (let x = 0; x < motion.sheet.frameWidth; x++) {
      if (data[(y * bitmap.width + x) * 4 + 3] > 0) { left = Math.min(left, x); right = Math.max(right, x + 1) }
    }
  }
  const rx = Math.max(4, Math.round(Math.max(0, right - left) * 0.6)) * scale
  return { rx, ry: Math.max(2, Math.round(rx * 0.28)) }
}

export const basePicture = <T extends { name: string; sheet: { frameCount: number } }>(motions: readonly T[]): T | undefined =>
  motions.find((motion) => motion.sheet.frameCount === 1 && isBasePicture(motion.name))

/** The box a new close attack starts with: as large as the body its motion draws. */
export function attackBoxOf(art: CharacterArt | null, motion: string, view: CombatView): CombatBox | undefined {
  const drawn = art?.all.get(motion)
  if (!art || !drawn) return undefined
  return boxForBody(paintedReach(drawn.box, drawn.motion.sheet.frameWidth, drawn.feet, art.scale), view)
}

/** Where a new shot leaves, from the feet in game px: the hand on this cut, else the middle of the body, or of the
 * other side's body when that is lower (`theirs`): side shots fly level. */
export function shotStartOf(art: CharacterArt | null, motion: string, cut: number, hold?: ItemHold, theirs = Infinity): { x: number; y: number } | undefined {
  if (!art) return undefined
  const drawn = art.all.get(motion), hand = itemHandFrame(drawn?.motion.hand, cut, hold)
  if (!drawn || !hand) return { x: 0, y: -Math.min(art.tall / 2, theirs) }
  return { x: (hand.at[0] + 0.5 - drawn.motion.sheet.frameWidth / 2) * art.scale, y: (hand.at[1] + 0.5 - drawn.feet) * art.scale }
}

async function artOf(view: CharacterView): Promise<CharacterArt | null> {
  const loaded = await Promise.all(view.motions.map(async (motion): Promise<Art | null> => {
    const bitmap = await createImageBitmap(dataUrlToBlob(motion.sheet.image), { colorSpaceConversion: 'none' }).catch(() => null)
    if (!bitmap) return null
    const data = readPixels(bitmap), box = painted(data, bitmap, motion), feet = motion.groundY ?? motion.sheet.frameHeight
    return { motion, bitmap, ms: motionMs(motion), box, feet, soles: solesOf(data, bitmap.width, motion.sheet, Math.min(feet, box.y1 - 1)) }
  }))
  const list = loaded.filter((item) => item !== null)
  const standing = basePicture(view.motions) ?? idleMotion(view.motions) ?? view.motions[0]
  const base = list.find(({ motion }) => motion === standing) ?? list[0]
  if (!base) return null
  const scale = view.gameScale ?? 1
  const half = Math.max(...list.map(({ motion, box }) => Math.max(motion.sheet.frameWidth / 2 - box.x0, box.x1 - motion.sheet.frameWidth / 2)))
  return { view, scale, base, all: new Map(list.map((item) => [item.motion.name, item])),
    tall: Math.max(8, base.feet - base.box.y0) * scale, half: half * scale, shadow: shadowOf(base, scale) }
}

/** The pictures of the hands on a body, by name. */
export function useHandArts(gameId: string, names: readonly string[]): ReadonlyMap<string, CharacterArt> {
  const [arts, setArts] = useState<ReadonlyMap<string, CharacterArt>>(new Map())
  const wanted = [...new Set(names)].sort().join('/')
  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      const loaded = await Promise.all(wanted.split('/').filter(Boolean).map(async (name) => {
        const view = await window.wb.getCharacter(gameId, name).catch(() => null)
        return view && artOf(view)
      }))
      if (alive) setArts(new Map(loaded.filter((art) => art !== null).map((art) => [art.view.name, art])))
    }
    void load()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'assets') void load() })
    return () => { alive = false; off() }
  }, [gameId, wanted])
  return arts
}

export function useCharacterArt(view: CharacterView | null): CharacterArt | null {
  const [art, setArt] = useState<CharacterArt | null>(null)
  useEffect(() => {
    if (!view) return
    let alive = true
    void artOf(view).then((next) => { if (alive && next) setArt(next) })
    return () => { alive = false }
  }, [view])
  return art?.view.name === view?.name ? art : null
}

/** One frame of a motion, cropped to what is painted: the middle one unless `cut` says which. */
export function MotionThumb({ art, cut, width, height }: { art: Art | undefined | null; cut?: number; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    ctx.canvas.width = width * dpr
    ctx.canvas.height = height * dpr
    if (!art) return
    const { box, motion, bitmap } = art
    const w = box.x1 - box.x0, h = box.y1 - box.y0
    const fit = Math.min(ctx.canvas.width / w, ctx.canvas.height / h)
    const scale = fit >= 1 ? Math.floor(fit) : fit
    ctx.imageSmoothingEnabled = scale < 1
    const frame = cut ?? Math.floor((motion.sheet.frameCount - 1) / 2)
    ctx.drawImage(bitmap, frame * motion.sheet.frameWidth + box.x0, box.y0, w, h,
      Math.round((ctx.canvas.width - w * scale) / 2), Math.round(ctx.canvas.height - h * scale), Math.round(w * scale), Math.round(h * scale))
  }, [art, cut, width, height])
  return <canvas ref={canvas} aria-hidden="true" style={{ width, height }} />
}
