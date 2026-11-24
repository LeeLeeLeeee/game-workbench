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
