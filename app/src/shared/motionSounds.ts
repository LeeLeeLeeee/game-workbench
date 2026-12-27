import { PLAY_ID, isRecord } from './validators'

// Sounds on the cuts of a motion (asset.json `motions.<name>.sounds`) and when they are heard. character_motion.gd and
// sound_box.gd do the same in the game; tests of both read tests/fixtures/sound-cases.json.

/** `cut` counts from 0. */
export interface MotionSound { cut: number; sound: string; volume: number }
/** A room's music (map.json `music`). */
export interface RoomMusic { sound: string; volume: number; rising?: boolean }

/** Semitones from the first pickup, as in room_objects.gd. */
export const pickupSteps = [0, 2, 4, 5, 7, 9, 11, 12]

/** One cut of one body is not heard again sooner than this. */
export const CUT_GAP_MS = 100
/** The game plays a cut's or a skill's sound in the middle of the screen this much quieter than its file and volume say. */
export const GAME_CUT_GAIN = 0.5

const whole = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max

export const isRoomMusic = (value: unknown): value is RoomMusic =>
  isRecord(value) && typeof value.sound === 'string' && PLAY_ID.test(value.sound) && whole(value.volume, 100)
  && (value.rising === undefined || typeof value.rising === 'boolean')

/** The usable ones; undefined when there is none. */
export function readMotionSounds(value: unknown, count: number): MotionSound[] | undefined {
  if (!Array.isArray(value)) return undefined
  const sounds = value.flatMap((entry: unknown): MotionSound[] => isRecord(entry) && whole(entry.cut, count - 1) && typeof entry.sound === 'string' &&
    PLAY_ID.test(entry.sound) && whole(entry.volume, 100) ? [{ cut: entry.cut, sound: entry.sound, volume: entry.volume }] : [])
  return sounds.length ? sounds : undefined
}

interface Sounding { name: string; of?: string; sounds?: MotionSound[]; sheet: { frameCount: number } }
/** What a motion sounds like: a direction without sounds of its own has those of its motion when they have as many cuts. */
export function soundsOf(motions: readonly Sounding[], motion: Sounding): MotionSound[] {
  if (motion.sounds) return motion.sounds
  const base = motion.of === undefined ? undefined : motions.find(({ name }) => name === motion.of)
  return base?.sheet.frameCount === motion.sheet.frameCount ? base.sounds ?? [] : []
}

type Stretch = readonly [from: number, to: number]
/**
 * The cuts on which a foot comes down: it stands where no foot of the cut before stood. `soles`: where feet stand in each
 * cut, in px of the picture. Only for a motion with strides: without them this guesses wrong.
 */
export function footfalls(soles: readonly (readonly Stretch[])[], strides: readonly number[]): number[] {
  return soles.flatMap((feet, cut) => {
    const before = (cut + soles.length - 1) % soles.length
    const stood = (soles[before] ?? []).map(([from, to]): Stretch => [from - strides[before], to - strides[before]])
    return feet.some(([from, to]) => !stood.some((foot) => foot[0] < to && from < foot[1])) ? [cut] : []
  })
}

/** Where a body is in the motion on show. */
export interface CutStep {
  /** Another value: the motion began again. */
  round: unknown
  /** Cuts since it began: a second time through a motion of six starts at 6, and a walk backwards goes below 0. null: not begun. */
  place: number | null
  /** Where counting starts when it begins, if not at its first cut. */
  first?: number
  /** Nothing is heard, though the cuts go by. */
  quiet?: boolean
  /** The round of a walk that goes on, also under the picture of a blow or a skill: back on show it does not begin again. */
  walk?: string
}
export interface CutClock { round: unknown; place: number | null; walk?: string; heard: Map<string, number> }
export const newCutClock = (): CutClock => ({ round: undefined, place: null, heard: new Map() })

/** The cuts entered on the way from one place to another, in order; at most one time through. `from` null: it begins, at `first` if given. */
export function enteredCuts(count: number, from: number | null, to: number, first?: number): number[] {
  const start = from ?? (first !== undefined ? first - 1 : to < 0 ? 0 : -1)
  const way = Math.sign(to - start)
  const places = Array.from({ length: Math.min(count, Math.abs(to - start)) }, (_, back) => to - way * back).reverse()
  return places.map((place) => ((place % count) + count) % count)
}

/** The sounds of the cuts entered since the last call. `now`: ms on a clock that goes on. */
export function soundsDue(clock: CutClock, motion: string, count: number, sounds: readonly MotionSound[], step: CutStep, now: number): MotionSound[] {
  const from = clock.round === step.round ? clock.place : clock.walk !== undefined && step.round === clock.walk ? step.place : null
  clock.walk = step.walk
  clock.round = step.round
  clock.place = step.place
  if (step.place === null || step.quiet || step.place === from) return []
  const due: MotionSound[] = []
  for (const cut of enteredCuts(count, from, step.place, step.first)) {
    const key = `${motion}:${cut}`
    if (now - (clock.heard.get(key) ?? -Infinity) < CUT_GAP_MS) continue
    const here = sounds.filter((entry) => entry.cut === cut)
    if (here.length) clock.heard.set(key, now)
    for (const entry of here) if (!due.some(({ sound }) => sound === entry.sound)) due.push(entry)
  }
  return due
}
