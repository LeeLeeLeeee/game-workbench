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
import { groundGap, posedBones } from '../../src/shared/maker/projection'
import { characterView, sideOf } from '../../src/shared/maker/spec'
import { QUARTER_PARTS_MESSAGE, wantsParts } from '../../src/shared/maker/steps'
import { quarterCharacterReference, referencePixels } from '../../src/shared/maker/stickFigure'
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

it('keeps joints at their 45-degree projection and shows a broad crown and both shoulders', () => {
  expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
  draft('human', false)
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  const rest = applyPosePreset(spec.skeleton, 'rest')
  if (!rest.ok) throw new Error('rest pose failed')
  expect(saveSkeleton(store, CHAR, rest.value)).toEqual({ ok: true })
  const figure = previewRequests(store, CHAR)!.reference!
  const bones = posedBones(rest.value)
  const gap = groundGap(bones)
  const points = ['arm_near_up', 'arm_near_lo', 'leg_near_lo', 'foot_near', 'arm_far_up'].map((name) => {
    const [x, y, z] = bones.find((bone) => bone.name === name)!.head
    return [Math.round((x-z) / Math.SQRT2), Math.round((x+z) / 2 - (y-gap) / Math.SQRT2)]
  })
  const joints = points.slice(0, 4)
  const guides = figure.pixels.filter((p) => p.tone === 'joint')
  const near = guides.find((p) => joints.every(([x, y]) => guides.some((g) =>
    g.x === p.x + x - joints[0][0] && g.y === p.y + y - joints[0][1]
  )))
  expect(near).toBeDefined()
  const top = figure.pixels.filter((p) => p.tone === 'flesh_top')
  const crown = top.filter((p) => p.y < Math.min(...guides.map((g) => g.y)))
  expect(new Set(crown.map((p) => p.x)).size).toBeGreaterThanOrEqual(8)
  const shoulderTops = [points[0], points[4]].map(([x, y]) =>
    top.filter((p) => Math.abs(p.x - (near!.x + x - joints[0][0])) <= 2 && Math.abs(p.y - (near!.y + y - joints[0][1] - 1)) <= 1))
  expect(shoulderTops.every((plane) => plane.length >= 2)).toBe(true)
  expect(shoulderTops[0].some((p) => shoulderTops[1].includes(p))).toBe(false)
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
