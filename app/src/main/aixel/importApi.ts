import type { ApplyAixelImport, PlanAixelImport } from '../../shared/aixelImport'
import { applyAixelImport, planAixelImport, recoverAixelImports } from '../assets/aixelImport'
import type { RecoveredImport } from './library'

// The import screen's calls into the merge core (import-contract.md).
export const planImport: PlanAixelImport = planAixelImport

export const applyImport: ApplyAixelImport = applyAixelImport

/** Finishes or rolls back every interrupted aixel import of the game. */
export const recoverImports = (game: string): RecoveredImport[] => recoverAixelImports(game)
