import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { stickFigurePng } from '../../src/main/maker/stickFigurePng'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, previewRequests, saveCriteria, saveGameMake, saveOptions, sendToAgent } from '../../src/main/maker/usecases'
import { magnification } from '../../src/shared/maker/requests'
import type { CharacterSpecFile } from '../../src/shared/maker/files'
import { sideOf } from '../../src/shared/maker/spec'
import { QUARTER_PARTS_MESSAGE } from '../../src/shared/maker/steps'
import { referencePixels } from '../../src/shared/maker/stickFigure'
import { newStatus } from './fixtures/maker/v3'

const NOW = '2026-11-27T01:00:00.000Z'
const CHAR = 'goblin_sword'
let game: string
let store: ReturnType<typeof createMakeStore>
const assetFile = (file: string) => join(game, 'art', 'make', CHAR, file)

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-quarter-'))
  store = createMakeStore(game)
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

function draft(template: 'human' | 'limbless', parts?: boolean): void {
  expect(createAsset(store, CHAR, { kind: 'template', template }, NOW, parts === undefined ? {} : { parts })).toEqual({ ok: true })
  expect(saveCriteria(store, CHAR, {
    description: template === 'limbless' ? 'A rounded ink drop.' : 'A library keeper.',
    palette: { file: null, colors: ['#221e31', '#e8cb87'] }
  })).toEqual({ ok: true })
}

it('previews and writes the quarter ground and both feet from the game camera', () => {
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  draft('human', false)
  const preview = previewRequests(store, CHAR)!
  const reference = preview.reference!
  const edge = reference.pixels.filter((p) => p.tone === 'ground_edge')
  const width = Math.max(...edge.map((p) => p.x)) - Math.min(...edge.map((p) => p.x))
  const height = Math.max(...edge.map((p) => p.y)) - Math.min(...edge.map((p) => p.y))
  expect(width).toBe(2 * height)
  expect(width % 24).toBe(0)
  expect(new Set(reference.pixels.filter((p) => p.tone === 'contact').map((p) => p.y)).size).toBeGreaterThan(3)
  expect(reference.pixels.some((p) => p.tone === 'flesh_top')).toBe(true)
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  expect(store.readManifest(CHAR)).toMatchObject({ view: 'quarter' })
  expect(readFileSync(assetFile('requests/01-design.md'), 'utf8')).toBe(preview.requests.steps[0].markdown)
  expect(readFileSync(assetFile('skeleton-ref.png'))).toEqual(stickFigurePng(reference, magnification(store.readSpec(CHAR)!.criteria.grid)))
})

it('writes a grounded volume without limb joints or lines when the limbless body is chosen', () => {
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  draft('limbless', false)
  const preview = previewRequests(store, CHAR)!
  const tones = new Set(preview.reference?.pixels.map((p) => p.tone))
  expect(tones).toEqual(new Set(['contact', 'ground_edge', 'ground_fill', 'flesh_near', 'flesh_far', 'flesh_top']))
  const design = preview.requests.steps[0].markdown
  expect(design).toContain('Place the flat underside on the 2:1 ground diamond')
  expect(design).toContain('without arms, legs, hands or feet')
  expect(design).not.toContain('limb positions')
  expect(design).not.toContain('red dots')
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
})

it.each([true, undefined])('blocks the quarter parts route (parts=%s) and lets a saved side request be updated', (parts) => {
  draft('human', parts)
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  const original = readFileSync(assetFile('skeleton-ref.png'))
  expect(store.readManifest(CHAR)?.view).toBeUndefined()
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  expect(getMake(store, CHAR, NOW)?.stale).toBe(true)
  const problem = { field: 'parts', message: QUARTER_PARTS_MESSAGE }
  expect(previewRequests(store, CHAR)?.problems).toContainEqual(problem)
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: false, problems: [problem] })
  expect(existsSync(assetFile('status.json'))).toBe(false)
  expect(readFileSync(assetFile('skeleton-ref.png'))).toEqual(original)
  expect(saveOptions(store, CHAR, { parts: false })).toEqual({ ok: true })
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  expect(store.readManifest(CHAR)?.steps.map((step) => step.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch'])
  expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
})

it('keeps the saved side camera and the original reference for a started character', () => {
  draft('human', true)
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  expect(readFileSync(assetFile('skeleton-ref.png'))).toEqual(stickFigurePng(referencePixels(sideOf(spec)), magnification(spec.criteria.grid)))
  writeFileSync(assetFile('status.json'), JSON.stringify(newStatus('01-design')))
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  expect(getMake(store, CHAR, NOW)).toMatchObject({ stale: false, locked: true, sendProblems: [] })
  expect(previewRequests(store, CHAR)?.requests.steps[0].markdown).toContain('true side view facing right')
})
