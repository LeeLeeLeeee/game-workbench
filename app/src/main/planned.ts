// 기획판(game-planner)에서 만든 게임과 방의 표시. 기획판은 이 파일을 읽어 어느 조각이 어느 방인지 안다.
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { ensureWorkbenchDir, workbenchDir, writeJsonAtomic } from './workbench'

export interface Planned { version: 1; plan: string; rooms: Record<string, string> }

export function writePlanned(game: string, planned: Planned): void {
  ensureWorkbenchDir(game)
  writeJsonAtomic(join(workbenchDir(game), 'planned.json'), planned)
}

/** 새 게임은 아직 없는 폴더에만 만든다. */
export function newGameFolderTaken(folder: string): { problem: string } | null {
  return lstatSync(folder, { throwIfNoEntry: false }) ? { problem: `이미 있는 폴더라 새 게임을 만들지 않았습니다 · ${folder}` } : null
}
