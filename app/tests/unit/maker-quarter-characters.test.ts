import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { stickFigurePng } from '../../src/main/maker/stickFigurePng'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, previewRequests, saveCriteria, saveGameMake, saveOptions, saveSkeleton, sendToAgent } from '../../src/main/maker/usecases'
import { magnification } from '../../src/shared/maker/requests'
import type { CharacterSpecFile } from '../../src/shared/maker/files'
import { addBone, applyPosePreset, attachWeapon, MAX_RADIUS, setBoneMeta } from '../../src/shared/maker/skeleton3d'
import type { TemplateId } from '../../src/shared/maker/templates'
import { projectSide } from '../../src/shared/maker/projection'
import { characterView, sideOf } from '../../src/shared/maker/spec'
import { QUARTER_PARTS_MESSAGE, wantsParts } from '../../src/shared/maker/steps'
import { quarterCharacterReference, referencePixels, type RefPixel } from '../../src/shared/maker/stickFigure'
import archiveHero from './fixtures/maker/archive-hero-q-skeleton'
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

function draft(template: TemplateId, parts?: boolean): void {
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
  const left = edge.reduce((a, b) => a.x < b.x ? a : b)
  const right = edge.reduce((a, b) => a.x > b.x ? a : b)
  const width = right.x - left.x
  // The torso can cover the back vertex. The two side vertices and the front vertex are visible.
  expect(width).toBe(4 * (Math.max(...edge.map((p) => p.y)) - left.y))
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

it.each([['human', 2], ['quadruped', 4], ['spider', 8], ['limbless', 0]] as const)(
  'uses the projected %s size and floor contacts in the PNG, 01 and 02', (template, feet) => {
    expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
    draft(template)
    const spec = store.readSpec(CHAR) as CharacterSpecFile
    expect(characterView(spec)).toBe('three-quarter')
    expect(wantsParts(spec)).toBe(false)
    const { requests, reference } = previewRequests(store, CHAR)!
    const body = reference!.pixels.filter((p) => !p.tone.startsWith('ground_') && p.tone !== 'contact')
    const left = Math.min(...body.map((p) => p.x))
    const top = Math.min(...body.map((p) => p.y))
    const width = Math.max(...body.map((p) => p.x)) - left + 1
    const height = Math.max(...body.map((p) => p.y)) - top + 1
    expect(body.some((p) => p.tone === 'weapon')).toBe(false)
    expect(requests.steps[0].markdown).toContain(`about ${height} logical pixels tall`)
    expect(requests.steps[0].markdown).toContain('24 logical pixels wide')
    expect(requests.steps[1].markdown).toContain(`기준 키 ${height}px`)
    expect(requests.steps[1].markdown).toContain('양옆 1px를 비우고 참조 몸체 중심에 가장 가까운 가로 위치에 놓습니다.')
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(store.readJson(CHAR, 'skeleton.json')).toMatchObject({
      quarter: { bounds: [left, top, width, height], canvas: [reference!.width, reference!.height], feet: new Array(feet).fill(expect.any(Array)) }
    })
  }
)

function archiveQuarter(skeleton = archiveHero) {
  return quarterCharacterReference(skeleton, projectSide(skeleton), 32)
}

function upperSurfaces(pixels: RefPixel[]): RefPixel[][] {
  const key = (x: number, y: number): string => `${x},${y}`
  const remaining = new Map(pixels.filter(({ tone }) => tone === 'flesh_top').map((p) => [key(p.x, p.y), p]))
  const regions: RefPixel[][] = []
  for (const first of remaining.values()) {
    const region = [first]
    remaining.delete(key(first.x, first.y))
    for (const { x, y } of region) {
      for (const neighbor of [key(x - 1, y), key(x + 1, y), key(x, y - 1), key(x, y + 1)]) {
        const p = remaining.get(neighbor)
        if (!p) continue
        region.push(p)
        remaining.delete(neighbor)
      }
    }
    regions.push(region)
  }
  return regions
}

function shoulderPlanes(crown: RefPixel[], regions: RefPixel[][]) {
  const center = (Math.min(...crown.map(({ x }) => x)) + Math.max(...crown.map(({ x }) => x))) / 2
  const left = regions.map((plane) => plane.filter(({ x }) => x < center - 2)).sort((a, b) => b.length - a.length)[0]
  const right = regions.map((plane) => plane.filter(({ x }) => x > center + 2)).sort((a, b) => b.length - a.length)[0]
  return { center, left, right }
}

it('gives the archive hero at least 90% of the experimental crown and shows both shoulder planes', () => {
  const { figure } = archiveQuarter()
  const [crown, ...shoulders] = upperSurfaces(figure.pixels)
  const { left, right } = shoulderPlanes(crown, shoulders)
  expect.soft(crown.length).toBeGreaterThanOrEqual(Math.ceil(116 * 0.9))
  expect.soft(left.length).toBeGreaterThanOrEqual(6)
  expect(right.length).toBeGreaterThanOrEqual(6)
})

it('gives the archive hero at least 90% of the experimental torso width', () => {
  const { figure, geometry } = archiveQuarter()
  const [, top, , height] = geometry.bounds
  // Sample across the trunk below the elbows and above the thighs.
  const chest = figure.pixels.filter(({ y, tone }) => y === top + Math.round(height * 0.63) &&
    !['contact', 'flesh_limb', 'flesh_far'].includes(tone) && !tone.startsWith('ground_'))
  expect(Math.max(...chest.map(({ x }) => x)) - Math.min(...chest.map(({ x }) => x)) + 1)
    .toBeGreaterThanOrEqual(Math.ceil(14 * 0.9))
})

it.each(['small', 'human', 'giant'] as const)(
  'shows both %s shoulder planes and a shorter near leg than the head or torso', (template) => {
    draft(template, false)
    const skeleton = template === 'small' ? archiveHero : (store.readSpec(CHAR) as CharacterSpecFile).skeleton
    const { figure, geometry } = quarterCharacterReference(skeleton, projectSide(skeleton), 32)
    const [crown, ...shoulders] = upperSurfaces(figure.pixels)
    const { left, right } = shoulderPlanes(crown, shoulders)
    expect.soft(left.length).toBeGreaterThanOrEqual(6)
    expect.soft(right.length).toBeGreaterThanOrEqual(6)
    const shoulderY = Math.min(...left.map(({ y }) => y))
    const torsoBottom = Math.max(...figure.pixels.filter(({ tone }) => tone === 'flesh_side').map(({ y }) => y))
    const nearLeg = figure.pixels.filter(({ y, tone }) => tone === 'flesh_limb' && y >= torsoBottom)
    const legY = Math.min(...nearLeg.map(({ y }) => y))
    const legRows = Math.max(...nearLeg.map(({ y }) => y)) - legY + 1
    expect.soft(legRows).toBeLessThan(shoulderY - geometry.bounds[1])
    expect(legRows).toBeLessThan(legY - shoulderY)
  }
)

it('draws the archive hero weapon as a continuous line toward the front and floor', () => {
  const armed = attachWeapon(archiveHero)
  if (!armed.ok) throw new Error('attachment failed')
  const blue = archiveQuarter(armed.value).figure.pixels.filter(({ tone }) => tone === 'weapon')
  const dx = blue.at(-1)!.x - blue[0].x
  const dy = blue.at(-1)!.y - blue[0].y
  expect.soft(dx).toBeGreaterThanOrEqual(16)
  expect.soft(dy).toBeGreaterThanOrEqual(7)
  expect(blue).toHaveLength(dx + 1)
})

it('shows both archive hero wrists near the middle of the chest, with or without a weapon', () => {
  const unarmed = archiveQuarter()
  const [, top, , height] = unarmed.geometry.bounds
  const [crown, ...shoulders] = upperSurfaces(unarmed.figure.pixels)
  const { center } = shoulderPlanes(crown, shoulders)
  const wrists = unarmed.figure.pixels.filter(({ x, y, tone }) => tone === 'joint' &&
    x > center && x <= center + 6 && y >= top + height * 0.4 && y <= top + height * 0.57)
  expect(wrists).toHaveLength(2)
  expect(new Set(wrists.map(({ x }) => x)).size).toBe(2)
  expect(Math.abs(wrists[0].y - wrists[1].y)).toBeLessThanOrEqual(3)

  const armed = attachWeapon(archiveHero)
  if (!armed.ok) throw new Error('attachment failed')
  const blue = archiveQuarter(armed.value).figure.pixels.filter(({ tone }) => tone === 'weapon')
  expect(blue[0]).toMatchObject({ x: wrists[0].x, y: wrists[0].y })
})

it('points the quarter weapon forward and down from its pivot while keeping the side skeleton', () => {
  draft('human', false)
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  expect(characterView(spec)).toBe('side')
  const armed = attachWeapon(spec.skeleton)
  if (!armed.ok) throw new Error('attachment failed')
  const side = sideOf({ ...spec, skeleton: armed.value })
  const before = structuredClone(armed.value)
  const { figure } = quarterCharacterReference(armed.value, side, 24)
  const blue = figure.pixels.filter((p) => p.tone === 'weapon')
  expect(blue.length).toBeGreaterThan(2)
  expect(blue.at(-1)!.x).toBeGreaterThan(blue[0].x)
  expect(blue.at(-1)!.y).toBeGreaterThan(blue[0].y)
  const turned: typeof armed.value = { ...armed.value, pose: { ...armed.value.pose, weapon: [0, 0, 1, 0] } }
  const turnedSide = sideOf({ ...spec, skeleton: turned })
  expect(referencePixels(turnedSide)).not.toEqual(referencePixels(side))
  expect(quarterCharacterReference(turned, turnedSide, 24).figure.pixels.filter((p) => p.tone === 'weapon')).toEqual(blue)
  expect(armed.value).toEqual(before)
})

it('leaves canvas space above the crown of a character with a large head radius', () => {
  draft('human', false)
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  const enlarged = setBoneMeta(spec.skeleton, 'head', { radius: MAX_RADIUS })
  if (!enlarged.ok) throw new Error('head radius update failed')
  const side = sideOf({ ...spec, skeleton: enlarged.value })
  const { geometry } = quarterCharacterReference(enlarged.value, side, 24)
  expect(geometry.bounds[1]).toBeGreaterThanOrEqual(4)
})

it('retains the limbless reference after adding a second torso bone', () => {
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  draft('limbless', false)
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  const twoTorsoBones = addBone(spec.skeleton, spec.skeleton.bones[0].name)
  if (!twoTorsoBones.ok) throw new Error('second bone failed')
  expect(saveSkeleton(store, CHAR, twoTorsoBones.value)).toEqual({ ok: true })
  const { requests, reference } = previewRequests(store, CHAR)!
  expect(requests.steps[0].markdown).toContain('without arms, legs, hands or feet')
  expect(reference!.pixels.some((p) => p.tone === 'joint' || p.tone.startsWith('bone_'))).toBe(false)
})

it('requires saving a changed tile size before start, and previews the stored PNG after start', () => {
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  draft('human', false)
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  const original = readFileSync(assetFile('skeleton-ref.png'))
  expect(saveGameMake(store, 'quarter', 64)).toEqual({ ok: true })
  expect(getMake(store, CHAR, NOW)).toMatchObject({ stale: true })
  expect(readFileSync(assetFile('skeleton-ref.png'))).toEqual(original)
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  expect(store.readManifest(CHAR)).toMatchObject({ view: 'quarter', tileSize: 64 })
  const saved = readFileSync(assetFile('skeleton-ref.png'))
  expect(saved).not.toEqual(original)
  writeFileSync(assetFile('status.json'), JSON.stringify(newStatus('01-design')))
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
  const preview = previewRequests(store, CHAR)!
  expect(preview).toMatchObject({ referenceImage: `data:image/png;base64,${saved.toString('base64')}` })
  expect(preview.requests.steps[0].markdown).toBe(readFileSync(assetFile('requests/01-design.md'), 'utf8'))
})

it.each([24, 26])('draws an exact %ipx tile and shows seams when the ground spans more tiles', (tile) => {
  expect(saveGameMake(store, 'quarter', tile)).toEqual({ ok: true })
  draft('human', false)
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  const rest = applyPosePreset(spec.skeleton, 'rest')
  if (!rest.ok) throw new Error('rest pose failed')
  expect(saveSkeleton(store, CHAR, rest.value)).toEqual({ ok: true })
  const ground = previewRequests(store, CHAR)!.reference!.pixels.filter((p) => p.tone === 'ground_edge')
  const left = ground.reduce((a, b) => a.x < b.x ? a : b)
  const right = ground.reduce((a, b) => a.x > b.x ? a : b)
  const columns = (right.x - left.x) / tile
  expect(Number.isInteger(columns)).toBe(true)
  expect(columns).toBeGreaterThan(0)
  expect(ground.some((p) => p.x === left.x + tile / 2 && p.y === left.y + Math.round(tile / 4))).toBe(true)
  rmSync(join(game, 'art', 'make', CHAR), { recursive: true })
  draft('spider', false)
  const multi = previewRequests(store, CHAR)!.reference!.pixels
  const fill = new Set(multi.filter((p) => p.tone === 'ground_fill').map((p) => `${p.x},${p.y}`))
  expect(multi.some((p) => p.tone === 'ground_edge' && [-4, 4].every((dx) => fill.has(`${p.x + dx},${p.y}`)))).toBe(true)
})
