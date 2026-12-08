// Request set and manifest against the goblin_sword fixture (architecture §4, §6-1).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ART_STYLES, type ArtStyleId } from '../../src/shared/maker/artStyles'
import { directionInfo } from '../../src/shared/maker/directions'
import { parseSpec } from '../../src/shared/maker/files'
import { buildManifest, buildRequests, designPrompt, directionPrompt, imageCanvas, imageRequestTooLarge, magnification } from '../../src/shared/maker/requests'
import { projectSide, type SideSkeleton } from '../../src/shared/maker/projection'
import { applyPosePreset, attachWeapon, detachWeapon, rotateBone, setBoneMeta } from '../../src/shared/maker/skeleton3d'
import { newSpec, sideOf, type CharacterSpec, type SpecStart } from '../../src/shared/maker/spec'
import { KIND_STEPS, PICTURE_STEPS, ROOM_STEPS, WEAPON_ITEM_STEPS, requestSteps } from '../../src/shared/maker/steps'
import { generateSkeleton } from '../../src/shared/maker/templates'
import stepOrders from './fixtures/maker/step-orders.json'

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const read = (name: string): string => readFileSync(join(FIXTURE, name), 'utf8')

const specText = read('spec.json')
const parsed = parseSpec(JSON.parse(specText))
if (!parsed.ok || !('skeleton' in parsed.value)) throw new Error('spec.json fixture')
const spec: CharacterSpec = parsed.value
const skeleton: SideSkeleton = sideOf(spec)
/** The fixture goblin was saved under an older assembly rule (its legs 20° in): this is it in today's exact assembly pose. */
const assembledPose = applyPosePreset(spec.skeleton, 'assembly')
if (!assembledPose.ok) throw new Error('assembly')
const assembled: CharacterSpec = { ...spec, skeleton: assembledPose.value }
const assembledSide: SideSkeleton = projectSide(assembledPose.value)

describe('buildRequests', () => {
  const set = buildRequests(spec, skeleton)

  it('uses the same step orders as the agent contract for every kind', () => {
    const orders = Object.fromEntries(Object.entries(KIND_STEPS).map(([kind, steps]) => [kind, [steps.map((s) => s.id)]]))
    const directions = { set: 'top-down' } as const
    orders.character.push(
      PICTURE_STEPS.map((s) => s.id),
      requestSteps({ ...spec, parts: true, directions }).map((s) => s.id),
      requestSteps({ ...spec, parts: false, directions }).map((s) => s.id)
    )
    orders.item.push(WEAPON_ITEM_STEPS.map((s) => s.id))
    orders.map.push(ROOM_STEPS.map((s) => s.id))
    expect(orders).toEqual(stepOrders)
  })

  it('has six steps with separate pixel, joint and part gates', () => {
    expect(set.steps.map((s) => [s.step, s.gate])).toEqual([
      ['01-design', false],
      ['02-pixel', false],
      ['03-clean', false],
      ['04-touch', true],
      ['05-joints', true],
      ['06-parts', true]
    ])
  })

  it('writes the same markdown as the fixture request files', () => {
    for (const s of buildRequests(spec, skeleton, undefined, 'side').steps) expect(s.markdown).toBe(read(s.file))
  })

  it.each(['side', 'quarter'] as const)('uses the sketch only as the ordered 01 shape reference in %s view', (camera) => {
    const digest = '2'.repeat(64)
    const withStyle = { ...spec, styleRef: 'goblin_guard' }
    const reference = buildRequests({ ...withStyle, sketchSha256: digest }, skeleton, undefined, camera)
    const previous = buildRequests(withStyle, skeleton, undefined, camera)
    const design = reference.steps[0].markdown
    expect(design).toContain('`skeleton-ref.png`(자세·비율), `sketch-ref.png`(외형·의상·장비·색 배치), 파생할 원본 후보(있을 때), `style-ref.png`')
    expect(design).toContain('SHAPE REFERENCE: Image 2 is sketch-ref.png')
    expect(design).toContain('Fit those features to the pose, joint positions, proportions, camera and ground line in Image 1')
    expect(design.match(/^DRAFTS:.*$/gm)).toEqual([expect.stringContaining('Vary only secondary decoration or shading')])
    expect(design).not.toContain('vary the design itself')
    expect(design).not.toContain('VARIANTS:')
    expect(reference.steps.slice(1)).toEqual(previous.steps.slice(1))
    expect(previous.steps[0].markdown).not.toContain('sketch-ref.png')
    expect(buildManifest(reference, spec.createdAt, digest, undefined, undefined, digest).sketchRefSha256).toBe(digest)
  })

  it('separates the quarter-view body direction and camera elevation', () => {
    const design = buildRequests({ ...assembled, parts: false }, assembledSide, undefined, 'quarter').steps[0].markdown
    expect(design).toContain('BODY DIRECTION: turn the body 45 degrees in plan')
    expect(design).toContain('CAMERA: look 45 degrees downward from horizontal')
    expect(design).toContain('Show the crown as a broad oval seen from above, with the face below its front edge.')
    expect(design).toContain('upper surfaces of both shoulders as separate visible planes')
    expect(design).toContain('Make the legs appear short because of foreshortening.')
    expect(design).toContain('held out in front of the body and angled down toward the floor')
    expect(design).toContain('feet on the 2:1 ground diamond')
    expect(design).toContain('including overlaps')
    expect(design).not.toContain('separated from the torso by background')
    expect(design).not.toContain('Feet on the ground line')
  })

  it('stops after the pixel picture for a character not requested with parts, and keeps parts for old specs', () => {
    expect(requestSteps(spec).map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'])
    expect(requestSteps({ ...spec, parts: true })).toEqual(requestSteps(spec))
    const pictureOnly = buildRequests({ ...spec, parts: false }, skeleton)
    expect(pictureOnly.steps.map((s) => [s.step, s.gate])).toEqual([['01-design', false], ['02-pixel', false], ['03-clean', false], ['04-touch', true]])
    expect(Object.keys(pictureOnly)).toEqual(['char', 'steps'])
  })

  it('chooses only the new drawings and describes the same gripping hand in both axial views', () => {
    const opts = { set: 'top-down' } as const
    const skeleton = attachWeapon(generateSkeleton('human'))
    if (!skeleton.ok) throw new Error('weapon fixture')
    const topDown: CharacterSpec = { ...spec, skeleton: skeleton.value, weapon: 'part', directions: opts }
    expect(directionInfo(topDown)).toEqual({
      draw: ['s', 'n'], layout: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } }
    })
    expect(directionInfo({ ...topDown, parts: false, view: 'three-quarter' })?.draw).toEqual(['e', 's', 'n'])
    expect(directionInfo({ ...topDown, parts: false, directions: { set: 'quarter' } })?.draw).toEqual(['ne'])
    expect(buildRequests(topDown, sideOf(topDown)).steps.at(-1)).toMatchObject({ step: '07-directions', gate: true })
    expect(directionPrompt(topDown, 'n')).toMatchObject({ weaponSide: 'screen right',
      prompt: expect.stringContaining('Image 2 (the approved base sprite)') })
    expect(directionPrompt(topDown, 'n').prompt).toContain('guide marks, arrow, direction lettering')
    expect(directionPrompt(topDown, 's').weaponSide).toBe('screen left')
    expect(directionPrompt({ ...topDown, parts: true }, 'n').prompt).toContain('Follow the posture, limb positions')
    const pictureOnly = directionPrompt({ ...topDown, parts: false }, 'n').prompt
    expect(pictureOnly).toContain('Copy the pose from Image 2')
    expect(pictureOnly).toContain('Use Image 1 only for the facing direction')
    expect(pictureOnly).not.toContain('Follow the posture, limb positions')
  })

  it.each<[string, SpecStart]>([
    ['character', { kind: 'template', template: 'human' }],
    ['item', { kind: 'item', item: { size: 32, held: true } }],
    ['prop', { kind: 'prop', prop: { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false } }],
    ['material', { kind: 'material', material: { tileSize: 16, repeat: 'both', variants: 3 } }],
    ['tileset', { kind: 'tileset', tileset: { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: 'grass' }, lower: { source: 'words', description: 'dirt' } } }],
    ['map', { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: 'forest path' } }]
  ])('links the production rules from every standalone %s request', (_kind, start) => {
    const created = newSpec('test_asset', start, spec.createdAt, [])
    if (!created.ok) throw new Error('request spec')
    const asset = created.value
    const requests = buildRequests(asset, 'skeleton' in asset ? sideOf(asset) : null)
    for (const text of requests.steps.map((step) => step.markdown)) {
      for (const path of ['docs/asset-production-guide.md', _kind === 'map' ? 'tools/map/RUNBOOK.md' : 'tools/make/RUNBOOK.md', 'docs/asset-rules.md']) expect(text).toContain(path)
    }
  })

  it('gives Codex its native generation route and Claude its main-session command', () => {
    const text = set.steps[0].markdown
    expect(text).toContain('아래 프롬프트 전체를 `01-design/sheet-v1.prompt.txt`에 저장합니다')
    expect(text).toContain('Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다')
    expect(text).toContain('Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> sheet-v1`을 한 번 부릅니다')
    expect(text).toContain('프롬프트·참조·시간·원본 기록')
  })

  it('names the part-cutting step for overlapping poses, and no such step without parts', () => {
    expect(set.steps[0].markdown).toContain('06에서 가려진 곳을 더 채웁니다')
    const pictureOnly = buildRequests({ ...spec, parts: false }, skeleton).steps[0].markdown
    expect(pictureOnly).toContain('뼈대의 자세(‘조립 자세에 가까운 자세’, `skeleton-ref.png`) 그대로')
    expect(pictureOnly).not.toContain('가려진 곳')
  })

  it('picks the output canvas with the largest whole magnification, a tie going to landscape, at most 64', () => {
    // The mouse (112×60) was asked for 15× (1680 px), wider than any image image_gen returns.
    expect(imageCanvas({ cols: 112, rows: 60 })).toEqual({ width: 1536, height: 1024, magnification: 13 })
    expect(imageCanvas({ cols: 64, rows: 64 })).toEqual({ width: 1536, height: 1024, magnification: 16 })
    expect(imageCanvas({ cols: 24, rows: 24 })).toEqual({ width: 1536, height: 1024, magnification: 42 })
    expect(imageCanvas({ cols: 128, rows: 108 })).toEqual({ width: 1536, height: 1024, magnification: 9 })
    expect(imageCanvas({ cols: 16, rows: 48 })).toEqual({ width: 1024, height: 1536, magnification: 32 })
    expect(imageCanvas({ cols: 16, rows: 16 })).toEqual({ width: 1536, height: 1024, magnification: 64 })
    expect(magnification(spec.criteria.grid)).toBe(14)
    for (const grid of [{ cols: 112, rows: 60 }, { cols: 84, rows: 72 }, { cols: 40, rows: 200 }, { cols: 256, rows: 256 }]) {
      const { width, height, magnification: n } = imageCanvas(grid)
      expect(grid.cols * n).toBeLessThanOrEqual(width)
      expect(grid.rows * n).toBeLessThanOrEqual(height)
    }
    // Too large only when even the best canvas gives fewer than 4 px a cell.
    expect(imageRequestTooLarge({ cols: 256, rows: 256 })).toBe(false)
    expect(imageRequestTooLarge({ cols: 385, rows: 256 })).toBe(true)
  })

  it('puts height, grid, palette, the logical-pixel rules and the assembly pose into the 01 prompt', () => {
    const prompt = designPrompt(assembled, assembledSide)
    expect(prompt).toContain('side by side in 3 equal columns of a 1536x1024 px canvas (about 512 px per column)')
    expect(prompt).toContain('Each variant is a pixel-art frame of about 84x72 logical pixels drawn at about 6x nearest-neighbor magnification: every logical pixel one solid square block of one flat colour, no anti-aliasing, gradients, blur or grid lines.')
    expect(prompt).toContain('Truly transparent background, no scene, no shadow, no text')
    expect(prompt).toContain('light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints')
    expect(prompt).toContain('Follow its pose, limb positions and proportions: true side view facing right, full body')
    expect(prompt).toContain('every limb fully visible and separated from the torso by background. The blue line is the weapon in the near hand: draw it held out clear of the body along that line.')
    expect(prompt).toContain('Feet on the ground line at row 70; the character is about 56 logical pixels tall.')
    expect(prompt).toContain('Never draw the grey shapes, lines or red dots of Image 1.')
    expect(prompt).toContain(`PALETTE: use ONLY these colours`)
    expect(prompt).toContain(spec.criteria.palette.colors.join(', '))
    expect(prompt).toContain('Thin 1-pixel dark outer contour (#38323e)')
    expect(prompt).toContain('small fierce orange eyes with a dark pupil (#a47b32); one lower tusk; brass belt buckle (#d5b65a)')
    expect(set.steps[3].markdown).toContain('- small fierce orange eyes with a dark pupil (#a47b32)\n- one lower tusk\n')
    expect(set.steps[0].markdown).toContain('`tools/make/gen.sh <캐릭터 폴더> sheet-v1`')
  })

  it('asks for three draft variants of the character on one image and cuts each into a candidate (2026-11-18)', () => {
    for (const prompt of [designPrompt(assembled, assembledSide), designPrompt({ ...spec, skeleton: generateSkeleton('quadruped') }, projectSide(generateSkeleton('quadruped')))]) {
      expect(prompt).toContain('Create ONE pixel-art concept sheet: 3 different design variants of the same character sprite, side by side in 3 equal columns')
      expect(prompt).toContain('DRAFTS: these are concept drafts to choose from')
      expect(prompt).toContain('BODY ONLY: each column holds one complete character and nothing else. No detail studies, close-ups, colour swatches')
      for (const gone of ['SHEET LAYOUT', 'model sheet', 'model-sheet', 'studies:', 'left panel', 'hand study']) expect(prompt).not.toContain(gone)
      expect(prompt).toContain('no scattered fur streaks, noisy tiny highlights or pillow shading')
    }
    expect(designPrompt(assembled, assembledSide)).toContain('SIZE: each variant is about 56 logical pixels tall, including its contour, all at the same scale.')
    // 84×72 in a third of the 1536×1024 canvas: 6× per variant.
    expect(designPrompt(assembled, assembledSide)).toContain('drawn at about 6x nearest-neighbor magnification')
    expect(set.steps[0].markdown).toContain('design_sheet.py <캐릭터 폴더> design-v1 --sheet sheet-v1 --box X Y W H')
    expect(set.steps[0].markdown).toContain('`01-design/design-v1.main.png`–`design-v3.main.png`')
    expect(set.steps[3].markdown).not.toContain('04-touch/references.json')
    expect(set.steps[3].markdown).not.toContain('설정 시트')
    expect(set.steps[3].markdown).toContain('수치 검사와 그림 품질을 따로 평가했나')
  })

  it('draws the chosen view: 3/4 for a character without parts, the side for one with parts or an old file', () => {
    const turned = designPrompt({ ...assembled, parts: false, view: 'three-quarter' }, assembledSide)
    expect(turned).toContain('three-quarter view facing right (the body turned about 45 degrees toward the viewer')
    expect(turned).not.toContain('true side view')
    expect(buildRequests({ ...spec, parts: false, view: 'three-quarter' }, skeleton).steps[0].markdown).toContain('그대로 3/4인 같은 캐릭터의 서로 다른 안 3개를 한 장에 나란히 받습니다')
    for (const sideways of [{ ...assembled, view: 'three-quarter' as const }, { ...assembled, parts: false }, assembled]) {
      expect(designPrompt(sideways, assembledSide)).toContain('true side view facing right, full body')
    }
    expect(set.steps[0].markdown).toContain('그대로 옆모습인 같은 캐릭터의 서로 다른 안 3개를 한 장에 나란히 받습니다')
  })

  it('says how an unusual grid relates to the reference picture', () => {
    const other = { ...spec, criteria: { ...spec.criteria, grid: { cols: 48, rows: 48 }, outline: 'none' as const } }
    const prompt = designPrompt(other, skeleton)
    expect(prompt).toContain('assembly pose on a grid of 84x72 logical pixels: light grey')
    expect(prompt).toContain('No outer contour line')
  })

  it('words the pose by body, and the weapon only when there is one', () => {
    expect(designPrompt(assembled, assembledSide)).toContain('full body, the near arm reaching forward and the far arm back, the near leg forward and the far leg back, every limb')
    expect(designPrompt(assembled, { ...assembledSide, body: 'quadruped' })).toContain('standing on all four feet, the near legs forward and the far legs back')
    expect(designPrompt(assembled, { ...assembledSide, body: 'custom' })).toContain('full body, every bone placed as in Image 1, every limb')
    const unarmed = { ...skeleton, bones: skeleton.bones.filter((b) => b.group !== 'weapon') }
    expect(designPrompt(spec, unarmed)).not.toContain('weapon')
    expect(designPrompt(spec, unarmed)).not.toContain('blue')
    expect(designPrompt(spec, unarmed)).toContain('Never draw the grey shapes, lines or red dots of Image 1.')
  })

  it('gives the feet row and height in the frame grid when it differs from the reference', () => {
    const other = { ...assembled, criteria: { ...assembled.criteria, grid: { cols: 48, rows: 48 } } }
    expect(designPrompt(other, assembledSide)).toContain('Feet on the ground line at row 46; the character is about 37 logical pixels tall.')
    expect(designPrompt(assembled, assembledSide)).toContain('Feet on the ground line at row 70; the character is about 56 logical pixels tall.')
  })

  it('places and checks 02 on the skeleton canvas, whatever the grid, without a redraw', () => {
    const other = { ...spec, criteria: { ...spec.criteria, grid: { cols: 48, rows: 48 } } }
    const text = buildRequests(other, skeleton).steps[1].markdown
    expect(text).toContain('논리 픽셀로 되돌립니다 (요청한 격자 48×48).')
    expect(text).toContain('뼈대 캔버스 84×72에 발을 70행에 맞춰 놓습니다.')
    expect(text).toContain('- 크기 84×72')
    expect(text).toContain('image_gen으로 다시 그리지 않습니다.')
    expect(text).toContain('큰 축소는 영역의 대표색')
    expect(text).toContain('`02-pixel/candidate-area.png`·`candidate-nearest.png`')
    expect(text).toContain('spec·뼈대를 임의로 바꾸지 않습니다.')
    expect(text).not.toContain('60%(`FIT_MAX`) 넘게')
    expect(text).not.toContain('redraw')
    expect(text).not.toContain('--source')
  })

  it('touches 04 in an Aseprite file from hints first, and asks which hand holds the weapon', () => {
    const text = set.steps[3].markdown
    for (const s of ['`04-touch/base.aseprite`', '`04-touch/hints.json`', '"Aseprite에서 손질"', '무기를 어느 손에 들었나']) expect(text).toContain(s)
    expect(text).toContain('손질 도구가 그 작업을 한 번 더 시도합니다.')
    expect(text).toContain('다시 실패하면 도구 실패로 기록하므로 `04-touch/aseprite-error.json`을 확인하고 검토를 멈춥니다.')
    expect(text).toContain('손실된 특징은 복원했나.')
  })

  it('asks about the weapon hand in 04 and counts the parts in 06 from the skeleton: 12 without the weapon', () => {
    const off = detachWeapon(spec.skeleton)
    if (!off.ok) throw new Error('detachWeapon')
    const steps = buildRequests(spec, projectSide(off.value)).steps
    expect(steps[3].markdown).not.toContain('무기를 어느 손에 들었나')
    expect(steps[3].markdown).toContain('꼭 남길 디테일이 1배에서 보이고')
    expect(steps[5].markdown).toContain('부위 12개 (뒤 → 앞)')
    expect(steps[5].markdown).not.toContain('`weapon`')
    expect(steps[0].markdown).not.toContain('blue')
  })

  it('names the hand from the skeleton: a weapon set to the far side is in the far hand', () => {
    const far = setBoneMeta(spec.skeleton, 'weapon', { side: 'far' })
    if (!far.ok) throw new Error('setBoneMeta')
    const steps = buildRequests(spec, projectSide(far.value)).steps
    expect(designPrompt(spec, projectSide(far.value))).toContain('The blue line is the weapon in the far hand:')
    expect(steps[3].markdown).toContain('무기를 어느 손에 들었나 (요청: 먼 손)')
    expect(set.steps[3].markdown).toContain('무기를 어느 손에 들었나 (요청: 가까운 손)')
  })

  it('lists the 13 parts to cut in 06 with the tools that keep the agent’s moves', () => {
    const text = set.steps[5].markdown
    expect(text).toContain('부위 13개 (뒤 → 앞)')
    expect(text).toContain('`arm_far_lo`, `arm_far_up`, `foot_far`, `leg_far_lo`, `leg_far_up`, `torso`, `head`')
    for (const s of ['--recut', '`06-parts/edits.json`', '`06-parts/review/stand-4x.png`', '`06-parts/goblin_sword.aseprite`']) {
      expect(text).toContain(s)
    }
    expect(text).toContain('기본 자세 변환 점검이며 완성된 서 있기 애니메이션이 아닙니다')
  })

  it('proposes and reviews joints before cutting, keeping the confirmed drawing locked', () => {
    const text = set.steps[4].markdown
    for (const s of ['--propose', '--joints', '05-joints/fit.json', '05-joints/review/joints-8x.png', 'needs_review', '요청 좌표', '이유를 검토 체크']) expect(text).toContain(s)
    expect(text).toContain('`04-touch/base.*`와 `skeleton.json`은 고치지 않습니다')
    expect(text).toContain('앱에서 관절을 확정한 뒤에만')
  })
})

describe('pose words (자세 모음)', () => {
  it('names a picked preset in the 01 prompt and task, and a hand-made pose as its own', () => {
    const walk = applyPosePreset(spec.skeleton, 'walk')
    if (!walk.ok) throw new Error('walk')
    const walking = { ...spec, skeleton: walk.value }
    const prompt = designPrompt(walking, projectSide(walk.value))
    expect(prompt).toContain("Image 1 is this character's skeleton in a walking stride on a grid")
    expect(prompt).toContain('true side view facing right, full body, a walking stride, every limb where Image 1 puts it.')
    expect(prompt).not.toContain('separated from the torso')
    expect(buildRequests(walking, projectSide(walk.value)).steps[0].markdown).toContain('뼈대의 자세(‘걷기’, `skeleton-ref.png`.')
    const own = rotateBone(spec.skeleton, 'head', [0, 0, 0.5, 0.866])
    if (!own.ok) throw new Error('own')
    expect(designPrompt({ ...spec, skeleton: own.value }, projectSide(own.value))).toContain('skeleton in its own pose on a grid')
    // The fixture goblin was saved under an older assembly rule (legs 20° in): close to it, with no promise of clear limbs.
    const old = designPrompt(spec, skeleton)
    expect(old).toContain('skeleton in a pose close to its assembly pose on a grid')
    expect(old).not.toContain('separated from the torso')
    expect(buildRequests(spec, skeleton).steps[0].markdown).toContain('뼈대의 자세(‘조립 자세에 가까운 자세’,')
    // Words by body: a four-legged rest pose has no arms, its run gallops.
    const four = generateSkeleton('quadruped')
    const rest = applyPosePreset(four, 'rest')
    if (!rest.ok) throw new Error('rest')
    expect(designPrompt({ ...spec, skeleton: rest.value }, projectSide(rest.value))).toContain('skeleton in standing still on all four feet on a grid')
  })
})

describe('art-style concepts', () => {
  const examples: [ArtStyleId, string][] = [
    ...ART_STYLES.map((preset): [ArtStyleId, string] => [preset.id, preset.prompt]),
    ['cute-sd', 'Cartoon pixel art'],
    ['toon', 'Cel-animation pixel art'],
    ['dark-fantasy', 'Classic 16-bit RPG pixel art']
  ]

  it.each(examples)('carries %s into the design prompt only', (artStyle, words) => {
    const styled = { ...spec, criteria: { ...spec.criteria, artStyle } }
    const set = buildRequests(styled, skeleton)
    expect(set.steps[0].markdown).toContain(`STYLE CONCEPT: ${words}`)
    for (const prompt of [designPrompt(styled, skeleton)]) {
      expect(prompt).toContain('the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority')
      expect(prompt).toContain('84x72 logical pixels')
      expect(prompt).toContain(spec.criteria.palette.colors.join(', '))
      expect(prompt).toContain('Thin 1-pixel dark outer contour (#38323e)')
      expect(prompt).toContain('orange eyes')
    }
    for (const step of set.steps.slice(1)) expect(step.markdown).not.toContain('STYLE CONCEPT:')
  })

  it('ignores saved detail overrides in every request', () => {
    const styled: CharacterSpec = { ...spec, criteria: { ...spec.criteria, artStyle: 'classic-rpg', artStyleOverrides: { shading: 'simple', mood: 'eerie' } } }
    const set = buildRequests(styled, skeleton)
    const withoutOverrides = { ...styled, criteria: { ...styled.criteria, artStyleOverrides: {} } }
    expect(set).toEqual(buildRequests(withoutOverrides, skeleton))
    for (const prompt of [designPrompt(styled, skeleton)]) {
      expect(prompt).toContain('Several discrete shade bands')
      expect(prompt).toContain('A calm, restrained expression')
      expect(prompt).not.toContain('Few broad light and shadow planes')
      expect(prompt).not.toContain('An eerie, uncanny expression')
      expect(prompt).toContain('Select the shades needed for the chosen shading mode')
      expect(prompt).not.toContain('Use the full ramp')
    }
    expect(set.steps[0].markdown).not.toContain('Do not restyle the character')
  })

  it('replaces a previous concept, and removing it restores the original requests exactly', () => {
    const styled = { ...spec, criteria: { ...spec.criteria, artStyle: 'toon' as const } }
    const replaced = { ...styled, criteria: { ...styled.criteria, artStyle: 'dark-fantasy' as const } }
    const next = buildRequests(replaced, skeleton)
    expect(next.steps[0].markdown).toContain('A somber, ominous expression')
    expect(next.steps[0].markdown).not.toContain('Cel-animation pixel art')
    expect(buildRequests({ ...styled, criteria: { ...styled.criteria, artStyle: null, artStyleOverrides: { mood: 'eerie' } } }, skeleton)).toEqual(buildRequests(spec, skeleton))
  })
})

describe('그림체 참고 (styleRef)', () => {
  it('names style-ref.png as a style-only reference in every kind of design request, and says nothing without one', () => {
    const plain = buildRequests(spec, skeleton)
    expect(plain.steps.map((s) => s.markdown).join('\n')).not.toContain('style-ref.png')
    const styled = buildRequests({ ...spec, styleRef: 'old_knight' }, skeleton).steps[0].markdown
    expect(styled).toContain('STYLE REFERENCE: style-ref.png, attached after the other references, is a finished asset from the same game.')
    expect(styled).toContain('It is not a pose, subject, shape or layout reference')
    expect(styled).toContain('Codex는 프롬프트 파일 전체와 `skeleton-ref.png`, 그 뒤에 `style-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다')
    expect(styled).toContain('그림체 참고: `style-ref.png`(이 게임의 old_knight 확정 그림)')
    expect(buildRequests({ ...spec, styleRef: null }, skeleton)).toEqual(plain)
    const starts: SpecStart[] = [
      { kind: 'item', item: { size: 32, held: true } },
      { kind: 'prop', prop: { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false } },
      { kind: 'material', material: { tileSize: 16, repeat: 'both', variants: 3 } },
      { kind: 'tileset', tileset: { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: 'grass' }, lower: { source: 'words', description: 'dirt' } } },
      { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: 'forest path' } }
    ]
    for (const start of starts) {
      const created = newSpec('test_asset', start, spec.createdAt, [])
      if (!created.ok) throw new Error('request spec')
      const design = buildRequests({ ...created.value, styleRef: 'old_knight' }, null).steps[0].markdown
      expect(design).toContain('STYLE REFERENCE: style-ref.png')
      expect(design).toContain('`style-ref.png`(이 게임의 old_knight 확정 그림)')
      expect(buildRequests(created.value, null).steps[0].markdown).not.toContain('style-ref.png')
    }
  })
})

describe('buildManifest', () => {
  it('matches the fixture manifest, fingerprinting spec.json as written', () => {
    const sha = createHash('sha256').update(specText).digest('hex')
    const manifest = buildManifest(buildRequests(spec, skeleton), '2026-11-03T05:10:00.000Z', sha)
    expect(manifest).toEqual(JSON.parse(read('requests/manifest.json')))
    expect(`${JSON.stringify(spec, null, 2)}\n`).toBe(specText)
  })
})
