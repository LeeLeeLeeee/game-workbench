// Request set = one markdown per step, written to requests/ when the user presses 요청 저장 (architecture §4).
// 01 carries the English image_gen prompt: a model sheet in the skeleton's saved pose,
// the base picture. Size and detail are fixed later (02 and Aseprite in 04), never by asking image_gen again. 02–05 are
// short Korean task texts.
import { artStylePrompt, resolveArtStyle } from './artStyles'
import type { ManifestFile, SpecByKind, SpecFile } from './files'
import { kindOf, type CameraView, type ReadyAssetKind } from './kinds'
import { partNames, projectSide, turnedSkeleton, type SideSkeleton } from './projection'
import { exactPosePreset, matchingPosePreset, POSE_PRESETS, type BodyKind, type PosePreset } from './skeleton3d'
import type { CharacterSpec, ItemSpec, MaterialSpec, PropSpec, TilesetSpec, MapSpec } from './spec'
import { propCanvas } from './prop'
import type { MapAssets } from './map'
import { tilesetCanvas } from './tileset'
import { KIND_STEPS, STEPS, type StepDef, type StepId } from './steps'

const PRODUCTION_RULES = '규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.'

export interface StepRequest {
  step: StepId
  /** '01 디자인'. */
  title: string
  /** Relative to the character folder: `requests/01-design.md`. */
  file: string
  outDir: string
  gate: boolean
  markdown: string
}

export interface RequestSet {
  char: string
  steps: StepRequest[]
  /** 8방향: one markdown with a prompt per direction, written beside the steps and never in the manifest (/make skips it). */
  directions: { file: string; markdown: string } | null
}
export type CharacterRequestSet = RequestSet & { directions: NonNullable<RequestSet['directions']> }

export type DirectionId = 'e' | 'se' | 's' | 'sw' | 'w' | 'nw' | 'n' | 'ne'

export interface Direction {
  id: DirectionId
  label: string
  /** turnedSkeleton's yaw: 0 faces right, −90 the viewer. */
  yaw: number
  /** How the 8방향 prompt says it. */
  words: string
}

/** Clockwise from the side view, as a top-down game names them (아래 = toward the viewer). */
export const DIRECTIONS: readonly Direction[] = [
  { id: 'e', label: '오른쪽', yaw: 0, words: 'facing right (true side view)' },
  { id: 'se', label: '오른쪽 아래', yaw: -45, words: 'facing down-right, turned three-quarters toward the viewer' },
  { id: 's', label: '아래 (앞모습)', yaw: -90, words: 'facing the viewer (front view)' },
  { id: 'sw', label: '왼쪽 아래', yaw: -135, words: 'facing down-left, turned three-quarters toward the viewer' },
  { id: 'w', label: '왼쪽', yaw: 180, words: 'facing left (true side view)' },
  { id: 'nw', label: '왼쪽 위', yaw: 135, words: 'facing up-left, turned three-quarters away from the viewer' },
  { id: 'n', label: '위 (뒷모습)', yaw: 90, words: 'facing away from the viewer (back view)' },
  { id: 'ne', label: '오른쪽 위', yaw: 45, words: 'facing up-right, turned three-quarters away from the viewer' }
]

export const DIRECTIONS_FILE = 'requests/directions.md'
/** A direction's reference picture, relative to the character folder. */
export const directionRefFile = (id: DirectionId): string => `requests/directions/${id}.png`
/** The skeleton seen from a direction: the 8방향 reference picture's side view. */
export const directionSide = (spec: CharacterSpec, d: Direction): SideSkeleton => projectSide(turnedSkeleton(spec.skeleton, d.yaw))

/** Pixels image_gen fills whatever it is asked (~1.57 MP): it keeps the stated block size, so the grid fits only at this size. */
const IMAGE_GEN_PIXELS = 1572864

/**
 * Keep requested magnification within 4–16. image_gen can return a different grid;
 * pixel.py searches 4–64 px and corrects the recovered figure's size in 02.
 */
const MIN_MAGNIFICATION = 4
const MAX_MAGNIFICATION = 16

export const imageRequestTooLarge = (grid: { cols: number; rows: number }): boolean => grid.cols * grid.rows * MIN_MAGNIFICATION ** 2 > IMAGE_GEN_PIXELS

/** image_gen magnification for a grid (11 for 128×108), kept to 4–16. skeleton-ref.png is written at this scale too. */
export const magnification = (grid: { cols: number; rows: number }): number =>
  Math.min(MAX_MAGNIFICATION, Math.max(MIN_MAGNIFICATION, Math.round(Math.sqrt(IMAGE_GEN_PIXELS / (grid.cols * grid.rows)))))

const LIGHT_TEXT: Record<CharacterSpec['criteria']['light'], string> = {
  'top-left': 'upper-left light',
  top: 'light from straight above',
  'top-right': 'upper-right light'
}

function darkest(colors: string[]): string {
  const luma = (c: string): number => 0.299 * parseInt(c.slice(1, 3), 16) + 0.587 * parseInt(c.slice(3, 5), 16) + 0.114 * parseInt(c.slice(5, 7), 16)
  return colors.reduce((a, b) => (luma(b) < luma(a) ? b : a))
}

function outlineText(spec: SpecFile): string {
  const { outline, palette } = spec.criteria
  if (outline === 'none') return 'No outer contour line: the silhouette reads by shading alone'
  if (outline === 'hue-dark') return "Thin 1-pixel outer contour in a darker shade of each material's own colour, no single black line"
  const dark = palette.colors.length > 0 ? ` (${darkest(palette.colors)})` : ''
  return `Thin 1-pixel dark outer contour${dark}, softer internal edges in darker material tones`
}

/** How the assembly pose spreads the limbs, by body. */
const POSE_TEXT: Record<SideSkeleton['body'], string> = {
  biped: 'the near arm reaching forward and the far arm back, the near leg forward and the far leg back',
  quadruped: 'standing on all four feet, the near legs forward and the far legs back',
  custom: 'every bone placed as in Image 1'
}

/** The 기준 그림 poses besides assembly, in the 01 prompt's words by body (a quadruped has no arms and gallops). */
function poseWordsOf(preset: Exclude<PosePreset, 'assembly'>, body: BodyKind): string {
  if (preset === 'rest') return body === 'quadruped' ? 'standing still on all four feet' : body === 'biped' ? 'a relaxed standing pose, arms hanging at the sides' : 'a relaxed standing pose'
  if (preset === 'run') return body === 'quadruped' ? 'a galloping stride' : 'a running pose, leaning forward'
  return { walk: 'a walking stride', attack: 'an attack pose, about to swing', crouch: 'a low crouch, knees bent' }[preset]
}

/**
 * The 01 POSE line's two pose phrases: where the skeleton stands, and how the drawing follows it. Only the exact assembly
 * pose promises limbs clear of the torso; a pose near a preset (matchingPosePreset, a hand touch or an older rule) is
 * called close to it and drawn as Image 1 has it.
 */
function poseWords(spec: CharacterSpec, skeleton: SideSkeleton): { pose: string; follow: string } {
  const exact = exactPosePreset(spec.skeleton)
  if (exact === 'assembly') {
    return { pose: 'its model-sheet pose', follow: `${POSE_TEXT[skeleton.body]}, every limb fully visible and separated from the torso by background` }
  }
  if (exact !== null) {
    const words = poseWordsOf(exact, spec.skeleton.body)
    return { pose: words, follow: `${words}, every limb where Image 1 puts it` }
  }
  const near = matchingPosePreset(spec.skeleton)
  const words = near === null ? 'its own pose' : `a pose close to ${near === 'assembly' ? 'its model-sheet pose' : poseWordsOf(near, spec.skeleton.body)}`
  return { pose: words, follow: `${words}, every limb where Image 1 puts it` }
}

/**
 * The feet row and height in the frame's own grid: the reference's when both are one grid; else the same bottom margin
 * and the height scaled to the frame rows (a 48×48 frame for an 84×72 reference: feet at row 46, about 37 px tall).
 */
function frameFeet(spec: CharacterSpec, side: SideSkeleton): { row: number; tall: number } {
  const { cols, rows } = spec.criteria.grid
  const [w, h] = side.canvas
  if (cols === w && rows === h) return { row: side.groundY, tall: side.height }
  return { row: rows - (h - side.groundY), tall: Math.max(1, Math.round((side.height * rows) / h)) }
}

/** The 01 task's pose, as poseWords, and the part-cutting step's caveat for overlapping limbs. */
function poseLabel(spec: CharacterSpec, partsStep: string): string {
  const exact = exactPosePreset(spec.skeleton)
  if (exact === 'assembly') return '조립 자세(팔다리를 몸에서 떼어 벌린 옆모습, `skeleton-ref.png`)'
  const near = exact ?? matchingPosePreset(spec.skeleton)
  const name = POSE_PRESETS.find((p) => p.id === near)?.label
  const label = name === undefined ? '직접 바꾼 자세' : exact === null ? `${name}에 가까운 자세` : name
  return `자세(‘${label}’, \`skeleton-ref.png\`. 조립 자세가 아니라 팔다리가 몸통과 겹칠 수 있어 ${partsStep}에서 가려진 곳을 더 채웁니다)`
}

/** The hand of the weapon 무기 붙이기 added (drawn blue in skeleton-ref.png): far only when every weapon bone is; null = none. */
function weaponHand(skeleton: SideSkeleton): 'near' | 'far' | null {
  const weapons = skeleton.bones.filter((b) => b.group === 'weapon')
  if (weapons.length === 0) return null
  return weapons.every((b) => b.side === 'far') ? 'far' : 'near'
}

/** 04's review line about the weapon hand; none without a weapon. */
function weaponCheck(skeleton: SideSkeleton): string[] {
  const hand = weaponHand(skeleton)
  if (hand === null) return []
  return [`무기를 어느 손에 들었나 (요청: ${hand === 'far' ? '먼' : '가까운'} 손). 다르면 그림은 그대로 두고 적습니다.`]
}

/** The paragraphs every image_gen prompt shares: the frame (what is drawn), the subject, what to keep, the palette. */
export function frameLine(spec: SpecFile, what: string): string {
  const { grid } = spec.criteria
  const n = magnification(grid)
  const margin = spec.kind === 'prop' ? 'Keep the top and side 1-pixel borders transparent; the base touches the bottom ground line.' : 'Keep the outermost 1-pixel ring transparent.'
  const shadow = spec.kind === 'prop' && spec.prop.shadow ? 'a small hard-edged ground shadow inside the footprint only' : 'no shadow'
  const background = spec.kind === 'prop' ? `Truly transparent background, no scene, no text, labels, numbers or watermark. SHADOW: ${shadow}.` : `Truly transparent background, no scene, ${shadow}, no text, labels, numbers or watermark.`
  return `Create one pixel-art ${kindOf(spec)} ${what} authored on an exact logical pixel grid: a single frame of ${grid.cols}x${grid.rows} logical pixels, rendered at exactly ${n}x nearest-neighbor magnification (${grid.cols * n}x${grid.rows * n} px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. ${margin} ${background}`
}

export function subjectLine(spec: SpecFile): string {
  const { description, equipment } = spec.criteria
  return `SUBJECT: ${description}${equipment.length > 0 ? ` Equipment: ${equipment.join('; ')}.` : ''}`
}

export function keepLine(spec: SpecFile): string {
  const { mustKeep } = spec.criteria
  return `KEEP: ${mustKeep.length > 0 ? `every one of these details stays readable, drawn with deliberate clusters of logical pixels: ${mustKeep.join('; ')}. ` : ''}Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.`
}

export function paletteLine(spec: SpecFile): string {
  const { palette, light } = spec.criteria
  if (resolveArtStyle(spec.criteria.artStyle) !== null) {
    return `PALETTE: use ONLY these colours: ${palette.colors.join(', ')}. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. ${outlineText(spec)}, ${LIGHT_TEXT[light]}.`
  }
  return `PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): ${palette.colors.join(', ')}. ${outlineText(spec)}, ${LIGHT_TEXT[light]}.`
}

/** The 01 image_gen prompt, English, one paragraph per concern like examples/part-lab/squad/raw/*.prompt.txt. */
export function designPrompt(spec: CharacterSpec, skeleton: SideSkeleton): string {
  const style = artStylePrompt(spec.criteria.artStyle)
  const { grid } = spec.criteria
  const [w, h] = skeleton.canvas
  const sameGrid = w === grid.cols && h === grid.rows
  const hand = weaponHand(skeleton)
  const weapon = hand === null ? '' : ` The blue line is the weapon in the ${hand} hand: draw it held out clear of the body along that line.`
  const { pose, follow } = poseWords(spec, skeleton)
  const feet = frameFeet(spec, skeleton)
  return [
    'Create one pixel-art character model sheet for Aseprite production: one main sprite and supporting detail studies of that same design.',
    `SHEET LAYOUT: transparent landscape sheet, left 55% reserved for ONE complete main sprite with generous transparent gutters; right 45% contains separate studies: face, hand and foot, material shading clusters, and shadow/base/highlight colour swatches. No scene, shadow, grid lines or text labels. No study may touch the main sprite.`,
    `MAIN SPRITE ONLY: ${frameLine(spec, 'sprite')} These frame dimensions and the skeleton apply only to the left main panel, not to the entire reference sheet.`,
    subjectLine(spec),
    ...(style === null ? [] : [style]),
    `POSE: Image 1 is this character's skeleton in ${pose} on a grid of ${w}x${h} logical pixels${sameGrid ? ' (the same grid as the frame)' : ''}: light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness: true side view facing right, full body, ${follow}.${weapon} Feet on the ground line at row ${feet.row}; the character is about ${feet.tall} logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.`,
    `SIZE: the main character must be exactly ${feet.tall} logical pixels tall, including its contour. Details are enlarged explanations of the SAME features, not extra accessories or finer textures to copy into a small sprite.`,
    'PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep face and required accents readable at native size. Detail studies show how those clusters connect at the main sprite scale; enlarged face and extremities use nearest-neighbor enlargement.',
    keepLine(spec),
    paletteLine(spec)
  ].join('\n')
}

/** One 8방향 prompt: the 01 design (Image 2) drawn again from a direction, posed as the turned skeleton (Image 1). */
export function directionPrompt(spec: CharacterSpec, d: Direction): string {
  const style = artStylePrompt(spec.criteria.artStyle, 'direction')
  const side = directionSide(spec, d)
  const [w, h] = side.canvas
  const feet = frameFeet(spec, side)
  const sameGrid = w === spec.criteria.grid.cols && h === spec.criteria.grid.rows
  const blue = side.bones.some((b) => b.group === 'weapon') ? ', the blue line is the weapon' : ''
  return [
    frameLine(spec, 'sprite'),
    subjectLine(spec),
    ...(style === null ? [] : [style]),
    `VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) ${d.words}.`,
    `POSE: Image 1 is this character's skeleton turned ${d.words}, on a grid of ${w}x${h} logical pixels${sameGrid ? ' (the same grid as the frame)' : ''}: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints${blue}. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row ${feet.row}; the character is about ${feet.tall} logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.`,
    keepLine(spec),
    paletteLine(spec)
  ].join('\n')
}

const bullets = (xs: string[]): string => (xs.length > 0 ? xs.map((x) => `- ${x}`).join('\n') : '- (없음)')

function body(spec: CharacterSpec, skeleton: SideSkeleton, step: StepDef, partsStep: string): string[] {
  const { char, criteria } = spec
  const { cols, rows } = criteria.grid
  const [w, h] = skeleton.canvas
  const paletteName = criteria.palette.file === null ? '' : ` · \`${criteria.palette.file}\``
  const parts = partNames(skeleton)
  switch (step.id) {
    case '01-design':
      return [
        '## 할 일',
        '',
        `뼈대의 ${poseLabel(spec, partsStep)} 그대로 본체와 확대도를 담은 설정 시트를 그립니다. 본체만 02로 보내고 전체 시트는 04 손질의 참고로 보존합니다. 크기와 디테일은 02와 04(Aseprite)에서 맞추므로 image_gen에 다시 맡기지 않습니다.`,
        '',
        '1. 아래 프롬프트 전체를 `01-design/design-v1.prompt.txt`에 저장합니다. 다시 요청한 이유는 RUNBOOK에 따라 덧붙입니다.',
        '2. Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다. Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`을 부릅니다(참조는 스크립트가 붙임). Codex에서 `gen.sh`로 다른 Codex를 실행하지 않습니다.',
        '3. 같은 경로로 `design-v2`도 만듭니다. 두 경로 모두 RUNBOOK 형식의 프롬프트·참조·시간·원본 기록을 남깁니다. 2장 이상이면 `candidates`에 적고 `needs_review`로 멈춥니다.',
        '4. 전체 시트를 보며 본체만 들어가는 원본 픽셀 좌표 X Y W H를 정합니다. `python3 tools/make/design_sheet.py <캐릭터 폴더> design-v1 --box X Y W H`로 추출합니다(v2도 동일). 후보는 `01-design/design-v1.main.png`·`design-v2.main.png`입니다. 원본 시트를 덮거나 확대도를 02에 함께 넣지 않습니다.',
        '',
        '## 프롬프트',
        '',
        '```text',
        DESIGN_PROMPTS.character(spec, skeleton),
        '```'
      ]
    case '02-pixel':
      return [
        '## 할 일',
        '',
        '01에서 고른 그림을 논리 픽셀로 옮깁니다. image_gen으로 다시 그리지 않습니다.',
        '',
        `1. 격자를 찾아 논리 픽셀로 되돌립니다 (요청한 격자 ${cols}×${rows}).`,
        '2. 모든 색을 팔레트에서 가장 가까운 색으로 바꿉니다. 색을 합치지 않습니다. 회색에 가까운 칸(쇠)은 색이 짙은 팔레트 색으로 가지 않습니다(회색 지킴).',
        `3. 기준 키 ${skeleton.height}px에 맞춥니다. 작은 축소는 줄 고르기(DP), 큰 축소는 영역의 대표색, 확대는 최근접 픽셀을 씁니다. 크기·밀도 차이만으로 다시 생성하지 않습니다.`,
        `4. 뼈대 캔버스 ${w}×${h}에 발을 ${skeleton.groundY}행에 맞춰 놓습니다.`,
        '5. `02-pixel/candidate-area.png`·`candidate-nearest.png`의 영역·최근접 후보와 원본을 1배·4배로 비교합니다. 눈·발톱·꼭 남길 특징의 손실은 04 손질 항목으로 남깁니다. 수치 검사 통과만으로 그림을 승인하지 않습니다.',
        '6. 원래 비율로는 캔버스와 키 기준을 함께 맞출 수 없으면 후보와 실제 크기를 남기고 멈춥니다. 가로만 눌러 맞추거나 spec·뼈대를 임의로 바꾸지 않습니다.',
        '',
        '재질(가죽, 쇠, 피부 …)은 팔레트 `.gpl`의 색 이름 앞부분(`.` 앞)으로 나눕니다. 이름이 없으면 색상과 밝기로 나눕니다. 03도 같습니다.',
        '',
        `명령: \`python3 tools/make/pixel.py <캐릭터 폴더>\``,
        '',
        '## 검사',
        '',
        bullets([`크기 ${w}×${h}`, `팔레트 밖 색 0개 (팔레트 ${criteria.palette.colors.length}색${paletteName})`, '알파는 0 또는 255', `키 ${skeleton.height}px`]),
        '',
        '결과: `02-pixel/pixel.png` (1배), `grid.json`, `resample.json`, `candidate-{area,nearest}{,-4x}.png` (이하 같은 폴더)'
      ]
    case '03-clean':
      return [
        '## 할 일',
        '',
        '외곽선을 1px로 맞추고, 계단을 정리하고, 같은 재질 안의 한 단계 차이 잡티를 지웁니다(대각선으로 닿은 칸도 한 덩어리로 봄). 강조색을 되살리고, 마지막으로 바깥 외곽선의 빈 곳을 닫습니다. 바깥쪽에 칠하되, 그러면 키가 바뀌거나 두 조각이 붙으면 안쪽 칸을 칠합니다.',
        '',
        `명령: \`python3 tools/make/clean.py <캐릭터 폴더>\``,
        '',
        '## 검사',
        '',
        bullets(['팔레트 밖 색 0개']),
        '',
        '남은 2px 외곽선, 외톨이 점, 외곽선 빈 곳으로는 실패하지 않습니다. 다시 돌려도 같으므로 04로 넘깁니다(04 검사에서 0).',
        '',
        '결과: `03-clean/clean.png`'
      ]
    case '04-touch':
      return [
        '## 할 일',
        '',
        '손질은 Aseprite 파일 `04-touch/base.aseprite`(RGB, 레이어 하나 `base`)에서 합니다. 크기와 디테일은 여기서 맞춥니다.',
        '설정 시트가 있으면 `01-design/<선택 후보>.main.json`의 `sheet`를 먼저 봅니다. 본체는 형태의 기준, 확대도와 색상표는 얼굴·손발·재질 클러스터 복원의 참고입니다. 확대도의 추가 픽셀을 그대로 축소하지 않습니다. `04-touch/references.json`에도 연결을 남깁니다.',
        '',
        '먼저 RUNBOOK의 Aseprite 왕복 검사를 통과시킵니다. Workbench가 켜져 있으면 앱을 통해 저장·내보냅니다. 저장 오류는 `04-touch/aseprite-error.json`을 확인하고 이 단계만 다시 요청합니다. 02·03을 다시 만들지 않습니다.',
        '',
        `1. \`python3 tools/make/touch.py <캐릭터 폴더>\`가 03 결과와 \`04-touch/patches.json\`으로 \`base.aseprite\`를 만들고, 살펴볼 칸 목록 \`04-touch/hints.json\`(외곽선 빈 곳, 다른 재질 잡티, 팔레트에 없는 꼭 남길 색)을 씁니다. 그림을 보기 전에 이 목록부터 봅니다.`,
        '2. 칸 단위로 고칩니다. 바꾼 칸은 `04-touch/patches.json`에 `{x, y, before, after, reason}`으로 남기고 `touch.py`를 다시 돌립니다.',
        '3. 사용자가 Aseprite에서 `base.aseprite`를 고쳤으면(`04-touch/touch.json`의 해시와 다름) 그 픽셀이 이깁니다. 차이는 `patches.json`에 이유 "Aseprite에서 손질"로 덧붙습니다. 04나 그 앞 단계를 "다시" 하면 `04-touch` 폴더가 통째로 `04-touch/_attempt-<n>/`으로 옮겨지므로 거기서 고친 것은 새 그림에 들어가지 않습니다.',
        '4. `base.png`는 `base.aseprite`에서 내보냅니다. Aseprite CLI가 없으면 PNG로 만들고 검사에 그렇게 적습니다.',
        '',
        '## 검사',
        '',
        bullets(['팔레트 밖 색 0개', '2px 외곽선 0곳', '외톨이 점 0개', '외곽선 빈 곳 0곳', '고친 칸은 모두 `patches.json`에 있음']),
        '',
        '다른 에이전트가 1배·4배, 밝은·어두운 배경에서 검토합니다 (그림 생성 없음). 검토 체크에 적을 것:',
        '',
        bullets([
          ...weaponCheck(skeleton),
          '꼭 남길 디테일이 1배에서 보이고, 주변 색과 구분되나(대비).',
          '01에서 고른 원본과 02 변환 후보를 비교했을 때 눈 모양·발톱·분리된 팔다리가 유지되나. 손실된 특징은 복원했나.',
          '설정 시트와 비교해 넓은 명암 덩어리·재질별 하이라이트·얼굴의 대비가 1배에서 읽히나. 잘게 흩어진 털·주름·반짝임은 줄였나. 수치 검사와 그림 품질을 따로 평가했나.'
        ]),
        '',
        '꼭 남길 디테일:',
        '',
        bullets(criteria.mustKeep),
        '',
        '장비:',
        '',
        bullets(criteria.equipment),
        '',
        '결과: `04-touch/base.png`, `04-touch/base.aseprite`. 다 되면 `needs_review`로 쓰고 멈춥니다.'
      ]
    case '05-joints':
      return [
        '## 할 일', '',
        '확정한 `04-touch/base.*`와 `skeleton.json`은 고치지 않습니다. 관절만 그림에 맞춥니다.', '',
        '1. `python3 tools/make/split.py <캐릭터 폴더> --propose`로 `05-joints/fit.json` 초안을 만듭니다. 이미 있으면 보존합니다.',
        '2. `--joints`로 `05-joints/review/joints-8x.png`를 만들고, 그림 위 관절과 뼈 선을 보며 `fit.json`의 `pivots`, `ends`, `tips`를 고칩니다.',
        '3. 수정 요청이 있으면 `prepare`가 옮겨 둔 관절을 확인합니다. 요청 좌표를 따르되 그림 위로 붙이는 편이 분명히 나으면 붙이고 이유를 검토 체크에 적습니다.',
        '4. `--joints`를 다시 실행해 확인 그림을 갱신합니다. `fit.json`과 확인 그림을 결과에 적고 `needs_review`로 멈춥니다.', '',
        '사용자가 앱에서 관절을 확정한 뒤에만 부위를 자릅니다.'
      ]
    case '06-parts':
      return [
        '## 할 일', '',
        '확정한 `05-joints/fit.json`으로 부위를 자릅니다. `04-touch/base.*`와 관절은 고치지 않습니다.', '',
        '1. `python3 tools/make/split.py <캐릭터 폴더>`로 자릅니다. 결과는 모두 `06-parts/`에 둡니다.',
        '2. 잘못 들어간 칸은 `06-parts/edits.json`의 목록 뒤에 `{"part": "부위 이름", "cells": [[x, y], …]}`로 덧붙입니다. 기존 목록을 지우지 않습니다.',
        '3. 앱의 수정 요청은 `prepare`가 목록에 덧붙입니다. `--recut`으로 다시 자릅니다. 다시 자르거나 다시 요청해도 목록은 남습니다.', '',
        `부위 ${parts.length}개 (뒤 → 앞):`, '', parts.map((p) => `\`${p}\``).join(', '), '',
        '가려진 곳은 그 부위 자기 칠로 채웁니다. 앞 부위 밑에만 두고 무기 쪽으로는 채우지 않습니다.', '',
        '## 검사', '',
        bullets(['합친 그림 = 기준 그림 (0px 차이)', '부스러기와 작은 조각 없음', '뼈 선이 자기 부위 위에 있음', '기본 자세 변환 점검: 부위를 rest 방향으로 돌려 틈과 겹침을 확인', 'Aseprite 합친 그림 = 기준 그림']), '',
        `결과: \`06-parts/rig.json\`, \`parts/\`, \`layers/\`, \`review/\`, \`recompose.png\`, \`06-parts/${char}.aseprite\`, \`checks.json\` (모두 \`06-parts/\` 안).`,
        '확인 그림: `06-parts/review/parts-sheet.png`, `06-parts/review/stand-4x.png`. stand 그림은 기본 자세 변환 점검이며 완성된 서 있기 애니메이션이 아닙니다.', '',
        '확인 그림을 보고 검토 체크를 적은 뒤 `needs_review`로 멈춥니다.'
      ]
    case '05-split':
      return [
        '## 할 일',
        '',
        `1. 관절 맞추기: \`python3 tools/make/split.py <캐릭터 폴더> --propose\`가 \`skeleton.json\`의 관절을 04 기준 그림의 팔다리에 붙여 \`05-split/fit.json\` 초안을 씁니다(파일이 있으면 그대로 둠). \`--joints\`로 \`05-split/review/joints-8x.png\`를 보며 고칩니다. 끝이 열린 뼈(무기 끝, 발끝)는 \`tips\`에 \`{뼈: [x, y]}\`로 적습니다.`,
        `2. 자르기: \`python3 tools/make/split.py <캐릭터 폴더>\`. 뼈마다 맞춘 관절에서 자른 뒤 \`skeleton.json\` 슬롯의 \`bones\`대로 부위로 합칩니다. 부위가 겹치면 앞 부위가 가져가고, 외곽선 칸은 감싼 칠을 따릅니다.`,
        `3. 잘못 들어간 칸은 \`05-split/edits.json\`에 \`{"part", "cells": [[x, y], …]}\` 또는 \`{"part", "box": [x0, y0, x1, y1], "from"}\`로 적습니다. 자를 때마다 뒤에 적용되므로 \`--recut\`으로 다시 잘라도 남습니다.`,
        '',
        `부위 ${parts.length}개 (뒤 → 앞):`,
        '',
        parts.map((p) => `\`${p}\``).join(', '),
        '',
        bullets([
          '가려진 곳(몸 뒤 팔·다리)은 그 부위 자기 칠 색으로 채웁니다. 무기 쪽으로는 채우지 않습니다. 채운 픽셀은 앞 부위 밑에만 둡니다.',
          '부위를 뒤에서 앞 순서로 다시 합치면 기준 그림과 0px 차이여야 합니다.',
          `\`${char}.aseprite\`에 RGB로, 부위마다 레이어 하나(\`<부위>.base\`)로 저장합니다.`,
          '`skeleton.json`은 고치지 않습니다. 그림이 요청과 다르면(예: 칼을 다른 손에 듦) 어떻게 맞췄는지 검토 체크에 적습니다.'
        ]),
        '',
        '## 검사',
        '',
        bullets([
          '합친 그림 = 기준 그림',
          '부스러기 0개: 부위를 하나씩 숨겼을 때 다른 부위에 떨어져 남는 조각',
          '작은 조각 없음: 보이는 칸 20개 미만이거나 5줄 미만인 부위',
          '뼈 위치: 부위의 뼈 선이 대부분 자기 부위 위에 있음',
          '기본 자세 변환 점검: 부위를 rest 방향으로 돌려 틈과 겹침을 확인'
        ]),
        '',
        '검토 그림: `05-split/review/parts-sheet.png`(부위 하나씩, 하나씩 숨긴 모습), `05-split/review/stand-4x.png`(왼쪽은 조립 자세, 오른쪽은 `skeleton.json`의 `rest` 방향으로 부위를 회전한 점검용 그림. 가려진 곳을 새로 그리거나 서 있는 동작을 완성한 것이 아님).',
        '',
        '결과: `05-split/` 부위 그림, `' + char + '.aseprite`. 다 되면 `needs_review`로 쓰고 멈춥니다.'
      ]
    case '05-item':
    case '05-prop':
    case '05-material':
    case '05-tileset':
    case '05-map':
      return []
  }
}

export function renderRequestMarkdown(spec: CharacterSpec, skeleton: SideSkeleton, step: StepDef, steps: readonly StepDef[] = STEPS): string {
  const check =
    step.gate !== null ? `확정 · ${step.gate} (사용자가 앱에서 확정할 때까지 멈춤)` : step.pick ? '2장 이상이면 사용자가 고름' : '없음 (검사를 통과하면 다음 단계로)'
  return [
    `# ${step.label} · ${spec.char}`,
    '',
    bullets([
      `캐릭터 폴더: \`art/make/${spec.char}/\` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.`,
      `결과 폴더: \`${step.outDir}/\``,
      `확인: ${check}`,
      PRODUCTION_RULES
    ]),
    '',
    ...body(spec, skeleton, step, steps.some((s) => s.id === '06-parts') ? '06' : '05'),
    ''
  ].join('\n')
}

/** requests/directions.md: how to use it, then each direction's reference picture and prompt. */
function directionsMarkdown(spec: CharacterSpec): string {
  return [
    `# 8방향 · ${spec.char}`,
    '',
    bullets([
      PRODUCTION_RULES,
      '따로 쓰는 요청입니다. 기본 제작에는 들어가지 않습니다.',
      '디자인을 고른 뒤 씁니다. 방향마다 참조 그림(Image 1: 3D 뼈대를 그 방향에서 본 그림)과 고른 디자인(Image 2)을 함께 붙여 image_gen에 보냅니다.',
      '방향끼리 얼굴·눈 색·키·옷이 같은지 나란히 놓고 봅니다(`docs/asset-rules.md`).'
    ]),
    '',
    ...DIRECTIONS.flatMap((d) => [`## ${d.id.toUpperCase()} · ${d.label}`, '', `참조 그림: \`${directionRefFile(d.id)}\``, '', '```text', directionPrompt(spec, d), '```', ''])
  ].join('\n')
}

function characterRequests(spec: CharacterSpec, skeleton: SideSkeleton, steps: readonly StepDef[]): CharacterRequestSet {
  return {
    char: spec.char,
    directions: { file: DIRECTIONS_FILE, markdown: directionsMarkdown(spec) },
    steps: steps.map((s) => ({
      step: s.id,
      title: s.label,
      file: s.file,
      outDir: s.outDir,
      gate: s.gate !== null,
      markdown: renderRequestMarkdown(spec, skeleton, s, steps)
    }))
  }
}

const ITEM_CAMERA: Record<CameraView, string> = {
  side: 'a clear side or 45-degree profile, the way side-scroller pickups are drawn',
  'top-down': 'seen from above at a three-quarter (3/4) angle',
  quarter: 'isometric 2:1 projection'
}

export function itemDesignPrompt(spec: ItemSpec, camera: CameraView): string {
  const style = artStylePrompt(spec.criteria.artStyle)
  return [
    frameLine(spec, 'icon'), subjectLine(spec), ...(style === null ? [] : [style]),
    `VIEW: ${ITEM_CAMERA[camera]}. Draw exactly one complete item, centered inside the frame with at least a 1-pixel transparent margin. No character, hand or skeleton reference.`,
    keepLine(spec), paletteLine(spec)
  ].join('\n')
}

/** Each kind owns its 01 prompt and task texts; later kinds register here alongside their manifest steps. */
export const DESIGN_PROMPTS = { character: designPrompt, item: itemDesignPrompt, prop: propDesignPrompt, material: materialDesignPrompt, tileset: tilesetDesignPrompt, map: mapDesignPrompt } satisfies Record<ReadyAssetKind, (...args: never[]) => string>

const ITEM_TASKS: Partial<Record<StepId, (spec: ItemSpec, camera: CameraView) => string[]>> = {
  '01-design': (spec, camera) => [
    '한 아이템을 가운데 놓고 그립니다. 뼈대 참조는 없습니다.',
    '내장 image_gen에 프롬프트 파일 전체를 보내 투명 PNG 후보를 2장 만듭니다. PNG와 같은 이름의 .prompt.txt, .json 기록을 RUNBOOK대로 남깁니다. 후보를 candidates에 적고 needs_review로 멈춥니다.',
    '제작 규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`, `tools/make/gen.sh` (기록 필드 참고, 다른 Codex 실행 금지).',
    '', '## 프롬프트', '', '```text', DESIGN_PROMPTS.item(spec, camera), '```'
  ],
  '02-pixel': (spec) => [
    `고른 디자인을 논리 픽셀로 되돌리고 팔레트에 맞춥니다. ${spec.item.size}×${spec.item.size} 캔버스 안에서 1px 여백을 남겨 비율을 유지해 맞추고 가운데 놓습니다. 키 대신 fits를 검사합니다.`,
    '명령: `python3 tools/make/pixel.py <에셋 폴더>`', '결과: `02-pixel/pixel.png`'
  ],
  '03-clean': () => ['팔레트·알파·외곽선·부스러기를 자동 정리합니다. 뼈대는 쓰지 않습니다.', '명령: `python3 tools/make/clean.py <에셋 폴더>`', '결과: `03-clean/clean.png`'],
  '04-touch': () => [
    '자동 정리한 그림을 살펴 필요한 칸만 손질합니다. image_gen으로 다시 그리지 않습니다.',
    '명령: `python3 tools/make/touch.py <에셋 폴더>`. 04-touch/hints.json을 먼저 보고, 손질한 칸을 04-touch/patches.json에 {x, y, before, after, reason}으로 기록해 다시 실행합니다.',
    '같은 게임의 같은 크기 아이템과 밝고 어두운 바탕에서 나란히 봅니다. 없으면 혼자 봅니다. fits 검사로 크기·빈 그림·1px 여백을 확인하고 실패하면 확정 전에 고칩니다.',
    '결과: `04-touch/base.png`, `04-touch/base.aseprite`, `04-touch/review/`. needs_review로 쓰고 픽셀 그림 확정을 기다립니다.'
  ],
  '05-item': (spec) => [
    '확정한 픽셀 그림에서 최종 아이콘을 저장합니다. 그림을 바꾸려면 픽셀 그림을 다시 요청합니다.',
    spec.item.held ? '먼저 04-touch/review/grip.png의 그림과 좌표 눈금을 보고 손잡이의 잡는 점을 정해 --grip X Y로 전달합니다. 실행 뒤 05-item/review/grip.png의 표시를 보고 잡는 위치를 확인합니다. 앱에서 받은 grip 수정은 05-item/grip.json에 반영되어 매 실행 우선 적용됩니다.' : '손에 들지 않는 아이템은 grip을 null로 저장합니다.',
    '명령: `python3 tools/make/item.py <에셋 폴더>`',
    `결과: \`${spec.char}.png\` (1배), \`${spec.char}.aseprite\` (한 레이어), \`item.json\` { size, grip: [x, y] | null }, \`05-item/review/\`.`,
    '검사: 1px 여백 안에 들어감, 팔레트 밖 색 0개, 외곽선 끊김 없음. 1배·4배로 밝고 어두운 바탕에서 검토합니다.',
    'needs_review로 쓰고 마무리 확정을 기다립니다.'
  ]
}

function itemRequests(spec: ItemSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  return { char: spec.char, directions: null, steps: steps.map((s) => ({
    step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`,
      `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(ITEM_TASKS[s.id]?.(spec, camera) ?? []), ''].join('\n')
  })) }
}

const PROP_CAMERA: Record<CameraView, string> = {
  side: 'side view, standing on the bottom ground line',
  'top-down': 'three-quarter (3/4) view from above, with its base footprint on the ground plane',
  quarter: 'isometric 2:1 projection, two visible faces and a diamond footprint on the ground plane'
}

export function propDesignPrompt(spec: PropSpec, camera: CameraView): string {
  const style = artStylePrompt(spec.criteria.artStyle)
  const { footprint, tileSize, heightAllowance } = spec.prop
  const allowance = heightAllowance === 0 ? '' : ` The upper ${heightAllowance} tiles are extra height allowance.`
  return [frameLine(spec, 'sprite'), subjectLine(spec), ...(style === null ? [] : [style]),
    `VIEW: ${PROP_CAMERA[spec.prop.view ?? camera]}. Exactly one complete prop. Image 1 is prop-ref.png: a placement guide only, never copy its lines or colours. Its footprint is ${footprint[0]}x${footprint[1]} tiles, each ${tileSize}px.${allowance} Fit the base within the marked footprint and place its lowest contact on the bottom ground line. No character or skeleton.`,
    keepLine(spec), paletteLine(spec)].join('\n')
}

function propRequests(spec: PropSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  const [width, height] = propCanvas(spec.prop)
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['참조 틀 `prop-ref.png`를 붙이고 한 프롭을 그립니다. 뼈대는 쓰지 않습니다.',
      '내장 image_gen에 프롬프트 파일 전체와 참조 틀을 보내 투명 PNG 후보 2장을 만듭니다. 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.',
      '규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`. 다른 Codex를 실행하지 않습니다.', '', '## 프롬프트', '', '```text', propDesignPrompt(spec, camera), '```'],
    '02-pixel': [`${width}×${height} 논리 픽셀로 맞춥니다. 위와 양옆은 1px를 비우고 비율을 유지해 줄인 뒤 가운데 맞춰 맨 아래 바닥선에 놓습니다. 키 대신 fits를 검사합니다.`, '명령: `python3 tools/make/pixel.py <에셋 폴더>`'],
    '03-clean': ['팔레트·알파·외곽선·부스러기를 자동 정리합니다. 뼈대는 쓰지 않습니다.', '명령: `python3 tools/make/clean.py <에셋 폴더>`'],
    '04-touch': ['확정 전 마지막 픽셀 손질입니다. image_gen으로 다시 그리지 않습니다. 04-touch/hints.json을 보고 patches.json에 {x, y, before, after, reason}을 적어 다시 실행합니다.',
      '명령: `python3 tools/make/touch.py <에셋 폴더>`. 바닥선·크기·팔레트·알파·외곽선을 검사합니다. review/base-{1,4}x-{light,dark}.png는 같은 설정의 프롭을 나란히 둔 원본 비교이고, review/placement.png는 좌표 눈금·타일 격자·기본 기준점과 충돌 상자를 보여줍니다. 출력한 --collision 제안과 placement.png를 보고 단단한 바닥을 고릅니다. 실패는 확정 전에 고칩니다. needs_review로 멈춥니다.'],
    '05-prop': ['확정한 04-touch/base.png는 바꾸지 않습니다. 차지하는 칸의 맨 아래 가운데를 기본 기준점으로, 차지하는 칸 전체를 기본 충돌 상자로 씁니다. 단단한 바닥 부분에 맞춰 --anchor X Y, --collision X Y W H로 조정합니다.',
      '명령: `python3 tools/make/prop.py <에셋 폴더>`. 먼저 04-touch/review/placement.png의 좌표 눈금과 출력된 --collision 제안을 확인하세요. 05-prop/placement.json의 source는 항목별입니다. 앱이 보낸 항목만 우선하며 나머지는 CLI 인자로 정합니다. 이유만 보낸 재요청도 앱이 정한 항목은 유지합니다.',
      `결과: \`${spec.char}.png\`, \`${spec.char}.aseprite\` (한 레이어), \`prop.json\` { footprint: [w,h], tileSize, anchor: [x,y], collision: {x,y,width,height} }, \`05-prop/review/\`. 좌표는 캔버스 경계 기준이며 맨 아래는 y=${height}입니다.`,
      '밝고 어두운 타일 격자 위 기준점·충돌 상자를 1배·4배로 검토합니다. 그림·기준점·충돌 검사를 통과하면 needs_review로 쓰고 마무리 확정을 기다립니다. 그림 검사 실패는 픽셀 그림 단계로 돌아갑니다.']
  }
  return { char: spec.char, directions: null, steps: steps.map((s) => ({
    step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`, `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[s.id] ?? []), ''].join('\n')
  })) }
}

const MATERIAL_CAMERA: Record<CameraView, string> = {
  side: 'a wall or ground face seen from the side',
  'top-down': 'a floor seen directly from above',
  quarter: 'the top face of an isometric tile, unfolded to rectangular texture coordinates; no isolated diamond or transparent corners'
}

function materialStylePrompt(spec: Pick<SpecFile, 'criteria'>): string | null {
  const resolved = resolveArtStyle(spec.criteria.artStyle)
  if (resolved === null) return null
  const { shape, shading, surface, detail, mood } = resolved.traits
  const phrases = [
    { round: 'Rounded repeating motifs', balanced: 'Balanced curved and angular motifs', angular: 'Angular repeating motifs' }[shape],
    { simple: 'Few broad tone bands', cel: 'Clearly separated tone shapes', stepped: 'Several discrete shade bands in connected pixel clusters' }[shading],
    { smooth: 'Clean broad surfaces while preserving required texture grain', material: 'Readable material grain and highlight shapes', worn: 'Intentional wear marks and texture grain' }[surface],
    { minimal: 'Sparse secondary motifs', standard: 'Moderate readable texture detail', rich: 'Rich texture detail sized to the logical grid' }[detail],
    { cozy: 'Cozy atmosphere', lively: 'Lively atmosphere', calm: 'Calm atmosphere', somber: 'Somber atmosphere', eerie: 'Eerie atmosphere' }[mood]
  ]
  return `STYLE CONCEPT: ${resolved.preset.prompt}. ${phrases.join('. ')}. Apply this concept to the texture only; the logical grid, supplied palette, required grain and seamless repetition take priority.`
}

export function materialDesignPrompt(spec: MaterialSpec, camera: CameraView): string {
  const size = spec.material.tileSize * 2
  const n = magnification({ cols: size, rows: size })
  const style = materialStylePrompt(spec)
  const repeat = { horizontal: 'horizontally', vertical: 'vertically', both: 'horizontally and vertically' }[spec.material.repeat]
  return [
    `Create a seamless repeating pixel-art texture swatch on an exact ${size}x${size} logical pixel grid, rendered at ${n}x nearest-neighbor magnification (${size * n}x${size * n} px). Every logical pixel is a solid flat-colour square. Fill the entire rectangular canvas with opaque material; no transparent margin, frame, text or grid lines. No anti-aliasing, blur or gradients.`,
    subjectLine(spec), ...(style === null ? [] : [style]),
    `VIEW: ${MATERIAL_CAMERA[spec.material.view ?? camera]}. Flat and evenly lit for tiling, with no directional cast shadow or edge lighting. Repeat seamlessly ${repeat}; avoid a focal object. A clean ${spec.material.tileSize}x${spec.material.tileSize} tile will be selected from this swatch.`,
    `KEEP: ${spec.criteria.mustKeep.length > 0 ? `Preserve these readable texture features: ${spec.criteria.mustKeep.join('; ')}. ` : ''}Keep intentional single-pixel grain, small clusters and repeating motifs appropriate to this material.`,
    `PALETTE: use ONLY these colours: ${spec.criteria.palette.colors.join(', ')}. No outline or contour line anywhere, including the border.`
  ].join('\n')
}

function materialRequests(spec: MaterialSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['뼈대나 참조 틀 없이, 빈 곳 없는 반복 재질 후보 2장을 만듭니다. 내장 image_gen에 아래 프롬프트 전체를 사용하고 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 다른 Codex를 실행하지 않습니다. candidates에 적고 needs_review로 멈춥니다.',
      '', '## 프롬프트', '', '```text', materialDesignPrompt(spec, camera), '```'],
    '02-pixel': [`디자인을 알려진 ${spec.material.tileSize * 2}×${spec.material.tileSize * 2} 격자로 되돌린 뒤 ${spec.material.tileSize}×${spec.material.tileSize} 타일을 고릅니다. 이음새 점수와 대표 질감을 비교하며 인물 배치나 투명 여백은 없습니다.`, '명령: `python3 tools/make/pixel.py <에셋 폴더>`. 꼭 남길 무늬를 놓쳤다면 `--offset X Y`로 논리 격자의 잘라낼 왼쪽 위 위치를 직접 정합니다.'],
    '03-clean': ['팔레트만 맞춥니다. 재질의 작은 무늬와 낱개 질감 픽셀을 지우지 않고 외곽선을 만들지 않습니다.', '명령: `python3 tools/make/clean.py <에셋 폴더>`'],
    '04-touch': ['픽셀과 반복 무늬를 손질합니다. 외곽선과 투명 여백은 없습니다. 손질은 patches.json에 기록하고 image_gen으로 다시 그리지 않습니다.',
      '명령: `python3 tools/make/touch.py <에셋 폴더>`. needs_review로 멈추고 픽셀 그림 확정을 기다립니다.'],
    '05-material': [`확정한 04-touch/base.png는 바꾸지 않습니다. ${spec.material.variants}개 변형을 가로로 만들되 반복 방향의 가장자리 픽셀은 첫 타일과 정확히 같게 유지합니다. 내부에 눈에 보이는 의도적인 무늬 차이를 줍니다.`,
      '명령: `python3 tools/make/material_tile.py <에셋 폴더>`. 첫 실행은 팔레트 색으로 작은 무늬 덩어리 초안을 만듭니다. Aseprite에서 05-material/tiles.png의 무늬를 의도적으로 손질하고 재실행하세요. 변형끼리 내부의 최소 1.5%(최소 4칸)가 색 차이 8 이상 달라야 합니다. 앱에서 고른 변은 05-material/edits.json에 전달됩니다. 다시 요청해도 작업본과 수정 표시는 이어받습니다.',
      '각 변의 색 차이를 내부 이웃 차이의 75백분위와 비교합니다. 겹친 가장자리는 주의입니다. material.json의 변별 점수·허용값과 반복 확인 그림을 보고 판단하세요. 이음새만 실패했다면 사용자가 짧은 이유를 적어 확정할 수 있습니다. 크기·색·빈 칸·변형·가장자리는 통과해야 합니다. needs_review로 멈추고 직접 확정하지 않습니다.',
      '결과: `tiles.png` (타일을 가로로 놓은 줄), `material.json` (크기·반복 방향·변형 수·변별 이음새 검사), `05-material/review/tiled-3x3-4x.png`. needs_review로 멈추고 마무리 확정을 기다립니다.']
  }
  return { char: spec.char, directions: null, steps: steps.map((s) => ({
    step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`, `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[s.id] ?? []), ''].join('\n')
  })) }
}

export function tilesetDesignPrompt(spec: TilesetSpec, _camera: CameraView): string {
  const s = spec.tileset
  const [w, h] = tilesetCanvas(s)
  const describe = (key: 'upper' | 'lower'): string => s[key].source === 'words' ? s[key].description : `finished material ${s[key].name}; use the attached ${key}-ref.png first tile`
  const style = materialStylePrompt(spec)
  return [
    `Create ONE sample sheet of an upper-material island on a lower-material field. Follow tileset-ref.png: same island mask, cells, orientation and placement, including every edge type. BLUE in the guide is the UPPER material, GREY is the LOWER material, BLACK marks the guide grid. Replace guide colours with the requested materials; do not paint the grid. No extra cells, labels or border.`,
    `Use a square or standard portrait/landscape canvas. Center the complete reference frame as one clearly bounded sample area, preserving its ${w}:${h} aspect ratio and all cells. Leave padding outside that area transparent or one flat background colour distinct from both materials. Do not stretch the sample to fill the canvas. The sample will be cropped and resampled to ${w}x${h} logical pixels; one tile is ${s.tileSize}px wide. Hard solid logical pixels only; no anti-aliasing, blur or gradients.`,
    `UPPER: ${describe('upper')}. LOWER: ${describe('lower')}.`,
    `LAYOUT: ${s.layout === 16 ? '16 four-corner masks; NW=1 NE=2 SE=4 SW=8' : '47 normalized eight-neighbour blob masks, with inner corners; N=1 NE=2 E=4 SE=8 S=16 SW=32 W=64 NW=128. A diagonal is connected only if both adjacent sides are connected'}. Show every mask in this ONE sheet. Matching edges of every reusable tile must have exactly the same pixels.`,
    `VIEW: ${s.view === 'quarter' ? '2:1 isometric diamonds, height tile width/2; keep everything outside the diamond field transparent, including the sample corners' : s.view === 'side' ? 'side view: ground surface and its edge only, no underground cross-section, walls extending upward or floating objects; fill the sample rectangle opaquely' : 'top-down terrain surface; fill the sample rectangle opaquely'}. Flat even light. No outline.`,
    subjectLine(spec), keepLine(spec), ...(style === null ? [] : [style]),
    `PALETTE: ONLY ${spec.criteria.palette.colors.join(', ')}. Use the supplied material palettes and preserve their texture character.`
  ].join('\n')
}

function tilesetRequests(spec: TilesetSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  const refs = (['upper', 'lower'] as const).filter((key) => spec.tileset[key].source === 'asset').map((key) => `${key}-ref.png`)
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['tileset-ref.png는 모든 경계를 포함한 섬 마스크입니다. 이 참조와 ' + (refs.join(', ') || '두 재질 설명') + '을 붙여 내장 image_gen으로 견본 한 장을 만듭니다. 격자 배치와 섬 모양을 그대로 지키고 안내 선은 그리지 않습니다. 뼈대는 없습니다.',
      'PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 다른 Codex를 실행하지 않습니다. 후보 한 장을 candidates에 적고 needs_review로 멈춥니다.', '', '## 프롬프트', '', '```text', tilesetDesignPrompt(spec, camera), '```'],
    '02-pixel': ['투명 여백 또는 단색 바탕과 다른 영역의 경계에서 참조 견본을 찾아 자르고 지정한 논리 격자로 되돌려 팔레트에 맞춥니다. 견본 안의 타일 위치는 바꾸지 않습니다. 쿼터뷰는 마름모 면만 불투명하게 남깁니다. 영역을 찾지 못하거나 비율·픽셀 블록이 다르면 원인과 다시 요청할 내용을 확인합니다.', '명령: `python3 tools/make/pixel.py <에셋 폴더>`'],
    '03-clean': ['팔레트만 맞추고 경계와 작은 무늬를 유지합니다. 외곽선이나 투명 여백을 덧붙이지 않습니다.', '명령: `python3 tools/make/clean.py <에셋 폴더>`'],
    '04-touch': ['견본의 픽셀과 각 경계를 Aseprite로 손질합니다. patches.json에 바꾼 칸을 기록합니다. image_gen으로 다시 그리지 않습니다. 격자·팔레트·알파 검사를 통과하면 needs_review로 멈추고 사용자의 픽셀 그림 확정을 기다립니다.', '명령: `python3 tools/make/touch.py <에셋 폴더>`'],
    '05-tileset': ['명령: `python3 tools/make/tileset.py <에셋 폴더>`. 확정한 04-touch/base.png는 바꾸지 않습니다. 공유 마스크 표의 각 유형이 처음 나오는 칸에서 타일을 추출합니다.',
      '타일은 bitmask 오름차순, 한 줄 8장입니다. tileset.json에 index, bitmask, atlas, source와 Godot terrain peering bit 대응을 저장합니다. 16장은 반 칸 옮긴 별도 레이어에 네 데이터 칸으로 타일을 고르는 dual-grid이며 Godot의 칸별 terrain 칠하기로 만들 수 없습니다. 칸마다 칠하려면 47장 MATCH_CORNERS_AND_SIDES를 씁니다. 47장의 순수 아래 재질은 lower.png로 따로 저장합니다.',
      '최초 조립 때만 공유 경계 픽셀을 union-find로 묶고 각 묶음에서 가장 많은 기존 팔레트 색으로 맞춥니다. 내부 픽셀은 보존합니다. 바뀐 좌표·색과 수는 harmonize.json 및 tileset.json의 harmonized에 남기며 review/harmonized.png의 분홍 표시로 확인합니다.',
      '가능한 모든 이웃 쌍의 맞닿는 RGBA 픽셀을 정확히 비교합니다. 두 재질의 색으로 각 타일의 모서리와 변 구성도 검사합니다. tileset.json의 mismatches와 review/island.png를 확인합니다. 앱이 고른 타일 번호는 0부터 시작하며 아래 재질은 -1입니다. 수정 표시는 05-tileset/edits.json에 전달되며 일반 다시 요청 때 지웁니다.',
      'Aseprite에서 작업본 05-tileset/tiles.png와 필요한 lower.png를 고친 뒤 같은 PNG에 내보내고 재실행합니다. 작업본은 다시 요청해도 유지합니다. 루트 tiles.aseprite는 실행할 때 작업본으로 다시 만듭니다. 확정한 견본은 수정하지 않습니다.',
      '결과: tiles.png, lower.png, tileset.json, tiles.aseprite, 05-tileset/review/island.png. 손수정 뒤 이웃 경계만 실패하면 사용자가 200자 이내 이유를 적어 확정할 수 있습니다. 다른 검사 실패는 고친 뒤 통과해야 합니다. 편집 파일만 실패하면 도구 실행과 PNG 내보내기를 확인하며 타일을 표시할 필요가 없습니다. needs_review로 멈추고 마무리 확정을 기다립니다.']
  }
  return { char: spec.char, directions: null, steps: steps.map((s) => ({ step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`, `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[s.id] ?? []), ''].join('\n') })) }
}

export function mapDesignPrompt(spec: MapSpec, camera: CameraView, assets?: MapAssets): string {
  const s = spec.map
  const style = artStylePrompt(spec.criteria.artStyle)
  const tilesets = s.tilesets.map((name) => {
    const a = assets?.tilesets.find((a) => a.name === name)
    return a ? `${a.description}; upper terrain: ${a.upperDescription}; lower terrain: ${a.lowerDescription}` : name
  })
  const props = s.props.map((name) => assets?.props.find((a) => a.name === name)?.description || name)
  const terrains = new Map<string, { name: string; color: string }>()
  for (const name of s.tilesets) for (const terrain of assets?.tilesets.find((a) => a.name === name)?.terrains ?? []) {
    if (!terrains.has(terrain.id)) terrains.set(terrain.id, terrain)
  }
  return [
    `Create ONE overview concept of a complete map on a ${s.size[0]}x${s.size[1]} tile grid. Each logical cell is one terrain area, not one sprite pixel. Show readable paths, clear terrain regions and the requested props at their intended locations. No labels, text, grid lines, UI or border.`,
    `VIEW: ${s.view ?? camera}; ${s.view === 'quarter' ? 'exact 2:1 isometric diamond grid, fully opaque diamond field with transparent exterior' : 'the complete rectangular tile field filling an entirely opaque canvas'}. Preserve grid geometry and the complete map bounds. One tile is ${s.tileSize}px wide in the eventual draft.`,
    subjectLine(spec), ...(style === null ? [] : [style]),
    `TERRAINS: ${tilesets.join('; ') || 'Choose clear terrain regions matching the description; no finished tilesets are selected.'}`,
    ...(!terrains.size ? [] : [`TERRAIN COLOURS: ${[...terrains.values()].map((t) => `${t.name}: ${t.color}`).join('; ')}. Use these representative colours for their terrain regions. The attached terrain strip shows one pure tile per terrain in this order.`]),
    `PROPS: ${props.join('; ') || 'No finished props are selected.'}. Use these by description, in the same camera and scale.`,
    `PALETTE: use ONLY ${spec.criteria.palette.colors.join(', ')}. Give each terrain a distinct representative colour. This overview supplies a one-pixel-per-tile colour map and a draft layout for Godot; it is not an engine-ready map.`,
    keepLine(spec)
  ].join('\n')
}

function mapRequests(spec: MapSpec, steps: readonly StepDef[], camera: CameraView, assets?: MapAssets): RequestSet {
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['게임 시점과 타일 격자에 맞춘 맵 전체 컨셉 후보 2장을 만듭니다. 고른 타일셋이 있으면 terrain-ref.png의 순수 재질 타일 띠를 붙이고, 재질과 프롭은 아래 설명으로 사용합니다. 뼈대는 없습니다. 내장 image_gen에 프롬프트 전체를 보내고 PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.', '', '## 프롬프트', '', '```text', mapDesignPrompt(spec, camera, assets), '```'],
    '02-pixel': [`명령: \`python3 tools/make/pixel.py <에셋 폴더>\`. 선택한 컨셉을 ${spec.map.size.join('×')} 색상표로 줄입니다. 타일 한 칸이 픽셀 하나이며 팔레트에 맞춥니다. 쿼터뷰는 투명 여백·단색 배경을 제외한 마름모 테두리로 격자를 찾습니다. 자동 판독이 안 되면 컨셉 픽셀 기준 마름모 경계 상자를 \`--box X Y W H\`로 지정합니다. 스프라이트가 아니므로 03-clean·04-touch와 외곽선·부스러기 정리를 건너뜁니다.`],
    '05-map': ['명령: `python3 tools/make/map.py <에셋 폴더>`. 색상표의 각 칸을 선택한 타일셋들이 공유하는 재질 중 가장 가까운 색으로 분류합니다. 고른 타일셋이 없는 경우 팔레트 색 블록을 씁니다.',
      '첫 실행은 컨셉을 직접 보고 `--prop NAME X Y`를 필요한 수만큼 반복하거나 `--no-props`로 프롭이 없음을 명시합니다. 기존 배치에서 인자가 없으면 칠한 칸과 옮긴 프롭을 보존합니다. `--prop`은 프롭 목록 전체를 지정한 목록으로 교체하며 칸은 보존하고, `--no-props`는 모두 지웁니다. `--terrain X Y TERRAIN`을 반복해 지형 ID 또는 정확한 이름으로 칸을 바꿉니다. 각 실행은 추가·제거·유지한 프롭과 바꾼 칸 수를 알립니다. 이유만 있는 다시 요청도 이 명령으로 프롭이나 칸을 고칩니다. Python이 그림의 의미를 자동 인식하지 않습니다.',
      '모든 위치는 0부터 시작하는 타일 좌표입니다. 프롭 (X,Y)는 발판의 첫 칸이며 w×h 발판은 (X,Y)부터 (X+w-1,Y+h-1)까지 정확히 w×h칸을 덮습니다. 프롭의 기준점을 이 발판 투영 영역의 아래 중앙에 맞춥니다. 같은 규칙을 옆·탑다운·쿼터뷰에 씁니다.',
      '47장은 각 칸의 blob mask를 씁니다. 16장은 네 데이터 칸을 모은 모서리에 반 칸 옮긴 dual-grid로 그립니다. 쿼터뷰는 같은 2:1 마름모입니다. 경계를 잇는 재질 쌍의 타일셋이 없거나 세 재질 이상이 만나는 곳은 색 블록으로 남기고 표시합니다. 가짜 연결을 만들지 않습니다.',
      '결과: `map.json` {size, tileSize, terrain: [[재질 ID]], props: [{name,x,y}]}와 `map-preview.png`. 실제 타일과 프롭으로 그린 미리보기이며, 없으면 색 블록입니다. 그림과 Godot용 배치 초안만 제공합니다. Godot에서 실제 배치·충돌·동작 설정은 사용자가 합니다. needs_review로 멈추고 앱의 확정을 기다립니다.']
  }
  return { char: spec.char, directions: null, steps: steps.map((step) => ({ step: step.id, title: step.label, file: step.file, outDir: step.outDir, gate: step.gate !== null,
    markdown: [`# ${step.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${step.outDir}/\`.`, `확인: ${step.gate ?? (step.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[step.id] ?? []), ''].join('\n') })) }
}

export const REQUEST_BUILDERS: { [K in ReadyAssetKind]: (spec: SpecByKind[K], skeleton: SideSkeleton | null, steps: readonly StepDef[], camera: CameraView, assets?: MapAssets) => RequestSet } = {
  character: (spec, skeleton, steps) => {
    if (skeleton === null) throw new Error('캐릭터 뼈대가 없습니다.')
    return characterRequests(spec, skeleton, steps)
  },
  item: (spec, _skeleton, steps, camera) => itemRequests(spec, steps, camera),
  prop: (spec, _skeleton, steps, camera) => propRequests(spec, steps, camera),
  material: (spec, _skeleton, steps, camera) => materialRequests(spec, steps, camera),
  tileset: (spec, _skeleton, steps, camera) => tilesetRequests(spec, steps, camera),
  map: (spec, _skeleton, steps, camera, assets) => mapRequests(spec, steps, camera, assets)
}

export function buildRequests(spec: CharacterSpec, skeleton: SideSkeleton, steps?: readonly StepDef[], camera?: CameraView, assets?: MapAssets): CharacterRequestSet
export function buildRequests(spec: SpecFile, skeleton: SideSkeleton | null, steps?: readonly StepDef[], camera?: CameraView, assets?: MapAssets): RequestSet
export function buildRequests(spec: SpecFile, skeleton: SideSkeleton | null, steps?: readonly StepDef[], camera: CameraView = 'side', assets?: MapAssets): RequestSet {
  const kind = kindOf(spec)
  // The discriminator selects the builder for this spec, including legacy characters.
  const build = REQUEST_BUILDERS[kind] as (spec: SpecFile, skeleton: SideSkeleton | null, steps: readonly StepDef[], camera: CameraView, assets?: MapAssets) => RequestSet
  return build(spec, skeleton, steps ?? KIND_STEPS[kind], camera, assets)
}

export function buildManifest(set: RequestSet, createdAt: string, specSha256: string, view?: CameraView): ManifestFile {
  return {
    version: 1,
    char: set.char,
    createdAt,
    specSha256,
    ...(view === undefined ? {} : { view }),
    steps: set.steps.map((s) => ({ id: s.step, file: s.file, gate: s.gate, outDir: s.outDir }))
  }
}
