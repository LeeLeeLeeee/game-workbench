import { isDeepStrictEqual } from 'node:util'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { isMotionHand } from '../../shared/weapon'
import { parseMotionLayout } from './layout'

export const fileHash = (bytes: Buffer | null) => bytes === null ? null : sha256(bytes)

export const motionProductionFields = [
  'frameWidth', 'frameHeight', 'frameCount', 'durations', 'loop', 'hand', 'frameIntents', 'keyPoses', 'of', 'dir'
]

type AixelLayout = Record<string, unknown> & { motions: Record<string, Record<string, unknown>> }

export function readAixelLayout(bytes: Buffer | null): AixelLayout {
  const raw: unknown = bytes === null ? undefined : JSON.parse(bytes.toString('utf8'))
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions) ||
      Object.values(raw.motions).some(motion => !isRecord(motion))) {
    throw new Error('asset.json에서 캐릭터 동작을 읽을 수 없습니다.')
  }
  return { ...raw, motions: raw.motions as Record<string, Record<string, unknown>> }
}

export function productionMotion(name: string, raw: Record<string, unknown>) {
  const { hurtboxes: _hurtboxes, hurtboxProblem: _hurtboxProblem, partRigSheetSha256: _sheetHash, ...motion } = parseMotionLayout(name, raw)
  for (const field of motionProductionFields) {
    if (Object.hasOwn(raw, field) && !Object.hasOwn(motion, field)) {
      throw new Error(`asset.json의 ${name} 동작에서 ${field} 값을 확인하세요.`)
    }
  }
  return motion
}

export function mergeProductionMotion(
  current: Record<string, unknown> | undefined,
  next: ReturnType<typeof productionMotion>
): Record<string, unknown> {
  const merged = { ...current }
  for (const field of motionProductionFields) delete merged[field]
  delete merged.partRig
  delete merged.partRigSheetSha256
  return { ...merged, ...next }
}

/** Where a game frame lands in the new sheet, or null when its cut is gone. */
export type FrameAt = (frame: number) => number | null

/**
 * Matches the game's frames to the new sheet. When the last install and the new bundle both name their cuts (bundle v2)
 * and the game still has the cuts it got, a frame follows its cut ID; otherwise frames keep their position.
 */
export function frameMapping(count: number | null, after: number, oldIds?: readonly string[], newIds?: readonly string[] | null) {
  if (!oldIds || !newIds || count !== oldIds.length) {
    return { byId: false, at: ((frame: number) => frame < after ? frame : null) satisfies FrameAt }
  }
  const index = new Map(newIds.map((id, frame) => [id, frame]))
  return { byId: true, at: ((frame: number) => index.get(oldIds[frame]) ?? null) satisfies FrameAt }
}

/**
 * The new range of a frame range, or null when it cannot move without asking: an end's cut is gone, or the cuts it
 * covers no longer sit together. A removed cut inside the range only shortens it.
 */
export function moveRange(at: FrameAt, from: number, to: number) {
  const start = at(from)
  const end = at(to)
  if (start === null || end === null) return null
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to || to - from > 4096) {
    return start > end && from <= to ? null : { from: start, to: end }
  }
  const frames: number[] = []
  for (let frame = from; frame <= to; frame++) {
    const moved = at(frame)
    if (moved !== null) frames.push(moved)
  }
  const first = Math.min(...frames)
  const last = Math.max(...frames)
  return last - first + 1 === frames.length ? { from: first, to: last } : null
}

export function lostHurtboxes(current: Record<string, unknown> | undefined, at: FrameAt) {
  const hurtboxes: unknown[] = Array.isArray(current?.hurtboxes) ? current.hurtboxes : []
  return hurtboxes.flatMap((value, index) => {
    if (!isRecord(value) || typeof value.from !== 'number' || typeof value.to !== 'number' || moveRange(at, value.from, value.to)) return []
    return [{ index, label: typeof value.id === 'string' ? value.id : String(index + 1), from: value.from, to: value.to }]
  })
}

/** Applies the picks for lost hurtboxes; with `at`, every other hurtbox follows its cuts. */
export function editHurtboxes(
  raw: unknown, changes: ReadonlyMap<number, { action: 'drop' } | { action: 'remap'; frame: number }>, at?: FrameAt
) {
  if (!Array.isArray(raw)) return raw
  return raw.flatMap((value: unknown, index) => {
    const change = changes.get(index)
    if (change?.action === 'drop') return []
    if (change?.action === 'remap' && isRecord(value)) {
      return [{ ...value, from: change.frame, to: change.frame }]
    }
    if (!at || !isRecord(value) || typeof value.from !== 'number' || typeof value.to !== 'number') return [value]
    const moved = moveRange(at, value.from, value.to)
    return [moved ? { ...value, ...moved } : value]
  })
}

/** Game hand positions on cuts that are gone from the new sheet. */
export function lostHandFrames(hand: unknown, at: FrameAt) {
  if (!isRecord(hand) || !Array.isArray(hand.frames)) return []
  const tracks = [hand.frames, ...Object.values(isRecord(hand.hands) ? hand.hands : {}).filter(Array.isArray)]
  return hand.frames.flatMap((_: unknown, index) =>
    at(index) === null && tracks.some(track => track[index] != null) ? [index] : [])
}

/**
 * The game's hand positions moved with their cuts; a new cut has no position.
 * `lost` places a position whose cut is gone (the person's pick), or drops it with null.
 */
export function moveHand(hand: unknown, at: FrameAt, count: number, lost?: (frame: number) => number | null): unknown {
  if (!isRecord(hand) || !Array.isArray(hand.frames)) return hand
  const moveTrack = (track: unknown[]) => {
    const frames: unknown[] = Array.from({ length: count }, () => null)
    track.forEach((frame, index) => {
      const to = at(index)
      if (to !== null) frames[to] = frame
    })
    // A lost position explicitly assigned to a surviving cut wins on that track.
    track.forEach((frame, index) => {
      const to = at(index) === null && frame !== null ? lost?.(index) ?? null : null
      if (to !== null) frames[to] = frame
    })
    return frames
  }
  const frames = moveTrack(hand.frames)
  const hands = isRecord(hand.hands) ? Object.fromEntries(Object.entries(hand.hands).map(([side, track]) =>
    [side, Array.isArray(track) ? moveTrack(track) : track])) : undefined
  return { ...hand, frames, ...(hands && { hands }) }
}

export function sameHand(first: unknown, second: unknown) {
  return isDeepStrictEqual(first ?? null, second ?? null)
}

export function handFitsMotion(motion: Record<string, unknown>, hand: unknown) {
  return hand == null || (typeof motion.frameCount === 'number' && typeof motion.frameWidth === 'number' &&
    typeof motion.frameHeight === 'number' && isMotionHand(hand, motion.frameCount, motion.frameWidth, motion.frameHeight))
}

export function checkLocalHand(motion: Record<string, unknown>, hand: unknown, name: string) {
  if (hand === null || hand === undefined) {
    delete motion.hand
    return
  }
  if (!handFitsMotion(motion, hand)) {
    throw new Error(`${name} 동작의 게임 쪽 손 위치는 새 프레임 수나 크기에 맞지 않습니다. 새 손 위치를 고르거나 기존 동작을 유지하세요.`)
  }
  motion.hand = hand
}

// The reaction table stores motion names as values rather than motion IDs.
export function renameReactionMotions(raw: unknown, renames: ReadonlyMap<string, string>): unknown {
  if (typeof raw === 'string') return renames.get(raw) ?? raw
  if (Array.isArray(raw)) return raw.map(value => renameReactionMotions(value, renames))
  if (!isRecord(raw)) return raw
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, renameReactionMotions(value, renames)]))
}
