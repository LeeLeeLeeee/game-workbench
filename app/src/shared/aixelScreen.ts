// Screen-side additions to the import contract (aixelImport.ts stays as M3-import-ui and M3-merge agreed).
import type { AixelImageRef, AixelImportPlan, AixelLibraryView, AixelSource } from './aixelImport'

/** A character already in the game to stand next to (방에서의 크기). */
export interface AixelReference {
  name: string
  image: AixelImageRef
  gameScale: number
  /** The profile's reference height in px; null without one. */
  referenceHeight: number | null
}

/** An interrupted import that recovery rolled back; the game keeps what it had (recovered lists the finished ones). */
export interface AixelRolledBack {
  assetId: string
  displayName: string
  /** Version still in the game; null when the asset was not installed before. */
  exportVersion: number | null
}

/** What the import screen reads: the library view, plus the size stage's reference character when ready. */
export type AixelLibraryScreen =
  | Exclude<AixelLibraryView, { state: 'ready' }>
  | (Extract<AixelLibraryView, { state: 'ready' }> & {
      reference: AixelReference | null; rolledBack: AixelRolledBack[]
      direct: { kind: 'background' | 'ui'; name: string; source: AixelSource }[]
    })

/** Base picture and motions of a folder (a bundle or a registered asset), the line under the size stage. */
export type AixelFolderSummary = AixelImportPlan['bundleSummary']
