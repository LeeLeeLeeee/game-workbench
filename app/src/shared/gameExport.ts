export interface GameExportApproval {
  enableEtc2: boolean
  withoutJson: boolean
}

export type GameExportResult =
  | { kind: 'cancelled' }
  | { kind: 'stopped' }
  | { kind: 'review'; approval: GameExportApproval }
  | { kind: 'editor'; message: string; withoutJson?: boolean }
  | { kind: 'error'; message: string; details?: string }
  | { kind: 'done'; path: string; bytes: number }

export type GameExportPhase = 'checking' | 'choosing' | 'exporting' | 'finishing' | 'stopping'

export type GameExportState =
  | { kind: 'running'; phase: GameExportPhase }
  | Exclude<GameExportResult, { kind: 'review' | 'cancelled' }>
  | null

export interface GameExportUpdate {
  gameId: string
  state: GameExportState
}
