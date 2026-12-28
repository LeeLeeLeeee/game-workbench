import type { AixelStrike, AixelStrikePicks } from '../../shared/aixelImport'
import type { DirectionId } from '../../shared/contracts/assets'
import { attackBoxes, attackBoxToFeet, defaultAttackBox, parseSkill } from '../../shared/playAssets'
import { MAX_WINDOW_MS, MIN_WINDOW_MS } from '../../shared/combat'
import { groundAt } from '../../shared/arenaCombat'
import { deliveryOf } from '../../shared/play/combatPrimitives'
import { MAX_BOX, type CombatBox, type CombatView } from '../../shared/play/types'
import { angles, horizontal } from '../../shared/strikePicture'
import { frameStart } from '../../shared/skillFeedback'
import { boxForBody, paintedBounds, paintedReach } from '../../shared/skillStage'
import { isRecord } from '../workbench'
import type { picture } from './aixelFiles'
import type { FrameAt } from './aixelMerge'
import type { readAixelSkills } from './aixelSkills'

type Sheet = NonNullable<ReturnType<typeof picture>>
type Source = { sheet: Sheet; motion: Record<string, unknown>; times?: number[]; smooth: boolean; base?: DirectionId }

/** Where each strike begins: a combo has one per hit, and a strike held over several cuts counts once. */
function markers({ sheet, motion }: Source): number[] {
  const notes = motion.frameIntents
  if (!Array.isArray(notes) || notes.length !== sheet.ref.frameCount) return []
  const strikes = notes.map(note => isRecord(note) && typeof note.intent === 'string' && note.intent.includes('타격'))
  return strikes.flatMap((strike, i) => strike && !strikes[i - 1] ? [i] : [])
}

/** The reach is read to the right of the feet, so a base picture facing the screen, away or left has none to read. */
const facesRight = ({ base }: Source) => base === undefined || base === 'e' || base === 'se' || base === 'ne'

function feet({ motion, sheet }: Source) {
  const ground = isRecord(motion.partRig) ? motion.partRig.groundY : motion.directionGroundY
  return typeof ground === 'number' ? ground : sheet.ref.frameHeight
}

function measure(source: Source, cut: number | undefined, scale: number, view: CombatView) {
  const { sheet: { png, ref }, smooth } = source
  const bounds = paintedBounds(png.data, png, ref, cut)
  const reach = paintedReach(bounds, ref.frameWidth, feet(source), scale)
  return boxForBody(reach, view, smooth)
}

const WINDOWS = [['safe', '안 맞음'], ['guard', '막음'], ['trail', '잔상']] as const
const edge = (box: CombatBox) => box.x + box.width
const sameBox = (a: CombatBox, b: CombatBox) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.turn === b.turn

/** A changed silhouette is a reason to inspect the box, never to move it.
 * Require both a visible change and a gap to the live box. Front/back pictures
 * can only tell us that something now sticks out sideways, not how high it is. */
export function strikeMismatch(raw: Record<string, unknown>, before: Sheet, after: Sheet, dir: DirectionId, scale: number, view: CombatView, follow: FrameAt) {
  if (view === 'side' && !horizontal(dir)) return false // A side room never shows it.
  const parsed = parseSkill(raw)
  if (!parsed.ok) return false
  const skill = parsed.value
  const kind = deliveryOf(skill)?.kind ?? 'melee'
  if (kind !== 'melee' && kind !== 'dash') return false
  const cut = skill.hitFrame, next = follow(cut)
  if (cut >= before.ref.frameCount || next === null || next >= after.ref.frameCount) return false
  const live = attackBoxes(skill).filter(b => b.from <= cut && cut <= b.to && b.box.turn !== false)
  if (!live.length) return false
  const bounds = ({ png, ref }: Sheet, frame: number) => {
    const { x0, x1 } = paintedBounds(png.data, png, ref, frame)
    return { left: (ref.frameWidth / 2 - x0) * scale, right: (x1 - ref.frameWidth / 2) * scale }
  }
  const old = bounds(before, cut), now = bounds(after, next)
  const changed = (a: number, b: number, saved: number, lateral = false) => {
    // A box kept apart on purpose is not reported again when the picture comes nearer to it.
    if ((a - saved) * (b - saved) > 0 && Math.abs(b - saved) <= Math.abs(a - saved)) return false
    const tolerance = Math.max(8, Math.abs(saved) * 0.2)
    return Math.abs(a - b) >= tolerance && (lateral ? b - saved : Math.abs(b - saved)) >= tolerance
  }
  if (!horizontal(dir)) {
    const bands = live.map(({ box }) => skill.version === 1 || box.y + box.height <= 0 ? attackBoxToFeet(box) : box)
    const left = Math.max(...bands.map(b => dir === 's' ? b.y + b.height : -b.y))
    const right = Math.max(...bands.map(b => dir === 's' ? -b.y : b.y + b.height))
    return changed(old.left, now.left, left, true) || changed(old.right, now.right, right, true)
  }
  const angle = Math.cos(angles[dir] * Math.PI / 180), cos = view === 'side' ? Math.sign(angle) : angle
  const distance = (extent: typeof old) => cos < 0 ? -extent.left / cos : extent.right / cos
  return changed(distance(old), distance(now), Math.max(...live.map(b => edge(b.box))))
}

/**
 * Only a real incoming 타격 note can offer a change. A skill's middle-frame fallback is not one.
 * `at` is where the import itself moves the skill's cuts (by cut ID), so the picks start from the moved numbers.
 */
export function compareStrikes(skills: ReturnType<typeof readAixelSkills>, users: (id: string) => { player: boolean; enemy: boolean },
  game: Source, bundle: Source,
  scale: number, view: CombatView, follow: FrameAt): AixelStrike[] {
  const nexts = markers(bundle)
  if (!nexts.length) return []
  const olds = markers(game)
  const at = (frame: number, source: Source) => ({ frame, feet: feet(source),
    ...(view === 'side' && { height: source.sheet.ref.frameHeight }), ...(source.times && { ms: frameStart(source.times, frame) }) })
  return skills.flatMap(({ id, name, raw }) => {
    const parsed = parseSkill(raw)
    if (!parsed.ok) return []
    const skill = parsed.value
    const kind = deliveryOf(skill)?.kind ?? 'melee'
    const spawned = kind === 'projectile' || kind === 'area'
    const entries = spawned ? [] : attackBoxes(skill)
    if (kind === 'dash' && !entries.length) return [] // A roll has no strike.
    const saved = spawned ? skill.activeStart : skill.hitFrame
    // The strike of a combo that this skill uses.
    const which = Math.max(0, olds.findLastIndex(cut => cut <= saved))
    const frame = olds[which] ?? saved
    const next = nexts[Math.min(which, nexts.length - 1)]
    if (frame >= game.sheet.ref.frameCount) return []
    const before = at(frame, game), after = at(next, bundle)
    const fresh = measure(bundle, next, scale, view)
    const skillFrame = follow(saved) ?? saved
    const boxes = entries.map(({ box }) => skill.version === 1 && view === 'top' ? attackBoxToFeet(box) : box)
    const previous = measure(game, frame, scale, view)
    // Only the boxes that end the reach on the hit cut change; other hits and boxes behind them stay.
    const live = boxes.filter((_, i) => entries[i].from <= skill.hitFrame && skill.hitFrame <= entries[i].to)
    const front = Math.max(...live.map(edge))
    const tips = live.filter(box => edge(box) === front)
    const end = Math.min(edge(fresh), ...tips.map(box => box.x + MAX_BOX))
    const changed = facesRight(game) && facesRight(bundle) && edge(previous) !== edge(fresh) && front !== end &&
      tips.length > 0 && tips.every(box => box.x < end)
    const box = boxes[0]
    const range = changed ? { before: front, after: end, boxes: boxes.map(b => tips.includes(b) ? { ...b, width: end - b.x } : b),
      // A pixel character's skill starts with the reach of the whole motion.
      custom: boxes.length !== 1 || ![previous, measure(game, undefined, scale, view), defaultAttackBox(view)].some(made => sameBox(box, made)) } : undefined
    const retimed = before.ms !== undefined && after.ms !== undefined && before.ms !== after.ms
    if (!range && (follow(frame) ?? frame) === next && !retimed) return []
    // A start whose cut is gone keeps its lead over the strike.
    const start = Math.max(0, Math.min(skillFrame, follow(skill.activeStart) ?? skillFrame - (saved - skill.activeStart)))
    const movedStart = Math.max(0, start + next - skillFrame)
    const departure = kind === 'dash' && start !== skillFrame ? { before: start, after: movedStart } : undefined
    // Only offer to move a warning that used to end exactly at activation. Keep its start (including negative lead).
    const warn = skill.combat?.warn
    const endMs = bundle.times && frameStart(bundle.times, movedStart)
    const { player, enemy } = users(id)
    const warning = enemy && warn && game.times && warn.toMs === frameStart(game.times, skill.activeStart) &&
      endMs !== undefined && endMs !== warn.toMs && endMs - warn.fromMs >= MIN_WINDOW_MS && endMs <= MAX_WINDOW_MS
      ? { start: warn.fromMs, before: warn.toMs, after: endMs } : undefined
    // What a dash or an area does from its start on the clock, such as being safe, does not follow the cuts.
    const from = game.times && frameStart(game.times, skill.activeStart)
    const windows = (kind === 'dash' || kind === 'area' ? WINDOWS : []).flatMap(([key, label]) => {
      const fromMs = skill.combat?.[key]?.fromMs
      return fromMs !== undefined && fromMs === from ? [{ label, fromMs }] : []
    })
    const lead = Math.max(0, -(warn?.fromMs ?? 0))
    const was = game.times && frameStart(game.times, saved)
    const delay = player && was !== undefined && after.ms !== undefined && was !== after.ms
      ? { before: lead + was, after: lead + after.ms } : undefined
    return [{ id, name, kind, before, after, skillFrame, departure, warning, delay, ...(windows.length && { windows }), ...(skillFrame !== saved && { follows: true as const }), scale, boxes, range }]
  })
}

/**
 * Apply after ordinary cut-ID moves, to the same staged file. Projectiles and areas spawn on activeStart.
 * Returns the cut that hits of different cuts now share because the sheet ends there.
 */
export function applyStrike(raw: Record<string, unknown>, change: AixelStrike, pick: AixelStrikePicks[string], count: number, times?: readonly number[]) {
  const boxes = Array.isArray(raw.hitboxes) ? raw.hitboxes.filter(isRecord) : []
  const hit = raw.hitFrame
  const start = raw.activeStart
  const target = change.after.frame
  let joined: { count: number; frame: number } | undefined
  if (pick.timing === true && typeof hit === 'number' && typeof start === 'number') {
    const spawned = change.kind === 'projectile' || change.kind === 'area'
    const from = spawned ? start : hit
    const delta = target - from
    const parsed = parseSkill(raw)
    const move = (n: number) => Math.max(0, Math.min(count - 1, n + delta))
    // Dropping lost cuts can put the start on the hit; the lead shown on the card still counts.
    const moved = change.departure && start === hit ? change.departure.after : move(start)
    // Other cuts of a dash or an area stay, unless that would put them on the other side of the start or the strike.
    const linked = (frame: number) => frame === hit || frame === from ? target :
      change.kind !== 'dash' && change.kind !== 'area' ? undefined :
      frame === start ? moved :
      frame < start ? Math.min(frame, moved) :
      frame < hit ? Math.max(moved, Math.min(frame, target)) : Math.max(frame, target)
    raw.hitFrame = target
    raw.activeStart = moved
    const spread = new Set(boxes.map(box => box.from)).size
    if (typeof raw.activeEnd === 'number') raw.activeEnd = move(raw.activeEnd)
    for (const box of boxes) {
      if (typeof box.from === 'number') box.from = move(box.from)
      if (typeof box.to === 'number') box.to = move(box.to)
    }
    const cuts = new Map<unknown, number>()
    for (const box of boxes) cuts.set(box.from, (cuts.get(box.from) ?? 0) + 1)
    if (cuts.size < spread) {
      const [frame, together] = [...cuts].reduce((most, cut) => cut[1] > most[1] ? cut : most)
      joined = { count: together, frame: Number(frame) }
    }
    for (const refs of [raw.effects, raw.sounds]) {
      if (!Array.isArray(refs)) continue
      for (const ref of refs) {
        if (!isRecord(ref) || ref.at !== 'frame' || typeof ref.frame !== 'number') continue
        const at = linked(ref.frame) ?? ref.frame
        ref.frame = ref.when === 'hit' ? Math.max(target, at) : at
      }
    }
    // Motion events on the strike, and the places they and the shot are read from.
    const places = new Array<{ name: string; from: number; to: number }>()
    const origin = parsed.ok ? deliveryOf(parsed.value)?.origin : undefined
    if (spawned && origin) places.push({ name: origin, from, to: target })
    for (const event of Array.isArray(raw.motionEvents) ? raw.motionEvents : []) {
      if (!isRecord(event) || typeof event.frame !== 'number') continue
      const to = linked(event.frame)
      if (to === undefined) continue
      if (typeof event.anchor === 'string' && (to !== event.frame || to === target)) places.push({ name: event.anchor, from: event.frame, to })
      event.frame = to
    }
    for (const { name, from, to } of places) {
      const keys = isRecord(raw.anchors) ? raw.anchors[name] : undefined
      const point = parsed.ok ? groundAt(parsed.value, from, name) : null
      if (!Array.isArray(keys) || !point || keys.some(key => isRecord(key) && key.frame === to)) continue
      keys.push({ frame: to, x: point.x, y: point.y })
      keys.sort((a, b) => a.frame - b.frame)
    }
  }
  // The warning ends where the skill is active, wherever the answers about lost cuts left that.
  const end = times && frameStart(times, Number(raw.activeStart))
  if (pick.warning === true && change.warning && end !== undefined && end - change.warning.start >= MIN_WINDOW_MS && end <= MAX_WINDOW_MS &&
      isRecord(raw.combat) && isRecord(raw.combat.warn)) raw.combat.warn.toMs = end
  if (pick.range !== true || !change.range) return joined
  // The same boxes as in the preview, wherever a dropped box left them in the list. Their back edge and height stay.
  const hitFrame = Number(raw.hitFrame)
  const targets = raw.version === 1 ? [raw.hitbox] :
    boxes.filter(({ from, to }) => Number(from) <= hitFrame && hitFrame <= Number(to)).map(entry => entry.box)
  for (const box of targets) {
    if (isRecord(box) && Number(box.x) + Number(box.width) === change.range.before) box.width = change.range.after - Number(box.x)
  }
  return joined
}
