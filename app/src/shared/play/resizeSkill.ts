import { MAX_BOX, type CombatBox, type SkillFile } from './types'

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

/**
 * A skill for a body `ratio` times as tall: where it strikes, where shots leave, where its effects are put and how far it
 * dashes. A shot's own size and speed, the damage and every time stay. `old`: the motion the skill was made on, `groundY`:
 * the new one's row of feet.
 */
export function resizeSkill(skill: SkillFile, ratio: number, old: { scale: number; groundY?: number }, groundY?: number): SkillFile {
  const size = (value: number, max: number): number => clamp(Math.round(value * ratio), -max, max)
  const resizeBox = ({ groundY: row, ...box }: CombatBox): CombatBox => {
    // The box may name another row of feet than its motion: the game moves it by the difference.
    const y = box.y + (row !== undefined && old.groundY !== undefined ? (row - old.groundY) * old.scale : 0)
    const [left, top] = [size(box.x, MAX_BOX), size(y, MAX_BOX)]
    return { x: left, y: top, width: clamp(size(box.x + box.width, 2 * MAX_BOX) - left, 1, MAX_BOX),
      height: clamp(size(y + box.height, 2 * MAX_BOX) - top, 1, MAX_BOX), ...(groundY !== undefined && { groundY }) }
  }
  const place = <T extends { offsetX: number; offsetY: number }>(item: T): T => ({ ...item, offsetX: size(item.offsetX, 128), offsetY: size(item.offsetY, 128) })
  const { combat } = skill
  const delivery = combat?.delivery
  return {
    ...skill,
    hitbox: resizeBox(skill.hitbox),
    ...(skill.hitboxes && { hitboxes: skill.hitboxes.map((entry) => ({ ...entry, box: resizeBox(entry.box) })) }),
    ...(skill.anchors && { anchors: Object.fromEntries(Object.entries(skill.anchors).map(([name, keys]) =>
      [name, keys.map((key) => ({ ...key, x: size(key.x, 256), y: size(key.y, 256) }))])) }),
    effects: skill.effects.map(place),
    ...(skill.feedbacks && { feedbacks: skill.feedbacks.map((item) => item.kind === 'effect' ? place(item) : item) }),
    ...(combat && { combat: { ...combat,
      dashDistance: combat.dashDistance && Math.max(1, size(combat.dashDistance, 256)),
      ...(combat.shotHeight !== undefined && { shotHeight: size(combat.shotHeight, 256) }),
      // An area is itself what strikes; a shot keeps the size of its picture.
      ...(delivery?.kind === 'area' && { delivery: { ...delivery, radius: clamp(size(delivery.radius, 120), 1, 120) } }) } })
  }
}
