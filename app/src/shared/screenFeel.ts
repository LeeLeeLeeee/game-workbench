import type { ArenaPoint, CombatEvent } from './arena'
import { DEFAULT_COMBAT, type CombatSettings, type SkillStaging } from './play/types'
import type { SkillFile } from './playAssets'

// How a skill shakes the picture and makes it flash. godot/addons/workbench_play/screen_feel.gd repeats these numbers
// (tests/godot/screen-feel.test.ts).

/** No more than three flashes a second (WCAG 2.3.1): one that begins sooner after the last one shown is left out. */
export const FLASH_GAP_MS = 334
export const SCREEN_FLASH_MS = 90

/** Picture only, in whole game pixels. */
export const tremorAt = (amount: 1 | 2 | undefined, age: number, duration: number): number =>
  !amount || age < 0 || age >= duration ? 0 : Math.floor(age / 20) % 2 ? -amount : amount

/** The skill has a shake or a flash for the game to play. */
export const hasFeel = ({ staging, combat = DEFAULT_COMBAT, feedbacks = [] }: Pick<SkillFile, 'staging' | 'combat' | 'feedbacks'>): boolean =>
  !!combat.tremor || (staging.shake > 0 && staging.shakeMs > 0) || staging.screenFlash > 0 || (staging.flash > 0 && combat.flashStrength > 0) || feedbacks.some(({ kind }) => kind === 'shake' || kind === 'flash')

const touches = (event: CombatEvent): boolean => event.kind === 'hit' || event.kind === 'block'

/** Which of these flashes show. Those of the same moment are one flash. */
function spaced(flashes: readonly CombatEvent[]): Set<CombatEvent> {
  const shown = new Set<CombatEvent>()
  let last = -Infinity
  for (const event of flashes) {
    if (event.time !== last && event.time - last < FLASH_GAP_MS) continue
    last = event.time
    shown.add(event)
  }
  return shown
}

/** What flashes a body (null: the attacker): a flash piece on it, or a touch whose own flash no piece replaces. */
function bodyFlashes(events: readonly CombatEvent[], targetId: string | null, duration: number, strength: number): CombatEvent[] {
  return events.filter((event) => {
    const { feedback } = event
    if (feedback?.kind === 'flash') return feedback.ms > 0 && (feedback.target === 'attacker' ? targetId === null : targetId !== null && event.targetId === targetId)
    return duration > 0 && strength > 0 && targetId !== null && event.targetId === targetId && touches(event) && !event.replaces?.includes('flash')
  })
}

export function feedbackFlash(events: readonly CombatEvent[] | undefined, time: number, targetId: string | null, duration: number, strength: number, color: string): { strength: number; color: string } {
  const none = { strength: 0, color }
  if (!events) return none
  const shown = spaced(bodyFlashes(events, targetId, duration, strength))
  const explicit = events.findLast((event) => event.feedback?.kind === 'flash' && shown.has(event) && time >= event.time && time < event.time + event.feedback.ms)?.feedback
  if (explicit?.kind === 'flash') return { strength: 1, color: explicit.color }
  const contact = events.findLast((event) => targetId !== null && event.targetId === targetId && time >= event.time && touches(event) && (shown.has(event) || event.replaces?.includes('flash')))
  return contact && shown.has(contact) && time < contact.time + duration ? { strength, color } : none
}

export function feedbackShake(events: readonly CombatEvent[] | undefined, time: number, duration: number, amount: number, fallback: number | null = null): ArenaPoint {
  const explicit = events?.findLast(({ feedback, time: start }) => feedback?.kind === 'shake' && time >= start && time < start + feedback.ms)
  const contact = events?.findLast((event) => time >= event.time && touches(event))
  if (explicit?.feedback?.kind === 'shake') {
    duration = explicit.feedback.ms
    amount = explicit.feedback.amount
  }
  const at = explicit?.time ?? (contact?.replaces?.includes('shake') ? null : contact?.time ?? fallback)
  const age = at === null ? -1 : time - at
  if (age < 0 || age >= duration) return { x: 0, y: 0 }
  const decay = amount * (1 - age / duration)
  return { x: Math.round(Math.sin(age * 0.43) * decay), y: Math.round(Math.cos(age * 0.31) * decay / 2) }
}

/** How white the whole screen is, 0–1. */
export function screenFlash(events: readonly CombatEvent[], time: number, percent: number): number {
  if (percent <= 0) return 0
  const start = [...spaced(events.filter(touches))].findLast((event) => time >= event.time)?.time
  return start === undefined || time - start >= SCREEN_FLASH_MS ? 0 : percent / 100 * (1 - (time - start) / SCREEN_FLASH_MS)
}

/** The flashes of a fight that are left out, for the timeline. */
export function skippedFlashes(events: readonly CombatEvent[], staging: Pick<SkillStaging, 'flash' | 'screenFlash'>, { flashStrength }: Pick<CombatSettings, 'flashStrength'>): CombatEvent[] {
  const bodies = [null, ...new Set(events.flatMap(({ targetId }) => targetId ?? []))]
  const groups = [...bodies.map((id) => bodyFlashes(events, id, staging.flash, flashStrength)), staging.screenFlash > 0 ? events.filter(touches) : []]
  const left = new Set(groups.flatMap((flashes) => { const shown = spaced(flashes); return flashes.filter((event) => !shown.has(event)) }))
  return events.filter((event) => left.has(event))
}
