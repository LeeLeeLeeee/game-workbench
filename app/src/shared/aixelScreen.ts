// Screen-side additions to the import contract (aixelImport.ts stays as M3-import-ui and M3-merge agreed).
import type { AixelImageRef, AixelLibraryView } from './aixelImport'

/** A character already in the game to stand next to (방에서의 크기). */
export interface AixelReference {
  name: string
  image: AixelImageRef
  gameScale: number
  /** The profile's reference height in px; null without one. */
  referenceHeight: number | null
}

/** What the import screen reads: the library view, plus the size stage's reference character when ready. */
export type AixelLibraryScreen =
  | Exclude<AixelLibraryView, { state: 'ready' }>
  | (Extract<AixelLibraryView, { state: 'ready' }> & { reference: AixelReference | null })
