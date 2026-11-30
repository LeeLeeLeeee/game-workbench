export type GymPlayConnectionAction = 'install-gym' | 'install-runtime' | 'confirm-wiring' | 'pick-scene' | 'open-guide'
export interface GymPlayConnection {
  gymCopied: boolean
  gymInstalled: boolean
  runtimeInstalled: boolean
  wiringConfirmed: boolean
  scene: string | null
  ready: boolean
  problem?: string
  step?: 1 | 2 | 3 | 4
}
export type GymPlayConnectionResult = { ok: true; connection: GymPlayConnection } | { ok: false; message: string }
/**
 * The game's addons/workbench_play against the app's, scripts first. `old`: files missing, from an earlier app version,
 * or edited with a lower `*_API` marker (map.gd's LIGHT_API). `edited`: files that match no app version, which an
 * update overwrites. `token`: the files as read, passed back with the update so it stops if they changed since.
 * `backup`: the newest folder in the game holding an add-on an update replaced.
 */
export interface PlayAddonState { installed: boolean; old: string[]; edited: string[]; token: string; backup?: string }
/**
 * `backup`: the folder in the game that now holds the replaced add-on (its `workbench_play` folder), when there was one.
 * A failure carries `state` when the files changed since they were shown or still differ afterwards.
 */
export type PlayAddonUpdateResult = { ok: true; backup?: string; state: PlayAddonState } | { ok: false; message: string; state?: PlayAddonState }
