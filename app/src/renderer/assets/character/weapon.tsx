import { useEffect, useRef } from 'react'
import type { CharacterView, WeaponItem } from '../../../shared/types'
import { WEAPON_POSES, handFrames, type HandFrame, type WeaponPose } from '../../../shared/weapon'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { smoothSheet, dataUrlToBlob, drawEquipped, readPixels } from '../sprite'
import type { Art } from './characterArt'

export interface Weapon { item: WeaponItem; bitmap: ImageBitmap }
export const weaponName = ({ item }: Weapon): string => item.displayName ?? item.name

/** The game's weapons with their pictures, and the one this character holds in previews only. */
export function useWeapons(gameId: string, character: string) {
  const { data, reload } = useWorkbenchQuery(async (wb) => {
    const [items, { previewOnly }] = await Promise.all([wb.weaponItems(gameId), wb.equipment(gameId)])
    const all = await Promise.all(items.map(async (item): Promise<Weapon | null> => {
      const view = await wb.getCharacter(gameId, item.name).catch(() => null)
      const sheet = view?.motions.find(({ file }) => file === `${item.dir}/${item.poseSet.sheet}`)?.sheet
      const bitmap = sheet && await createImageBitmap(dataUrlToBlob(sheet.image), { colorSpaceConversion: 'none' }).catch(() => null)
      return bitmap ? { item, bitmap } : null
    }))
    return { items, all: all.filter((weapon) => weapon !== null), previewOnly }
  }, [gameId], { gameId, scopes: ['assets', 'settings'] })
  return { items: data?.items ?? null, all: data?.all ?? [], reload,
    previewOnly: data && Object.hasOwn(data.previewOnly, character) ? data.previewOnly[character] : undefined }
}

export const handsOf = (view: CharacterView, motion: string, weapon: Weapon | undefined): (HandFrame | null)[] => {
  const found = view.motions.find(({ name }) => name === motion)
  return handFrames(found?.hand, found?.sheet.frameCount ?? 0, weapon?.item.hold)
}

/** The weapon in a frame drawn at 0,0. Its grip lies on the hand, and it is smooth when it or the body is, as held.gd draws it. */
export function drawWeapon(ctx: CanvasRenderingContext2D, { item, bitmap }: Weapon, { at, pose }: HandFrame): void {
  const { cell, grip } = item.poseSet.poses[pose]
  ctx.save()
  smoothSheet(ctx, item)
  ctx.drawImage(bitmap, cell * item.size, 0, item.size, item.size, at[0] - grip[0], at[1] - grip[1], item.size, item.size)
  ctx.restore()
}

function useThumb(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    ctx.canvas.width = width * dpr
    ctx.canvas.height = height * dpr
    draw(ctx)
  })
  return <canvas ref={canvas} aria-hidden="true" style={{ width, height }} />
}
const fit = (ctx: CanvasRenderingContext2D, w: number, h: number): number => {
  const scale = Math.min(ctx.canvas.width / w, ctx.canvas.height / h)
  ctx.imageSmoothingEnabled = scale < 1
  return scale >= 1 ? Math.floor(scale) : scale
}

/** Where one pose is painted on the sheet: x, y, width and height. */
function painted({ item: { size }, bitmap }: Weapon, pose: WeaponPose): [number, number, number, number] {
  const from = WEAPON_POSES.indexOf(pose) * size, data = readPixels(bitmap)
  let [x0, y0, x1, y1] = [from + size, size, from, 0]
  for (let y = 0; data && y < size; y++) for (let x = from; x < from + size; x++) {
    if (data[(y * bitmap.width + x) * 4 + 3] === 0) continue
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = y + 1
  }
  return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : [from, 0, size, size]
}

export function WeaponThumb({ weapon, pose = 'held', size }: { weapon: Weapon; pose?: WeaponPose; size: number }) {
  return useThumb(size, size, (ctx) => {
    const [x, y, w, h] = painted(weapon, pose), scale = fit(ctx, w, h)
    smoothSheet(ctx, weapon.item)
    ctx.drawImage(weapon.bitmap, x, y, w, h, Math.round((ctx.canvas.width - w * scale) / 2), Math.round((ctx.canvas.height - h * scale) / 2), w * scale, h * scale)
  })
}

/** One cut of a motion with the weapon in its hand and a mark on the hand. */
export function HandCut({ art, cut, hand, weapon, size }: { art: Art; cut: number; hand: HandFrame | null; weapon: Weapon; size: number }) {
  return useThumb(size, size, (ctx) => {
    const { box, bitmap, motion: { sheet: { frameWidth, frameHeight } } } = art
    const scale = fit(ctx, box.x1 - box.x0, box.y1 - box.y0)
    ctx.translate(Math.round((ctx.canvas.width - (box.x1 - box.x0) * scale) / 2) - box.x0 * scale, Math.round((ctx.canvas.height - (box.y1 - box.y0) * scale) / 2) - box.y0 * scale)
    ctx.scale(scale, scale)
    smoothSheet(ctx, art.motion.sheet)
    drawEquipped(bitmap, true, hand?.layer,
      image => ctx.drawImage(image, cut * frameWidth, 0, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight),
      () => { if (hand) drawWeapon(ctx, weapon, hand) })
    if (!hand) return
    ctx.fillStyle = '#58c478'
    const dot = Math.max(1, 4 / scale)
    ctx.fillRect(hand.at[0] + 0.5 - dot / 2, hand.at[1] + 0.5 - dot / 2, dot, dot)
  })
}
