import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { z } from 'zod'
import type { AssetManifest, FrameIntent, KeyPoseLayout, SheetLayout } from '../../shared/types'
import { ASSET_KINDS, type ReadyAssetKind } from '../../shared/maker/kinds'
import { isRecord } from '../workbench'
import { isMotionHand } from '../../shared/weapon'
import { readReactions } from './readReactions'
import { isDirectionId } from '../../shared/animation'
import { readMotionSounds } from '../../shared/motionSounds'
import { readGrounded, readLifts, readStrides } from '../../shared/stride'
import { readMovementTrail, type MovementTrail } from '../../shared/snakeTrail'
import { isAssetRole, isGameScale, type AssetRole, type PortraitInfo, type CharacterDirections, type CharacterReactions, type DirectionId, type MotionPartRig } from '../../shared/contracts/assets'
import type { FrameBox } from '../../shared/combat'
import { validHash } from './registrationState'

export const UNKNOWN_LAYOUT: SheetLayout = { frameWidth: null, frameHeight: null, frameCount: null }

export function hasMotionPicture(folder: string, name: string): boolean {
  if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name)) return false
  return lstatSync(join(folder, name + '.png'), { throwIfNoEntry: false })?.isFile() === true
}

export function parseProductionPalette(palette: unknown): AssetManifest['palette'] {
  if (!isRecord(palette) || (palette.file !== null && typeof palette.file !== 'string') ||
      !Array.isArray(palette.colors) || palette.colors.length < 2 || palette.colors.length > 256) return undefined
  const colors = palette.colors.filter((color: unknown): color is string => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))
  if (colors.length !== palette.colors.length) return undefined
  return { file: palette.file, colors: colors.map(color => color.toLowerCase()) }
}

export function readAssetInfo(dir: string): { displayName?: string; kind?: ReadyAssetKind; palette?: AssetManifest['palette']; role?: AssetRole; gameScale?: number } {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
    if (!isRecord(raw) || raw.version !== 1) return {}
    const kind = ASSET_KINDS.find((entry) => entry.id === raw.kind)?.id
    const palette = parseProductionPalette(raw.palette)
    return { kind, gameScale: isGameScale(raw.gameScale) ? raw.gameScale : undefined, role: isAssetRole(raw.role) ? raw.role : undefined, displayName: typeof raw.displayName === 'string' && raw.displayName.trim() ? raw.displayName : undefined,
      ...(palette ? { palette } : {}) }
  } catch {
    return {}
  }
}

function readPortrait(value: unknown, motions: AssetManifest['motions']): PortraitInfo | undefined {
  if (!isRecord(value)) return
  const { face, bottom, facing } = value
  if (!Array.isArray(face) || face.length !== 4 || !face.every(Number.isInteger) ||
      !(bottom === 0 || positiveInt(bottom)) || (facing !== 'left' && facing !== 'right' && facing !== 'front')) return
  const [x, y, w, h] = face
  if (x < 0 || y < 0 || w < 1 || h < 1 || y + h > bottom + 1 || !motions.기준그림) return
  if (Object.values(motions).some(m => x + w > (m.frameWidth ?? 0) || bottom >= (m.frameHeight ?? 0))) return
  return { face: [x, y, w, h], bottom, facing }
}

interface LayoutFile {
  display?: 'smooth'
  portrait?: PortraitInfo
  motions: AssetManifest['motions']
  issue: string | null
  reactions?: CharacterReactions
  reactionWarnings: string[]
  swapWeapon?: true
  directions?: CharacterDirections
  trail?: MovementTrail
  /** asset.json has a `trail` that cannot be used. */
  trailIssue?: string
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/** Optional notes must match the strip; invalid notes never discard valid image geometry. */
function frameIntents(value: unknown, count: number): FrameIntent[] | undefined {
  if (!Array.isArray(value) || value.length !== count) return undefined
  const notes: FrameIntent[] = []
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.intent !== 'string' || !entry.intent.trim() ||
        typeof entry.next !== 'string' || !entry.next.trim()) return undefined
    notes.push({ intent: entry.intent.trim(), next: entry.next.trim() })
  }
  return notes
}

function keyPoses(value: unknown, count: number): KeyPoseLayout | undefined {
  if (!isRecord(value) || typeof value.file !== 'string' || !value.file.toLowerCase().endsWith('.png') ||
      value.file.split(/[\\/]/).some((part) => !part || part === '..' || part === '.') ||
      !positiveInt(value.columns) || !Array.isArray(value.frames) || !value.frames.length ||
      value.columns > value.frames.length) return undefined
  const frames: number[] = []
  for (const frame of value.frames) {
    if (!positiveInt(frame) || frame > count || frame <= (frames.at(-1) ?? 0)) return undefined
    frames.push(frame)
  }
  return { file: value.file, columns: value.columns, frames }
}

function hurtboxes(value: unknown, count: number, path: string): Pick<SheetLayout, 'hurtboxes' | 'hurtboxProblem'> {
  if (value === undefined) return {}
  if (!Array.isArray(value)) return { hurtboxProblem: `${path}: 배열이어야 합니다.` }
  const result: FrameBox[] = []
  const ids = new Set<string>()
  for (const [index, entry] of value.entries()) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id) ||
        typeof entry.from !== 'number' || !Number.isSafeInteger(entry.from) || entry.from < 0 ||
        typeof entry.to !== 'number' || !Number.isSafeInteger(entry.to) || entry.to < entry.from || entry.to >= count ||
        !isRecord(entry.box)) return { hurtboxProblem: `${path}[${index}]: ID, 프레임 범위 또는 상자를 확인하세요.` }
    const { x, y, width, height, groundY, turn } = entry.box
    if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y) ||
        typeof width !== 'number' || !Number.isFinite(width) || width <= 0 ||
        typeof height !== 'number' || !Number.isFinite(height) || height <= 0) return { hurtboxProblem: `${path}[${index}].box: 좌표와 양수 크기가 필요합니다.` }
    ids.add(entry.id)
    result.push({ id: entry.id, from: entry.from, to: entry.to, box: { x, y, width, height, ...(typeof groundY === 'number' && Number.isSafeInteger(groundY) ? { groundY } : {}), ...(turn === false ? { turn } : {}) } })
  }
  return { hurtboxes: result }
}

export function readDirections(value: unknown): CharacterDirections | undefined {
  if (!isRecord(value) || (value.set !== 'top-down' && value.set !== 'quarter') ||
      !Array.isArray(value.drawn) || !isRecord(value.flip)) return undefined
  const base = value.base
  if (base !== 'e' && base !== 's' && base !== 'se') return undefined
  if (value.set === 'quarter' ? base !== 'se' : base === 'se') return undefined
  const allowed: readonly DirectionId[] = value.set === 'top-down' ? ['e', 's', 'n', 'w'] : ['se', 'ne', 'sw', 'nw']
  const drawn: DirectionId[] = []
  for (const direction of value.drawn) {
    if (!isDirectionId(direction) || !allowed.includes(direction) || drawn.includes(direction)) return undefined
    drawn.push(direction)
  }
  if (!drawn.includes(base)) return undefined
  const flip: CharacterDirections['flip'] = {}
  for (const [key, target] of Object.entries(value.flip)) {
    if (!isDirectionId(key) || !allowed.includes(key) || drawn.includes(key) || !isDirectionId(target) || !drawn.includes(target)) return undefined
    flip[key] = target
  }
  return { set: value.set, base, drawn, flip }
}

const partPoint = z.tuple([z.int(), z.int()])
const partBox = z.object({ x: z.int().nonnegative(), y: z.int().nonnegative(), width: z.int().positive(), height: z.int().positive() })
const partRigSchema = z.object({ version: z.literal(1), groundY: z.int().optional(), weapon: z.unknown().optional(), frames: z.array(z.object({ parts: z.array(z.object({
  id: z.string().min(1), name: z.string(), box: partBox, pivot: partPoint.optional(),
  tips: z.record(z.string(), z.unknown()).optional(), tipBox: partBox.optional()
})) })) })

function readPartRig(value: unknown, count: number, width: number, height: number): MotionPartRig | undefined {
  const parsed = partRigSchema.safeParse(value)
  if (!parsed.success || parsed.data.frames.length !== count || !parsed.data.frames.some(({ parts }) => parts.length > 0)) return undefined
  const inside = (box: z.infer<typeof partBox>) => box.x + box.width <= width && box.y + box.height <= height
  if (parsed.data.frames.some(({ parts }) => parts.some(({ box, tipBox }) => !inside(box) || (tipBox && !inside(tipBox))))) return undefined
  const weapon = z.object({ partId: z.string().min(1), tipId: z.string().min(1) }).safeParse(parsed.data.weapon)
  const isWeaponTip = (partId: string, tipId: string) => weapon.success && partId === weapon.data.partId && tipId === weapon.data.tipId
  for (const { parts } of parsed.data.frames) for (const part of parts) for (const [id, value] of Object.entries(part.tips ?? {})) {
    if (!isWeaponTip(part.id, id) && !partPoint.safeParse(value).success) return undefined
  }
  const frames = parsed.data.frames.map(({ parts }) => ({ parts: parts.map(part => {
    const { tips: rawTips, ...rest } = part
    if (!rawTips) return rest
    const tips: Record<string, [number, number]> = {}
    for (const [id, value] of Object.entries(rawTips)) {
      const point = partPoint.safeParse(value)
      if (point.success && (!isWeaponTip(part.id, id) ||
        (point.data[0] >= 0 && point.data[0] < width && point.data[1] >= 0 && point.data[1] < height))) tips[id] = point.data
    }
    return { ...rest, tips }
  }) }))
  return { version: parsed.data.version, ...(parsed.data.groundY === undefined ? {} : { groundY: parsed.data.groundY }), frames,
    ...(weapon.success && frames.some(({ parts }) => parts.some(part => part.id === weapon.data.partId)) ? { weapon: weapon.data } : {}) }
}

/** A zero-based pixel row inside the selected frame. */
export function isGroundY(value: unknown, height: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < height
}

// These pictures are optional. A damaged or incomplete pair must leave the entire motion intact.
function readWeaponless(value: unknown, width: number, height: number) {
  if (!isRecord(value) || !validHash(value.sheetSha256) || typeof value.body !== 'string' || typeof value.hand !== 'string') return
  for (const source of [value.body, value.hand]) {
    const bytes = Buffer.from(source, 'base64')
    if (bytes.length < 24 || bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) return
    try {
      PNG.sync.read(bytes)
    } catch {
      return
    }
  }
  return { body: value.body, hand: value.hand, sheetSha256: value.sheetSha256 }
}

export function parseMotionLayout(name: string, value: unknown) {
  if (!isRecord(value) || !positiveInt(value.frameWidth) || !positiveInt(value.frameHeight) || !positiveInt(value.frameCount)) {
    throw new Error('invalid frame layout')
  }
  if (value.durations !== undefined && (!Array.isArray(value.durations) || value.durations.length !== value.frameCount ||
      !value.durations.every((ms: unknown) => positiveInt(ms) && ms >= 20 && ms <= 60000))) throw new Error('invalid frame timing')
  if (value.loop !== undefined && typeof value.loop !== 'boolean') throw new Error('invalid loop')
  const notes = frameIntents(value.frameIntents, value.frameCount)
  const poses = keyPoses(value.keyPoses, value.frameCount)
  const strides = readStrides(value.strides, value.frameCount), grounded = readGrounded(value.grounded, value.frameCount)
  const sounds = readMotionSounds(value.sounds, value.frameCount)
  const lifts = readLifts(value.lifts, value.frameCount)
  const weaponless = readWeaponless(value.weaponless, value.frameWidth * value.frameCount, value.frameHeight)
  const partRig = value.partRig === undefined ? undefined : readPartRig(value.partRig, value.frameCount, value.frameWidth, value.frameHeight)
  return { frameWidth: value.frameWidth, frameHeight: value.frameHeight, frameCount: value.frameCount,
    ...(typeof value.hold === 'number' && Number.isInteger(value.hold) && value.hold >= 0 && value.hold < value.frameCount ? { hold: value.hold } : {}),
    ...hurtboxes(value.hurtboxes, value.frameCount, `motions.${name}.hurtboxes`),
    ...(isMotionHand(value.hand, value.frameCount, value.frameWidth, value.frameHeight) ? { hand: value.hand } : {}),
    ...(isGroundY(value.directionGroundY, value.frameHeight) ? { directionGroundY: value.directionGroundY } : {}),
    ...(strides ? { strides } : {}),
    ...(grounded ? { grounded } : {}),
    ...(lifts ? { lifts } : {}),
    ...(sounds ? { sounds } : {}),
    ...(weaponless ? { weaponless } : {}),
    ...(partRig ? { partRig } : {}),
    ...(partRig && validHash(value.partRigSheetSha256) ? { partRigSheetSha256: value.partRigSheetSha256 } : {}),
    ...(value.durations === undefined ? {} : { durations: value.durations as number[] }),
    ...(typeof value.of === 'string' && value.of.trim() && value.of !== name && isDirectionId(value.dir) ? { of: value.of, dir: value.dir } : {}),
    ...(value.loop === undefined ? {} : { loop: value.loop }),
    ...(value.pictureSource === 'model' ? { pictureSource: 'model' as const } : {}),
    ...(notes === undefined ? {} : { frameIntents: notes }),
    ...(poses === undefined ? {} : { keyPoses: poses }) }
}

/** What to look at in a `trail` that cannot be used. */
export function trailToCheck(raw: unknown): string {
  const kind = isRecord(raw) ? raw.kind : undefined
  if (kind === 'walk') return '보행의 다리 수, 보폭, 그림 크기와 연결점을'
  return kind === undefined || kind === 'snake' ? '뱀의 몸통 수, 그림 크기와 연결점을' : '움직임 종류를'
}

/** Missing metadata keeps the whole PNG visible; malformed metadata is reported, never guessed. */
export function readAssetLayout(dir: string, bytes?: Buffer | null): LayoutFile {
  const file = join(dir, 'asset.json')
  if (bytes === null || (bytes === undefined && !existsSync(file))) return { motions: {}, issue: null, reactionWarnings: [] }
  try {
    const raw: unknown = JSON.parse(bytes?.toString('utf8') ?? readFileSync(file, 'utf8'))
    if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions)) throw new Error('invalid manifest')
    const motions: AssetManifest['motions'] = Object.create(null)
    for (const [name, value] of Object.entries(raw.motions)) motions[name] = parseMotionLayout(name, value)
    const directions = readDirections(raw.directions)
    const trail = readMovementTrail(raw.trail)
    const portrait = readPortrait(raw.portrait, motions)
    return { motions, issue: null, ...(raw.display === 'smooth' && { display: 'smooth' as const }), ...(portrait && { portrait }), ...(directions ? { directions } : {}),
      ...(trail ? { trail } : raw.trail !== undefined ? { trailIssue: trailToCheck(raw.trail) + ' 읽을 수 없습니다. aixel에서 다시 보낸 뒤 가져오세요.' } : {}),
      ...readReactions(raw.reactions, motions), ...(raw.swapWeapon === true ? { swapWeapon: true } : {}) }
  } catch {
    return { motions: {}, reactionWarnings: [], issue: '프레임 정보를 읽을 수 없어 PNG 전체를 한 장으로 표시합니다. asset.json의 크기·프레임 수·시간·반복 여부를 확인해 주세요.' }
  }
}
