export const SKILL_GAME_NAME = /^[a-z][a-z0-9_]{0,47}$/

export interface SkillNameEntry {
  skill: string
  /** res://assets/skills/<skill>/skill.json */
  path: string
}

/** <game>/workbench-skills.json */
export interface SkillNameTable {
  version: 1
  skills: Record<string, SkillNameEntry>
  /** Baked effect IDs keyed by skill ID, including skills that have no game name yet. */
  projectileEffects?: Record<string, string>
}

export interface SkillNamesRead {
  table: SkillNameTable
  /** The file hash used when saving; null if the file has not been created. */
  sha256: string | null
  problems: string[]
  imports?: SkillNamesImportSource[]
}

export interface SkillNamesImportSource {
  source: string
  names: string[]
  references: string[]
}

export interface SkillNamesImportPreview {
  source?: string
  count?: number
  skills: SkillNameTable['skills']
  problems: string[]
}

export type SkillNamesImportResult =
  | { ok: true; references: string[] }
  | { ok: false; message: string }
