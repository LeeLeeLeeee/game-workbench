import { constants, copyFileSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { MotionTiming, SkillFile } from '../../shared/playAssets'
import type { PlaySaveResult, SkillEntry } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import { editMotions } from './hand'
import { parseMotionLayout } from './layout'
import { isPlainName } from './scan'

/** Under the character registration lock, make the new motion visible to skill reference checks.
 * Restore both the motion list and its sheets if the skill cannot be written. */
export function saveTiming(game: string, skill: SkillFile, timing: MotionTiming, skills: SkillEntry[], save: () => PlaySaveResult): PlaySaveResult {
  const { source, copy, undo, before, durations } = timing
  const result = editMotions(game, skill.character, (motions, dir, write) => {
    const expected = undo && copy ? copy : source
    const previous = skills.find(entry => entry.id === skill.id)?.skill
    const members = Object.keys(motions).filter(name => {
      const entry = motions[name]
      return name === source || (isRecord(entry) && entry.of === source)
    })
    if (previous?.character !== skill.character || previous.motion !== expected || skill.motion !== (copy && !undo ? copy : source)
      || !members.length || members.length !== Object.keys(before).length || (copy !== undefined && (!copy || !copy.startsWith(source + '-')))) {
      throw new Error('동작 목록이 바뀌었습니다. 다시 열어 주세요.')
    }
    let written = false
    const original = { ...motions }, rollback: (() => void)[] = []
    try {
      for (const name of members) {
        const entry = motions[name]
        if (!isRecord(entry) || !Object.hasOwn(before, name) || !isDeepStrictEqual(entry.durations ?? null, undo && !copy ? durations : before[name])) {
          throw new Error('컷 시간이 바뀌었습니다. 다시 열어 주세요.')
        }
        const to = copy ? name === source ? copy : `${copy}-${entry.dir}` : name
        const next = { ...entry, ...(copy && name !== source && { of: copy }), durations: undo && !copy ? before[name] ?? undefined : durations }
        parseMotionLayout(to, next)
        if (!copy) { motions[to] = next; continue }
        if (!isPlainName(name) || !isPlainName(to)) throw new Error('동작 이름을 확인하세요.')
        const from = join(dir, name + '.png'), file = join(dir, to + '.png')
        if (!lstatSync(from).isFile()) throw new Error('동작 그림을 확인하세요.')
        if (!undo) {
          if (Object.hasOwn(motions, to)) throw new Error('같은 이름의 동작이 있습니다.')
          copyFileSync(from, file, constants.COPYFILE_EXCL)
          rollback.push(() => unlinkSync(file))
          motions[to] = next
          continue
        }
        const used = skills.some(({ id, skill: other }) => id !== skill.id && other?.character === skill.character && (other.motion === copy || other.motion === to))
        const bytes = lstatSync(file).isFile() ? readFileSync(file) : null
        if (!bytes || used || !isDeepStrictEqual(motions[to], next) || !readFileSync(from).equals(bytes)) {
          throw new Error('복사한 동작을 다른 곳에서 쓰거나 고쳐서 되돌릴 수 없습니다.')
        }
        unlinkSync(file)
        rollback.push(() => writeFileSync(file, bytes, { flag: 'wx' }))
        delete motions[to]
      }
      write()
      written = true
      const saved = save()
      if (!saved.ok) throw new Error(saved.message)
    } catch (error) {
      for (const restore of rollback) restore()
      if (!written) throw error
      for (const name of Object.keys(motions)) delete motions[name]
      Object.assign(motions, original)
      write()
      throw error
    }
  })
  return result.ok ? { ok: true, id: skill.id } : result
}
