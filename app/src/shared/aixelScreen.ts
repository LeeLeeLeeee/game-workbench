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

export interface AixelLibraryLink {
  path: string
  label: string
  name?: string
  app?: string
  libraryId?: string
  why?: string
  updates?: number
}

export const aixelAppName = (app?: string) =>
  app === 'aixel' ? '도트' : app === 'aixel-paint' ? '2D' : app === 'aixel-3d' ? '3D' : ''

export function aixelRequestProblem(link: AixelLibraryLink) {
  if (link.why) return link.why
  if (link.app === 'aixel-paint' || link.app === 'aixel-3d') return `${link.label} 보관함에서는 아직 게임의 제작 요청을 받을 수 없습니다. 도트 보관함을 고르세요.`
  return null
}

/** What the import screen reads: the library view, plus the size stage's reference character when ready. */
export type AixelLibraryScreen = { links?: AixelLibraryLink[] } & (
  | Exclude<AixelLibraryView, { state: 'ready' }>
  | (Extract<AixelLibraryView, { state: 'ready' }> & {
      reference: AixelReference | null; rolledBack: AixelRolledBack[]
      direct: { kind: 'background' | 'ui'; name: string; source: AixelSource; conflict?: true }[]
    }))

/** Base picture and motions of a folder (a bundle or a registered asset), the line under the size stage. */
export type AixelFolderSummary = AixelImportPlan['bundleSummary']
