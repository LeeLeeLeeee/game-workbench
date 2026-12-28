import { readdirSync } from 'node:fs'
import type { AixelFrameValue, AixelImportAnswer } from '../../shared/aixelImport'
import { PLAY_ID } from '../../shared/playAssets'
import { isRecord } from '../workbench'
import { moveRange, type FrameAt } from './aixelMerge'
import { registrationPath } from './registrationOutput'

type Read = (path: string) => Buffer | null

export function readAixelSkills(game: string, asset: string, read: Read) {
  const root = registrationPath(game, 'assets/skills')
  if (!root.stat?.isDirectory()) return []
  return readdirSync(root.path, { withFileTypes: true }).filter(entry => entry.isDirectory() && PLAY_ID.test(entry.name))
    .map(entry => entry.name).sort().flatMap(id => {
      const path = 'assets/skills/' + id + '/skill.json'
      const bytes = read(path)
      if (!bytes) return []
      let raw: unknown
      try { raw = JSON.parse(bytes.toString('utf8')) } catch { return [] }
      if (!isRecord(raw) || raw.character !== asset || typeof raw.motion !== 'string') return []
      return [{ path, id, raw, motion: raw.motion, name: typeof raw.name === 'string' ? raw.name : id }]
    })
}

type Skill = ReturnType<typeof readAixelSkills>[number]

/** The skill's ranges that keep their cuts but fall on another time in the new sheet, in ms from the motion's start. */
export function movedSkillTimes(skill: Skill, at: FrameAt, before: readonly number[], after: readonly number[]) {
  const { raw } = skill
  const boxes = Array.isArray(raw.hitboxes) ? raw.hitboxes.filter(isRecord) : []
  const sum = (ms: readonly number[], end: number) => ms.slice(0, end).reduce((total, value) => total + value, 0)
  return [
    { label: '맞는 컷', from: raw.hitFrame, to: raw.hitFrame },
    { label: '발동 구간', from: raw.activeStart, to: raw.activeEnd },
    ...boxes.map((box, index) => ({ label: '타격 영역 ' + (index + 1), from: box.from, to: box.to, hitMs: box.hitMs }))
  ].flatMap(({ label, from, to, hitMs }: { label: string; from: unknown; to: unknown; hitMs?: unknown }) => {
    const moved = typeof from === 'number' && typeof to === 'number' ? moveRange(at, from, to) : null
    if (!moved || typeof from !== 'number' || typeof to !== 'number') return []
    const span = (ms: readonly number[], first: number, last: number): [number, number] =>
      [sum(ms, first), Math.min(sum(ms, last + 1), sum(ms, first) + (typeof hitMs === 'number' ? hitMs : Infinity))]
    const game = span(before, from, to), bundle = span(after, moved.from, moved.to)
    return game[0] === bundle[0] && game[1] === bundle[1] ? [] : [{ label: label + ' · ' + skill.name, game, bundle }]
  })
}
type CutAnswer = Extract<AixelImportAnswer, { kind: 'lost-frames'; pick: 'move' | 'drop' }>

/**
 * The skill values on a motion's frames. A value whose cuts are still in the new sheet follows them (`moved`);
 * a value on a cut that is gone is listed for the person to move or drop. `count` is the new frame count.
 */
export function lostSkillFrames(skill: Skill, { at, byId }: { at: FrameAt; byId: boolean }, count: number) {
  type Range = { from: number; to: number }
  const values: AixelFrameValue[] = []
  const edits: Array<(raw: Record<string, unknown>, lookup: (id: string) => number | null) => void> = []
  const shifts: Array<(raw: Record<string, unknown>) => void> = []
  const { raw } = skill
  function add(key: string, where: AixelFrameValue['where'], label: string, from: unknown, to: unknown,
    edit: (value: Record<string, unknown>, range: Range | null) => void, range?: Range | null) {
    if (typeof from !== 'number' || typeof to !== 'number') return
    const moved = range === undefined ? moveRange(at, from, to) : range
    if (moved) {
      if (moved.from !== from || moved.to !== to) shifts.push(value => edit(value, moved))
      return
    }
    const id = 'skill:' + skill.id + ':' + key
    values.push({ id, where, file: skill.path, label: label + ' · ' + skill.name, from, to })
    edits.push((value, lookup) => {
      const frame = lookup(id)
      edit(value, frame === null ? null : { from: frame, to: frame })
    })
  }
  // With cut IDs the active start and end move as one range, so reordered cuts cannot widen it silently.
  const active = byId && typeof raw.activeStart === 'number' && typeof raw.activeEnd === 'number'
    ? moveRange(at, raw.activeStart, raw.activeEnd) : undefined
  for (const [key, label] of [
    ['activeStart', '발동 시작'], ['activeEnd', '발동 끝'], ['hitFrame', '맞는 컷']
  ] as const) {
    const end = key === 'activeStart' ? active?.from : key === 'activeEnd' ? active?.to : undefined
    add(key, 'skill-active', label + ' (지우기를 고르면 마지막 유효 컷)', raw[key], raw[key],
      (value, range) => { value[key] = range?.from ?? count - 1 },
      key === 'hitFrame' || active === undefined ? undefined : end === undefined ? null : { from: end, to: end })
  }
  for (const [key, where, label] of [
    ['hitboxes', 'skill-hitbox', '타격 영역'], ['sounds', 'skill-sound', '소리'], ['effects', 'skill-effect', '효과'],
    ['motionEvents', 'skill-effect', '동작 이벤트']
  ] as const) {
    const entries = raw[key]
    if (!Array.isArray(entries)) continue
    const delivery = isRecord(raw.combat) && isRecord(raw.combat.delivery) ? raw.combat.delivery.kind : null
    const requiredBox = key === 'hitboxes' && (delivery === 'melee' || delivery === 'dash') &&
      entries.every(entry => isRecord(entry) && typeof entry.from === 'number' && typeof entry.to === 'number' &&
        !moveRange(at, entry.from, entry.to))
    entries.forEach((entry: unknown, index: number) => {
      if (!isRecord(entry) || (key !== 'hitboxes' && key !== 'motionEvents' && entry.at !== 'frame')) return
      const box = key === 'hitboxes'
      const required = requiredBox && index === 0
      add(key + ':' + index, where, label + ' ' + (index + 1) + (required ? ' (필수 영역은 마지막 유효 컷)' : ''),
        box ? entry.from : entry.frame, box ? entry.to : entry.frame, (value, range) => {
          const list = value[key] as unknown[]
          const target = range ?? (required ? { from: count - 1, to: count - 1 } : null)
          list[index] = target === null ? null : box ? { ...entry, ...target } : { ...entry, frame: target.from }
        })
    })
  }
  const changedAnchors = new Set<string>()
  if (isRecord(raw.anchors)) {
    for (const [name, keys] of Object.entries(raw.anchors)) {
      if (!Array.isArray(keys)) continue
      keys.forEach((entry: unknown, index: number) => {
        if (!isRecord(entry)) return
        add('anchors:' + name + ':' + index, 'skill-effect', '기준점 ' + name, entry.frame, entry.frame, (value, range) => {
          if (!isRecord(value.anchors) || !Array.isArray(value.anchors[name])) return
          value.anchors[name][index] = range === null ? null : { ...entry, frame: range.from }
          changedAnchors.add(name)
        })
      })
    }
  }
  return {
    values,
    moved: shifts.length > 0,
    /** Moves the values that kept their cuts, and with `answer` the lost ones as picked. */
    apply(raw: Record<string, unknown>, answer?: CutAnswer) {
      for (const shift of shifts) shift(raw)
      if (answer) for (const edit of edits) edit(raw, id => answer.pick === 'move' ? answer.moves[id] : null)
      for (const key of ['hitboxes', 'sounds', 'effects', 'motionEvents']) {
        const list = raw[key]
        if (Array.isArray(list)) raw[key] = list.filter(value => value !== null)
      }
      // Skill validation requires the strike and every attack box to sit in the active range.
      const boxes = Array.isArray(raw.hitboxes) ? raw.hitboxes.filter(isRecord) : []
      if (answer?.pick === 'drop' && Array.isArray(raw.hits) && Array.isArray(skill.raw.hitboxes)) {
        const groups = new Set(boxes.map(box => box.group))
        const removed = new Set(skill.raw.hitboxes.filter(isRecord).map(box => box.group).filter(group => !groups.has(group)))
        raw.hits = raw.hits.filter((hit: unknown) => !isRecord(hit) || !removed.has(hit.group))
      }
      if (answer?.pick === 'drop' && Array.isArray(raw.feedbacks) && Array.isArray(skill.raw.motionEvents)) {
        const events = new Set(Array.isArray(raw.motionEvents) ? raw.motionEvents.filter(isRecord).map(event => event.id) : [])
        const removed = new Set(skill.raw.motionEvents.filter(isRecord).map(event => event.id).filter(id => !events.has(id)))
        raw.feedbacks = raw.feedbacks.filter((item: unknown) =>
          !isRecord(item) || !isRecord(item.trigger) || item.trigger.kind !== 'motion' || !removed.has(item.trigger.id))
      }
      if (isRecord(raw.anchors)) {
        for (const name of changedAnchors) {
          const keys = raw.anchors[name]
          if (!Array.isArray(keys)) continue
          const byFrame = new Map(keys.filter(isRecord).map(key => [Number(key.frame), key]))
          raw.anchors[name] = [...byFrame.entries()].sort(([a], [b]) => a - b).map(([, key]) => key)
        }
      }
      const starts = [raw.activeStart, raw.activeEnd, raw.hitFrame, ...boxes.map(box => box.from)].filter(value => typeof value === 'number')
      const ends = [raw.activeStart, raw.activeEnd, raw.hitFrame, ...boxes.map(box => box.to)].filter(value => typeof value === 'number')
      if (starts.length && ends.length) {
        raw.activeStart = Math.min(...starts)
        raw.activeEnd = Math.max(...ends)
      }
    }
  }
}
