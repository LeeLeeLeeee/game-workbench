import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ManifestFile, StatusFile, StepRecord } from '../../../../src/shared/maker/files'
import { STEPS, type StepId } from '../../../../src/shared/maker/steps'

const fixture = (name: string): unknown => JSON.parse(readFileSync(join(__dirname, 'goblin_sword', name), 'utf8'))

export function newManifest(): ManifestFile {
  const old = fixture('requests/manifest.json') as ManifestFile
  return { ...old, steps: STEPS.map((s) => ({ id: s.id, gate: s.gate !== null, file: `requests/${s.id}.md`, outDir: s.id })) }
}

export function newStatus(review: StepId = '05-joints'): StatusFile {
  const old = fixture('status.gate2.json') as StatusFile
  const empty: StepRecord = { state: 'pending', attempt: 1, startedAt: null, endedAt: null, handled: [], outputs: [], candidates: [], checks: [], message: null }
  const at = STEPS.findIndex((s) => s.id === review)
  return { ...old, steps: Object.fromEntries(STEPS.map((s, i) => [s.id, { ...structuredClone(empty), state: i < at ? 'done' : i === at ? 'needs_review' : 'pending' }])) }
}
