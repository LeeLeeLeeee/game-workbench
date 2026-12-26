import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { z } from 'zod'
import { findSkillMotion, parseSkill, type SkillFile } from '../../shared/playAssets'
import type { SkillBoxFrame, SkillBoxParts, SkillBoxPartsResult, SkillBoxProposalInput, SkillBoxProposalResult } from '../../shared/skillAgentTools'
import type { CombatBox } from '../../shared/combat'
import { MAX_BOX } from '../../shared/play/types'
import type { MotionView } from '../../shared/contracts/assets'
import { weaponItem } from '../assets/equipment'
import { readAssetLayout } from '../assets/layout'
import { registrationBytes } from '../assets/registrationOutput'
import { getCharacter } from '../assets/scan'
import { assetFile } from '../assets/transfer'
import { makeDir } from '../productionFiles'

const partId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const coord = z.tuple([z.number().int(), z.number().int()])
const rigInfo = z.object({ canvas: coord, base_tag: partId, ground_y: z.number().int(), facing: z.enum(['left', 'right']).optional(),
  symbols: z.record(z.string(), z.string()) })
const poses = z.object({ frames: z.array(z.object({ parts: z.array(z.object({ part: partId, variant: partId, pos: coord })) })) })
const tileInfo = z.object({ rows: z.array(z.string()), ref: coord })
const seal = z.object({ motion: z.string() })
const checksum = z.object({ pngSha256: z.string() })
type Rig = { dir: string; info: z.infer<typeof rigInfo>; poses: z.infer<typeof poses>['frames'] }
type Point = [number, number]

const digest = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')
function directories(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(dir, d.name)) : []
}
function json<T>(game: string, path: string, schema: z.ZodType<T>): T | undefined {
  const file = assetFile(game, path)
  if (!file) return undefined
  const value = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  return value.success ? value.data : undefined
}

// Only reuse a published rig when its exported sheet is the one displayed now.
function publishedRig(game: string, skill: SkillFile, pngHash: string, size: { frameWidth: number; frameHeight: number; frameCount: number }): Rig | null {
  const jobs = join(makeDir(game), '.animations', digest(skill.character).slice(0, 16))
  for (const job of directories(jobs)) {
    if (json(game, join(job, 'published.json'), seal)?.motion !== skill.motion ||
        json(game, join(job, 'request.json'), seal)?.motion !== skill.motion ||
        json(game, join(job, 'result.json'), checksum)?.pngSha256 !== pngHash) continue
    for (const dir of directories(join(job, 'parts-rig'))) {
      const info = json(game, join(dir, 'parts/parts.json'), rigInfo)
      if (!info || info.canvas[0] !== size.frameWidth || info.canvas[1] !== size.frameHeight) continue
      const frames = json(game, join(dir, 'motions', info.base_tag + '.json'), poses)?.frames
      if (frames?.length === size.frameCount) return { dir, info, poses: frames }
    }
  }
  return null
}

function registeredMotion(game: string, skill: SkillFile) {
  const parsed = parseSkill(skill)
  if (!parsed.ok) throw new Error(parsed.problems.join(' · '))
  const character = getCharacter(game, parsed.value.character)
  const motion = findSkillMotion(character?.motions, parsed.value.motion)
  if (!motion) throw new Error('스킬의 등록 동작을 찾지 못했습니다.')
  if (motion.sheet.frameCount > 256) throw new Error('256프레임 이하의 동작에서 상자를 제안할 수 있습니다.')
  return { skill: parsed.value, motion, scale: character?.gameScale ?? 1 }
}

/**
 * Boxes are found in the picture's own pixels around the feet; the game draws the character at its game scale but
 * judges boxes in world pixels (Godot, 공격 범위), so they are scaled to cover the scaled picture.
 */
function scaledBox(box: CombatBox | null, k: number): CombatBox | null {
  if (!box || k === 1) return box
  const x = Math.floor(box.x * k) || 0, y = Math.floor(box.y * k) || 0
  return { ...box, x, y, width: Math.max(1, Math.ceil((box.x + box.width) * k) - x), height: Math.max(1, Math.ceil((box.y + box.height) * k) - y) }
}
function scaledFrames(frames: SkillBoxFrame[], k: number): SkillBoxProposalResult {
  return { ok: true, frames: k === 1 ? frames : frames.map(({ frame, attack, hurt, ground }) => ({
    frame, attack: scaledBox(attack, k), hurt: scaledBox(hurt, k), ground: { ...ground, x: Math.round(ground.x * k) || 0, y: Math.round(ground.y * k) || 0 }
  })) }
}

function source(game: string, skill: SkillFile) {
  const { skill: parsed, motion, scale } = registeredMotion(game, skill)
  const file = assetFile(game, motion.file)
  if (!file) throw new Error('스킬의 등록 동작을 찾지 못했습니다.')
  const png = readFileSync(file)
  const pngHash = digest(png)
  const layout = readAssetLayout(dirname(file), registrationBytes(game, join(dirname(motion.file), 'asset.json'))).motions[motion.name]
  const { frameWidth, frameHeight, frameCount } = motion.sheet
  const partRig = layout?.partRigSheetSha256 === pngHash && layout.frameWidth === frameWidth &&
    layout.frameHeight === frameHeight && layout.frameCount === frameCount ? layout.partRig : undefined
  const rig = partRig ? null : publishedRig(game, parsed, pngHash, motion.sheet)
  const imported = partRig?.frames.flatMap(({ parts }) => parts) ?? []
  const labels = new Map(imported.map(({ id, name }) => [id, name || id]))
  const names = partRig ? [...labels.keys()].sort() : [...new Set(rig?.poses.flatMap(({ parts }) => parts.map(({ part }) => part)))].sort()
  const parts = names.map((id) => ({ id, label: labels.get(id) ?? (id === 'torso' ? '몸통' : id) }))
  const front = partRig ? [...new Set(imported.filter(({ tipBox }) => tipBox).map(({ id }) => id))] :
    names.filter((id) => /^leg1_(near|far)_lo$/.test(id))
  if (front.length > 0) parts.unshift({ id: 'front-tips', label: '앞다리 끝' })
  const weapon = names.find((id) => /weapon|sword|axe|blade|spear/.test(id) || /무기|칼|창/.test(labels.get(id) ?? ''))
  const limb = names.find((id) => /foot|hand|claw/.test(id) || (partRig && (/wrist/.test(id) || /손|발/.test(labels.get(id) ?? ''))))
  const body = partRig ? names.find((id) => /^(torso|chest|trunk|body)(?:_|$)/.test(id) || /몸통/.test(labels.get(id) ?? '')) : undefined
  const attackPart = weapon ?? (front.length ? 'front-tips' : limb ?? names[0] ?? '')
  const hurtPart = names.includes('torso') ? 'torso' : body ?? names[0] ?? ''
  const options: SkillBoxParts = { source: parts.length > 0 ? 'rig' : 'frames', parts, attackPart, hurtPart, currentHurtboxes: motion.hurtboxes ?? [] }
  return { png, partRig, rig: options.source === 'rig' ? rig : null, front, options, sheet: motion.sheet, groundY: motion.groundY, scale }
}

/** `areas`: with where each part is drawn, to press it on the picture. */
export function skillBoxParts(game: string, skill: SkillFile, areas = false): SkillBoxPartsResult {
  try {
    const found = source(game, skill), { options, front, sheet, scale, groundY } = found
    if (!areas || options.source !== 'rig') return { ok: true, parts: options }
    const pixels = partPixels(game, found)
    return { ok: true, parts: { ...options, areas: Object.fromEntries(options.parts.map(({ id }) => [id, Array.from({ length: sheet.frameCount }, (_, frame) =>
      scaledBox(bounds(pixels(frame, id === 'front-tips' ? front : [id], id === 'front-tips'), sheet.frameWidth, sheet.frameHeight, groundY), scale))])) } }
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}

function bounds(points: Point[], width: number, height: number, groundY?: number): CombatBox | null {
  if (!points.length) return null
  let [x, y] = points[0]
  let right = x + 1, bottom = y + 1
  for (const [px, py] of points) {
    x = Math.min(x, px); y = Math.min(y, py); right = Math.max(right, px + 1); bottom = Math.max(bottom, py + 1)
  }
  const box = { x: Math.round(x - width / 2), y: y - (groundY ?? height), width: right - x, height: bottom - y,
    ...(groundY === undefined ? {} : { groundY }) }
  if (Math.abs(box.x) > MAX_BOX || Math.abs(box.y) > MAX_BOX || box.width > MAX_BOX || box.height > MAX_BOX) {
    throw new Error(`그림의 범위가 상자로 저장할 수 있는 크기(${MAX_BOX}px)를 넘습니다.`)
  }
  return box
}

/** Where a part of the rig is drawn in one frame. */
function partPixels(game: string, { partRig, rig, sheet: { frameWidth: width, frameHeight: height } }: ReturnType<typeof source>) {
  const tiles = new Map<string, z.infer<typeof tileInfo>>()
  return function pixels(frame: number, ids: string[], attack: boolean): Point[] {
    if (partRig) return partRig.frames[frame].parts.filter(({ id }) => ids.includes(id)).flatMap((part): Point[] => {
      const { x, y, width, height } = (attack ? part.tipBox : undefined) ?? part.box
      return [[x, y], [x + width - 1, y + height - 1]]
    })
    if (!rig) return []
    return rig.poses[frame].parts.filter((p) => ids.includes(p.part)).flatMap(({ part, variant, pos }) => {
      const key = part + '.' + variant
      const tile = tiles.get(key) ?? json(game, join(rig.dir, 'parts', key + '.json'), tileInfo)
      if (!tile) throw new Error(`${part} 부위의 그림을 읽지 못했습니다.`)
      tiles.set(key, tile)
      const visible: Point[] = []
      for (const [y, row] of tile.rows.entries()) for (const [x, symbol] of [...row].entries()) {
        if (rig.info.symbols[symbol] !== 'transparent' && symbol !== '.') visible.push([x, y])
      }
      const distance = ([x, y]: Point): number => (x - tile.ref[0]) ** 2 + (y - tile.ref[1]) ** 2
      const end = visible.length && attack && /leg.*_lo$/.test(part)
        ? visible.reduce((a, b) => distance(a) >= distance(b) ? a : b) : null
      return (end ? visible.filter(([x, y]) => (x - end[0]) ** 2 + (y - end[1]) ** 2 <= 25) : visible)
        .map(([x, y]): Point => [x + pos[0], y + pos[1]])
        .filter(([x, y]) => x >= 0 && x < width && y >= 0 && y < height)
        .map(([x, y]): Point => [rig.info.facing === 'left' ? width - 1 - x : x, y])
    })
  }
}

function framePixels(png: PNG, frame: number, width: number, height: number, compare?: number): Point[] {
  const out: Point[] = []
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * png.width + frame * width + x) * 4
    if (!png.data[i + 3]) continue
    const j = compare === undefined ? -1 : (y * png.width + compare * width + x) * 4
    if (j < 0 || !png.data.subarray(i, i + 4).equals(png.data.subarray(j, j + 4))) out.push([x, y])
  }
  return out
}

function weaponBoxes(game: string, skill: SkillFile, motion: MotionView, itemName: string, scale: number, groundY?: number): SkillBoxProposalResult {
  const { hand, sheet } = motion
  if (!hand) throw new Error('이 동작에 무기를 붙일 손 정보가 없습니다.')
  const item = weaponItem(game, itemName)
  if (!item) throw new Error('자세 그림이 등록된 무기를 골라 주세요.')
  const bytes = registrationBytes(game, item.dir + '/' + item.poseSet.sheet)
  if (!bytes) throw new Error('무기 자세 그림을 읽지 못했습니다.')
  const png = PNG.sync.read(bytes)
  const cells = new Map<number, Point[]>()
  const frames = hand.frames.map((grip, frame) => {
    let attack = null
    if (grip && frame >= skill.activeStart && frame <= skill.activeEnd) {
      const pose = item.poseSet.poses[grip.pose]
      const pixels = cells.get(pose.cell) ?? framePixels(png, pose.cell, item.size, item.size)
      cells.set(pose.cell, pixels)
      const x = grip.at[0] - pose.grip[0], y = grip.at[1] - pose.grip[1]
      attack = bounds(pixels.map(([px, py]) => [x + px, y + py]), sheet.frameWidth, sheet.frameHeight, groundY)
    }
    return { frame, attack, hurt: null, ground: { frame, x: 0, y: 0 } }
  })
  return scaledFrames(frames, scale)
}

export function proposeSkillBoxes(game: string, { skill, attackPart, hurtPart }: SkillBoxProposalInput): SkillBoxProposalResult {
  try {
    if (typeof attackPart === 'object' && attackPart !== null) {
      const { skill: parsed, motion, scale } = registeredMotion(game, skill)
      return weaponBoxes(game, parsed, motion, attackPart.item, scale, motion.groundY)
    }
    const found = source(game, skill)
    const { png, rig, front, options, sheet, scale, groundY } = found
    const { frameWidth: width, frameHeight: height, frameCount: count } = sheet
    const attackId = attackPart ?? options.attackPart
    const hurtId = hurtPart ?? options.hurtPart
    if (options.source === 'rig' && [attackId, hurtId].some((id) => !options.parts.some((p) => p.id === id))) throw new Error('동작에 있는 부위를 골라 주세요.')
    const raster = options.source === 'rig' ? null : PNG.sync.read(png)
    const pixels = partPixels(game, found)
    const frames = Array.from({ length: count }, (_, frame) => {
      const attack = bounds(raster ? framePixels(raster, frame, width, height, count === 1 ? undefined : frame === 0 ? 1 : frame - 1)
        : pixels(frame, attackId === 'front-tips' ? front : [attackId], true), width, height, groundY)
      const hurt = bounds(raster ? framePixels(raster, frame, width, height) : pixels(frame, hurtId === 'front-tips' ? front : [hurtId], false), width, height, groundY)
      const legacyRow = rig?.info.ground_y
      const ground = groundY !== undefined ? 0 : legacyRow === undefined ? (hurt ? hurt.y + hurt.height : 0) : legacyRow + 1 - height
      return { frame, attack, hurt, ground: { frame, x: attack ? Math.round(attack.x + attack.width / 2) : 0, y: ground } }
    })
    return scaledFrames(frames, scale)
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}
