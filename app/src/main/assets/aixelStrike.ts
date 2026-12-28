import type { AixelStrike, AixelStrikePicks } from '../../shared/aixelImport'
import { attackBoxes, attackBoxToFeet, defaultAttackBox, parseSkill } from '../../shared/playAssets'
import { deliveryOf } from '../../shared/play/combatPrimitives'
import { MAX_BOX, type CombatBox, type CombatView } from '../../shared/play/types'
import { frameStart } from '../../shared/skillFeedback'
import { boxForBody, paintedBounds, paintedReach } from '../../shared/skillStage'
import { isRecord } from '../workbench'
import type { picture } from './aixelFiles'
import type { readAixelSkills } from './aixelSkills'

type Sheet = NonNullable<ReturnType<typeof picture>>
type Source = { sheet: Sheet; motion: Record<string, unknown>; times?: number[]; smooth: boolean }

function marker({ sheet, motion }: Source) {
  const notes = motion.frameIntents
  if (!Array.isArray(notes) || notes.length !== sheet.ref.frameCount) return -1
  return notes.findIndex(note => isRecord(note) && typeof note.intent === 'string' && note.intent.includes('타격'))
}

function feet({ motion, sheet }: Source) {
  const ground = isRecord(motion.partRig) ? motion.partRig.groundY : motion.directionGroundY
  return typeof ground === 'number' ? ground : sheet.ref.frameHeight
}

function measure(source: Source, cut: number, scale: number, view: CombatView) {
  const { sheet: { png, ref }, smooth } = source
  const bounds = paintedBounds(png.data, png, ref, cut)
  const reach = paintedReach(bounds, ref.frameWidth, feet(source), scale)
  return boxForBody(reach, view, smooth)
}

const edge = (box: CombatBox) => box.x + box.width
const sameBox = (a: CombatBox, b: CombatBox) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.turn === b.turn

/** Only a real incoming 타격 note can offer a change. A skill's middle-frame fallback is not one. */
export function compareStrikes(skills: ReturnType<typeof readAixelSkills>, game: Source, bundle: Source,
  scale: number, view: CombatView): AixelStrike[] {
  const next = marker(bundle)
  if (next < 0 || !skills.length) return []
  const old = marker(game)
  const at = (frame: number, source: Source) => ({ frame, feet: feet(source),
    ...(view === 'side' && { height: source.sheet.ref.frameHeight }), ...(source.times && { ms: frameStart(source.times, frame) }) })
  const after = at(next, bundle)
  const fresh = measure(bundle, next, scale, view)
  return skills.flatMap(({ id, name, raw }) => {
    const parsed = parseSkill(raw)
    if (!parsed.ok) return []
    const skill = parsed.value
    const kind = deliveryOf(skill)?.kind ?? 'melee'
    if (kind !== 'melee' && kind !== 'projectile') return []
    const projectile = kind === 'projectile'
    const skillFrame = projectile ? skill.activeStart : skill.hitFrame
    const frame = old >= 0 ? old : skillFrame
    if (frame >= game.sheet.ref.frameCount) return []
    const before = at(frame, game)
    const boxes = projectile ? [] : attackBoxes(skill).map(({ box }) =>
      skill.version === 1 && view === 'top' ? attackBoxToFeet(box) : box)
    const previous = measure(game, frame, scale, view)
    const front = Math.max(...boxes.map(edge))
    const changed = !projectile && edge(previous) !== edge(fresh) && front !== edge(fresh)
    const box = boxes[0]
    const resized = boxes.map(b => ({ ...b, width: Math.min(MAX_BOX, Math.max(1, b.width + edge(fresh) - front)) }))
    const end = Math.max(...resized.map(edge))
    const range = changed && box && end !== front ? { before: front, after: end, boxes: resized,
      custom: boxes.length !== 1 || !sameBox(box, previous) && !sameBox(box, defaultAttackBox(view)) } : undefined
    if (!range && frame === next && before.ms === after.ms) return []
    return [{ id, name, projectile, before, after, skillFrame, scale, boxes, range }]
  })
}

/** Apply after ordinary cut-ID moves, to the same staged file. A projectile leaves on activeStart. */
export function applyStrike(raw: Record<string, unknown>, change: AixelStrike, pick: AixelStrikePicks[string], count: number) {
  const boxes = Array.isArray(raw.hitboxes) ? raw.hitboxes.filter(isRecord) : []
  const hit = raw.hitFrame
  const start = raw.activeStart
  const target = change.after.frame
  if (pick.timing === true && typeof hit === 'number' && typeof start === 'number') {
    const delta = target - (change.projectile ? start : hit)
    const move = (n: number) => Math.max(0, Math.min(count - 1, n + delta))
    raw.hitFrame = target
    raw.activeStart = move(start)
    if (typeof raw.activeEnd === 'number') raw.activeEnd = move(raw.activeEnd)
    for (const box of boxes) {
      if (typeof box.from === 'number') box.from = move(box.from)
      if (typeof box.to === 'number') box.to = move(box.to)
    }
    for (const refs of [raw.effects, raw.sounds]) {
      if (!Array.isArray(refs)) continue
      for (const ref of refs) {
        if (!isRecord(ref) || ref.at !== 'frame' || typeof ref.frame !== 'number') continue
        if (ref.frame === hit || ref.when === 'hit' && ref.frame < target) ref.frame = target
      }
    }
  }
  if (pick.range !== true || !change.range) return
  // Preserve the box's back edge and height, and the spacing of multiple contact areas.
  const targets = raw.version === 1 ? [raw.hitbox] : boxes.map(entry => entry.box)
  for (const [i, box] of targets.entries()) {
    const preview = change.range.boxes[i]
    if (isRecord(box) && preview) box.width = preview.width
  }
}
