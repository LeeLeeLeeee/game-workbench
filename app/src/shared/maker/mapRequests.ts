// Room requests: one markdown per step, written to requests/ when the user presses 요청 저장. Rooms are the only
// assets made here; characters, items, props, materials, tilesets and walls are made in aixel.
import type { RoomDoodleAttachment, RoomDoodleLegend } from './roomDoodle'
import { artStylePrompt } from './artStyles'
import type { ManifestFile, MustKeep, SpecFile } from './files'
import type { CameraView } from './kinds'
import type { MapSpec } from './spec'
import type { MapAssets, MapSettings } from './map'
import { requestSteps, type StepDef, type StepId } from './steps'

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

/** A 꼭 남길 디테일 in a request: `yellow eyes (#e8c45a)`, or the text alone without a colour. */
export const mustKeepText = (item: MustKeep): string => (item.color === null ? item.text : `${item.text} (${item.color})`)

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

export function subjectLine(spec: SpecFile): string {
  const { description, equipment } = spec.criteria
  return `SUBJECT: ${description}${equipment.length > 0 ? ` Equipment: ${equipment.join('; ')}.` : ''}`
}

export function keepLine(spec: SpecFile): string {
  const { mustKeep } = spec.criteria
  return `KEEP: ${mustKeep.length > 0 ? `every one of these details stays readable, drawn with deliberate clusters of logical pixels: ${mustKeep.map(mustKeepText).join('; ')}. ` : ''}Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.`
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
    `PROPS: ${props.join('; ') || 'Illustrate a few location-specific landmarks and small details near the edges as references for future props'}. Use these by description, in the same camera and scale.`,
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
      '콘셉트나 설명에 쓰임이 분명한 소품만 놓습니다. 나루의 짐을 호박단지로 대신하지 않습니다. 소품을 놓을 때는 tools/map/steps/05-map.md의 「소품을 놓고 한 화면씩 보기」를 따릅니다. --preview로 05-map/try.png를 보고 한 번 다듬은 뒤 --preview 없이 전체 명령을 실행합니다.',
      '소품이 없으면 콘셉트에 보이는 것부터 큰 것 하나, 중간 둘, 작은 둘 정도를 제안합니다. 이미 놓았다면 --preview가 알려 준 모자란 크기나 빈 화면에 필요한 것만 제안합니다. 장식 후보 위치도 봅니다. 배치 명령에 --suggest-prop 크기(큰/중간/작은) "이름" 바닥가로 바닥세로 위쪽여유 "놓을 곳과 모양, 색"을 반복합니다. 상세 규칙은 05-map.md를 따릅니다.',
      '첫 실행은 컨셉을 직접 보고 `--prop NAME X Y`를 필요한 수만큼 반복하거나 `--no-props`로 프롭이 없음을 명시합니다. 기존 배치에서 인자가 없으면 칠한 칸과 옮긴 프롭을 보존합니다. `--prop`과 `--scaled-prop NAME X Y 정수배율`은 함께 프롭 목록 전체를 지정한 목록으로 교체하며 칸은 보존하고, `--no-props`는 모두 지웁니다. `--terrain X Y TERRAIN`을 반복해 지형 ID 또는 정확한 이름으로 칸을 바꿉니다. 각 실행은 추가·제거·유지한 프롭과 바꾼 칸 수를 알립니다. 이유만 있는 다시 요청도 이 명령으로 프롭이나 칸을 고칩니다. Python이 그림의 의미를 자동 인식하지 않습니다.',
      '모든 위치는 0부터 시작하는 타일 좌표입니다. 프롭 (X,Y)는 발판의 첫 칸이며 w×h 발판은 (X,Y)부터 (X+w-1,Y+h-1)까지 정확히 w×h칸을 덮습니다. 프롭의 기준점을 이 발판 투영 영역의 아래 중앙에 맞춥니다. 같은 규칙을 옆·탑다운·쿼터뷰에 씁니다.',
      '47장은 각 칸의 blob mask를 씁니다. 16장은 네 데이터 칸을 모은 모서리에 반 칸 옮긴 dual-grid로 그립니다. 쿼터뷰는 같은 2:1 마름모입니다. 경계를 잇는 재질 쌍의 타일셋이 없거나 세 재질 이상이 만나는 곳은 색 블록으로 남기고 표시합니다. 가짜 연결을 만들지 않습니다.',
      '결과: `map.json` {size, tileSize, terrain: [[재질 ID]], props: [{name,x,y}]}와 `map-preview.png`. 실제 타일과 프롭으로 그린 미리보기이며, 없으면 색 블록입니다. 그림과 Godot용 배치 초안만 제공합니다. Godot에서 실제 배치·충돌·동작 설정은 사용자가 합니다. needs_review로 멈추고 앱의 확정을 기다립니다.']
  }
  return { char: spec.char, steps: steps.map((step) => ({ step: step.id, title: step.label, file: step.file, outDir: step.outDir, gate: step.gate !== null,
    markdown: [`# ${step.label} · ${spec.char}`, '', `에셋 폴더: \`art/make/${spec.char}/\`. 결과 폴더: \`${step.outDir}/\`.`, `확인: ${step.gate ?? (step.pick ? '디자인 후보 선택' : '검사를 통과하면 다음 단계')}`, '규칙: `docs/asset-production-guide.md`와 `tools/map/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.', '', ...(tasks[step.id] ?? []), ''].join('\n') })) }
}

/** `steps`: the room's own (requestSteps) unless given. */
export function buildRequests(spec: MapSpec, camera: CameraView = 'side', assets?: MapAssets, roomDoodle?: { attachment: RoomDoodleAttachment; legend: RoomDoodleLegend }, steps?: readonly StepDef[]): RequestSet {
  return mapRequests(spec, steps ?? requestSteps(spec), camera, assets, roomDoodle)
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
