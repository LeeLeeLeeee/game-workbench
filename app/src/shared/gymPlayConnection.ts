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
 * The game's addons/workbench_play against the app's. `old`: files missing, from an earlier app version, or edited with a
 * lower `*_API` marker (map.gd's LIGHT_API). `edited`: files that match no app version, which an update overwrites.
 */
export interface PlayAddonState { installed: boolean; old: string[]; edited: string[] }
/** `backup`: the folder in the game that keeps the replaced files, when any were replaced. */
export type PlayAddonUpdateResult = { ok: true; backup?: string } | { ok: false; message: string }
