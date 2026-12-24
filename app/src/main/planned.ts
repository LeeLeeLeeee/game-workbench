// 기획판(game-planner)에서 만든 게임과 방의 표시. 기획판은 이 파일을 읽어 어느 조각이 어느 방인지 안다.
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { readJsonOptional } from './infra/jsonStore'
import { ensureWorkbenchDir, isRecord, workbenchDir, writeJsonAtomic } from './workbench'

export interface Planned { version: 1; plan: string; rooms: Record<string, string> }

const plannedPath = (game: string): string => join(workbenchDir(game), 'planned.json')

/** null: 기획에서 만든 적이 없는 게임. A file that cannot be read throws, so it is never written over. */
export function readPlanned(game: string): Planned | null {
  const raw = readJsonOptional(plannedPath(game))
  if (raw === undefined) return null
  if (!isRecord(raw) || raw.version !== 1 || typeof raw.plan !== 'string' || !isRecord(raw.rooms) ||
    !Object.values(raw.rooms).every((room) => typeof room === 'string')) throw new Error('형식이 다릅니다.')
  return raw as unknown as Planned // Checked above.
}

export function writePlanned(game: string, planned: Planned): void {
  ensureWorkbenchDir(game)
  writeJsonAtomic(plannedPath(game), planned)
}

/** 새 게임은 아직 없는 폴더에만 만든다. */
export function newGameFolderTaken(folder: string): { problem: string } | null {
  return lstatSync(folder, { throwIfNoEntry: false }) ? { problem: `이미 있는 폴더라 새 게임을 만들지 않았습니다 · ${folder}` } : null
}
