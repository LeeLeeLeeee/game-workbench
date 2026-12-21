import type { AixelImportApply, AixelImportResult } from '../../shared/aixelImport'
import { applyAixelImport, planAixelImport, recoverAixelImports, type ImportReceiver } from '../assets/aixelImport'
import { isGodotEditorOpen } from '../gym/projectFile'
import { scheduleGodotReimport } from '../infra/godotRunner'
import type { RecoveredImport } from './library'

// The import screen's calls into the merge core (import-contract.md).
export const planImport = planAixelImport

export function applyImport(game: string, request: AixelImportApply,
  options?: { godot: string | null; onGodotFailure: (message: string) => void }, receiver?: ImportReceiver): AixelImportResult {
  return applyAixelImport(game, request, () => {
    if (!options?.godot) return
    scheduleGodotReimport(options.godot, game, () => isGodotEditorOpen(game), error => {
      console.warn('aixel 설치 뒤 Godot 가져오기 실패', game, error)
      options.onGodotFailure('그림은 설치했습니다. Godot이 새 그림을 읽지 못했습니다. Godot 편집기에서 이 게임을 열어 주세요.')
    })
  }, receiver)
}

/** Finishes or rolls back every interrupted aixel import of the game. */
export const recoverImports = (game: string): RecoveredImport[] => recoverAixelImports(game)
