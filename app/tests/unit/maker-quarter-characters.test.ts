import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { stickFigurePng } from '../../src/main/maker/stickFigurePng'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, previewRequests, saveCriteria, saveGameMake, saveOptions, saveSkeleton, sendToAgent } from '../../src/main/maker/usecases'
import { directionGuide } from '../../src/shared/maker/directions'
import { magnification } from '../../src/shared/maker/requests'
import type { CharacterSpecFile } from '../../src/shared/maker/files'
import { addBone, aimBone, applyPosePreset, attachWeapon, MAX_RADIUS, setBoneMeta, type Bone, type Skeleton } from '../../src/shared/maker/skeleton3d'
import { generateSkeleton, type TemplateId } from '../../src/shared/maker/templates'
import { groundGap, posedBones, projectSide, type Point } from '../../src/shared/maker/projection'
import { characterView, sideOf } from '../../src/shared/maker/spec'
import { QUARTER_PARTS_MESSAGE, wantsParts } from '../../src/shared/maker/steps'
import { QUARTER_CHARACTER_ELEVATION, quarterCharacterReference, referencePixels, type RefPixel } from '../../src/shared/maker/stickFigure'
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

it.each([['small', 2], ['human', 2], ['giant', 2], ['quadruped', 4], ['spider', 8], ['limbless', 0]] as const)(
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

it('shades only the crown of the archive hero', () => {
  const { figure, geometry } = archiveQuarter()
  // The T8 guide's crown ellipse on this fixture's 42 × 62 logical canvas.
  const inCrown = ({ x, y }: RefPixel): boolean => ((x - 17) / 9.072) ** 2 + ((y - 15.09904) / 6.41487) ** 2 <= 1
  const crown = figure.pixels.filter(inCrown)
  expect(new Set(crown.map(({ tone }) => tone))).toEqual(
    new Set(['flesh_top', 'flesh_limb', 'flesh_near', 'flesh_side', 'flesh_edge', 'bone_near'])
  )
  const outside = JSON.stringify(figure.pixels.filter((pixel) => !inCrown(pixel)))
  expect(createHash('sha256').update(outside).digest('hex')).toBe('276249b0ff1b45513a44d5d79631a0ac1d400da5c6daf57137ec8c96a5530799')
  expect(geometry).toEqual({ canvas: [42, 62], bounds: [4, 9, 27, 45], feet: [[21, 45], [21, 53]], tileSize: 32 })
})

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

const bipeds = ['small', 'human', 'giant'] as const

function projectQuarter([x, y, z]: [number, number, number], ground: number): Point {
  const angle = QUARTER_CHARACTER_ELEVATION * Math.PI / 180
  return [Math.round((x - z) / Math.SQRT2),
    Math.round((x + z) / Math.SQRT2 * Math.sin(angle) - (y - ground) * Math.cos(angle))]
}

function assemblyShape(skeleton: typeof archiveHero) {
  const { figure, geometry } = archiveQuarter(skeleton)
  const chest = skeleton.bones.find(({ name }) => name === 'torso')!
  const head = skeleton.bones.find(({ name }) => name === 'head')!
  const top = geometry.bounds[1]
  const topRow = figure.pixels.filter(({ y }) => y === top)
  const center = (topRow[0].x + topRow.at(-1)!.x) / 2
  const crown = figure.pixels.filter(({ x, y, tone }) =>
    y < top + head.radius * 1.4 && Math.abs(x - center) <= head.radius * 1.4 && tone !== 'flesh_edge')
  const [, ...regions] = upperSurfaces(figure.pixels)
  const shoulders = [-1, 1].map((side) => regions
    .map((plane) => plane.filter(({ x }) => side * (x - center) > head.radius * 0.4))
    .sort((a, b) => b.length - a.length)[0] ?? [])
  const torsoBottom = Math.max(...figure.pixels.filter(({ tone }) => tone === 'flesh_side').map(({ y }) => y))
  const wrists = figure.pixels.filter(({ x, y, tone }) => tone === 'joint' &&
    x > center && x <= center + chest.radius * 1.2 &&
    y >= torsoBottom - chest.radius * 2 && y <= torsoBottom - chest.radius * 0.75)
  return { figure, geometry, chest, head, crown, shoulders, torsoBottom, wrists }
}

it.each(bipeds)('preserves the %s proportions and assembly grip in the quarter-view reference', (template) => {
  const skeleton = generateSkeleton(template)
  const { figure, geometry, chest, head, crown, shoulders, torsoBottom, wrists } = assemblyShape(skeleton)
  const headArea = Math.PI * head.radius ** 2
  expect.soft(crown.length / headArea).toBeGreaterThanOrEqual(0.85)
  for (const shoulder of shoulders) {
    expect.soft(shoulder.length / headArea).toBeGreaterThanOrEqual(0.12)
    expect.soft(shoulder.length).toBeLessThan(crown.length)
  }

  // Take the width at a cross section near the base of the chest.
  const chestRow = torsoBottom - Math.round(chest.radius * 0.7)
  const chestXs = figure.pixels.filter(({ y, tone }) => y === chestRow &&
    (tone === 'flesh_side' || tone === 'flesh_near')).map(({ x }) => x)
  expect.soft(Math.max(...chestXs) - Math.min(...chestXs) + 1).toBeGreaterThanOrEqual(2 * chest.radius * 1.15)

  const bones = posedBones(skeleton)
  const ground = groundGap(bones)
  const hip = bones.find(({ name }) => name === 'leg_near_up')!.head
  const toe = bones.find(({ name }) => name === 'foot_near')!.tail
  const projectedLeg = projectQuarter(toe, ground)[1] - projectQuarter(hip, ground)[1]
  const leg = figure.pixels.filter(({ y, tone }) => tone === 'flesh_limb' && y >= torsoBottom)
  const legRows = Math.max(...leg.map(({ y }) => y)) - Math.min(...leg.map(({ y }) => y)) + 1
  // The close leg is the most foreshortened section relative to its own length.
  const nearShoulder = Math.min(...shoulders[0].map(({ y }) => y))
  const legRatio = legRows / (hip[1] - ground)
  expect.soft(legRows / projectedLeg).toBeGreaterThanOrEqual(0.65)
  expect.soft(legRows / projectedLeg).toBeLessThanOrEqual(0.95)
  expect.soft(legRatio).toBeLessThan((nearShoulder - geometry.bounds[1]) / (head.tail[1] - head.head[1]))
  expect.soft(legRatio).toBeLessThan((torsoBottom - nearShoulder) / (chest.tail[1] - chest.head[1]))

  expect(wrists).toHaveLength(2)
  expect.soft(Math.abs(wrists[0].x - wrists[1].x)).toBeGreaterThan(0)
  expect.soft(Math.abs(wrists[0].y - wrists[1].y)).toBeLessThanOrEqual(chest.radius * 0.5)
})

it('keeps the quarter reference taller for larger biped templates', () => {
  const [small, human, giant] = bipeds.map((template) => archiveQuarter(generateSkeleton(template)).geometry.bounds[3])
  expect.soft(human).toBeGreaterThan(small)
  expect(giant).toBeGreaterThan(human)
})

it.each(['rest', 'walk', 'run', 'attack', 'crouch', 'custom'] as const)('projects both wrists from the selected %s pose', (preset) => {
  const base = generateSkeleton('human')
  const pose = preset === 'custom'
    ? aimBone(base, 'arm_near_lo', [35, 36, 8])
    : applyPosePreset(base, preset)
  if (!pose.ok) throw new Error(`Unable to apply ${preset}`)
  const skeleton = pose.value
  const { figure, geometry } = archiveQuarter(skeleton)
  const bones = posedBones(skeleton)
  const ground = groundGap(bones)
  const foot = bones.filter(({ group }) => group === 'foot')
    .map(({ head, tail }) => tail[1] <= head[1] ? tail : head)
    .find((point) => point[1] <= ground + 0.5)!
  const footProjection = projectQuarter(foot, ground)
  const [footX, footY] = geometry.feet[0]
  const sideHeight = projectSide(skeleton).height
  for (const name of ['arm_near_lo', 'arm_far_lo']) {
    const hand = bones.find((bone) => bone.name === name)!.tail
    const [x, y] = projectQuarter(hand, ground)
    // The floor anchors the projection. Foreshortening can shift a wrist down but preserves its screen x.
    const wristX = x - footProjection[0] + footX
    const wristY = y - footProjection[1] + footY
    expect.soft(figure.pixels.some((p) => p.tone === 'joint' && p.x === wristX &&
      p.y >= wristY && p.y <= wristY + sideHeight * 0.15), name).toBe(true)
  }
})

it('keeps the archive hero grip when drawing a weapon toward the front and floor', () => {
  const { chest, wrists } = assemblyShape(archiveHero)
  expect(wrists).toHaveLength(2)
  const armed = attachWeapon(archiveHero)
  if (!armed.ok) throw new Error('attachment failed')
  const blue = archiveQuarter(armed.value).figure.pixels.filter(({ tone }) => tone === 'weapon')
  const dx = blue.at(-1)!.x - blue[0].x
  const dy = blue.at(-1)!.y - blue[0].y
  expect.soft(blue[0]).toMatchObject({ x: wrists[0].x, y: wrists[0].y })
  expect.soft(dx).toBeGreaterThanOrEqual(chest.radius * 3)
  expect.soft(Math.abs(dy - dx / 2)).toBeLessThanOrEqual(0.5)
  expect(blue).toHaveLength(dx + 1)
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


it.each([
  ['top-down', ['s', 'n']], ['quarter', ['ne']]
] as const)('writes only the %s direction guides and stores their prompt templates', (camera, ids) => {
  expect(saveGameMake(store, camera, 24)).toEqual({ ok: true })
  draft('human', false)
  expect(saveOptions(store, CHAR, { directions: { set: camera } })).toEqual({ ok: true })
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  expect(store.readManifest(CHAR)?.steps.map(step => step.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '07-directions'])
  const spec = store.readSpec(CHAR) as CharacterSpecFile
  const prompts = JSON.parse(readFileSync(assetFile('requests/directions.json'), 'utf8'))
  expect(Object.keys(prompts)).toEqual(ids)
  for (const id of ids) {
    const ref = directionGuide(spec, id, 24)
    expect(readFileSync(assetFile('07-directions/ref-' + id + '.png'))).toEqual(stickFigurePng(ref, magnification(spec.criteria.grid)))
    if (id === 'ne') expect(ref.marker).toEqual({ text: 'NORTHEAST / REAR VIEW', arrow: [2, -1] })
  }
})

it('refuses the direction route for a side game and clears it with the new-asset option', () => {
  draft('human', false)
  expect(saveOptions(store, CHAR, { directions: { set: 'top-down' } })).toEqual({ ok: true })
  expect(sendToAgent(store, CHAR, NOW)).toMatchObject({ ok: false, problems: [{ field: 'directions' }] })
  expect(saveOptions(store, CHAR, { directions: null })).toEqual({ ok: true })
  expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  expect(store.readManifest(CHAR)?.steps.at(-1)?.id).toBe('04-touch')
})

it('uses quarter depth to hide a rear-view arm behind the torso', () => {
  const base: Skeleton = { ...generateSkeleton('human'), pose: {}, bones: [
    { name: 'torso', parent: null, head: [0, 12, 0], tail: [0, 24, 0], group: 'torso',
      side: 'center', radius: 6, connected: false, partOf: null },
    { name: 'leg', parent: 'torso', head: [0, 12, 0], tail: [0, 0, 0], group: 'leg',
      side: 'center', radius: 2, connected: false, partOf: null }
  ] }
  const arm = (depth: number): Bone => ({
    name: 'arm', parent: 'torso', head: [depth, 16 + depth * Math.SQRT2, depth],
    tail: [depth, 20 + depth * Math.SQRT2, depth], group: 'arm',
    side: 'near', radius: 2, connected: false, partOf: null
  })
  const draw = (bones: Bone[]) => {
    const skeleton = { ...base, bones: [...base.bones, ...bones] }
    return quarterCharacterReference(skeleton, projectSide(skeleton), 24, 'ne').figure.pixels
  }
  expect(draw([arm(-6)])).toEqual(draw([]))
  expect(draw([arm(6)])).toContainEqual(expect.objectContaining({ tone: 'flesh_limb' }))
})
