import type { SpriteSheet } from './contracts/assets'
import { DEFAULT_COMBAT, MAX_BOX, MIN_HIT_MS, type AnchorKey, type AttackBox, type CombatBox, type CombatSettings, type CombatView, type Delivery, type Feedback, type SkillEffect, type SkillFile, type SkillShots, type SkillSound, type SkillWindow } from './play/types'
import { attackBoxes, boxEnd, castLead, deliveryOf, shotsOf } from './play/combatPrimitives'
import { groundAt } from './arenaCombat'
import { MAX_WARN_LEAD_MS, MAX_WINDOW_MS, MIN_WINDOW_MS } from './combat'

// What dragging on the skill stage and its timeline does to the skill. Each gives the whole skill to save.
// Time is the cast's own clock: 0 is the first cut, and hitstop does not count (w155 storage, 「시간 재는 법」).

export type WindowKey = 'warn' | 'safe' | 'guard' | 'trail'

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
const tens = (ms: number): number => Math.round(ms / 10) * 10
const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0)

/** When each cut starts, and last when the motion ends. */
export const cutStarts = (cuts: readonly number[]): number[] => cuts.reduce((all, ms) => [...all, all[all.length - 1] + ms], [0])
/** The cut on show at this time; before the first and after the last count as those. */
export const cutAt = (cuts: readonly number[], at: number): number => {
  const index = cutStarts(cuts).findIndex((start, i, all) => i + 1 < all.length && at < all[i + 1])
  return index < 0 ? cuts.length - 1 : index
}
/** The cut edge nearest to this time, 0 up to the number of cuts. */
export const nearestEdge = (cuts: readonly number[], at: number): number =>
  cutStarts(cuts).reduce((best, start, i, all) => Math.abs(start - at) < Math.abs(all[best] - at) ? i : best, 0)

const combatOf = (skill: SkillFile): NonNullable<SkillFile['combat']> => skill.combat ?? { ...DEFAULT_COMBAT }
export const setCombat = (skill: SkillFile, patch: Partial<CombatSettings>): SkillFile => ({ ...skill, combat: { ...combatOf(skill), ...patch } })
export function setDelivery(skill: SkillFile, patch: Partial<Omit<Delivery, 'kind'>>): SkillFile {
  const combat = combatOf(skill)
  // The patch only names what this way of attacking has, which TypeScript cannot follow through the union.
  return combat.delivery ? { ...skill, combat: { ...combat, delivery: { ...combat.delivery, ...patch } as Delivery } } : skill
}
/** An undecided skill is shown striking until a way of attacking is chosen. */
export const playable = (skill: SkillFile): SkillFile => deliveryOf(skill) ? skill : { ...skill, combat: { ...DEFAULT_COMBAT, ...skill.combat, delivery: { kind: 'melee' } } }
const setAddition = (skill: SkillFile, key: 'warn' | 'safe' | 'guard' | 'trail' | 'shots' | 'aim' | 'shotHeight', value: unknown): SkillFile => {
  const { [key]: _old, ...rest } = combatOf(skill)
  return { ...skill, combat: value === undefined ? rest : { ...rest, [key]: value } }
}

// ── Windows ──

/** A warning that starts earlier makes the motion wait, so what hangs on the key press waits along. */
function keepOnMotion(before: SkillFile, after: SkillFile): SkillFile {
  const moved = castLead(after) - castLead(before)
  if (!moved || !after.feedbacks?.some((piece) => piece.trigger.kind === 'cast')) return after
  return { ...after, feedbacks: after.feedbacks.map((piece) => piece.trigger.kind === 'cast' ? { ...piece, delayMs: clamp(piece.delayMs + moved, 0, 10000) } : piece) }
}

export function setWindow(skill: SkillFile, key: WindowKey, window: SkillWindow | null): SkillFile {
  if (!window) return keepOnMotion(skill, setAddition(skill, key, undefined))
  const low = key === 'warn' ? -MAX_WARN_LEAD_MS : 0
  const fromMs = clamp(tens(window.fromMs), low, MAX_WINDOW_MS - MIN_WINDOW_MS)
  return keepOnMotion(skill, setAddition(skill, key, { fromMs, toMs: clamp(tens(window.toMs), fromMs + MIN_WINDOW_MS, MAX_WINDOW_MS) }))
}

/** Moves one end (or with `both`, the whole band) by `by` ms from where it is saved. */
export function dragWindow(skill: SkillFile, key: WindowKey, end: 'from' | 'to' | 'both', by: number): SkillFile {
  const window = combatOf(skill)[key]
  if (!window) return skill
  const { fromMs, toMs } = window, low = key === 'warn' ? -MAX_WARN_LEAD_MS : 0
  if (end === 'from') return setWindow(skill, key, { fromMs: Math.min(fromMs + by, toMs - MIN_WINDOW_MS), toMs })
  if (end === 'to') return setWindow(skill, key, { fromMs, toMs: toMs + by })
  const at = clamp(fromMs + by, low, MAX_WINDOW_MS - (toMs - fromMs))
  return setWindow(skill, key, { fromMs: at, toMs: tens(at) + toMs - fromMs })
}

/** Where a band first lies: at `at` when it was dropped there, else where that kind is usually wanted. */
export function newWindow(skill: SkillFile, key: WindowKey, cuts: readonly number[], at: number | null): SkillWindow {
  const length = sum(cuts), start = cutStarts(cuts)[skill.activeStart] ?? 0, combat = combatOf(skill)
  if (key === 'warn') return at !== null && at < start - MIN_WINDOW_MS ? { fromMs: at, toMs: start } : { fromMs: Math.min(0, start - 500), toMs: Math.max(start, MIN_WINDOW_MS) }
  const from = at === null ? null : clamp(at, 0, Math.max(0, length - MIN_WINDOW_MS))
  if (deliveryOf(skill)?.kind === 'dash' && from === null) return { fromMs: start, toMs: start + Math.max(MIN_WINDOW_MS, combat.dashMs) }
  if (key === 'trail') return { fromMs: from ?? 0, toMs: Math.max((from ?? 0) + MIN_WINDOW_MS, length) }
  return { fromMs: from ?? 0, toMs: (from ?? 0) + Math.max(MIN_WINDOW_MS, Math.min(300, length - (from ?? 0))) }
}

/** 「피하기」 brought its own 「안 맞음」: an attack chosen after it does not keep that. */
export const leaveDodge = (skill: SkillFile): SkillFile =>
  deliveryOf(skill)?.kind === 'dash' && !attackBoxes(skill).length ? setAddition(skill, 'safe', undefined) : skill

/** Only on choosing the preset. Never retime a saved dash or rewrite a sequence of separate hits. */
export function firstDash(skill: SkillFile, cuts: readonly number[], choice: 'dash' | 'dodge', box = skill.hitbox): SkillFile {
  const start = cutStarts(cuts)[skill.activeStart] ?? 0
  const end = start + combatOf(skill).dashMs
  if (choice === 'dodge') {
    const fromMs = Math.min(start, MAX_WINDOW_MS - MIN_WINDOW_MS)
    const safe = { fromMs, toMs: clamp(end, fromMs + MIN_WINDOW_MS, MAX_WINDOW_MS) }
    return setAddition(setHits({ ...skill, hitboxes: [] }, []), 'safe', safe)
  }
  const boxes = attackBoxes(skill)
  if (boxes.length > 1) return skill
  const entry = boxes[0] ?? { id: 'attack', group: 1, box }
  const to = cuts.length > skill.activeStart ? cutAt(cuts, end - 1) : skill.activeEnd
  return withBoxes(skill, [{ ...entry, from: skill.activeStart, to }])
}

// ── When it hits ──

// 「맞았을 때만」을 끄면 맞는 컷에 '늘'로 놓인다. 다른 컷에 놓은 것은 옮기지 않는다.
export function hitFramePatch(skill: SkillFile, hitFrame: number): Pick<SkillFile, 'hitFrame'> & Partial<Pick<SkillFile, 'effects'>> {
  if (hitFrame === skill.hitFrame) return { hitFrame }
  const effects = skill.effects.map(ref => ref.at === 'frame' && ref.when === 'always' && ref.frame === skill.hitFrame
    ? { ...ref, frame: hitFrame } : ref)
  return { hitFrame, effects }
}

const heldIn = (frame: number, from: number, to: number): number => clamp(frame, from, to)

/** The active cuts follow the boxes. A dash may start before its first box. */
function withBoxes(skill: SkillFile, boxes: AttackBox[]): SkillFile {
  if (!boxes.length) return { ...skill, hitboxes: [] }
  const first = Math.min(...boxes.map(({ from }) => from)), activeEnd = Math.max(...boxes.map(({ to }) => to))
  const activeStart = deliveryOf(skill)?.kind === 'dash' ? Math.min(skill.activeStart, first) : first
  return { ...skill, hitboxes: boxes, hitbox: boxes[0].box, activeStart, activeEnd, ...hitFramePatch(skill, heldIn(skill.hitFrame, activeStart, activeEnd)) }
}

// Cooldown starts at cast, recovery starts after the animation. Keep a single hit's pause.
export function fitAttackTiming(skill: SkillFile, cuts: readonly number[]): SkillFile | null {
  const combat = combatOf(skill)
  if (deliveryOf(skill)?.kind !== 'melee' || skill.cooldownMs !== 600 || castLead(skill) || !cuts.length) return null
  if (combat.recoveryMs && combat.recoveryMs !== DEFAULT_COMBAT.recoveryMs) return null
  if (new Set(attackBoxes(skill).map(box => box.group)).size !== 1) return null
  // A pause of its own replaces the usual one, by contact and by who stops.
  if (skill.feedbacks?.some(piece => piece.kind === 'hitstop')) return null
  const cooldownMs = sum(cuts) + (combat.hitstopTarget === 'target' ? 0 : skill.staging.hitstop)
  if (cooldownMs >= skill.cooldownMs) return null
  return setCombat({ ...skill, cooldownMs }, { recoveryMs: 0 })
}

/** Only move the leading edge. Preserve later hits and the start of a dash. */
export function alignHitStart(skill: SkillFile): SkillFile {
  const boxes = attackBoxes(skill)
  const first = Math.min(...boxes.map(({ from }) => from))
  return withBoxes(skill, boxes.map(box => box.from === first || box.from < skill.hitFrame ? { ...box, from: skill.hitFrame } : box))
}

/** The skill on another motion: what stood on a cut the motion does not have moves to its last one. */
export function withMotion(skill: SkillFile, character: string, motion: string, cuts: number): SkillFile {
  const at = (cut: number): number => clamp(cut, 0, cuts - 1)
  return { ...skill, character, motion, hitFrame: at(skill.hitFrame), activeStart: at(skill.activeStart), activeEnd: at(skill.activeEnd),
    ...(skill.hitboxes && { hitboxes: skill.hitboxes.map((box) => ({ ...box, from: at(box.from), to: at(box.to) })) }),
    effects: skill.effects.map((item) => ({ ...item, frame: at(item.frame) })),
    ...(skill.sounds && { sounds: skill.sounds.map((item) => ({ ...item, frame: at(item.frame) })) }) }
}

export const setBox = (skill: SkillFile, id: string, box: CombatBox): SkillFile => {
  const boxes = attackBoxes(skill).map((entry) => entry.id === id ? { ...entry, box } : entry)
  return { ...skill, hitboxes: boxes, hitbox: boxes[0]?.box ?? skill.hitbox }
}
/** `from` and `to` are cuts, both inside. */
export function setBoxCuts(skill: SkillFile, id: string, from: number, to: number, cuts: number): SkillFile {
  const low = clamp(from, 0, cuts - 1), high = clamp(to, low, cuts - 1)
  return withBoxes(skill, attackBoxes(skill).map((entry) => entry.id === id ? { ...entry, from: low, to: high } : entry))
}

/** A blank value follows the cuts, including later changes made by Paint. */
export function setHitMs(skill: SkillFile, id: string, ms: number | null): SkillFile {
  const hitMs = ms === null ? undefined : Math.max(MIN_HIT_MS, Math.round(ms))
  if (attackBoxes(skill).find((entry) => entry.id === id)?.hitMs === hitMs) return skill
  return { ...skill, hitboxes: attackBoxes(skill).map((entry) => {
    if (entry.id !== id) return entry
    const { hitMs: _old, ...next } = entry
    return hitMs === undefined ? next : { ...next, hitMs }
  }) }
}

export function dragHitEnd(skill: SkillFile, id: string, cuts: number[], by: number, snapMs: number): SkillFile {
  const entry = attackBoxes(skill).find(box => box.id === id)
  if (!entry) return skill
  const starts = cutStarts(cuts), start = starts[entry.from]
  const at = clamp(Math.round(boxEnd(entry, starts) + by), start, starts[cuts.length])
  const edge = Math.max(entry.from + 1, nearestEdge(cuts, at))
  // Cuts shorter than the least time can only be taken whole.
  const whole = Math.abs(starts[edge] - at) <= snapMs || at >= starts[cuts.length] || (at < start + MIN_HIT_MS && starts[edge] <= start + MIN_HIT_MS)
  const ms = Math.max(MIN_HIT_MS, at - start), to = whole ? edge - 1 : cutAt(cuts, start + ms - 1)
  const next = to === entry.to ? skill : setBoxCuts(skill, id, entry.from, to, cuts.length)
  return setHitMs(next, id, whole ? null : ms)
}

/** An arrow key takes the end to the next cut edge from where it is, never the other way. */
export function stepHitEnd(skill: SkillFile, id: string, cuts: number[], by: number): SkillFile {
  const entry = attackBoxes(skill).find(box => box.id === id)
  if (!entry) return skill
  const starts = cutStarts(cuts), end = boxEnd(entry, starts)
  const edge = by > 0 ? starts.findIndex(start => start > end) : starts.findLastIndex(start => start < end)
  return edge <= entry.from ? skill : setHitMs(setBoxCuts(skill, id, entry.from, edge - 1, cuts.length), id, null)
}

/** Moving the start leaves the end where it is. */
export function setHitStart(skill: SkillFile, id: string, from: number, cuts: number[]): SkillFile {
  const entry = attackBoxes(skill).find(box => box.id === id)
  if (!entry) return skill
  const starts = cutStarts(cuts), first = clamp(from, 0, cutAt(cuts, boxEnd(entry, starts) - 1))
  if (first === entry.from) return skill
  const next = setBoxCuts(skill, id, first, entry.to, cuts.length)
  return entry.hitMs === undefined ? next : setHitMs(next, id, starts[entry.from] + entry.hitMs - starts[first])
}

export const nextId = (used: readonly { id: string }[], stem: string): string => {
  for (let n = used.length + 1; ; n++) if (!used.some(({ id }) => id === `${stem}-${n}`)) return `${stem}-${n}`
}
/** One more box: a hit of its own, or with `group` part of a hit there is. */
export function addBox(skill: SkillFile, box: CombatBox, frame: number, group?: number): SkillFile {
  const boxes = attackBoxes(skill)
  return withBoxes(skill, [...boxes, { id: nextId(boxes, 'box'), group: group ?? Math.max(0, ...boxes.map((entry) => entry.group)) + 1, from: frame, to: frame, box }])
}
/** A dash without a box only moves; a strike keeps its last one. A hit's own damage goes with its last box. */
export function removeBox(skill: SkillFile, id: string): SkillFile {
  const boxes = attackBoxes(skill), rest = boxes.filter((entry) => entry.id !== id)
  if (!rest.length && deliveryOf(skill)?.kind !== 'dash') return skill
  const next = withBoxes(skill, rest)
  return setHits(next, (next.hits ?? []).filter((hit) => rest.some(({ group }) => group === hit.group)))
}

function setHits(skill: SkillFile, hits: NonNullable<SkillFile['hits']>): SkillFile {
  const { hits: _old, ...rest } = skill
  return hits.length ? { ...rest, hits } : rest
}
/** `group` null: the skill's own damage. A hit given the same as the skill's goes back to following it. */
export function setDamage(skill: SkillFile, group: number | null, damage: number): SkillFile {
  const value = clamp(Math.round(damage), 0, 9999)
  if (group === null) return { ...skill, damage: value }
  const hits = skill.hits ?? [], own = hits.find((hit) => hit.group === group), rest = hits.filter((hit) => hit.group !== group)
  const { damage: _old, ...timed } = own ?? { group }
  const next = value === skill.damage ? own?.fromAgeMs === undefined ? null : timed : { ...timed, damage: value }
  return setHits(skill, [...rest, ...(next ? [next] : [])].sort((a, b) => a.group - b.group))
}

/** The cut where a dash sets off, a shot leaves or the ground is struck. */
export function setStart(skill: SkillFile, frame: number, cuts: number): SkillFile {
  const boxes = attackBoxes(skill)
  const activeStart = clamp(frame, 0, Math.min(cuts - 1, ...boxes.map(({ from }) => from)))
  const activeEnd = Math.max(activeStart, skill.activeEnd)
  return { ...skill, activeStart, activeEnd, ...hitFramePatch(skill, heldIn(skill.hitFrame, activeStart, activeEnd)) }
}

// ── Shots ──

export function setShots(skill: SkillFile, patch: Partial<SkillShots>): SkillFile {
  const now = shotsOf(skill), count = clamp(Math.round(patch.count ?? now.count), 1, 16)
  if (count < 2) return setAddition(skill, 'shots', undefined)
  const fan = now.count < 2 && !now.spreadDeg && !now.gapMs ? 30 : now.spreadDeg
  const spreadDeg = clamp(Math.round(patch.spreadDeg ?? fan), 0, 360), gapMs = clamp(Math.round(patch.gapMs ?? now.gapMs), 0, 600)
  return setAddition(skill, 'shots', { count, ...(spreadDeg && { spreadDeg }), ...(gapMs && { gapMs }) })
}

export const setAim = (skill: SkillFile, mouse: boolean): SkillFile => setAddition(skill, 'aim', mouse ? 'mouse' : undefined)
export const setShotHeight = (skill: SkillFile, height: number): SkillFile => setAddition(skill, 'shotHeight', clamp(Math.round(height), 0, 256) || undefined)

/** Where a shot leaves, from the feet; the feet themselves when nothing says otherwise. */
export function muzzleOf(skill: SkillFile): { x: number; y: number } {
  const origin = deliveryOf(skill)?.origin
  return (origin && groundAt(skill, skill.activeStart, origin)) || { x: 0, y: 0 }
}
/** Only the key the shot leaves by moves; the others, and what else hangs on them, stay. */
export function setMuzzle(skill: SkillFile, x: number, y: number): SkillFile {
  const origin = deliveryOf(skill)?.origin ?? 'muzzle', keys = skill.anchors?.[origin] ?? []
  const used = keys.reduce<AnchorKey | null>((last, key) => key.frame <= skill.activeStart && (!last || key.frame >= last.frame) ? key : last, null)
  const at = { frame: used?.frame ?? 0, x: clamp(Math.round(x), -256, 256), y: clamp(Math.round(y), -256, 256) }
  const next = [...keys.filter((key) => key.frame !== at.frame), at].sort((a, b) => a.frame - b.frame)
  return { ...setDelivery(skill, { origin }), anchors: { ...skill.anchors, [origin]: next } }
}

/** A new shot leaves from here, the hand or the middle of the body, unless a place is set. From above the ground is what
 * a shot flies over, so there only its picture is lifted. */
export function startShot(skill: SkillFile, at: { x: number; y: number }, view: CombatView): SkillFile {
  const delivery = deliveryOf(skill)
  if (delivery?.kind !== 'projectile' || delivery.origin) return skill
  if (view === 'top') return skill.combat?.shotHeight === undefined ? setShotHeight(skill, -at.y) : skill
  return skill.anchors?.muzzle?.length ? setDelivery(skill, { origin: 'muzzle' }) : setMuzzle(skill, at.x, at.y)
}

/** How far a shot flies stays when it gets faster. */
export function setShotSpeed(skill: SkillFile, speed: number): SkillFile {
  const delivery = deliveryOf(skill)
  if (!delivery) return skill
  const next = clamp(tens(speed), 10, 600)
  return setDelivery(skill, { speed: next, lifetimeMs: clamp(Math.round(delivery.speed * delivery.lifetimeMs / next), 40, 6000) })
}
export function setShotRange(skill: SkillFile, px: number): SkillFile {
  const delivery = deliveryOf(skill)
  return delivery ? setDelivery(skill, { lifetimeMs: clamp(tens(px / delivery.speed * 1000), 40, 6000) }) : skill
}

// ── Effects and sounds ──

export const EFFECT_OFFSET = 128

/** The moments a mark sticks to: the motion's start, each cut and, when it lands, the hit. */
export function moveCue<T extends Pick<SkillEffect | SkillSound, 'at' | 'frame' | 'when'>>(cue: T, at: number, cuts: readonly number[], hitAt: number | null, hitFrame: number): T {
  const frame = cutAt(cuts, at), start = cutStarts(cuts)[frame]
  const edge = nearestEdge(cuts, at), near = edge < cuts.length ? edge : frame
  if (hitAt !== null && Math.abs(at - hitAt) <= Math.min(...[start, cutStarts(cuts)[near]].map((time) => Math.abs(at - time)))) return { ...cue, at: 'hit', when: 'hit' }
  // Before the hit nothing can depend on it.
  const when = near < hitFrame ? 'always' : cue.when
  return near === 0 ? { ...cue, at: 'start', when: 'always' } : { ...cue, at: 'frame', frame: near, when }
}

export function atHit(ref: SkillEffect): SkillEffect {
  return { ...ref, at: 'hit', when: 'hit', delayMs: undefined,
    ...(ref.peak && { peak: { ...ref.peak, offsetMs: undefined } }) }
}

/** A placement can start between cuts. Keep a contact as the trigger when dragging within its cut. */
export function moveEffect(ref: SkillEffect, at: number, cuts: readonly number[], hitAt: number | null, hitFrame: number): SkillEffect {
  if (hitAt !== null && Math.abs(Math.round(at) - hitAt) <= 8) return atHit(ref)
  const time = clamp(Math.round(at), 0, sum(cuts) - 1)
  const frame = cutAt(cuts, time), start = cutStarts(cuts)[frame]
  if (hitAt !== null && hitAt >= start && time > hitAt && ref.at === 'hit') {
    return { ...ref, at: 'hit', when: 'hit', delayMs: time - hitAt || undefined }
  }
  const when = frame === 0 || frame < hitFrame ? 'always' : ref.when
  return { ...ref, at: frame === 0 ? 'start' : 'frame', frame, when, delayMs: time - start || undefined }
}

/** An effect that shows where an attack touches, on a moment that touches nobody. */
export const lostContact = (piece: Feedback): boolean => piece.kind === 'effect' && (piece.attach === 'contact' || piece.attach === 'target') &&
  (piece.trigger.kind === 'cast' || piece.trigger.kind === 'motion' || piece.trigger.kind === 'miss')
export const lostContactRef = (ref: SkillEffect, hitFrame: number): boolean => (ref.attach === 'contact' || ref.attach === 'target') && ref.when === 'always' &&
  (ref.at === 'start' || ref.at === 'frame' && ref.frame <= hitFrame)

// ── The size a new attack starts with ──

/** Bounds in frame pixels, across the motion or just its striking cut. */
export function paintedBounds(data: Uint8Array | Uint8ClampedArray | null, bitmap: { width: number; height: number },
  { frameWidth, frameHeight, frameCount }: Pick<SpriteSheet, 'frameWidth' | 'frameHeight' | 'frameCount'>, cut?: number): { x0: number; y0: number; x1: number; y1: number } {
  const start = cut === undefined ? 0 : cut * frameWidth
  const end = Math.min(cut === undefined ? frameWidth * frameCount : start + frameWidth, bitmap.width)
  const box = { x0: frameWidth, y0: frameHeight, x1: 0, y1: 0 }
  for (let y = 0; data && y < Math.min(frameHeight, bitmap.height); y++) {
    for (let x = start; x < end; x++) {
      // A smooth strike can have nearly transparent specks well past the visible hand.
      if (data[(y * bitmap.width + x) * 4 + 3] < (cut === undefined ? 1 : 16)) continue
      const at = x % frameWidth
      if (at < box.x0) box.x0 = at
      if (at >= box.x1) box.x1 = at + 1
      if (y < box.y0) box.y0 = y
      box.y1 = y + 1
    }
  }
  if (box.x1 > box.x0) return box
  return cut === undefined ? { x0: 0, y0: 0, x1: frameWidth, y1: frameHeight }
    : paintedBounds(data, bitmap, { frameWidth, frameHeight, frameCount })
}

/** The painted part of the attack's picture in front of the body, from the feet, in game px. */
export interface PaintedReach { front: number; top: number; bottom: number }
export function boxForBody({ front, top, bottom }: PaintedReach, view: CombatView, smooth = false): CombatBox {
  // Allow a little past the hand. Keep a minimum for a weapon drawn as a separate effect.
  const reach = smooth ? Math.max(front * 1.2, (bottom - top) / 4) : Math.max(front, (bottom - top) * 0.8)
  const x = 2, width = clamp(Math.round(reach) - x, 12, MAX_BOX)
  if (view === 'top') { const deep = clamp(Math.round(width * 0.8), 12, MAX_BOX); return { x, y: -Math.round(deep / 2), width, height: deep } }
  const inset = Math.min(4, Math.max(0, (bottom - top) / 8)), y = clamp(Math.round(top + inset), -MAX_BOX, 0)
  return { x, y, width, height: clamp(Math.round(bottom - inset / 2) - y, 8, MAX_BOX) }
}

/** A skill just given its first box hits with this one instead of the small default. */
export const withNewBox = (skill: SkillFile, box: CombatBox): SkillFile => skill.hitboxes?.length === 1 ? { ...skill, hitbox: box, hitboxes: [{ ...skill.hitboxes[0], box }] } : skill

/** The same from a painted box in sheet px: the middle of the cut stands on the feet, and the picture is drawn `scale` times. */
export const paintedReach = (box: { x1: number; y0: number; y1: number }, frameWidth: number, feet: number, scale: number): PaintedReach =>
  ({ front: (box.x1 - frameWidth / 2) * scale, top: (box.y0 - feet) * scale, bottom: (box.y1 - feet) * scale })

export function suggestPeak(counts: number[]): number | null {
  const most = Math.max(...counts)
  return most && counts.filter(count => count >= most * 0.9).length === 1 ? counts.indexOf(most) : null
}

/** Real event times include hitstop. Only move to a cut that improves the match. */
export function peakMatch(starts: (number | undefined)[], start: number, hit: number, delay: number) {
  const target = hit - delay, delta = Math.round(start - target)
  // Start on the preceding cut and wait the remainder. Even the first cut may be too late.
  const first = starts.findIndex(time => time !== undefined)
  const index = Math.max(first, starts.findLastIndex(time => time !== undefined && time <= target))
  const base = starts[index]
  if (base === undefined || Math.max(0, base - target) >= Math.abs(delta)) return { delta, frame: null, delayMs: 0 }
  return { delta, frame: index, delayMs: Math.max(0, target - base) }
}
