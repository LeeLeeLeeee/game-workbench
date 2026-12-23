import { rmSync, writeFileSync } from 'node:fs'
import type { SkillFile } from '../../shared/play/types'
import { readStatusesFile, resolveStatus, STATUSES_FILE, withStatuses, type NamedStatus, type SkillStatus, type StatusesView } from '../../shared/status/status'
import { writeJsonAtomic } from '../infra/jsonStore'
import { listSkills } from './playAssets'
import { registrationBytes, registrationJson, registrationPath } from './registrationOutput'

// <game>/workbench-statuses.json: the statuses several skills share by ID (W192).

function readFile(game: string): unknown {
  try { return registrationJson(game, STATUSES_FILE) } catch { throw new Error(`${STATUSES_FILE}을 읽을 수 없습니다. 파일은 그대로 두었습니다.`) }
}

export function readStatuses(game: string): Pick<StatusesView, 'statuses' | 'problem'> {
  try {
    const problems: string[] = []
    const statuses = readStatusesFile(readFile(game), problems)
    return { statuses, problem: problems.length ? problems.join('\n') : null }
  } catch (error) {
    return { statuses: {}, problem: error instanceof Error ? error.message : String(error) }
  }
}

/** What a hit of this skill puts on its target in this game, for the rules of a fight. */
export function statusRule(game: string, skill: SkillFile): { status?: SkillStatus } {
  const status = resolveStatus(skill, typeof skill.combat?.status === 'string' ? readStatuses(game).statuses : {})
  return status ? { status } : {}
}

function usesOf(game: string): StatusesView['uses'] {
  const uses: StatusesView['uses'] = {}
  for (const { skill } of listSkills(game)) {
    const id = skill?.combat?.status
    if (skill && typeof id === 'string') (uses[id] ??= []).push({ id: skill.id, name: skill.name })
  }
  return uses
}

export const listStatuses = (game: string): StatusesView => ({ ...readStatuses(game), uses: usesOf(game) })
export const statusUsers = (game: string, id: string): StatusesView['uses'][string] => usesOf(game)[id] ?? []

/** Writes the changed statuses and returns how to put the file back as it was. */
export function writeStatuses(game: string, changes: Readonly<Record<string, NamedStatus | null>>): () => void {
  const next = withStatuses(readFile(game), changes), before = registrationBytes(game, STATUSES_FILE)
  if (!next) return () => {}
  const { path } = registrationPath(game, STATUSES_FILE)
  writeJsonAtomic(path, next, false)
  return () => { if (before) writeFileSync(path, before); else rmSync(path, { force: true }) }
}
