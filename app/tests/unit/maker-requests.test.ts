// Request set and manifest against the goblin_sword fixture (architecture §4, §6-1).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ART_STYLES, type ArtStyleId } from '../../src/shared/maker/artStyles'
import { parseSpec } from '../../src/shared/maker/files'
import { DIRECTIONS, buildManifest, buildRequests, designPrompt, directionPrompt, magnification } from '../../src/shared/maker/requests'
import { projectSide, type SideSkeleton } from '../../src/shared/maker/projection'
import { applyPosePreset, detachWeapon, rotateBone, setBoneMeta } from '../../src/shared/maker/skeleton3d'
import { newSpec, sideOf, type CharacterSpec, type SpecStart } from '../../src/shared/maker/spec'
import { LEGACY_STEPS } from '../../src/shared/maker/steps'
import { generateSkeleton } from '../../src/shared/maker/templates'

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
    for (const s of buildRequests(spec, skeleton, LEGACY_STEPS).steps) expect(s.markdown).toBe(read(s.file))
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
    const markdown = requests.steps.map((step) => step.markdown)
    if (requests.directions !== null) markdown.push(requests.directions.markdown)
    for (const text of markdown) {
      for (const path of ['docs/asset-production-guide.md', 'tools/make/RUNBOOK.md', 'docs/asset-rules.md']) expect(text).toContain(path)
    }
  })

  it('gives Codex its native generation route and Claude its main-session command', () => {
    const text = set.steps[0].markdown
    expect(text).toContain('아래 프롬프트 전체를 `01-design/design-v1.prompt.txt`에 저장합니다')
    expect(text).toContain('Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다')
    expect(text).toContain('Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`')
    expect(text).toContain('프롬프트·참조·시간·원본 기록')
  })

  it('names the part-cutting step for overlapping poses in new and legacy requests', () => {
    expect(set.steps[0].markdown).toContain('06에서 가려진 곳을 더 채웁니다')
    expect(buildRequests(spec, skeleton, LEGACY_STEPS).steps[0].markdown).toContain('05에서 가려진 곳을 더 채웁니다')
  })

  it('sizes the magnification to the ~1.57 MP image_gen fills', () => {
    expect(magnification(spec.criteria.grid)).toBe(16)
    expect(magnification({ cols: 128, rows: 108 })).toBe(11)
    expect(magnification({ cols: 256, rows: 256 })).toBe(5)
    // The requested scale stays at 16 even though recovery accepts larger generated blocks.
    expect(magnification({ cols: 60, rows: 52 })).toBe(16)
    expect(magnification({ cols: 16, rows: 16 })).toBe(16)
  })

  it('puts height, grid, palette, the asset-rules 1-1 paragraph and the assembly pose into the 01 prompt', () => {
    const prompt = designPrompt(assembled, assembledSide)
    expect(prompt).toContain('sprite authored on an exact logical pixel grid: a single frame of 84x72 logical pixels, rendered at exactly 16x nearest-neighbor magnification (1344x1152 px)')
    expect(prompt).toContain('every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines.')
    expect(prompt).toContain('Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text')
    expect(prompt).toContain('light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints')
    expect(prompt).toContain('Follow its pose, limb positions and body thickness: true side view facing right, full body')
    expect(prompt).toContain('every limb fully visible and separated from the torso by background. The blue line is the weapon in the near hand: draw it held out clear of the body along that line.')
    expect(prompt).toContain('Feet on the ground line at row 70; the character is about 56 logical pixels tall.')
    expect(prompt).toContain('Never draw the grey shapes, lines or red dots of Image 1.')
    expect(prompt).toContain(`PALETTE: use ONLY these colours`)
    expect(prompt).toContain(spec.criteria.palette.colors.join(', '))
    expect(prompt).toContain('Thin 1-pixel dark outer contour (#38323e)')
    expect(prompt).toContain('small fierce orange eyes with a dark pupil; one lower tusk; brass belt buckle')
    expect(set.steps[0].markdown).toContain('`tools/make/gen.sh <캐릭터 폴더> design-v1`')
  })

  it('keeps the main sprite separate from studies through pixel recovery and touch-up', () => {
    const prompt = designPrompt(assembled, assembledSide)
    expect(prompt).toContain('left 55% reserved for ONE complete main sprite')
    expect(prompt).toContain('No study may touch the main sprite.')
    expect(prompt).toContain('exactly 56 logical pixels tall, including its contour')
    expect(prompt).toContain('not to the entire reference sheet')
    expect(prompt).toContain('no scattered fur streaks, noisy tiny highlights or pillow shading')
    expect(set.steps[0].markdown).toContain('design_sheet.py <캐릭터 폴더> design-v1 --box X Y W H')
    expect(set.steps[0].markdown).toContain('design-v1.main.png')
    expect(set.steps[3].markdown).toContain('04-touch/references.json')
    expect(set.steps[3].markdown).toContain('수치 검사와 그림 품질을 따로 평가했나')
  })

  it('says how an unusual grid relates to the reference picture', () => {
    const other = { ...spec, criteria: { ...spec.criteria, grid: { cols: 48, rows: 48 }, outline: 'none' as const } }
    const prompt = designPrompt(other, skeleton)
    expect(prompt).toContain('model-sheet pose on a grid of 84x72 logical pixels: light grey')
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
    expect(directionPrompt(other, DIRECTIONS[0])).toContain('Feet on the ground line at row 46; the character is about 37 logical pixels tall.')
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
    expect(text).toContain('이 단계만 다시 요청합니다. 02·03을 다시 만들지 않습니다.')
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
    expect(old).toContain('skeleton in a pose close to its model-sheet pose on a grid')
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

  it.each(examples)('carries %s into the design and all eight saved direction prompts', (artStyle, words) => {
    const styled = { ...spec, criteria: { ...spec.criteria, artStyle } }
    const set = buildRequests(styled, skeleton)
    expect(set.steps[0].markdown).toContain(`STYLE CONCEPT: ${words}`)
    expect(set.directions.markdown.split(`STYLE CONCEPT: ${words}`).slice(1)).toHaveLength(8)
    const prompts = [designPrompt(styled, skeleton), ...DIRECTIONS.map((d) => directionPrompt(styled, d))]
    for (const prompt of prompts) {
      expect(prompt).toContain('the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority')
      expect(prompt).toContain('84x72 logical pixels')
      expect(prompt).toContain(spec.criteria.palette.colors.join(', '))
      expect(prompt).toContain('Thin 1-pixel dark outer contour (#38323e)')
      expect(prompt).toContain('orange eyes')
    }
    for (const step of set.steps.slice(1)) expect(step.markdown).not.toContain('STYLE CONCEPT:')
  })

  it('ignores saved detail overrides in every request and locks direction views to the approved design', () => {
    const styled: CharacterSpec = { ...spec, criteria: { ...spec.criteria, artStyle: 'classic-rpg', artStyleOverrides: { shading: 'simple', mood: 'eerie' } } }
    const set = buildRequests(styled, skeleton)
    const withoutOverrides = { ...styled, criteria: { ...styled.criteria, artStyleOverrides: {} } }
    expect(set).toEqual(buildRequests(withoutOverrides, skeleton))
    for (const prompt of [designPrompt(styled, skeleton), ...DIRECTIONS.map((d) => directionPrompt(styled, d))]) {
      expect(prompt).toContain('Several discrete shade bands')
      expect(prompt).toContain('A calm, restrained expression')
      expect(prompt).not.toContain('Few broad light and shadow planes')
      expect(prompt).not.toContain('An eerie, uncanny expression')
      expect(prompt).toContain('Select the shades needed for the chosen shading mode')
      expect(prompt).not.toContain('Use the full ramp')
    }
    expect(set.directions.markdown.match(/Match the rendering of approved Image 2/g)).toHaveLength(8)
    expect(set.steps[0].markdown).not.toContain('Do not restyle the character')
  })

  it('replaces a previous concept, and removing it restores the original requests exactly', () => {
    const styled = { ...spec, criteria: { ...spec.criteria, artStyle: 'toon' as const } }
    const replaced = { ...styled, criteria: { ...styled.criteria, artStyle: 'dark-fantasy' as const } }
    const next = buildRequests(replaced, skeleton)
    expect(next.steps[0].markdown).toContain('A somber, ominous expression')
    expect(next.steps[0].markdown).not.toContain('Cel-animation pixel art')
    expect(next.directions.markdown).not.toContain('Cel-animation pixel art')
    expect(buildRequests({ ...styled, criteria: { ...styled.criteria, artStyle: null, artStyleOverrides: { mood: 'eerie' } } }, skeleton)).toEqual(buildRequests(spec, skeleton))
  })
})

describe('8방향 (directions)', () => {
  const set = buildRequests(spec, skeleton)

  it('writes one markdown beside the steps: how to use it, then a picture and a prompt per direction, clockwise from the side', () => {
    expect(set.directions.file).toBe('requests/directions.md')
    expect(DIRECTIONS.map((d) => d.id)).toEqual(['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'])
    const md = set.directions.markdown
    expect(md).toContain('기본 제작에는 들어가지 않습니다.')
    for (const d of DIRECTIONS) expect(md).toContain(`## ${d.id.toUpperCase()} · ${d.label}\n\n참조 그림: \`requests/directions/${d.id}.png\``)
    expect(md.match(/```text/g)).toHaveLength(8)
  })

  it('asks for the 01 design again from the direction, with the frame, subject, details and palette of the 01 prompt', () => {
    const front = directionPrompt(spec, DIRECTIONS[2]).split('\n')
    const design = designPrompt(spec, skeleton).split('\n')
    expect(front[0]).toContain('a single frame of 84x72 logical pixels')
    expect(front[0]).toContain('Truly transparent background')
    for (const prefix of ['SUBJECT:', 'KEEP:', 'PALETTE:']) {
      expect(front.find((line) => line.startsWith(prefix))).toBe(design.find((line) => line.startsWith(prefix)))
    }
    expect(front[2]).toBe(
      'VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing the viewer (front view).'
    )
    expect(front[3]).toContain("Image 1 is this character's skeleton turned facing the viewer (front view), on a grid of")
    expect(front[3]).toContain('the blue line is the weapon')
    const off = detachWeapon(spec.skeleton)
    if (!off.ok) throw new Error('detachWeapon')
    expect(directionPrompt({ ...spec, skeleton: off.value }, DIRECTIONS[2])).not.toContain('blue')
  })
})

describe('buildManifest', () => {
  it('matches the fixture manifest, fingerprinting spec.json as written', () => {
    const sha = createHash('sha256').update(specText).digest('hex')
    const manifest = buildManifest(buildRequests(spec, skeleton, LEGACY_STEPS), '2026-11-03T05:10:00.000Z', sha)
    expect(manifest).toEqual(JSON.parse(read('requests/manifest.json')))
    expect(`${JSON.stringify(spec, null, 2)}\n`).toBe(specText)
  })
})
