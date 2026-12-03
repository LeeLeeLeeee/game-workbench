export type GymPlayConnectionAction = 'pick-scene' | 'open-guide'
export interface PlayVerified { runId: string; skillId: string; caseId: string; at: string }
export interface GymPlayConnection {
  gym: { copied: boolean; enabled: boolean; old: boolean }
  runtimeInstalled: boolean
  scene: string | null
  verified: (PlayVerified & { skillName: string | null }) | null
  legacyWired?: boolean
  wiring: { experiment: string } | null
  ready: boolean
  problem?: string
}
export type GymPlayConnectionResult = { ok: true; connection: GymPlayConnection } | { ok: false; message: string }
/**
 * The game's addons/workbench_play against the app's, scripts first. `old`: files missing, from an earlier app version,
 * or edited with a lower `*_API` marker (map.gd's LIGHT_API). `edited`: files that match no app version, which an
 * update overwrites. `token`: the files as read, passed back with the update so it stops if they changed since.
 * `outsideFloor` and `roomPictures`: the behaviors supported by the installed map loader.
 * `backup`: the newest folder in the game holding an add-on an update replaced.
 */
export interface PlayAddonState {
  installed: boolean; outsideFloor: boolean; roomPictures: boolean; old: string[]; edited: string[]; token: string; backup?: string
  /**
   * An update that stopped between moving the old add-on out and the full check of the new one. `restorable`: the
   * journal and its folders can be trusted and the user can press 되돌리기; otherwise `problem` says why and how to put
   * the old add-on back by hand. Nothing is moved until the user asks.
   */
  interrupted?: { backup?: string; restorable: boolean; problem?: string }
}
/**
 * `backup`: the folder in the game that now holds the replaced add-on (its `workbench_play` folder), when there was one.
 * A failure carries `state` when the files changed since they were shown or still differ afterwards.
 */
export type PlayAddonUpdateResult = { ok: true; backup?: string; state: PlayAddonState; warning?: string } | { ok: false; message: string; state?: PlayAddonState }
