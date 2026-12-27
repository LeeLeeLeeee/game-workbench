import { isDeepStrictEqual } from 'node:util'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { isMotionHand } from '../../shared/weapon'
import { parseMotionLayout } from './layout'

export const fileHash = (bytes: Buffer | null) => bytes === null ? null : sha256(bytes)

export const motionProductionFields = [
  'frameWidth', 'frameHeight', 'frameCount', 'durations', 'loop', 'hand', 'frameIntents', 'keyPoses', 'of', 'dir',
  'pictureSource'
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
  const { hurtboxes: _hurtboxes, hurtboxProblem: _hurtboxProblem, partRigSheetSha256: _sheetHash, sounds: _sounds, ...motion } = parseMotionLayout(name, raw)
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
  delete merged.hold
  delete merged.partRig
  delete merged.partRigSheetSha256
  delete merged.weaponless
  delete merged.strides
  delete merged.grounded
  return { ...merged, ...next }
}

/** Where a game frame lands in the new sheet, or null when its cut is gone. */
export type FrameAt = (frame: number) => number | null

/**
 * Matches the game's frames to the new sheet. When the last install and the new bundle both name their cuts (bundle v2)
 * and the game still has the cuts it got, a frame follows its cut ID; otherwise frames keep their position, except where
 * a 모형 is on either side (`model`): its cuts only match by ID, never by a number that happens to be the same.
 */
export function frameMapping(count: number | null, after: number, oldIds?: readonly string[], newIds?: readonly string[] | null, model = false) {
  if (!oldIds || !newIds || count !== oldIds.length) {
    if (model) return { byId: true, at: (() => null) satisfies FrameAt }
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

/** Sounds on cuts that are gone from the new sheet. */
export function lostSounds(sounds: unknown, at: FrameAt) {
  return !Array.isArray(sounds) ? [] : sounds.flatMap((entry: unknown, index) =>
    isRecord(entry) && typeof entry.cut === 'number' && at(entry.cut) === null ? [{ index, cut: entry.cut, sound: String(entry.sound) }] : [])
}

/** The sounds follow their cuts; `lost` says where one of a cut that is gone goes, null to take it out. */
export function moveSounds(sounds: unknown, at: FrameAt, lost: (index: number) => number | null): unknown {
  if (!Array.isArray(sounds)) return sounds
  const taken = new Set<string>()
  const moved = sounds.flatMap((entry: unknown, index) => {
    if (!isRecord(entry) || typeof entry.cut !== 'number') return [entry]
    const cut = at(entry.cut) ?? lost(index), key = `${cut}:${String(entry.sound)}`
    if (cut === null || taken.has(key)) return []
    taken.add(key)
    return [{ ...entry, cut }]
  })
  return moved.length ? moved : undefined
}

/** Game hand positions on cuts that are gone from the new sheet. */
export function lostHandFrames(hand: unknown, at: FrameAt) {
  if (!isRecord(hand) || !Array.isArray(hand.frames)) return []
  const tracks = [hand.frames, ...Object.values(isRecord(hand.hands) ? hand.hands : {}).filter(Array.isArray)]
  return hand.frames.flatMap((_: unknown, index) =>
    at(index) === null && tracks.some(track => track[index] != null) ? [index] : [])
}

/**
 * The game's hand positions follow their cuts. With an incoming hand, only explicitly moved
 * positions from removed cuts overwrite the incoming tracks.
 */
export function moveHand(hand: unknown, at: FrameAt, count: number, lost?: FrameAt, incoming?: unknown): unknown {
  if (!isRecord(hand) || !Array.isArray(hand.frames)) return hand
  const seed = isRecord(incoming) ? incoming : undefined
  const movedOnly = incoming !== undefined
  const sideUnknownOn = (owner: Record<string, unknown>, index: number) =>
    owner.hands === undefined || (Array.isArray(owner.sideUnknown) && owner.sideUnknown[index] === true)
  const sideUnknown = Array.from({ length: count }, (_, i) => seed ? sideUnknownOn(seed, i) : false)
  const moveTrack = (track: unknown[], initial?: unknown, onMove?: (from: number, to: number) => void) => {
    const frames: unknown[] = Array.from({ length: count }, (_, i) => Array.isArray(initial) ? initial[i] ?? null : null)
    if (!movedOnly) track.forEach((frame, index) => {
      const to = at(index)
      if (to === null) return
      frames[to] = frame
      onMove?.(index, to)
    })
    // An explicitly moved position wins over an existing position on that track.
    track.forEach((frame, index) => {
      const to = at(index) === null && frame != null ? lost?.(index) ?? null : null
      if (to === null) return
      frames[to] = frame
      onMove?.(index, to)
    })
    return frames
  }
  const frames = moveTrack(hand.frames, seed?.frames, (from, to) => { sideUnknown[to] = sideUnknownOn(hand, from) })
  const hands = { ...(isRecord(seed?.hands) ? seed.hands : {}) }
  for (const [side, track] of Object.entries(isRecord(hand.hands) ? hand.hands : {})) {
    const moved = Array.isArray(track) ? moveTrack(track, hands[side]) : track
    if (!movedOnly || !Array.isArray(moved) || moved.some(frame => frame !== null)) hands[side] = moved
  }
  const result: Record<string, unknown> = { ...(seed ?? hand), frames }
  if (isRecord((seed ?? hand).hands) || Object.keys(hands).length) result.hands = hands
  if (result.hands && sideUnknown.includes(true)) result.sideUnknown = sideUnknown
  else delete result.sideUnknown
  return result
}

/** Cuts the drawn picture has beyond the 모형 take the bundle's hand; an empty hand on a cut the game had stays empty. */
export function handOnNewCuts(hand: unknown, incoming: unknown, at: FrameAt, before: number): unknown {
  if (!isRecord(hand) || !Array.isArray(hand.frames) || !isRecord(incoming) || !Array.isArray(incoming.frames)) return hand
  const followed = new Set(Array.from({ length: before }, (_, frame) => at(frame)))
  const fill = (track: unknown, from: unknown): unknown => Array.isArray(track) && Array.isArray(from)
    ? track.map((frame: unknown, index) => frame === null && !followed.has(index) ? from[index] ?? null : frame) : track
  const result: Record<string, unknown> = { ...hand, frames: fill(hand.frames, incoming.frames) }
  if (!isRecord(hand.hands)) return result
  const { hands, sideUnknown } = incoming, old = hand.sideUnknown
  result.hands = Object.fromEntries(Object.entries(hand.hands).map(([side, track]) => [side, fill(track, isRecord(hands) ? hands[side] : null)]))
  const unknown = hand.frames.map((frame: unknown, index) => frame === null && !followed.has(index)
    ? hands === undefined || Array.isArray(sideUnknown) && sideUnknown[index] === true : Array.isArray(old) && old[index] === true)
  if (unknown.includes(true)) result.sideUnknown = unknown
  return result
}

/** A hand set on the old canvas, on the new one: aixel widens a motion by the same columns on both sides. */
export function widenHand(hand: unknown, before: unknown, after: number): unknown {
  if (!isRecord(hand) || typeof before !== 'number' || before === after || (after - before) % 2 !== 0) return hand
  const added = (after - before) / 2
  const move = (track: unknown) => !Array.isArray(track) ? track : track.map((frame: unknown) =>
    isRecord(frame) && Array.isArray(frame.at) && typeof frame.at[0] === 'number'
      ? { ...frame, at: [frame.at[0] + added, ...frame.at.slice(1)] } : frame)
  return { ...hand, frames: move(hand.frames),
    ...(isRecord(hand.hands) ? { hands: Object.fromEntries(Object.entries(hand.hands).map(([side, track]) => [side, move(track)])) } : {}) }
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
