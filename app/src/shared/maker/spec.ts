import { isWallSettings, wallCanvas, WALL_SETTINGS_MESSAGE, type WallSettings } from './wall'
// CharacterSpec aggregate = spec.json (architecture §1-4). The 3D skeleton lives inside it and changes only through
// replaceSkeleton; the side view the agent gets is computed from it (sideOf).
import { ASSET_NAME, HEX_COLOR } from '../validators'
import { CHARACTER_VIEWS, WEAPON_MODES, forSpec, isLegCount, isStyleRef, type CharacterSpecFile, type CharacterCameraView, type Criteria, type ItemSettings, type MustKeep, type ItemSpecFile, type PropSpecFile, type MaterialSpecFile, type TilesetSpecFile, type WallSpecFile, type MapSpecFile, type PresetFile, type SpecByKind, type SpecFile, type SpecOptions } from './files'
import { isMapSettings, mapSizeProblem, type MapSettings } from './map'
import { isTilesetSettings, tilesetSampleCanvas, tilesetMaterialProblem, tilesetMaterialsReady, tilesetSizeProblem, type TilesetSettings } from './tileset'
import { isMaterialSettings, type MaterialSettings } from './material'
import { isPropSettings, propCanvas, type PropSettings } from './prop'
import { ITEM_SIZES, KIND_POLICY, kindOf, type ReadyAssetKind } from './kinds'
import { projectSide, type SideSkeleton } from './projection'
import { fail, ok, type Problem, type Result } from './result'
import { attachWeapon, detachWeapon, validateSkeleton, type Skeleton } from './skeleton3d'
import { wantsParts } from './steps'
import { generateSkeletonAtHeight, templateById, type TemplateId } from './templates'

const heldObjectPattern = /대검|단검|도끼|곡괭이|석궁|지팡이|마법봉|망치|철퇴|몽둥이|방패|(?:^|[^가-힣])(?!(?:검은|검정|창가|창문))(?:칼|검|창|활|총|낫|삽)(?=$|[^가-힣]|[은는이가을를과와로]|으로)|\b(?:weapon|sword|blade|dagger|axe|spear|staff|bow|club|hammer|mace|gun|rifle|shield|pickaxe|sickle|shovel|wand|crossbow)(?:s|es)?\b/i

export function heldObjectHint(description: string, equipment: readonly string[]): string | null {
  return [description, ...equipment].join('\n').match(heldObjectPattern)?.[0].trimStart().replace(/^[^가-힣a-z]+/i, '') ?? null
}

export function canSwapWeapon(skeleton: Skeleton): boolean {
  return skeleton.body === 'biped' && skeleton.bones.some((bone) => bone.group === 'arm' && bone.side === 'near')
}

const WEAPON_BODY_PROBLEM: Problem = { field: 'weapon', message: '바꿔 끼우는 무기는 가까운 쪽 팔이 있는 두 발 뼈대에서 고를 수 있습니다.' }
const WEAPON_BONE_PROBLEM: Problem = { field: 'weapon', message: '바꿔 끼우는 무기를 쓰려면 뼈대에서 무기를 떼세요.' }
const MADE_FOR_PROBLEM: Problem = { field: 'item.madeFor', message: '무기를 들 캐릭터를 고르고 손에 드는 물건으로 정하세요.' }

export type CharacterSpec = CharacterSpecFile
export type ItemSpec = ItemSpecFile
export type PropSpec = PropSpecFile
export type MaterialSpec = MaterialSpecFile
export type TilesetSpec = TilesetSpecFile
export type WallSpec = WallSpecFile
export type MapSpec = MapSpecFile

/** Folder name; cannot start with `_`, so it never meets `_presets`. */
export { ASSET_NAME, ASSET_NAME as CHAR_NAME } from '../validators'

/** Where a new character starts: a template, or a saved skeleton (내 뼈대) by name. */
export type CharacterStart = { kind: 'template'; template: TemplateId } | { kind: 'preset'; name: string }
export type ItemStart = { kind: 'item'; item: ItemSettings }
export type PropStart = { kind: 'prop'; prop: PropSettings }
export type MaterialStart = { kind: 'material'; material: MaterialSettings }
export type TilesetStart = { kind: 'tileset'; tileset: TilesetSettings }
export type WallStart = { kind: 'wall'; wall: WallSettings }
export type MapStart = { kind: 'map'; map: MapSettings }
export interface StartByKind {
  character: { kind: 'character'; start: CharacterStart }
  item: ItemStart
  prop: PropStart
  material: MaterialStart
  tileset: TilesetStart
  wall: WallStart
  map: MapStart
}
/** Template/preset starts remain readable for older callers. New callers name the asset kind separately. */
export type SpecStart = StartByKind[ReadyAssetKind] | CharacterStart
export interface SetupByKind {
  character: { kind: 'character'; skeleton: Skeleton }
  item: { kind: 'item'; item: ItemSettings }
  prop: PropStart
  material: MaterialStart
  tileset: TilesetStart
  wall: WallStart
  map: MapStart
}
export type AssetSetup = SetupByKind[ReadyAssetKind]

const NAME_PROBLEM: Problem = { field: 'char', message: '이름은 영어 소문자로 시작하고 소문자·숫자·밑줄(_)만 써서 2–32자로 짓습니다.' }
const START_PROBLEM: Problem = { field: 'skeleton', message: '모르는 뼈대입니다.' }

export const sideOf = (spec: CharacterSpec): SideSkeleton => projectSide(spec.skeleton)

function startSkeleton(start: CharacterStart, presets: readonly PresetFile[], humanHeight?: number): Skeleton | null {
  if (start.kind === 'template') return templateById(start.template) === null ? null : generateSkeletonAtHeight(start.template, humanHeight)
  const preset = presets.find((p) => p.name === start.name)
  if (preset === undefined) return null
  return { ...preset.skeleton, from: { template: preset.skeleton.from.template, preset: preset.name } }
}

/** presets: the readable 내 뼈대, for a preset start. */
export function newSpec(char: string, start: CharacterStart, createdAt: string, presets: readonly PresetFile[], humanHeight?: number): Result<CharacterSpec>
export function newSpec(char: string, start: ItemStart, createdAt: string, presets: readonly PresetFile[]): Result<ItemSpec>
export function newSpec(char: string, start: PropStart, createdAt: string, presets: readonly PresetFile[]): Result<PropSpec>
export function newSpec(char: string, start: MaterialStart, createdAt: string, presets: readonly PresetFile[]): Result<MaterialSpec>
export function newSpec(char: string, start: TilesetStart, createdAt: string, presets: readonly PresetFile[]): Result<TilesetSpec>
export function newSpec(char: string, start: MapStart, createdAt: string, presets: readonly PresetFile[]): Result<MapSpec>
export function newSpec(char: string, start: SpecStart, createdAt: string, presets: readonly PresetFile[], humanHeight?: number): Result<SpecFile>
export function newSpec(char: string, start: SpecStart, createdAt: string, presets: readonly PresetFile[], humanHeight?: number): Result<SpecFile> {
  if (!ASSET_NAME.test(char)) return fail([NAME_PROBLEM])
  const normalized = start.kind === 'template' || start.kind === 'preset' ? { kind: 'character' as const, start } : start
  // The normalized discriminator selects the matching start shape.
  const create = SPEC_STARTERS[normalized.kind] as (char: string, start: StartByKind[ReadyAssetKind], createdAt: string, presets: readonly PresetFile[], humanHeight?: number) => Result<SpecFile>
  return create(char, normalized, createdAt, presets, humanHeight)
}

function characterSpec(char: string, { start }: StartByKind['character'], createdAt: string, presets: readonly PresetFile[], humanHeight?: number): Result<CharacterSpec> {
  const skeleton = startSkeleton(start, presets, humanHeight)
  if (skeleton === null) return fail([START_PROBLEM])
  const { broken } = validateSkeleton(skeleton)
  if (broken.length > 0) return fail(broken)
  const [cols, rows] = projectSide(skeleton).canvas
  return ok({
    version: 1,
    kind: 'character',
    char,
    createdAt,
    skeleton,
    criteria: defaultCriteria(cols, rows)
  })
}

export const SPEC_STARTERS: { [K in ReadyAssetKind]: (char: string, start: StartByKind[K], createdAt: string, presets: readonly PresetFile[], humanHeight?: number) => Result<SpecByKind[K]> } = {
  character: characterSpec,
  item: (char, { item }, createdAt) => {
    if (!ITEM_SIZES.includes(item.size) || typeof item.held !== 'boolean') return fail([{ field: 'item', message: '아이템 크기와 손에 드는지 정하세요.' }])
    if (item.madeFor !== undefined && (!item.held || !isStyleRef(item.madeFor))) return fail([MADE_FOR_PROBLEM])
    return ok({ version: 1, kind: 'item', char, createdAt, item, criteria: defaultCriteria(item.size, item.size) })
  },
  prop: (char, { prop }, createdAt) => {
    if (!isPropSettings(prop)) return fail([{ field: 'prop', message: '차지하는 칸과 위쪽 여유를 정하세요.' }])
    const [cols, rows] = propCanvas(prop)
    return ok({ version: 1, kind: 'prop', char, createdAt, prop, criteria: defaultCriteria(cols, rows) })
  },
  material: (char, { material }, createdAt) => {
    if (!isMaterialSettings(material)) return fail([{ field: 'material', message: '반복 방향과 변형 수를 정하세요.' }])
    const settings = material.variants > 1 ? { ...material, variantSource: 'swatch' as const } : material
    return ok({ version: 1, kind: 'material', char, createdAt, material: settings, criteria: { ...defaultCriteria(material.tileSize * 2, material.tileSize * 2), outline: 'none' } })
  },
  tileset: (char, { tileset: settings }, createdAt) => {
    if (!isTilesetSettings(settings)) return fail([{ field: 'tileset', message: tilesetSizeProblem(settings) ?? '두 재질과 경계 구성을 정하세요.' }])
    const tileset: TilesetSettings = settings.layout === 47 ? { ...settings, variantPatch: true } : settings
    const problem = tilesetMaterialProblem(tileset)
    if (problem) return fail([{ field: 'tileset', message: problem }])
    const [cols, rows] = tilesetSampleCanvas(tileset)
    return ok({ version: 1, kind: 'tileset', char, createdAt, tileset, criteria: { ...defaultCriteria(cols, rows), outline: 'none' } })
  },
  wall: (char, { wall }, createdAt) => {
    if (!isWallSettings(wall)) return fail([{ field: 'wall', message: WALL_SETTINGS_MESSAGE }])
    return ok({ version: 1, kind: 'wall', char, createdAt, wall, criteria: { ...defaultCriteria(...wallCanvas(wall)), outline: 'none' } })
  },
  map: (char, { map }, createdAt) => {
    if (!isMapSettings(map)) return fail([{ field: 'map', message: mapSizeProblem(map) ?? '맵 크기는 가로·세로 8–128칸으로 정하세요.' }])
    return ok({ version: 1, kind: 'map', char, createdAt, map, criteria: { ...defaultCriteria(...map.size), outline: 'none', description: map.description.trim() } })
  }
}

function defaultCriteria(cols: number, rows: number): Criteria {
  return {
    grid: { cols, rows },
    palette: { file: null, colors: [] },
    light: 'top-left',
    outline: 'darkest',
    artStyle: null,
    description: '',
    equipment: [],
    mustKeep: []
  }
}

export function replaceItem(spec: ItemSpec, item: ItemSettings): Result<ItemSpec> {
  if (!ITEM_SIZES.includes(item.size)) return fail([{ field: 'item.size', message: '크기는 16, 24, 32, 48 중에서 고르세요.' }])
  if (typeof item.held !== 'boolean') return fail([{ field: 'item.held', message: '손에 드는 물건인지 고르세요.' }])
  if (item.madeFor !== undefined && (!item.held || !isStyleRef(item.madeFor))) return fail([MADE_FOR_PROBLEM])
  const followsSize = spec.criteria.grid.cols === spec.item.size && spec.criteria.grid.rows === spec.item.size
  return ok({ ...spec, item, criteria: followsSize ? { ...spec.criteria, grid: { cols: item.size, rows: item.size } } : spec.criteria })
}

export function replaceProp(spec: PropSpec, prop: PropSettings): Result<PropSpec> {
  if (!isPropSettings(prop)) return fail([{ field: 'prop', message: '차지하는 칸과 위쪽 여유를 정하세요.' }])
  // The creation-time camera, including its absence in old files, fixes the canvas formula.
  const snapshot = { ...prop }
  delete snapshot.view
  if (spec.prop.view !== undefined) snapshot.view = spec.prop.view
  const [cols, rows] = propCanvas(snapshot)
  return ok({ ...spec, prop: snapshot, criteria: { ...spec.criteria, grid: { cols, rows } } })
}

export function replaceMaterial(spec: MaterialSpec, material: MaterialSettings): Result<MaterialSpec> {
  if (!isMaterialSettings(material)) return fail([{ field: 'material', message: '반복 방향과 변형 수를 정하세요.' }])
  // Tile size and camera belong to the creation-time game settings.
  return ok({ ...spec, material: { ...spec.material, repeat: material.repeat, variants: material.variants } })
}

export function replaceTileset(spec: TilesetSpec, settings: TilesetSettings): Result<TilesetSpec> {
  if (!isTilesetSettings(settings)) return fail([{ field: 'tileset', message: tilesetSizeProblem(settings) ?? '두 재질과 경계 구성을 정하세요.' }])
  const sizeProblem = tilesetSizeProblem(spec.tileset)
  if (sizeProblem) return fail([{ field: 'tileset', message: sizeProblem }])
  const problem = tilesetMaterialProblem(settings)
  if (problem) return fail([{ field: 'tileset', message: problem }])
  const { layout, upper, lower } = settings
  const tileset: TilesetSettings = { layout, upper, lower, tileSize: spec.tileset.tileSize, view: spec.tileset.view }
  if (layout === 47 && (spec.tileset.layout !== layout || spec.tileset.variantPatch)) tileset.variantPatch = true
  const [cols, rows] = tilesetSampleCanvas(tileset)
  return ok({ ...spec, tileset, criteria: { ...spec.criteria, grid: { cols, rows } } })
}

export function replaceWall(spec: WallSpec, settings: WallSettings): Result<WallSpec> {
  if (!isWallSettings(settings)) return fail([{ field: 'wall', message: WALL_SETTINGS_MESSAGE }])
  const wall = { ...settings, tileSize: spec.wall.tileSize }
  const [cols, rows] = wallCanvas(wall)
  return ok({ ...spec, wall, criteria: { ...spec.criteria, grid: { cols, rows } } })
}

export function replaceMap(spec: MapSpec, settings: MapSettings): Result<MapSpec> {
  if (!isMapSettings(settings)) return fail([{ field: 'map', message: mapSizeProblem(settings) ?? '맵 크기는 가로·세로 8–128칸으로 정하세요.' }])
  const map = { ...settings, tileSize: spec.map.tileSize, view: spec.map.view }
  return ok({ ...spec, map, criteria: { ...spec.criteria, grid: { cols: map.size[0], rows: map.size[1] }, description: map.description.trim() } })
}

/** A new 3D skeleton. A grid still at the old canvas (the default) follows the new canvas. */
export function replaceSkeleton(spec: CharacterSpec, skeleton: Skeleton): Result<CharacterSpec> {
  if (spec.weapon === 'item' && !canSwapWeapon(skeleton)) return fail([WEAPON_BODY_PROBLEM])
  if (spec.weapon === 'item' && skeleton.bones.some((bone) => bone.group === 'weapon')) return fail([WEAPON_BONE_PROBLEM])
  const { broken } = validateSkeleton(skeleton)
  if (broken.length > 0) return fail(broken)
  const before = sideOf(spec).canvas
  const after = projectSide(skeleton).canvas
  const { grid } = spec.criteria
  const followsCanvas = grid.cols === before[0] && grid.rows === before[1]
  return ok({
    ...spec,
    skeleton,
    criteria: followsCanvas ? { ...spec.criteria, grid: { cols: after[0], rows: after[1] } } : spec.criteria
  })
}

const lines = (xs: string[]): string[] => xs.map((x) => x.trim()).filter((x) => x !== '')

/** 꼭 남길 디테일 as saved: trimmed text, empty ones dropped, the colour lowercase. */
const keepItems = (xs: MustKeep[]): MustKeep[] =>
  xs.map((x) => ({ text: x.text.trim(), color: x.color === null ? null : x.color.trim().toLowerCase() })).filter((x) => x.text !== '')

/** The 01 design's 보는 방향: a character with parts (or an old file without the choice) has a side skeleton, so 옆모습. */
export const characterView = (spec: Pick<CharacterSpecFile, 'parts' | 'view'>): CharacterCameraView => (wantsParts(spec) ? 'side' : spec.view ?? 'side')

export const CHARACTER_VIEW_LABELS: Record<CharacterCameraView, string> = { side: '옆모습', front: '정면', 'three-quarter': '3/4' }

/** Words in a description that name the other view (Korean and English). */
const VIEW_WORDS: Record<CharacterCameraView, RegExp> = {
  side: /3\s*\/\s*4|쿼터|정면|three[- ]quarters?|\bfront(?:[- ]facing|[- ]view)\b|\bfrom the front\b|\bfacing (?:the )?(?:front|viewer|camera)\b/i,
  front: /옆모습|3\s*\/\s*4|쿼터|three[- ]quarters?|\bside[- ]view\b|\bprofile view\b|\bin profile\b/i,
  'three-quarter': /정면|\bfront[- ](?:facing|view)\b|옆모습|\bside[- ]view\b|\bprofile view\b|\bin profile\b/i
}

/** A warning when the description names another view than the one chosen (the request still goes); null = they agree. */
export function viewConflict(description: string, view: CharacterCameraView): string | null {
  const found = VIEW_WORDS[view].exec(description)
  if (found === null) return null
  return `고른 방향은 ${CHARACTER_VIEW_LABELS[view]}인데 설명에 다른 방향(‘${found[0]}’)이 적혀 있습니다. 한쪽으로 맞추세요.`
}

/**
 * Saving a character's 꼭 남길 디테일: at least one of them names a colour from the request palette (the eyes, a gem …), so
 * the request asks for it and 02–04 can check it survived. null = fine.
 */
export function mustKeepProblem(spec: SpecFile): Problem | null {
  if (kindOf(spec) !== 'character') return null
  const { mustKeep, palette } = spec.criteria
  if (mustKeep.some((m) => m.color !== null && palette.colors.includes(m.color))) return null
  return { field: 'criteria.mustKeep', message: '캐릭터는 꼭 남길 디테일 하나 이상에 팔레트 색을 고릅니다 (예: 노란 눈 → 그 노란색).' }
}

/**
 * 부위로 움직일 캐릭터, 보는 방향 and 그림체 참고: a field given replaces the saved one, a field left out keeps it. Whether styleRef
 * names a registered asset of this game is the caller's to check (the game's files are not here).
 */
export function setOptions<T extends SpecFile>(spec: T, options: SpecOptions): Result<T> {
  const problems: Problem[] = []
  if (options.parts !== undefined && kindOf(spec) !== 'character') problems.push({ field: 'parts', message: '부위로 움직일지는 캐릭터만 고릅니다.' })
  else if (options.parts !== undefined && typeof options.parts !== 'boolean') problems.push({ field: 'parts', message: '부위로 움직일지 고르세요.' })
  if (options.legCount !== undefined && (!('skeleton' in spec) || (options.legCount !== null && !isLegCount(options.legCount)))) {
    problems.push({ field: 'legCount', message: '캐릭터의 다리 수를 0 이상의 정수로 적으세요.' })
  }
  if (options.agyCandidates !== undefined && (!('skeleton' in spec) || typeof options.agyCandidates !== 'boolean')) {
    problems.push({ field: 'agyCandidates', message: 'agy 후보는 캐릭터에서만 고릅니다.' })
  }
  if (options.directions !== undefined && (!('skeleton' in spec) ||
    (options.directions !== null && options.directions.set !== 'top-down' && options.directions.set !== 'quarter'))) {
    problems.push({ field: 'directions', message: '방향 세트는 위에서 보는 게임과 쿼터뷰 게임의 캐릭터에서 고릅니다.' })
  }
  if (options.view !== undefined && kindOf(spec) !== 'character') problems.push({ field: 'view', message: '보는 방향은 캐릭터만 고릅니다.' })
  else if (options.view !== undefined && !CHARACTER_VIEWS.includes(options.view)) problems.push({ field: 'view', message: '보는 방향은 옆모습이나 3/4에서 고르세요.' })
  if (options.styleRef !== undefined && options.styleRef !== null && !isStyleRef(options.styleRef)) problems.push({ field: 'styleRef', message: '그림체 참고는 이 게임에 등록한 에셋에서 고르세요.' })
  if (options.styleRef != null && spec.kind === 'wall') problems.push({ field: 'styleRef', message: '벽 세트는 회색 조각 틀과 조립 그림을 참고합니다.' })
  if (options.weapon !== undefined && (!('skeleton' in spec) || !WEAPON_MODES.includes(options.weapon))) problems.push({ field: 'weapon', message: '무기 방식은 캐릭터에서 고릅니다.' })
  if (options.weapon === 'item' && 'skeleton' in spec && !canSwapWeapon(spec.skeleton)) problems.push(WEAPON_BODY_PROBLEM)
  if (viewLocked(spec, options)) problems.push({ field: 'view', message: '부위로 움직일 캐릭터는 옆모습 뼈대로 움직이므로 옆모습으로 그립니다.' })
  if (problems.length > 0) return fail(problems)
  let next = spec
  if (options.weapon === 'item' && 'skeleton' in spec && spec.skeleton.bones.some((bone) => bone.group === 'weapon')) {
    const detached = detachWeapon(spec.skeleton)
    if (!detached.ok) return fail(detached.problems)
    const reshaped = replaceSkeleton(spec, detached.value)
    if (!reshaped.ok) return fail(reshaped.problems)
    next = { ...spec, ...reshaped.value }
  }
  if (options.weapon === 'part' && 'skeleton' in spec && !spec.skeleton.bones.some((bone) => bone.group === 'weapon')) {
    const attached = attachWeapon(spec.skeleton)
    if (!attached.ok) {
      const reason = attached.problems.map(({ message }) => message).join(' ')
      return fail([{ field: 'weapon', message: `무기 뼈를 붙이지 못했습니다. ${reason}` }])
    }
    const reshaped = replaceSkeleton({ ...spec, weapon: 'part' }, attached.value)
    if (!reshaped.ok) return fail(reshaped.problems)
    next = { ...spec, ...reshaped.value }
  }
  if (options.directions === null) {
    const cleared = { ...next }
    if ('skeleton' in cleared) delete cleared.directions
    next = cleared
  }
  return ok({
    ...next,
    ...(options.directions ? { directions: options.directions } : {}),
    ...(options.weapon === undefined ? {} : { weapon: options.weapon }),
    ...(options.parts === undefined ? {} : { parts: options.parts }),
    ...(options.legCount === undefined ? {} : { legCount: options.legCount }),
    ...(options.agyCandidates === undefined ? {} : { agyCandidates: options.agyCandidates }),
    ...(options.view === undefined ? {} : { view: options.view }),
    ...(options.styleRef === undefined ? {} : { styleRef: options.styleRef })
  })
}

/** The side skeleton for a character with parts requires a side view. */
function viewLocked(spec: SpecFile, options: SpecOptions): boolean {
  if (!('skeleton' in spec)) return false
  return (options.view ?? spec.view ?? 'side') !== 'side' && wantsParts({ parts: options.parts ?? spec.parts })
}

export function setCriteria<T extends SpecFile>(spec: T, criteria: Criteria): Result<T> {
  // Each colour once: two unchanged grey swatches are one colour, and the 2–64 rule counts distinct colours.
  const colors = [...new Set(criteria.palette.colors.map((c) => c.trim().toLowerCase()))]
  const problems: Problem[] = []
  const { cols, rows } = criteria.grid
  const derived = spec.kind === 'map' ? spec.map.size : spec.kind === 'tileset' ? tilesetSampleCanvas(spec.tileset) : spec.kind === 'material' ? [spec.material.tileSize * 2, spec.material.tileSize * 2] : spec.kind === 'prop' ? propCanvas(spec.prop) : null
  const policy = KIND_POLICY[kindOf(spec)]
  if (derived && (cols !== derived[0] || rows !== derived[1])) return fail([{ field: 'criteria.grid', message: policy.gridRule ?? '' }])
  if (policy.noOutline !== null && criteria.outline !== 'none') return fail([{ field: 'criteria.outline', message: policy.noOutline }])
  if (!derived && ![cols, rows].every((n) => Number.isInteger(n) && n >= 16 && n <= 256)) {
    problems.push({ field: 'criteria.grid', message: '격자 칸 수는 16–256 사이 정수로 정합니다.' })
  }
  if (colors.length === 1 || colors.length > 64) problems.push({ field: 'criteria.palette', message: '팔레트는 2–64색으로 정합니다.' })
  const bad = colors.filter((c) => !HEX_COLOR.test(c))
  if (bad.length > 0) problems.push({ field: 'criteria.palette', message: `색은 #rrggbb 꼴로 적습니다: ${bad.join(', ')}` })
  const limit = policy.descriptionLimit
  if (limit !== null && criteria.description.length > limit.max) problems.push({ field: 'criteria.description', message: limit.message })
  const badKeep = keepItems(criteria.mustKeep).flatMap((m) => (m.color === null || HEX_COLOR.test(m.color) ? [] : [m.color]))
  if (badKeep.length > 0) problems.push({ field: 'criteria.mustKeep', message: `꼭 남길 디테일의 색은 #rrggbb 꼴로 적습니다: ${badKeep.join(', ')}` })
  if (problems.length > 0) return fail(problems)
  return ok({
    ...spec,
    ...(spec.kind === 'map' ? { map: { ...spec.map, description: criteria.description.trim() } } : {}),
    criteria: {
      ...criteria,
      palette: { file: criteria.palette.file, colors, ...(criteria.palette.fromDesign ? { fromDesign: true } : {}) },
      description: criteria.description.trim(),
      equipment: policy.usesEquipment ? lines(criteria.equipment) : [],
      mustKeep: keepItems(criteria.mustKeep)
    }
  })
}

/** What blocks 요청 저장. Empty = can save. */
function characterProblems(spec: CharacterSpec): Problem[] {
  const validation = validateSkeleton(spec.skeleton)
  return [...validation.broken, ...validation.notReady,
    ...(spec.weapon === 'item' && !canSwapWeapon(spec.skeleton) ? [WEAPON_BODY_PROBLEM] : []),
    ...(spec.weapon === 'item' && spec.skeleton.bones.some((bone) => bone.group === 'weapon') ? [WEAPON_BONE_PROBLEM] : [])]
}

interface SpecFacts {
  label: string
  lockedMessage: string
  staleHint: string
  side: SideSkeleton | null
  problems: Problem[]
}

export const SPEC_FACTS: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => SpecFacts } = {
  character: (spec) => ({
    label: '캐릭터',
    lockedMessage: '에이전트가 시작한 뒤에는 뼈대와 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 뼈대나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: sideOf(spec), problems: characterProblems(spec)
  }),
  item: (spec) => ({
    label: '아이템',
    lockedMessage: '에이전트가 시작한 뒤에는 크기와 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 크기나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  prop: (spec) => ({
    label: '프롭',
    lockedMessage: '에이전트가 시작한 뒤에는 크기와 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 크기나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  material: (spec) => ({
    label: '재질',
    lockedMessage: '에이전트가 시작한 뒤에는 반복 방향과 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 반복 방향이나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  tileset: (spec) => ({
    label: '타일셋',
    lockedMessage: '에이전트가 시작한 뒤에는 두 재질과 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 재질이나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: tilesetSizeProblem(spec.tileset) || !tilesetMaterialsReady(spec.tileset) ? [{ field: 'tileset', message: tilesetSizeProblem(spec.tileset) ?? tilesetMaterialProblem(spec.tileset) ?? '위와 아래 재질을 고르거나 설명하세요.' }] : []
  }),
  wall: () => ({
    label: '벽 세트',
    lockedMessage: '에이전트가 시작한 뒤에는 벽 구성과 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 벽 구성이나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  map: (spec) => ({
    label: '맵',
    lockedMessage: '에이전트가 시작한 뒤에는 맵 구성과 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 맵 구성이나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  })
}

export const specFacts = (spec: SpecFile): SpecFacts => forSpec(spec, SPEC_FACTS)

export function sendProblems(spec: SpecFile): Problem[] {
  const facts = specFacts(spec)
  const problems: Problem[] = [...facts.problems]
  if (spec.criteria.description.trim() === '') problems.push({ field: 'criteria.description', message: `${facts.label} 설명을 한 줄 이상 적습니다.` })
  if (spec.criteria.palette.colors.length < 2) problems.push({ field: 'criteria.palette', message: '팔레트를 정합니다.' })
  // A colour taken out of the palette after it was picked: the prompt would ask for a colour it forbids.
  for (const m of spec.criteria.mustKeep) {
    if (m.color !== null && !spec.criteria.palette.colors.includes(m.color)) problems.push({ field: 'criteria.mustKeep', message: `꼭 남길 디테일 ‘${m.text}’의 색이 팔레트에 없습니다 (${m.color}). 팔레트 색에서 다시 고르세요.` })
  }
  return problems
}
