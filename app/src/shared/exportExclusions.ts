export interface ExportExclusionCandidate {
  path: string
  reason: string
}

export interface ExportPresetExclusions {
  name: string
  platform: string
  candidates: ExportExclusionCandidate[]
  excludeFilter: string
}

export type ExportExclusions =
  | { status: 'complete'; presets: ExportPresetExclusions[] }
  | { status: 'incomplete'; presets: [] }
