export interface GameExportApproval {
  enableEtc2: boolean
  withoutJson: boolean
}

export type GameExportResult =
  | { kind: 'cancelled' }
  | { kind: 'review'; approval: GameExportApproval }
  | { kind: 'editor'; message: string; withoutJson?: boolean }
  | { kind: 'error'; message: string; details?: string }
  | { kind: 'done'; path: string; bytes: number }

export interface GameExportProgress {
  gameId: string
  phase: 'choosing' | 'exporting' | 'finishing'
}
