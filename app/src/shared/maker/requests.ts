import type { RoomDoodleAttachment, RoomDoodleLegend } from './roomDoodle'
// Request set = one markdown per step, written to requests/ when the user presses 요청 저장 (architecture §4).
// 01 carries the English image_gen prompt: the main sprite alone in the skeleton's saved pose,
// the base picture. Size and detail are fixed later (02 and Aseprite in 04), never by asking image_gen again. 02–05 are
// short Korean task texts.
import { directionInfo, directionView, directionWeaponSide, type DrawDirection } from './directions'
import { artStylePrompt, resolveArtStyle } from './artStyles'
import type { ManifestFile, MustKeep, SpecByKind, SpecFile } from './files'
import { DEFAULT_TILE_SIZE, kindOf, type CameraView, type ReadyAssetKind } from './kinds'
import { partNames, type SideSkeleton } from './projection'
import { exactPosePreset, matchingPosePreset, POSE_PRESETS, type BodyKind, type PosePreset } from './skeleton3d'
import { CHARACTER_VIEW_LABELS, characterView, type CharacterSpec, type ItemSpec, type MaterialSpec, type PropSpec, type TilesetSpec, type MapSpec, type WallSpec } from './spec'
import { propCanvas } from './prop'
import type { MapAssets, MapSettings } from './map'
import { WALL_ROLES, wallSlots } from './wall'
import { tilesetSampleCanvas } from './tileset'
import { requestSteps, STEPS, wantsParts, type StepDef, type StepId } from './steps'
import { QUARTER_CHARACTER_ELEVATION, quarterCharacterReference, type QuarterCharacterGeometry } from './stickFigure'
import { isLimblessSkeleton } from './templates'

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

/** The steps' markdown; the manifest lists them in this order. */
export interface RequestSet {
  char: string
  steps: StepRequest[]
}

/** The image sizes image_gen returns, landscape first so that a tie goes to it. */
const OUTPUT_CANVASES = [{ width: 1536, height: 1024 }, { width: 1024, height: 1536 }, { width: 1024, height: 1024 }] as const
const SQUARE_CANVAS = OUTPUT_CANVASES[2]
/** pixel.py searches 4–64 px blocks: below 4 the grid is lost, above 64 it is not looked for. */
const MIN_MAGNIFICATION = 4
const MAX_MAGNIFICATION = 64

export interface ImageCanvas {
  width: number
  height: number
  /** Whole nearest-neighbour magnification of the frame on this canvas. */
  magnification: number
}

/**
 * The output canvas a single frame is asked on: of 1536×1024, 1024×1536 and 1024×1024, the one with the largest whole
 * magnification n = floor(min(W/cols, H/rows)), a tie going to landscape, n at most 64 (112×60 → 13× on 1536×1024).
 */
export function imageCanvas(grid: { cols: number; rows: number }): ImageCanvas {
  const fits = OUTPUT_CANVASES.map((c) => ({ ...c, magnification: Math.min(MAX_MAGNIFICATION, Math.floor(Math.min(c.width / grid.cols, c.height / grid.rows))) }))
  return fits.reduce((best, c) => (c.magnification > best.magnification ? c : best))
}

/** How many candidates one concept sheet holds (2026-11-18): three variants side by side in one image. */
export const SHEET_VARIANTS = 3

/**
 * The concept sheet of a character or item: SHEET_VARIANTS columns on the output canvas that fits one column best
 * (96×84 → 5× on 1536×1024, 512 px per column). The design is a draft; its exact grid matters less than its shapes.
 */
export function variantCanvas(grid: { cols: number; rows: number }): ImageCanvas {
  const fits = OUTPUT_CANVASES.map((c) => ({ ...c, magnification: Math.min(MAX_MAGNIFICATION, Math.floor(Math.min(c.width / SHEET_VARIANTS / grid.cols, c.height / grid.rows))) }))
  return fits.reduce((best, c) => (c.magnification > best.magnification ? c : best))
}

/** The frame's magnification on its output canvas (imageCanvas); skeleton-ref.png and prop-ref.png use it too. */
export const magnification = (grid: { cols: number; rows: number }): number => imageCanvas(grid).magnification

/** Too large for one image: even the best canvas gives fewer than 4 px per logical pixel. */
export const imageRequestTooLarge = (grid: { cols: number; rows: number }): boolean => magnification(grid) < MIN_MAGNIFICATION

/** A 꼭 남길 디테일 in a request: `yellow eyes (#e8c45a)`, or the text alone without a colour. */
export const mustKeepText = (item: MustKeep): string => (item.color === null ? item.text : `${item.text} (${item.color})`)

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
 * pose for a character with parts promises limbs clear of the torso. A pose near a preset (matchingPosePreset, a hand
 * touch or an older rule) is called close to it and drawn as Image 1 has it.
 */
function poseWords(spec: CharacterSpec, skeleton: SideSkeleton): { pose: string; follow: string } {
  const exact = exactPosePreset(spec.skeleton)
  if (exact === 'assembly') {
    if (!wantsParts(spec)) return { pose: 'its assembly pose', follow: 'every limb where Image 1 puts it, allowing limbs to overlap the torso' }
    return { pose: 'its assembly pose', follow: `${POSE_TEXT[skeleton.body]}, every limb fully visible and separated from the torso by background` }
  }
  if (exact !== null) {
    const words = poseWordsOf(exact, spec.skeleton.body)
    return { pose: words, follow: `${words}, every limb where Image 1 puts it` }
  }
  const near = matchingPosePreset(spec.skeleton)
  const words = near === null ? 'its own pose' : `a pose close to ${near === 'assembly' ? 'its assembly pose' : poseWordsOf(near, spec.skeleton.body)}`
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

/** The 01 task's pose, as poseWords, and the part-cutting step's caveat for overlapping limbs (none without parts). */
function poseLabel(spec: CharacterSpec, partsStep: string | null): string {
  const exact = exactPosePreset(spec.skeleton)
  if (exact === 'assembly') return wantsParts(spec) ? '조립 자세(팔다리를 몸에서 떼어 벌린 자세, `skeleton-ref.png`)'
    : '조립 자세(`skeleton-ref.png`의 비율을 따르고, 팔다리와 몸통이 겹쳐도 됨)'
  const near = exact ?? matchingPosePreset(spec.skeleton)
  const name = POSE_PRESETS.find((p) => p.id === near)?.label
  const label = name === undefined ? '직접 바꾼 자세' : exact === null ? `${name}에 가까운 자세` : name
  const caveat = partsStep === null ? '' : `. 조립 자세가 아니라 팔다리가 몸통과 겹칠 수 있어 ${partsStep}에서 가려진 곳을 더 채웁니다`
  return `자세(‘${label}’, \`skeleton-ref.png\`${caveat})`
}

/** The design prompt line naming style-ref.png (a registered asset of the same game) as a style-only reference. */
export function styleRefLine(spec: SpecFile): string[] {
  if (!spec.styleRef) return []
  return ['STYLE REFERENCE: style-ref.png, attached after the other references, is a finished asset from the same game. Use it only for rendering style: contour treatment, shading clusters, detail density and how colours are used. It is not a pose, subject, shape or layout reference: never copy its subject, silhouette, pose, layout or details. The grid, subject, pose and palette stated here take priority.']
}

/** The 01 task line about attaching style-ref.png; none without a style reference. */
function styleRefTask(spec: SpecFile): string[] {
  if (!spec.styleRef) return []
  return [`그림체 참고: \`style-ref.png\`(이 게임의 ${spec.styleRef} 확정 그림)를 다른 참조 뒤에 붙여 보냅니다. Claude Code의 \`gen.sh\`는 자동으로 붙입니다. 그림체만 참고하고 모양·자세·내용은 따르지 않습니다.`]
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

/** The paragraphs every image_gen prompt shares: the frame (what is drawn, on which canvas), the subject, what to keep, the palette. */
export function frameLine(spec: SpecFile, what: string): string {
  const { grid } = spec.criteria
  const canvas = imageCanvas(grid)
  const n = canvas.magnification
  const margin = spec.kind === 'prop' ? 'Keep the top and side 1-pixel borders transparent; the base touches the bottom ground line.' : 'Keep the outermost 1-pixel ring transparent.'
  const shadow = spec.kind === 'prop' && spec.prop.shadow ? 'a small hard-edged ground shadow inside the footprint only' : 'no shadow'
  const background = spec.kind === 'prop' ? `Truly transparent background, no scene, no text, labels, numbers or watermark. SHADOW: ${shadow}.` : `Truly transparent background, no scene, ${shadow}, no text, labels, numbers or watermark.`
  return `Create one pixel-art ${kindOf(spec)} ${what} authored on an exact logical pixel grid: a single frame of ${grid.cols}x${grid.rows} logical pixels, rendered at exactly ${n}x nearest-neighbor magnification (${grid.cols * n}x${grid.rows * n} px), centred on a ${canvas.width}x${canvas.height} px canvas; every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. ${margin} ${background}`
}

/** The first lines of a three-variant concept sheet (characters and items). */
export function variantsLines(spec: SpecFile, what: string, grid = spec.criteria.grid): string[] {
  const canvas = variantCanvas(grid)
  const n = Math.max(1, canvas.magnification)
  const variations = 'sketchSha256' in spec && spec.sketchSha256 !== undefined
    ? `Vary only secondary decoration or shading, keeping the same subject, pose, scale, view, recognizable silhouette, colour placement and required features in all ${SHEET_VARIANTS} designs.`
    : `All ${SHEET_VARIANTS} share the subject, pose, scale, view and palette; vary the design itself (proportions, shapes, materials, details) so they are clearly different choices.`
  return [
    `Create ONE pixel-art concept sheet: ${SHEET_VARIANTS} different design variants of the same ${kindOf(spec)} ${what}, side by side in ${SHEET_VARIANTS} equal columns of a ${canvas.width}x${canvas.height} px canvas (about ${Math.floor(canvas.width / SHEET_VARIANTS)} px per column), separated by wide transparent gaps; no variant touches another or the canvas edge. Each variant is a pixel-art frame of about ${grid.cols}x${grid.rows} logical pixels drawn at about ${n}x nearest-neighbor magnification: every logical pixel one solid square block of one flat colour, no anti-aliasing, gradients, blur or grid lines. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.`,
    `DRAFTS: these are concept drafts to choose from; the chosen one is redrawn at its final size by a pixel artist, so keep the shapes bold, simple and readable rather than detailed. ${variations}`
  ]
}

export function subjectLine(spec: SpecFile): string {
  const { description, equipment } = spec.criteria
  return `SUBJECT: ${description}${equipment.length > 0 ? ` Equipment: ${equipment.join('; ')}.` : ''}`
}

export function keepLine(spec: SpecFile): string {
  const { mustKeep } = spec.criteria
  return `KEEP: ${mustKeep.length > 0 ? `every one of these details stays readable, drawn with deliberate clusters of logical pixels: ${mustKeep.map(mustKeepText).join('; ')}. ` : ''}Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.`
}

export function paletteLine(spec: SpecFile): string {
  const { palette, light } = spec.criteria
  if (resolveArtStyle(spec.criteria.artStyle) !== null) {
    return `PALETTE: use ONLY these colours: ${palette.colors.join(', ')}. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. ${outlineText(spec)}, ${LIGHT_TEXT[light]}.`
  }
  return `PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): ${palette.colors.join(', ')}. ${outlineText(spec)}, ${LIGHT_TEXT[light]}.`
}

function characterGrid(spec: CharacterSpec, quarter?: QuarterCharacterGeometry) {
  const { grid } = spec.criteria
  if (quarter === undefined) return grid
  return { ...grid, cols: Math.max(grid.cols, quarter.bounds[2] + 2), rows: Math.max(grid.rows, quarter.bounds[3] + 2) }
}

/** The 01 image_gen prompt, English, one paragraph per concern like examples/part-lab/squad/raw/*.prompt.txt. */
export function designPrompt(spec: CharacterSpec, skeleton: SideSkeleton, camera: CameraView = 'side', quarter?: QuarterCharacterGeometry): string {
  if (camera === 'quarter') quarter ??= quarterCharacterReference(spec.skeleton, skeleton, DEFAULT_TILE_SIZE).geometry
  const style = artStylePrompt(spec.criteria.artStyle)
  const grid = characterGrid(spec, quarter)
  const [w, h] = skeleton.canvas
  const sameGrid = w === grid.cols && h === grid.rows
  const hand = weaponHand(skeleton)
  const weapon = hand === null ? '' : ` The blue line is the weapon in the ${hand} hand: draw it ${wantsParts(spec) ? 'held out clear of the body ' : ''}along that line.`
  const { pose, follow } = poseWords(spec, skeleton)
  const feet = frameFeet(spec, skeleton)
  const limbless = isLimblessSkeleton(spec.skeleton, camera === 'quarter')
  const facing = characterView(spec)
  const views = {
    side: 'true side view facing right',
    front: 'straight-on front view, facing the viewer squarely with both sides of the face visible',
    'three-quarter': 'three-quarter view facing right (the body turned about 45 degrees toward the viewer, the near side of the face and chest visible)'
  }
  const view = `Follow its pose, limb positions and proportions: ${views[facing]}, full body, ${follow}.`
  const contact = limbless ? 'the flat underside' : skeleton.bones.some((bone) => bone.group === 'foot') ? 'its feet' : 'its grounded leg tips'
  const visibleSurfaces = limbless ? 'Show the broad upper surface and the curved sides of the continuous body.'
    : skeleton.body === 'biped' ? 'Show the crown as a broad oval seen from above, with the face below its front edge. Show the upper surfaces of both shoulders as separate visible planes, along with the front and side of the body.'
    : skeleton.body === 'quadruped' ? 'Show the crown as a broad oval seen from above, with the face below its front edge. Show the tops of both shoulders and the back, along with the front and side of the body.'
    : 'Show the broad upper surfaces of the body and the near and far leg joints in the positions shown.'
  const legs = limbless ? '' : ' Make the legs appear short because of foreshortening.'
  const quarterWeapon = skeleton.bones.some((bone) => bone.group === 'weapon')
    ? ` The blue line is the weapon${hand === null ? '' : ` in the ${hand} hand`}. Keep it held out in front of the body and angled down toward the floor along that line.`
    : ''
  const poseLines = camera === 'quarter' ? [
    limbless ? 'BODY DIRECTION: if the body has a front, face it diagonally down-right on screen, 45 degrees in plan. Keep its base centered.'
      : 'BODY DIRECTION: turn the body 45 degrees in plan toward the viewer, facing diagonally down-right on screen.',
    `CAMERA: look ${QUARTER_CHARACTER_ELEVATION} degrees downward from horizontal in an orthographic game view. The camera is above and in front of the character. ${visibleSurfaces}${legs} Place ${contact} on the 2:1 ground diamond shown in Image 1. Each diamond is ${quarter?.tileSize} logical pixels wide. Contact points at different depths sit on different screen rows. Keep the same camera for all variants.`,
    limbless
      ? 'BODY REFERENCE: Image 1 shows one rounded volume in grey and its floor contact in teal. Keep the body continuous and grounded, without arms, legs, hands or feet. The floor diamond and contact fill are alignment guides to omit from the sprite.'
      : `POSE: Image 1 shows the full body in ${pose}. Follow the projected pose and body thickness. Keep the near and far limbs in the positions shown, including overlaps. Grey volumes show thickness, dark lines are bones and red dots are joints.${quarterWeapon} The teal diamond and contact marks show where the figure meets the floor. Omit the guides and ground from the sprite.`
  ] : limbless ? [
    `POSE: Image 1 shows a single rounded body resting on its flat underside. Keep one continuous shape without arms, legs, hands or feet. If it has a front, use a ${views[facing]}. Keep the lowest pixel at row ${feet.row}.`
  ] : [
    `POSE: Image 1 is this character's skeleton in ${pose} on a grid of ${w}x${h} logical pixels${sameGrid ? ' (the same grid as the frame)' : ''}: light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. ${view}${weapon} Feet on the ground line at row ${feet.row}; the character is about ${feet.tall} logical pixels tall. Every variant follows it. Never draw the grey shapes, lines or red dots of Image 1.`
  ]
  const silhouette = limbless ? 'readable as one solid rounded volume with a clear bottom edge touching the floor.'
    : camera === 'quarter' || !wantsParts(spec) ? 'readable as a solid figure, with its forms separated by contour or shading where they overlap in depth.'
      : 'filled solid, the figure still reads: the head, every limb and any ears, horns or tail stay distinct shapes separated by background, not one blob.'
  return [
    ...variantsLines(spec, 'sprite', grid),
    'BODY ONLY: each column holds one complete character and nothing else. No detail studies, close-ups, colour swatches, turnarounds, extra poses or text anywhere on the canvas.',
    subjectLine(spec),
    ...(style === null ? [] : [style]),
    ...(spec.sketchSha256 === undefined ? styleRefLine(spec) : []),
    ...poseLines,
    ...(spec.legCount == null ? [] : [`LEG COUNT: draw exactly ${spec.legCount} legs on the character. Use this count even when the pose reference shows a different number of legs.`]),
    ...(spec.weapon === 'item' ? ["EMPTY HANDS: leave out all held items and weapons, even if mentioned in the description or references. Show the near hand as a visible closed fist, shaped as if it grips a handle."] : []),
    ...(spec.sketchSha256 === undefined ? [] : [
      'SHAPE REFERENCE: Image 2 is sketch-ref.png, drawn by the user. Preserve its recognizable silhouette, clothing, equipment, colour placement and required details. Fit those features to the pose, joint positions, proportions, camera and ground line in Image 1. Leave out the sketch background, scribbles and guide marks. If an earlier candidate is attached after Image 2, use it for continuity in details the sketch does not specify.'
    ]),
    ...(spec.sketchSha256 === undefined ? [] : styleRefLine(spec)),
    `SIZE: each variant is about ${quarter?.bounds[3] ?? feet.tall} logical pixels tall, including its contour, all at the same scale.`,
    'PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep the face and required accents readable at native size.',
    `SILHOUETTE: ${silhouette} Attachments such as moss, slime, drips and dirt stay inside the body contour, or take a darker tone of their own colour as their edge; never outline 1-2 pixel drips or specks hanging off the contour in the dark outline colour.`,
    keepLine(spec),
    spec.criteria.palette.fromDesign
      ? `PALETTE: choose a small palette that fits the character and setting. Use distinct shades for shadows, midtones and highlights. ${outlineText(spec)}, ${LIGHT_TEXT[spec.criteria.light]}.`
      : paletteLine(spec)
  ].join('\n')
}

/** 03 runs inside 02's pixel.py right after a successful 02; clean.py runs it on its own. */
const CLEAN_COMMAND = '명령: 02의 `python3 tools/make/pixel.py <에셋 폴더>`가 02 성공 바로 뒤에 이어서 실행하고 03으로 기록합니다. `python3 tools/make/clean.py <에셋 폴더>`는 03만 따로 다시 돌릴 때만 씁니다.'

const bullets = (xs: string[]): string => (xs.length > 0 ? xs.map((x) => `- ${x}`).join('\n') : '- (없음)')

function body(spec: CharacterSpec, skeleton: SideSkeleton, step: StepDef, partsStep: string | null, camera: CameraView, quarter?: QuarterCharacterGeometry): string[] {
  const { char, criteria } = spec
  const { cols, rows } = characterGrid(spec, quarter)
  const [w, h] = quarter?.canvas ?? skeleton.canvas
  const height = quarter?.bounds[3] ?? skeleton.height
  const ground = quarter === undefined ? skeleton.groundY : quarter.bounds[1] + height - 1
  const paletteName = criteria.palette.file === null ? '' : ` · \`${criteria.palette.file}\``
  const parts = partNames(skeleton)
  const limbless = isLimblessSkeleton(spec.skeleton, camera === 'quarter')
  const view = camera === 'quarter' ? '쿼터뷰' : CHARACTER_VIEW_LABELS[characterView(spec)]
  const character = limbless ? '참조 그림(`skeleton-ref.png`)의 바닥에 닿는 몸통을 따라'
    : camera === 'quarter' ? '참조 그림(`skeleton-ref.png`)에 보이는 자세 그대로' : `뼈대의 ${poseLabel(spec, partsStep)} 그대로`
  switch (step.id) {
    case '01-design':
      return [
        '## 할 일',
        '',
        spec.sketchSha256 === undefined
          ? `${character} ${view}인 같은 캐릭터의 서로 다른 안 ${SHEET_VARIANTS}개를 한 장에 나란히 받습니다. 디자인은 형태·비율·실루엣·색 배치·꼭 남길 디테일을 고르는 초안이며, 크기와 픽셀 디테일은 02–04에서 만듭니다.`
          : `${character} ${view}인 같은 캐릭터의 안 ${SHEET_VARIANTS}개를 한 장에 나란히 받습니다. 스케치의 외곽·색 배치·특징을 유지하고 장식이나 명암만 달리합니다. 크기와 픽셀 디테일은 02–04에서 만듭니다.`,
        '',
        '1. 아래 프롬프트 전체를 `01-design/sheet-v1.prompt.txt`에 저장합니다. 다시 요청한 이유는 `tools/make/steps/01-design.md`에 따라 덧붙입니다.',
        spec.sketchSha256 === undefined
          ? `2. Codex는 프롬프트 파일 전체와 \`skeleton-ref.png\`${spec.styleRef ? ', 그 뒤에 `style-ref.png`' : ''}를 자신의 내장 \`image_gen\`에 직접 전달합니다. Claude Code는 메인 세션에서 \`tools/make/gen.sh <캐릭터 폴더> sheet-v1\`을 한 번 부릅니다(참조는 스크립트가 붙임). Codex에서 \`gen.sh\`로 다른 Codex를 실행하지 않습니다. RUNBOOK 형식의 프롬프트·참조·시간·원본 기록을 남깁니다.`
          : '2. Codex는 프롬프트 전체와 그림을 내장 `image_gen`에 직접 전달합니다. 첨부 순서는 `skeleton-ref.png`(자세·비율), `sketch-ref.png`(외형·의상·장비·색 배치), 파생할 원본 후보(있을 때), `style-ref.png`(있을 때, 윤곽·명암)입니다. 실제 경로가 같은 그림은 한 번만 붙입니다. Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> sheet-v1`을 한 번 부릅니다. RUNBOOK 형식으로 프롬프트·실제 첨부 순서·시간·원본을 남깁니다.',
        `3. 시트에서 안마다 들어가는 원본 좌표 X Y W H를 정해 \`python3 tools/make/design_sheet.py <캐릭터 폴더> design-v1 --sheet sheet-v1 --box X Y W H\`로 하나씩 잘라 냅니다(design-v2, design-v3도 같은 시트에서). 후보는 \`01-design/design-v1.main.png\`–\`design-v${SHEET_VARIANTS}.main.png\`입니다.`,
        ...(spec.agyCandidates === true ? [
          '첫 시도에는 `tools/make/steps/01-design.md`대로 내 그림을 요청한 뒤(실패했어도) `agy_design.py collect`를 부릅니다. 받은 `sheet-v2`는 `design-v4`–`design-v6`으로 자르고, 두 시트에 같은 검사 기준을 적용합니다.'
        ] : []),
        '4. 후보마다 미리보기를 만들고 `candidates`에 적은 뒤 `needs_review`로 멈춥니다.',
        ...styleRefTask(spec),
        '',
        '## 프롬프트',
        '',
        '```text',
        DESIGN_PROMPTS.character(spec, skeleton, camera, quarter),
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
        `3. 기준 키 ${height}px에 맞춥니다. 작은 축소는 줄 고르기(DP), 큰 축소는 영역의 대표색, 확대는 최근접 픽셀을 씁니다. 크기·밀도 차이만으로 다시 생성하지 않습니다.`,
        `4. 뼈대 캔버스 ${w}×${h}에 ${limbless || camera === 'quarter' ? '그림의 가장 아래 픽셀을' : '발을'} ${ground}행에 맞춰 놓습니다.${quarter === undefined ? '' : ' 양옆 1px를 비우고 참조 몸체 중심에 가장 가까운 가로 위치에 놓습니다.'}`,
        `5. \`02-pixel/candidate-area.png\`·\`candidate-nearest.png\`의 영역·최근접 후보와 원본을 1배·4배로 비교합니다. ${limbless ? '몸의 윤곽·꼭 남길 특징' : '눈·발톱·꼭 남길 특징'}의 손실은 04 손질 항목으로 남깁니다. 수치 검사 통과만으로 그림을 승인하지 않습니다.`,
        '6. 원래 비율로는 캔버스와 키 기준을 함께 맞출 수 없으면 후보와 실제 크기를 남기고 멈춥니다. 가로만 눌러 맞추거나 spec·뼈대를 임의로 바꾸지 않습니다.',
        '',
        '재질(가죽, 쇠, 피부 …)은 팔레트 `.gpl`의 색 이름 앞부분(`.` 앞)으로 나눕니다. 이름이 없으면 색상과 밝기로 나눕니다. 03도 같습니다.',
        '',
        `명령: \`python3 tools/make/pixel.py <캐릭터 폴더>\``,
        '',
        '## 검사',
        '',
        bullets([`크기 ${w}×${h}`, `팔레트 밖 색 0개 (팔레트 ${criteria.palette.colors.length}색${paletteName})`, '알파는 0 또는 255', `키 ${height}px`]),
        '',
        '결과: `02-pixel/pixel.png` (1배), `grid.json`, `resample.json`, `candidate-{area,nearest}{,-4x}.png` (이하 같은 폴더)'
      ]
    case '03-clean':
      return [
        '## 할 일',
        '',
        '외곽선을 1px로 맞추고, 계단을 정리하고, 같은 재질 안의 한 단계 차이 잡티를 지웁니다(대각선으로 닿은 칸도 한 덩어리로 봄). 강조색을 되살리고, 마지막으로 바깥 외곽선의 빈 곳을 닫습니다. 바깥쪽에 칠하되, 그러면 키가 바뀌거나 두 조각이 붙으면 안쪽 칸을 칠합니다.',
        '',
        `명령: 02의 \`python3 tools/make/pixel.py <캐릭터 폴더>\`가 02 성공 바로 뒤에 이어서 실행하고 03으로 기록합니다. \`python3 tools/make/clean.py <캐릭터 폴더>\`는 03만 따로 다시 돌릴 때만 씁니다.`,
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
        '손질은 Aseprite 파일 `04-touch/base.aseprite`(RGB, 레이어 하나 `base`)에서 합니다. 크기와 디테일은 여기서 맞춥니다. 01에서 고른 그림이 형태의 기준입니다.',
        '',
        '먼저 RUNBOOK의 Aseprite 왕복 검사를 통과시킵니다. Workbench가 켜져 있으면 앱을 통해 저장·내보냅니다. 저장이나 내보내기가 실패하면 손질 도구가 그 작업을 한 번 더 시도합니다. 다시 실패하면 도구 실패로 기록하므로 `04-touch/aseprite-error.json`을 확인하고 검토를 멈춥니다.',
        '',
        `1. \`python3 tools/make/touch.py <캐릭터 폴더>\`가 03 결과와 \`04-touch/patches.json\`으로 \`base.aseprite\`를 만들고, 살펴볼 칸 목록 \`04-touch/hints.json\`(외곽선 빈 곳, 다른 재질 잡티, 팔레트에 없는 꼭 남길 색)을 씁니다. 그림을 보기 전에 이 목록부터 봅니다.`,
        '2. 목표 크기로 다시 칠합니다(디자인은 초안). 실루엣·비율·키·색 배치는 03을 따르고, 부서진 덩어리와 얼굴·꼭 남길 디테일을 큰 덩어리와 의도한 강조로 다시 칠합니다. 실루엣과 키는 바꾸지 않습니다. 바꾼 칸은 모두 `04-touch/patches.json`에 `{x, y, before, after, reason}`으로 남기고 `touch.py`를 다시 돌립니다.',
        '3. 사용자가 Aseprite에서 `base.aseprite`를 고쳤으면(`04-touch/touch.json`의 해시와 다름) 그 픽셀이 이깁니다. 차이는 `patches.json`에 이유 "Aseprite에서 손질"로 덧붙습니다. 도구 실패 뒤 "현재 손질 파일로 재시도"를 누르면 손질 파일과 패치를 그대로 씁니다. 일반 다시 요청으로 04나 그 앞 단계부터 다시 하면 `04-touch` 폴더가 통째로 `04-touch/_attempt-<n>/`으로 옮겨지므로 거기서 고친 것은 새 그림에 들어가지 않습니다.',
        '4. `base.png`는 `base.aseprite`에서 내보냅니다. Workbench 연결과 Aseprite CLI를 모두 쓸 수 없거나 왕복한 그림이 다르면, 손질 파일을 보존하고 도구 실패로 기록합니다.',
        '',
        '## 검사',
        '',
        bullets(['팔레트 밖 색 0개', '2px 외곽선 0곳', '외톨이 점 0개', '외곽선 빈 곳 0곳', '고친 칸은 모두 `patches.json`에 있음']),
        '',
        '1배·4배, 밝은·어두운 배경에서 직접 검토합니다 (그림 생성 없음, 다른 에이전트를 부르지 않음). 검토 체크에 적을 것:',
        '',
        bullets([
          ...weaponCheck(skeleton),
          '꼭 남길 디테일이 1배에서 보이고, 주변 색과 구분되나(대비).',
          limbless ? '01 원본의 몸 윤곽과 밑면이 02 후보에도 유지되나. 손실된 특징은 복원했나.'
            : camera === 'quarter' ? '01 원본의 내려다보는 시점과 바닥에 닿는 자세가 02 후보에도 유지되나. 손실된 특징은 복원했나.'
              : '01에서 고른 원본과 02 변환 후보를 비교했을 때 눈 모양·발톱·분리된 팔다리가 유지되나. 손실된 특징은 복원했나.',
          '01에서 고른 그림과 비교해 넓은 명암 덩어리·재질별 하이라이트·얼굴의 대비가 1배에서 읽히나. 잘게 흩어진 털·주름·반짝임은 줄였나. 수치 검사와 그림 품질을 따로 평가했나.'
        ]),
        '',
        '꼭 남길 디테일:',
        '',
        bullets(criteria.mustKeep.map(mustKeepText)),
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
        '2. `--joints`로 `05-joints/review/joints-8x.png`와 관절 검사 `05-joints/checks.json`(모두 알림)을 만들고, 그림 위 관절과 뼈 선을 보며 `fit.json`의 `pivots`, `ends`, `tips`를 고칩니다. 관절이 많으면 `--joints <뼈 이름 앞부분>`으로 그 팔다리만 16배로 그린 `joints-<앞부분>-16x.png`를 봅니다.',
        '3. 수정 요청이 있으면 `prepare`가 옮겨 둔 관절을 확인합니다. 요청 좌표를 따르되 그림 위로 붙이는 편이 분명히 나으면 붙이고 이유를 검토 체크에 적습니다.',
        '4. `--joints`를 다시 실행해 확인 그림과 검사를 갱신합니다. `fit.json`과 확인 그림을 결과에, `05-joints/checks.json`을 검사(`--checks`)에 적고, 남은 알림은 이유와 함께 검토 체크에 적은 뒤 `needs_review`로 멈춥니다.', '',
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
        '확인 그림: `06-parts/review/parts-sheet.png`, `06-parts/review/stand-4x.png`, `06-parts/review/flex-4x.png`. stand 그림은 기본 자세 변환 점검이며 완성된 서 있기 애니메이션이 아닙니다. flex 그림은 팔다리마다 크게 꺾은 전신입니다.',
        '부위 판단은 `--look`으로 다른 모델에게 두 번 따로 묻고, 두 번 다 짚은 지적과 움직이면 바로 보이는(visible) 지적을 고칩니다. 넘어가기로 한 지적은 `06-parts/look-accepted.json`에 이유와 함께 적습니다.', '',
        '확인 그림을 보고 검토 체크를 적은 뒤 `needs_review`로 멈춥니다.'
      ]
    case '07-directions': {
      const directions = directionInfo(spec)?.draw ?? []
      return [
        '## 할 일', '',
        'tools/make/steps/07-directions.md를 따릅니다. 확정한 기준 그림을 바탕으로 방향마다 한 장을 만듭니다.', '',
        ...bullets(directions.map(id => `${directionView(id).label} (${id}) · 참고 그림 \`07-directions/ref-${id}.png\``)),
        '', '기준 그림과 결과를 나란히 보고 키·색·외곽선 검사를 확인한 뒤 앱에서 확정합니다.'
      ]
    }
    case '06-poses':
    case '05-item':
    case '05-prop':
    case '05-material':
    case '05-tileset':
    case '05-wall':
    case '05-map':
      return []
  }
}

export function renderRequestMarkdown(spec: CharacterSpec, skeleton: SideSkeleton, step: StepDef, steps: readonly StepDef[] = STEPS, camera: CameraView = 'side', quarter?: QuarterCharacterGeometry): string {
  if (camera === 'quarter') quarter ??= quarterCharacterReference(spec.skeleton, skeleton, DEFAULT_TILE_SIZE).geometry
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
    ...body(spec, skeleton, step, steps.some((s) => s.id === '06-parts') ? '06' : null, camera, quarter),
    ''
  ].join('\n')
}

export function directionPrompt(spec: CharacterSpec, id: DrawDirection): { label: string; facing: string; weaponSide: string | null; prompt: string } {
  const { label, words: facing } = directionView(id)
  const weaponSide = directionWeaponSide(spec, id)
  const style = artStylePrompt(spec.criteria.artStyle, 'direction')
  const weapon = weaponSide === null ? [] : spec.weapon === 'item'
    ? [`Keep the gripping hand empty on ${weaponSide}; the separate weapon is equipped in game.`]
    : [`If the held weapon is visible, it stays in the same hand on ${weaponSide}. Keep parts hidden by the body hidden.`]
  const prompt = [
    'Draw one full-body pixel-art sprite on a truly transparent background, with clear transparent margin all around. No scene, shadow, text or extra objects.',
    `VIEW: Draw the same character as Image 2 (the approved base sprite), ${facing}. Match its proportions, materials and identity. Match eyes and clothing where visible from this angle.`,
    wantsParts(spec)
      ? 'POSE: Image 1 is the turned skeleton. Follow the posture, limb positions and direction marker.'
      : 'POSE: Copy the pose from Image 2 (the approved base sprite), including its stance and limb positions. Use Image 1 only for the facing direction.',
    'Leave out the guide marks, arrow, direction lettering, joint dots, bone lines and tile floor.',
    ...(style ? [style] : []),
    ...weapon,
    ...(spec.criteria.outline === 'darkest' ? ['Use a continuous, one-pixel darkest outer outline with clean pixel clusters.'] : []),
  ].join('\n')
  return { label, facing, weaponSide: spec.weapon === 'item' ? null : weaponSide, prompt }
}

function characterRequests(spec: CharacterSpec, skeleton: SideSkeleton, steps: readonly StepDef[], camera: CameraView, quarter?: QuarterCharacterGeometry): RequestSet {
  if (camera === 'quarter') quarter ??= quarterCharacterReference(spec.skeleton, skeleton, DEFAULT_TILE_SIZE).geometry
  return {
    char: spec.char,
    steps: steps.map((s) => ({
      step: s.id,
      title: s.label,
      file: s.file,
      outDir: s.outDir,
      gate: s.gate !== null,
      markdown: renderRequestMarkdown(spec, skeleton, s, steps, camera, quarter)
    }))
  }
}

const ITEM_CAMERA: Record<CameraView, string> = {
  side: 'a clear side or 45-degree profile, the way side-scroller pickups are drawn',
  'top-down': 'seen from above at a three-quarter (3/4) angle',
  quarter: 'isometric 2:1 projection'
}

export interface WeaponScale { height: number; fistWidth: number | null }

export function weaponTargetLength(spec: ItemSpec, scale: WeaponScale): number {
  return Math.max(2, Math.min(spec.item.size - 5, Math.round(scale.height * 0.4)))
}

function weaponScalePrompt(spec: ItemSpec, scale?: WeaponScale): string {
  const height = scale ? `${scale.height}px` : 'unavailable'
  const fist = scale?.fistWidth == null ? 'unavailable' : `about ${scale.fistWidth}px across`
  const length = scale ? `${weaponTargetLength(spec, scale)}px suggested` : 'choose a length in px from the character reference'
  return `WEAPON SCALE for ${spec.item.madeFor}: character height ${height}, closed fist ${fist}, grip-to-tip target ${length}. Keep the shaft about 3px thick including its outline. Keep the weapon small within the ${spec.item.size}×${spec.item.size}px cell with transparent space around it.`
}

export function itemDesignPrompt(spec: ItemSpec, camera: CameraView, scale?: WeaponScale): string {
  const style = artStylePrompt(spec.criteria.artStyle)
  return [
    ...variantsLines(spec, 'icon'), subjectLine(spec), ...(style === null ? [] : [style]), ...styleRefLine(spec),
    `VIEW: ${ITEM_CAMERA[camera]}. Each column holds exactly one complete item, centered in its frame with at least a 1-pixel transparent margin. No character, hand or skeleton reference.`,
    ...(spec.item.madeFor ? [weaponScalePrompt(spec, scale)] : []),
    keepLine(spec), paletteLine(spec)
  ].join('\n')
}

/** Each kind owns its 01 prompt and task texts; later kinds register here alongside their manifest steps. */
export const DESIGN_PROMPTS = { character: designPrompt, item: itemDesignPrompt, prop: propDesignPrompt, material: materialDesignPrompt, tileset: tilesetDesignPrompt, wall: wallDesignPrompt, map: mapDesignPrompt } satisfies Record<ReadyAssetKind, (...args: never[]) => string>

const ITEM_TASKS: Partial<Record<StepId, (spec: ItemSpec, camera: CameraView, scale?: WeaponScale) => string[]>> = {
  '01-design': (spec, camera, scale) => [
    `같은 아이템의 서로 다른 안 ${SHEET_VARIANTS}개를 한 장에 나란히 받습니다(초안). 뼈대 참조는 없습니다.`,
    `내장 image_gen에 프롬프트 파일 전체를 보내 투명 PNG 한 장(\`01-design/sheet-v1.png\`)을 만듭니다. PNG와 같은 이름의 .prompt.txt, .json 기록을 RUNBOOK대로 남깁니다. 안마다 \`python3 tools/make/design_sheet.py <에셋 폴더> design-v1 --sheet sheet-v1 --box X Y W H\`로 잘라 낸 \`design-v1.main.png\`–\`design-v${SHEET_VARIANTS}.main.png\`를 candidates에 적고 needs_review로 멈춥니다.`,
    '제작 규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`, `tools/make/gen.sh` (기록 필드 참고, 다른 Codex 실행 금지).',
    ...styleRefTask(spec),
    ...(spec.item.madeFor ? [`캐릭터 키와 무기 종류를 보고 잡는 점에서 끝까지의 목표 길이를 2–${spec.item.size - 5}px에서 정합니다. 아래 프롬프트의 목표 길이에 고른 값을 써서 생성하고, 같은 숫자를 \`01-design/weapon-length.json\`의 \`{"length": 숫자}\`에 기록합니다.`] : []),
    '', '## 프롬프트', '', '```text', DESIGN_PROMPTS.item(spec, camera, scale), '```'
  ],
  '02-pixel': (spec, _camera, scale) => [
    `고른 디자인을 논리 픽셀로 되돌리고 팔레트에 맞춥니다. ${spec.item.size}×${spec.item.size} 캔버스 안에서 1px 여백을 남겨 비율을 유지해 맞추고 가운데 놓습니다. 키 대신 fits를 검사합니다.`,
    ...(spec.item.madeFor ? [weaponScalePrompt(spec, scale),
      '01에서 정한 목표 길이(px)는 `01-design/weapon-length.json`에서 읽습니다. 복원한 그림이 짧으면 늘리지 않습니다. 픽셀 그림에서 자루 두께와 잡는 점에서 끝까지의 길이를 살펴봅니다.'] : []),
    '명령: `python3 tools/make/pixel.py <에셋 폴더>`', '결과: `02-pixel/pixel.png`'
  ],
  '03-clean': () => ['팔레트·알파·외곽선·부스러기를 자동 정리합니다. 뼈대는 쓰지 않습니다.', CLEAN_COMMAND, '결과: `03-clean/clean.png`'],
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
  ],
  '06-poses': (spec) => [
    `이 무기를 들 캐릭터: \`${spec.item.madeFor}\`. 06-poses 단계 지침을 따릅니다.`,
    '자세마다 확정 아이콘(04-touch/base.png)과 해당 자세의 ref-<자세>.png를 참고해 별도로 그립니다. 순서와 각도는 held −30°, raised 110°, swing_a 20°, swing_b −70°입니다.',
    '명령: \`python3 tools/make/poses.py <에셋 폴더> --prepare\`. 변환한 칸을 보고 자세별 patches.json으로 손질하고, poses.json에 잡는 점과 끝점을 적습니다.',
    '같은 명령에서 --prepare를 빼고 실행해 검사합니다. --look으로 다른 모델의 시각 검토에 넘길 그림을 확인합니다. 잡는 점만 다시 요청받았다면 기존 원본과 손질을 사용합니다.',
    '검사를 마치면 needs_review에서 멈추고 네 자세 확정을 기다립니다.'
  ]
}

function itemRequests(spec: ItemSpec, steps: readonly StepDef[], camera: CameraView, scale?: WeaponScale): RequestSet {
  return { char: spec.char, steps: steps.map((s) => ({
    step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`,
      `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(ITEM_TASKS[s.id]?.(spec, camera, scale) ?? []), ''].join('\n')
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
  return [frameLine(spec, 'sprite'), subjectLine(spec), ...(style === null ? [] : [style]), ...styleRefLine(spec),
    `VIEW: ${PROP_CAMERA[spec.prop.view ?? camera]}. Exactly one complete prop. Image 1 is prop-ref.png: a placement guide only, never copy its lines or colours. Its footprint is ${footprint[0]}x${footprint[1]} tiles, each ${tileSize}px.${allowance} Fit the base within the marked footprint and place its lowest contact on the bottom ground line. No character or skeleton.`,
    keepLine(spec), paletteLine(spec)].join('\n')
}

function propRequests(spec: PropSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  const [width, height] = propCanvas(spec.prop)
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['참조 틀 `prop-ref.png`를 붙이고 한 프롭을 그립니다. 뼈대는 쓰지 않습니다.',
      '내장 image_gen에 프롬프트 파일 전체와 참조 틀을 보내 투명 PNG 후보 2장을 만듭니다. 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.',
      '규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`. 다른 Codex를 실행하지 않습니다.', ...styleRefTask(spec), '', '## 프롬프트', '', '```text', propDesignPrompt(spec, camera), '```'],
    '02-pixel': [`${width}×${height} 논리 픽셀로 맞춥니다. 위와 양옆은 1px를 비우고 비율을 유지해 줄인 뒤 가운데 맞춰 맨 아래 바닥선에 놓습니다. 키 대신 fits를 검사합니다.`, '명령: `python3 tools/make/pixel.py <에셋 폴더>`'],
    '03-clean': ['팔레트·알파·외곽선·부스러기를 자동 정리합니다. 뼈대는 쓰지 않습니다.', CLEAN_COMMAND],
    '04-touch': ['확정 전 마지막 픽셀 손질입니다. image_gen으로 다시 그리지 않습니다. 04-touch/hints.json을 보고 patches.json에 {x, y, before, after, reason}을 적어 다시 실행합니다.',
      '명령: `python3 tools/make/touch.py <에셋 폴더>`. 바닥선·크기·팔레트·알파·외곽선을 검사합니다. review/base-{1,4}x-{light,dark}.png는 같은 설정의 프롭을 나란히 둔 원본 비교이고, review/placement.png는 좌표 눈금·타일 격자·기본 기준점과 충돌 상자를 보여줍니다. 출력한 --collision 제안과 placement.png를 보고 단단한 바닥을 고릅니다. 실패는 확정 전에 고칩니다. needs_review로 멈춥니다.'],
    '05-prop': ['확정한 04-touch/base.png는 바꾸지 않습니다. 차지하는 칸의 맨 아래 가운데를 기본 기준점으로, 차지하는 칸 전체를 기본 충돌 상자로 씁니다. 단단한 바닥 부분에 맞춰 --anchor X Y, --collision X Y W H로 조정합니다.',
      '명령: `python3 tools/make/prop.py <에셋 폴더>`. 먼저 04-touch/review/placement.png의 좌표 눈금과 출력된 --collision 제안을 확인하세요. 05-prop/placement.json의 source는 항목별입니다. 앱이 보낸 항목만 우선하며 나머지는 CLI 인자로 정합니다. 이유만 보낸 재요청도 앱이 정한 항목은 유지합니다.',
      `결과: \`${spec.char}.png\`, \`${spec.char}.aseprite\` (한 레이어), \`prop.json\` { footprint: [w,h], tileSize, anchor: [x,y], collision: {x,y,width,height} }, \`05-prop/review/\`. 좌표는 캔버스 경계 기준이며 맨 아래는 y=${height}입니다.`,
      '밝고 어두운 타일 격자 위 기준점·충돌 상자를 1배·4배로 검토합니다. 그림·기준점·충돌 검사를 통과하면 needs_review로 쓰고 마무리 확정을 기다립니다. 그림 검사 실패는 픽셀 그림 단계로 돌아갑니다.']
  }
  return { char: spec.char, steps: steps.map((s) => ({
    step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`, `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[s.id] ?? []), ''].join('\n')
  })) }
}

const MATERIAL_CAMERA: Record<CameraView, string> = {
  side: 'a wall or ground face seen from the side',
  'top-down': 'a floor seen directly from above',
  quarter: 'the top face of an isometric tile, unfolded to rectangular texture coordinates; no isolated diamond or transparent corners'
}

export function materialStylePrompt(spec: { criteria: Pick<SpecFile['criteria'], 'artStyle'> }): string | null {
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
  // 02 reads the whole swatch as the square grid, so the square canvas: same magnification, no transparent sides.
  const n = magnification({ cols: size, rows: size })
  const style = materialStylePrompt(spec)
  const repeat = { horizontal: 'horizontally', vertical: 'vertically', both: 'horizontally and vertically' }[spec.material.repeat]
  return [
    `Create a seamless repeating pixel-art texture swatch on an exact ${size}x${size} logical pixel grid, rendered at ${n}x nearest-neighbor magnification (${size * n}x${size * n} px) on a square ${SQUARE_CANVAS.width}x${SQUARE_CANVAS.height} px canvas. Every logical pixel is a solid flat-colour square. Fill the entire canvas with opaque material; no transparent margin, frame, text or grid lines. No anti-aliasing, blur or gradients.`,
    subjectLine(spec), ...(style === null ? [] : [style]), ...styleRefLine(spec),
    `VIEW: ${MATERIAL_CAMERA[spec.material.view ?? camera]}. Flat and evenly lit for tiling, with no directional cast shadow or edge lighting. Repeat seamlessly ${repeat}; avoid a focal object. A clean ${spec.material.tileSize}x${spec.material.tileSize} tile will be selected from this swatch.`,
    `KEEP: ${spec.criteria.mustKeep.length > 0 ? `Preserve these readable texture features: ${spec.criteria.mustKeep.map(mustKeepText).join('; ')}. ` : ''}Keep intentional single-pixel grain, small clusters and repeating motifs appropriate to this material.`,
    `PALETTE: use ONLY these colours: ${spec.criteria.palette.colors.join(', ')}. No outline or contour line anywhere, including the border.`
  ].join('\n')
}

function materialRequests(spec: MaterialSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['뼈대나 참조 틀 없이, 빈 곳 없는 반복 재질 후보 2장을 만듭니다. 내장 image_gen에 아래 프롬프트 전체를 사용하고 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 다른 Codex를 실행하지 않습니다. candidates에 적고 needs_review로 멈춥니다.',
      ...styleRefTask(spec), '', '## 프롬프트', '', '```text', materialDesignPrompt(spec, camera), '```'],
    '02-pixel': [`디자인을 알려진 ${spec.material.tileSize * 2}×${spec.material.tileSize * 2} 격자로 되돌린 뒤 ${spec.material.tileSize}×${spec.material.tileSize} 타일을 고릅니다. 이음새 점수와 대표 질감을 비교하며 인물 배치나 투명 여백은 없습니다.`, '명령: `python3 tools/make/pixel.py <에셋 폴더>`. 꼭 남길 무늬를 놓쳤다면 `--offset X Y`로 논리 격자의 잘라낼 왼쪽 위 위치를 직접 정합니다.'],
    '03-clean': ['팔레트만 맞춥니다. 재질의 작은 무늬와 낱개 질감 픽셀을 지우지 않고 외곽선을 만들지 않습니다.', CLEAN_COMMAND],
    '04-touch': ['픽셀과 반복 무늬를 손질합니다. 외곽선과 투명 여백은 없습니다. 손질은 patches.json에 기록하고 image_gen으로 다시 그리지 않습니다.',
      '명령: `python3 tools/make/touch.py <에셋 폴더>`. needs_review로 멈추고 픽셀 그림 확정을 기다립니다.'],
    '05-material': spec.material.variantSource === 'swatch' && spec.material.variants > 1
      ? [`확정한 04-touch/base.png를 보존하며 ${spec.material.variants}개 변형을 가로로 놓습니다. 현재 시도의 02 견본을 쓰는 경우와 이미 가로 시트가 있는 경우는 tools/make/steps/05-material.md를 따릅니다.`,
        '명령: `python3 tools/make/material_tile.py <에셋 폴더>`. 견본에서 잘라 만든 첫 시트의 타일 수와 이음새를 확인합니다. 첫 저장 이후에는 05-material/tiles.png만 Aseprite에서 손질하고 같은 명령으로 다시 검사합니다. 작업본과 수정 표시는 다음 시도에 이어집니다.',
        '결과는 tiles.png와 material.json입니다. needs_review에서 멈추고 앱에서 반복·섞어 붙이기를 확인하도록 안내합니다. 직접 확정하지 않습니다.']
      : [`확정한 04-touch/base.png는 바꾸지 않습니다. ${spec.material.variants}개 변형을 가로로 만들되 반복 방향의 가장자리 픽셀은 첫 타일과 정확히 같게 유지합니다. 내부에 눈에 보이는 의도적인 무늬 차이를 줍니다.`,
      '명령: `python3 tools/make/material_tile.py <에셋 폴더>`. 첫 실행은 팔레트 색으로 작은 무늬 덩어리 초안을 만듭니다. Aseprite에서 05-material/tiles.png의 무늬를 의도적으로 손질하고 재실행하세요. 변형끼리 내부의 최소 1.5%(최소 4칸)가 색 차이 8 이상 달라야 합니다. 앱에서 고른 변은 05-material/edits.json에 전달됩니다. 다시 요청해도 작업본과 수정 표시는 이어받습니다.',
      '각 변의 색 차이를 내부 이웃 차이의 75백분위와 비교합니다. 겹친 가장자리는 주의입니다. material.json의 변별 점수·허용값과 반복 확인 그림을 보고 판단하세요. 이음새만 실패했다면 사용자가 짧은 이유를 적어 확정할 수 있습니다. 크기·색·빈 칸·변형·가장자리는 통과해야 합니다. needs_review로 멈추고 직접 확정하지 않습니다.',
      '결과: `tiles.png` (타일을 가로로 놓은 줄), `material.json` (크기·반복 방향·변형 수·변별 이음새 검사), `05-material/review/tiled-3x3-4x.png`. needs_review로 멈추고 마무리 확정을 기다립니다.']
  }
  return { char: spec.char, steps: steps.map((s) => ({
    step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`, `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[s.id] ?? []), ''].join('\n')
  })) }
}

export function tilesetDesignPrompt(spec: TilesetSpec, _camera: CameraView): string {
  const s = spec.tileset
  const [w, h] = tilesetSampleCanvas(s)
  const describe = (key: 'upper' | 'lower'): string => s[key].source === 'words' ? s[key].description : `finished material ${s[key].name}; use the attached ${key}-ref.png first tile`
  const style = materialStylePrompt(spec)
  return [
    `Create ONE sample sheet of an upper-material island on a lower-material field. Follow tileset-ref.png: same island mask, cells, orientation and placement, including every edge type. BLUE in the guide is the UPPER material, GREY is the LOWER material, BLACK marks the guide grid. Replace guide colours with the requested materials; do not paint the grid. No extra cells, labels or border.`,
    `Use a square or standard portrait/landscape canvas. Center the complete reference frame as one clearly bounded sample area, preserving its ${w}:${h} aspect ratio and all cells. Leave padding outside that area transparent or one flat background colour distinct from both materials. Do not stretch the sample to fill the canvas. The sample will be cropped and resampled to ${w}x${h} logical pixels; one tile is ${s.tileSize}px wide. Hard solid logical pixels only; no anti-aliasing, blur or gradients.`,
    `UPPER: ${describe('upper')}. LOWER: ${describe('lower')}.`,
    ...(s.variantPatch ? ['The detached 4×4 patch to the right is entirely UPPER material. Keep the transparent gap shown in the guide. Vary the placement of the small marks between patch tiles and keep their edges consistent.'] : []),
    `LAYOUT: ${s.layout === 16 ? '16 four-corner masks; NW=1 NE=2 SE=4 SW=8' : '47 normalized eight-neighbour blob masks, with inner corners; N=1 NE=2 E=4 SE=8 S=16 SW=32 W=64 NW=128. A diagonal is connected only if both adjacent sides are connected'}. Show every mask in this ONE sheet. Matching edges of every reusable tile must have exactly the same pixels.`,
    `VIEW: ${s.view === 'quarter' ? '2:1 isometric diamonds, height tile width/2; keep everything outside the diamond field transparent, including the sample corners' : s.view === 'side' ? 'side view: ground surface and its edge only, no underground cross-section, walls extending upward or floating objects; fill the guide cells opaquely' : 'top-down terrain surface; fill the guide cells opaquely'}. Flat even light. No outline.`,
    subjectLine(spec), keepLine(spec), ...(style === null ? [] : [style]), ...styleRefLine(spec),
    `PALETTE: ONLY ${spec.criteria.palette.colors.join(', ')}. Use the supplied material palettes and preserve their texture character.`
  ].join('\n')
}

function tilesetRequests(spec: TilesetSpec, steps: readonly StepDef[], camera: CameraView): RequestSet {
  const refs = (['upper', 'lower'] as const).filter((key) => spec.tileset[key].source === 'asset').map((key) => `${key}-ref.png`)
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['tileset-ref.png는 모든 경계를 포함한 섬 마스크입니다. 이 참조와 ' + (refs.join(', ') || '두 재질 설명') + '을 붙여 내장 image_gen으로 견본 한 장을 만듭니다. 격자 배치와 섬 모양을 그대로 지키고 안내 선은 그리지 않습니다. 뼈대는 없습니다.',
      'PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 다른 Codex를 실행하지 않습니다. 후보 한 장을 candidates에 적고 needs_review로 멈춥니다.', ...styleRefTask(spec), '', '## 프롬프트', '', '```text', tilesetDesignPrompt(spec, camera), '```'],
    '02-pixel': ['투명 여백 또는 단색 바탕과 다른 영역의 경계에서 참조 견본을 찾아 자르고 지정한 논리 격자로 되돌려 팔레트에 맞춥니다. 견본 안의 타일 위치는 바꾸지 않습니다. 쿼터뷰는 마름모 면만 불투명하게 남깁니다. 영역을 찾지 못하거나 비율·픽셀 블록이 다르면 원인과 다시 요청할 내용을 확인합니다.', '명령: `python3 tools/make/pixel.py <에셋 폴더>`'],
    '03-clean': ['팔레트만 맞추고 경계와 작은 무늬를 유지합니다. 외곽선이나 투명 여백을 덧붙이지 않습니다.', CLEAN_COMMAND],
    '04-touch': ['견본의 픽셀과 각 경계를 Aseprite로 손질합니다. patches.json에 바꾼 칸을 기록합니다. image_gen으로 다시 그리지 않습니다. 격자·팔레트·알파 검사를 통과하면 needs_review로 멈추고 사용자의 픽셀 그림 확정을 기다립니다.', '명령: `python3 tools/make/touch.py <에셋 폴더>`'],
    '05-tileset': ['명령: `python3 tools/make/tileset.py <에셋 폴더>`. 확정한 04-touch/base.png는 바꾸지 않습니다. 공유 마스크 표의 각 유형이 처음 나오는 칸에서 타일을 추출합니다.',
      '타일은 bitmask 오름차순, 한 줄 8장입니다. tileset.json에 index, bitmask, atlas, source와 Godot terrain peering bit 대응을 저장합니다. 16장은 반 칸 옮긴 별도 레이어에 네 데이터 칸으로 타일을 고르는 dual-grid이며 Godot의 칸별 terrain 칠하기로 만들 수 없습니다. 칸마다 칠하려면 47장 MATCH_CORNERS_AND_SIDES를 씁니다. 47장의 순수 아래 재질은 lower.png로 따로 저장합니다.',
      '최초 조립 때만 공유 경계 픽셀을 union-find로 묶고 각 묶음에서 가장 많은 기존 팔레트 색으로 맞춥니다. 내부 픽셀은 보존합니다. 바뀐 좌표·색과 수는 harmonize.json 및 tileset.json의 harmonized에 남기며 review/harmonized.png의 분홍 표시로 확인합니다.',
      '가능한 모든 이웃 쌍의 맞닿는 RGBA 픽셀을 정확히 비교합니다. 두 재질의 색으로 각 타일의 모서리와 변 구성도 검사합니다. tileset.json의 mismatches와 review/island.png를 확인합니다. 앱이 고른 타일 번호는 0부터 시작하며 아래 재질은 -1입니다. 수정 표시는 05-tileset/edits.json에 전달되며 일반 다시 요청 때 지웁니다.',
      'Aseprite에서 작업본 05-tileset/tiles.png와 필요한 lower.png를 고친 뒤 같은 PNG에 내보내고 재실행합니다. 작업본은 다시 요청해도 유지합니다. 루트 tiles.aseprite는 실행할 때 작업본으로 다시 만듭니다. 확정한 견본은 수정하지 않습니다.',
      '결과: tiles.png, lower.png, tileset.json, tiles.aseprite, 05-tileset/review/island.png. 손수정 뒤 이웃 경계만 실패하면 사용자가 이유를 적어 확정할 수 있습니다. 다른 검사 실패는 고친 뒤 통과해야 합니다. 편집 파일만 실패하면 도구 실행과 PNG 내보내기를 확인하며 타일을 표시할 필요가 없습니다. needs_review로 멈추고 마무리 확정을 기다립니다.']
  }
  return { char: spec.char, steps: steps.map((s) => ({ step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null,
    markdown: [`# ${s.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${s.outDir}/\`.`, `확인: ${s.gate ?? (s.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, PRODUCTION_RULES, '', ...(tasks[s.id] ?? []), ''].join('\n') })) }
}

export function wallDesignPrompt(spec: WallSpec): string {
  const { tileSize, height, layout } = spec.wall
  const style = artStylePrompt(spec.criteria.artStyle)
  const { width, height: rows, boxes } = wallSlots(spec.wall)
  const rise = tileSize * height
  const pieceHeight = rise + tileSize / 2
  const cols = layout / 2
  const percent = (center: number, span: number) => `${(100 * center / span).toFixed(2)}%`
  const centersX = boxes.slice(0, cols).map(([x]) => percent(x + tileSize / 2, width))
  const centersY = [boxes[0], boxes[cols]].map(([, y]) => percent(y + pieceHeight / 2, rows))
  const roles = {
    'straight-x': 'straight X (continuous southwest face)',
    'straight-y': 'straight Y (continuous southeast face)',
    'back-corner': 'inside back corner',
    'front-corner': 'outside front corner',
    'end-x': 'X end cap',
    'end-y': 'Y end cap',
    'left-corner': 'left corner',
    'right-corner': 'right corner',
    'start-x': 'X start cap',
    'start-y': 'Y start cap'
  }
  return [
    `Draw one pixel-art wall sheet with crisp stepped edges and deliberate clusters. Use the same orthographic 2:1 isometric camera for every piece: the projected tile steps are (±${tileSize / 2}, +${tileSize / 4}) logical pixels, and vertical edges are exactly vertical. Every full solid block has a ${tileSize}×${tileSize / 2}px base diamond and rises ${rise}px to a shallow, complete top diamond. Each fits ${tileSize}×${pieceHeight}px. Keep the same scale and material across pieces; avoid broad trim, projections, and dark insets on the cap.`,
    `Place exactly ${layout} isolated pieces in ${cols} columns and 2 rows. Slot centers are x=${centersX.join(', ')} and y=${centersY.join(', ')} of the canvas, with generous gaps. Order, left to right then top to bottom: ${WALL_ROLES.slice(0, layout).map((role) => roles[role as keyof typeof roles]).join(', ')}. Keep masonry courses and colors continuous along straight runs and around corners, and wrap the texture around exposed ends. The top and base should stay readable when the middle is removed.`,
    'Reference 1, wall-ref.png, gives the exact silhouettes and grid. Paint only inside its blocks, keeping the cap and the base tip in place. Reference 2, wall-ref-room.png, shows how pieces join. Output only the isolated sheet on one opaque flat #FA00FA background. No transparent or checkerboard background, ground, room, characters, props, labels, guides or shadows on the background.',
    subjectLine(spec), ...(style === null ? [] : [style]), keepLine(spec),
    `PALETTE: use only ${spec.criteria.palette.colors.join(', ')} on the walls. Reserve #FA00FA for the background. ${LIGHT_TEXT[spec.criteria.light]}.`
  ].join('\n')
}

function wallRequests(spec: WallSpec, steps: readonly StepDef[]): RequestSet {
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['내장 image_gen에 아래 프롬프트 전체와 wall-ref.png, wall-ref-room.png 순서로 붙여 조각 시트 후보 한 장을 만듭니다. PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 후보를 올리고 needs_review로 멈춥니다.', '', '```text', wallDesignPrompt(spec), '```'],
    '02-pixel': ['`python3 tools/make/pixel.py <에셋 폴더>`로 선택한 시트를 조각 자리와 게임 팔레트에 맞춥니다.'],
    '03-clean': ['조각의 윤곽과 무늬를 보존합니다.', CLEAN_COMMAND],
    '04-touch': ['`python3 tools/make/touch.py <에셋 폴더>`로 확인 그림과 Aseprite 작업본을 만듭니다. 윤곽과 이음에 필요한 픽셀만 손질합니다. needs_review로 멈춥니다.'],
    '05-wall': ['`python3 tools/make/wall.py <에셋 폴더>`로 확정한 04-touch/base.png의 높은 조각을 자르고 낮은 조각을 만듭니다. walls.png, walls-low.png, wall.json, walls.aseprite, 견본 방과 검사 기록을 확인합니다. 검사를 통과하면 needs_review로 멈춥니다.']
  }
  return { char: spec.char, steps: steps.map((step) => ({
    step: step.id, title: step.label, file: step.file, outDir: step.outDir, gate: step.gate !== null,
    markdown: [`# ${step.label} · ${spec.char}`, '', PRODUCTION_RULES, '', ...(tasks[step.id] ?? []), ''].join('\n')
  })) }
}

function roomDoodlePrompt(legend: RoomDoodleLegend, { size: [w, h], view }: MapSettings): string[] {
  const names = (entries: RoomDoodleLegend['paints']) => entries.map(({ color, name, meaning }) =>
    `${color} = ${name}${meaning ? ` (${meaning})` : ''}`).join('; ')
  const ratio = (cells: number): string => `${cells}/${w + h} (${Number((100 * cells / (w + h)).toFixed(2))}%)`
  const high = ratio(h), wide = ratio(w)
  const boundary = view === 'quarter'
    ? `In the tight rectangle around the 2:1 projected floor, the top tip is at ${high} of the width from the left, the right tip is at ${wide} of the height from the top, the bottom tip is at ${wide} of the width from the left, and the left tip is at ${high} of the height from the top. Keep walls and decorations from obscuring the boundary of the diamond floor. Place tall rear walls on back cells inside the diamond floor so the rear floor edges remain visible. Keep the whole floor opaque and the exterior transparent. Uniform scaling and transparent padding are allowed.`
    : 'The entire image, edge to edge, is the map boundary.'
  return [
    `LAYOUT REFERENCE: Image 1, layout-ref.png, shows the user’s plan. ${boundary} Keep the aspect ratio, camera, terrain regions and the positions of the annotated features.`,
    ...(legend.paints.length ? [`LAYOUT TERRAIN COLOURS: ${names(legend.paints)}.`] : []),
    `LAYOUT ANNOTATIONS: ${names(legend.structures)}; ${legend.blank} = unspecified, continue the surrounding terrain or follow the description. These colours only mark positions in the reference. Paint the result in the output PALETTE; do not reproduce the annotation colours, labels or grid lines.`
  ]
}

export function mapDesignPrompt(spec: MapSpec, camera: CameraView, assets?: MapAssets, legend?: RoomDoodleLegend): string {
  const s = spec.map
  const view = s.view ?? camera
  const style = artStylePrompt(spec.criteria.artStyle)
  const tilesets = s.tilesets.map((name) => {
    const a = assets?.tilesets.find((a) => a.name === name)
    return a ? `${a.description}; upper terrain: ${a.upperDescription}; lower terrain: ${a.lowerDescription}` : name
  })
  const walls = (s.wallSets ?? []).map((name) => assets?.wallSets?.find((a) => a.name === name)?.description || name)
  const props = s.props.map((name) => assets?.props.find((a) => a.name === name)?.description || name)
  const terrains = new Map<string, { name: string; color: string }>()
  for (const name of s.tilesets) for (const terrain of assets?.tilesets.find((a) => a.name === name)?.terrains ?? []) {
    if (!terrains.has(terrain.id)) terrains.set(terrain.id, terrain)
  }
  return [
    `Create ONE overview concept of a complete map on a ${s.size[0]}x${s.size[1]} tile grid. Each logical cell is one terrain area, not one sprite pixel. Show readable paths, clear terrain regions and the requested props at their intended locations. No labels, text, grid lines, UI or border.`,
    `VIEW: ${view}; ${view === 'quarter' ? 'exact 2:1 isometric diamond grid, fully opaque diamond field with transparent exterior' : 'the complete rectangular tile field filling an entirely opaque canvas'}. Preserve grid geometry and the complete map bounds. One tile is ${s.tileSize}px wide in the eventual draft.`,
    ...(view === 'side' ? ['Show an orthographic true side-on cross-section for a side-scrolling game. Stack platforms and floors vertically in profile. Keep the same side view for terrain, walls and props, with no visible top faces or receding depth.'] : []),
    ...(legend ? roomDoodlePrompt(legend, s) : []),
    subjectLine(spec), ...(style === null ? [] : [style]), ...styleRefLine(spec),
    `TERRAINS: ${tilesets.join('; ') || 'Choose clear terrain regions matching the description; no finished tilesets are selected.'}`,
    ...(!terrains.size ? [] : [`TERRAIN COLOURS: ${[...terrains.values()].map((t) => `${t.name}: ${t.color}`).join('; ')}. Use these representative colours for their terrain regions. The attached terrain strip shows one pure tile per terrain in this order.`]),
    ...(walls.length ? [`WALLS: ${walls.join('; ')}. Show where these walls enclose the space.`] : []),
    `PROPS: ${props.join('; ') || 'No finished props are selected.'}. Use these by description, in the same camera and scale.`,
    `PALETTE: use ONLY ${spec.criteria.palette.colors.join(', ')}. Give each terrain a distinct representative colour. This overview supplies a one-pixel-per-tile colour map and a draft layout for Godot; it is not an engine-ready map.`,
    keepLine(spec)
  ].join('\n')
}

function mapRequests(spec: MapSpec, steps: readonly StepDef[], camera: CameraView, assets?: MapAssets, roomDoodle?: { attachment: RoomDoodleAttachment; legend: RoomDoodleLegend }): RequestSet {
  const layout = roomDoodle ? [
    '에셋 폴더를 넣어 `python3 tools/map/status.py room-doodle-ref "<에셋 폴더>"`를 실행합니다. 이 명령이 검사해 돌려준 layout-ref.png를 첫 장으로, terrain-ref.png(있을 때)를 그 다음으로, style-ref.png(있을 때)를 마지막으로 붙입니다.'
  ] : []
  const placement = roomDoodle ? [
    `보낸 방 배치 낙서는 에셋 폴더의 \`${roomDoodle.attachment.path}\`입니다. 에셋 폴더를 넣어 \`python3 tools/map/status.py room-doodle-ref "<에셋 폴더>"\`를 실행해 보내 둔 두 파일을 검사한 뒤 JSON의 cells를 읽습니다. 프롭의 발판 전체가 structure:wall, structure:hole, structure:entrance 칸을 피하도록 배치합니다. 이 표시는 프롭 자리 참고이며 실제 벽, 문, 통행은 배치 초안과 방 편집에서 정합니다.`
  ] : []
  const tasks: Partial<Record<StepId, string[]>> = {
    '01-design': ['게임 시점과 타일 격자에 맞춘 맵 전체 컨셉 후보 2장을 만듭니다. 고른 타일셋이 있으면 terrain-ref.png의 순수 재질 타일 띠를 붙이고, 재질과 프롭은 아래 설명으로 사용합니다. 뼈대는 없습니다. 내장 image_gen에 프롬프트 전체를 보내고 PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.', ...styleRefTask(spec), ...layout, '', '## 프롬프트', '', '```text', mapDesignPrompt(spec, camera, assets, roomDoodle?.legend), '```'],
    '02-pixel': [`명령: \`python3 tools/map/pixel.py <에셋 폴더>\`. 선택한 컨셉을 ${spec.map.size.join('×')} 색상표로 줄입니다. 타일 한 칸이 픽셀 하나이며 팔레트에 맞춥니다. 쿼터뷰는 후보의 해시가 같으면 01 검사에서 찾은 마름모 상자를 다시 씁니다. 다시 찾을 때는 전체 테두리부터 보고, 뒤쪽이 가려졌으면 앞쪽 세 꼭짓점으로 맞춥니다. 자동 판독이 안 되면 컨셉 픽셀 기준 마름모 경계 상자를 \`--box X Y W H\`로 지정합니다. 스프라이트가 아니므로 03-clean·04-touch와 외곽선·부스러기 정리를 건너뜁니다. 색상표에서 가까운 재질을 골라 지형 칸을 함께 저장합니다. 타일셋이 없으면 팔레트 색을 지형으로 씁니다. needs_review로 멈추고 앱에서 사용자가 지형 칸을 확인하고 확정할 때까지 기다립니다.`],
    '05-map': ['명령: `python3 tools/map/map.py <에셋 폴더>`. 02에서 확정한 지형 칸을 바탕으로 쓰고 배치에서 고친 칸을 그 위에 적용합니다.',
      ...placement,
      ...((spec.map.wallSets?.length ?? 0) ? [`고른 벽 세트는 ${spec.map.wallSets?.join(', ')}입니다. 벽을 배치할 때 이 목록의 벽 세트를 사용합니다.`] : []),
      '첫 실행은 컨셉을 직접 보고 `--prop NAME X Y`를 필요한 수만큼 반복하거나 `--no-props`로 프롭이 없음을 명시합니다. 기존 배치에서 인자가 없으면 칠한 칸과 옮긴 프롭을 보존합니다. `--prop`은 프롭 목록 전체를 지정한 목록으로 교체하며 칸은 보존하고, `--no-props`는 모두 지웁니다. `--terrain X Y TERRAIN`을 반복해 지형 ID 또는 정확한 이름으로 칸을 바꿉니다. 각 실행은 추가·제거·유지한 프롭과 바꾼 칸 수를 알립니다. 이유만 있는 다시 요청도 이 명령으로 프롭이나 칸을 고칩니다. Python이 그림의 의미를 자동 인식하지 않습니다.',
      '모든 위치는 0부터 시작하는 타일 좌표입니다. 프롭 (X,Y)는 발판의 첫 칸이며 w×h 발판은 (X,Y)부터 (X+w-1,Y+h-1)까지 정확히 w×h칸을 덮습니다. 프롭의 기준점을 이 발판 투영 영역의 아래 중앙에 맞춥니다. 같은 규칙을 옆·탑다운·쿼터뷰에 씁니다.',
      '47장은 각 칸의 blob mask를 씁니다. 16장은 네 데이터 칸을 모은 모서리에 반 칸 옮긴 dual-grid로 그립니다. 쿼터뷰는 같은 2:1 마름모입니다. 경계를 잇는 재질 쌍의 타일셋이 없거나 세 재질 이상이 만나는 곳은 색 블록으로 남기고 표시합니다. 가짜 연결을 만들지 않습니다.',
      '결과: `map.json` {size, tileSize, terrain: [[재질 ID]], props: [{name,x,y}]}와 `map-preview.png`. 실제 타일과 프롭으로 그린 미리보기이며, 없으면 색 블록입니다. 그림과 Godot용 배치 초안만 제공합니다. Godot에서 실제 배치·충돌·동작 설정은 사용자가 합니다. needs_review로 멈추고 앱의 확정을 기다립니다.']
  }
  return { char: spec.char, steps: steps.map((step) => ({ step: step.id, title: step.label, file: step.file, outDir: step.outDir, gate: step.gate !== null,
    markdown: [`# ${step.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${step.outDir}/\`.`, `확인: ${step.gate ?? (step.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, '규칙: `docs/asset-production-guide.md`와 `tools/map/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.', '', ...(tasks[step.id] ?? []), ''].join('\n') })) }
}

export const REQUEST_BUILDERS: { [K in ReadyAssetKind]: (spec: SpecByKind[K], skeleton: SideSkeleton | null, steps: readonly StepDef[], camera: CameraView, assets?: MapAssets, quarter?: QuarterCharacterGeometry) => RequestSet } = {
  character: (spec, skeleton, steps, camera, _assets, quarter) => {
    if (skeleton === null) throw new Error('캐릭터 뼈대가 없습니다.')
    return characterRequests(spec, skeleton, steps, camera, quarter)
  },
  item: (spec, _skeleton, steps, camera) => itemRequests(spec, steps, camera),
  prop: (spec, _skeleton, steps, camera) => propRequests(spec, steps, camera),
  material: (spec, _skeleton, steps, camera) => materialRequests(spec, steps, camera),
  tileset: (spec, _skeleton, steps, camera) => tilesetRequests(spec, steps, camera),
  wall: (spec, _skeleton, steps) => wallRequests(spec, steps),
  map: (spec, _skeleton, steps, camera, assets) => mapRequests(spec, steps, camera, assets)
}

/** `steps`: the spec's own (requestSteps: a character without parts stops after 04) unless given. */
export function buildRequests(spec: SpecFile, skeleton: SideSkeleton | null, steps?: readonly StepDef[], camera: CameraView = 'side', assets?: MapAssets, quarter?: QuarterCharacterGeometry, roomDoodle?: { attachment: RoomDoodleAttachment; legend: RoomDoodleLegend }, scale?: WeaponScale): RequestSet {
  if (spec.kind === 'item' && scale) return itemRequests(spec, steps ?? requestSteps(spec), camera, scale)
  if (spec.kind === 'map' && roomDoodle) return mapRequests(spec, steps ?? requestSteps(spec), camera, assets, roomDoodle)
  const kind = kindOf(spec)
  // The discriminator selects the builder for this spec, including legacy characters.
  const build = REQUEST_BUILDERS[kind] as (spec: SpecFile, skeleton: SideSkeleton | null, steps: readonly StepDef[], camera: CameraView, assets?: MapAssets, quarter?: QuarterCharacterGeometry) => RequestSet
  return build(spec, skeleton, steps ?? requestSteps(spec), camera, assets, quarter)
}

export function buildManifest(set: RequestSet, createdAt: string, specSha256: string, view?: CameraView, tileSize?: number, sketchRefSha256?: string): ManifestFile {
  return {
    version: 1,
    char: set.char,
    createdAt,
    specSha256,
    ...(sketchRefSha256 === undefined ? {} : { sketchRefSha256 }),
    ...(view === undefined ? {} : { view }),
    ...(tileSize === undefined ? {} : { tileSize }),
    steps: set.steps.map((s) => ({ id: s.step, file: s.file, gate: s.gate, outDir: s.outDir }))
  }
}
