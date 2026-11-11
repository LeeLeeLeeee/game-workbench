// CharacterSpec aggregate = spec.json (architecture §1-4). The 3D skeleton lives inside it and changes only through
// replaceSkeleton; the side view the agent gets is computed from it (sideOf).
import { forSpec, type CharacterSpecFile, type Criteria, type ItemSettings, type ItemSpecFile, type PropSpecFile, type MaterialSpecFile, type TilesetSpecFile, type MapSpecFile, type PresetFile, type SpecByKind, type SpecFile } from './files'
import { isMapSettings, mapSizeProblem, type MapSettings } from './map'
import { isTilesetSettings, tilesetCanvas, tilesetMaterialProblem, tilesetMaterialsReady, tilesetSizeProblem, type TilesetSettings } from './tileset'
import { isMaterialSettings, type MaterialSettings } from './material'
import { isPropSettings, propCanvas, type PropSettings } from './prop'
import { ITEM_SIZES, type ReadyAssetKind } from './kinds'
import { projectSide, type SideSkeleton } from './projection'
import { fail, ok, type Problem, type Result } from './result'
import { validateSkeleton, type Skeleton } from './skeleton3d'
import { generateSkeleton, templateById, type TemplateId } from './templates'

export type CharacterSpec = CharacterSpecFile
export type ItemSpec = ItemSpecFile
export type PropSpec = PropSpecFile
export type MaterialSpec = MaterialSpecFile
export type TilesetSpec = TilesetSpecFile
export type MapSpec = MapSpecFile

/** Folder name; cannot start with `_`, so it never meets `_presets`. */
export const CHAR_NAME = /^[a-z][a-z0-9_]{1,31}$/
export const ASSET_NAME = CHAR_NAME

/** Where a new character starts: a template, or a saved skeleton (내 뼈대) by name. */
export type CharacterStart = { kind: 'template'; template: TemplateId } | { kind: 'preset'; name: string }
export type ItemStart = { kind: 'item'; item: ItemSettings }
export type PropStart = { kind: 'prop'; prop: PropSettings }
export type MaterialStart = { kind: 'material'; material: MaterialSettings }
export type TilesetStart = { kind: 'tileset'; tileset: TilesetSettings }
export type MapStart = { kind: 'map'; map: MapSettings }
export interface StartByKind {
  character: { kind: 'character'; start: CharacterStart }
  item: ItemStart
  prop: PropStart
  material: MaterialStart
  tileset: TilesetStart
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
  map: MapStart
}
export type AssetSetup = SetupByKind[ReadyAssetKind]

const NAME_PROBLEM: Problem = { field: 'char', message: '이름은 영어 소문자로 시작하고 소문자·숫자·밑줄(_)만 써서 2–32자로 짓습니다.' }
const START_PROBLEM: Problem = { field: 'skeleton', message: '모르는 뼈대입니다.' }
const COLOR = /^#[0-9a-f]{6}$/

export const sideOf = (spec: CharacterSpec): SideSkeleton => projectSide(spec.skeleton)

function startSkeleton(start: CharacterStart, presets: readonly PresetFile[]): Skeleton | null {
  if (start.kind === 'template') return templateById(start.template) === null ? null : generateSkeleton(start.template)
  const preset = presets.find((p) => p.name === start.name)
  if (preset === undefined) return null
  return { ...preset.skeleton, from: { template: preset.skeleton.from.template, preset: preset.name } }
}

/** presets: the readable 내 뼈대, for a preset start. */
export function newSpec(char: string, start: CharacterStart, createdAt: string, presets: readonly PresetFile[]): Result<CharacterSpec>
export function newSpec(char: string, start: ItemStart, createdAt: string, presets: readonly PresetFile[]): Result<ItemSpec>
export function newSpec(char: string, start: PropStart, createdAt: string, presets: readonly PresetFile[]): Result<PropSpec>
export function newSpec(char: string, start: MaterialStart, createdAt: string, presets: readonly PresetFile[]): Result<MaterialSpec>
export function newSpec(char: string, start: TilesetStart, createdAt: string, presets: readonly PresetFile[]): Result<TilesetSpec>
export function newSpec(char: string, start: MapStart, createdAt: string, presets: readonly PresetFile[]): Result<MapSpec>
export function newSpec(char: string, start: SpecStart, createdAt: string, presets: readonly PresetFile[]): Result<SpecFile>
export function newSpec(char: string, start: SpecStart, createdAt: string, presets: readonly PresetFile[]): Result<SpecFile> {
  if (!ASSET_NAME.test(char)) return fail([NAME_PROBLEM])
  const normalized = start.kind === 'template' || start.kind === 'preset' ? { kind: 'character' as const, start } : start
  // The normalized discriminator selects the matching start shape.
  const create = SPEC_STARTERS[normalized.kind] as (char: string, start: StartByKind[ReadyAssetKind], createdAt: string, presets: readonly PresetFile[]) => Result<SpecFile>
  return create(char, normalized, createdAt, presets)
}

function characterSpec(char: string, { start }: StartByKind['character'], createdAt: string, presets: readonly PresetFile[]): Result<CharacterSpec> {
  const skeleton = startSkeleton(start, presets)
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

export const SPEC_STARTERS: { [K in ReadyAssetKind]: (char: string, start: StartByKind[K], createdAt: string, presets: readonly PresetFile[]) => Result<SpecByKind[K]> } = {
  character: characterSpec,
  item: (char, { item }, createdAt) => {
    if (!ITEM_SIZES.includes(item.size) || typeof item.held !== 'boolean') return fail([{ field: 'item', message: '아이템 크기와 손에 드는지 정하세요.' }])
    return ok({ version: 1, kind: 'item', char, createdAt, item, criteria: defaultCriteria(item.size, item.size) })
  },
  prop: (char, { prop }, createdAt) => {
    if (!isPropSettings(prop)) return fail([{ field: 'prop', message: '차지하는 칸과 위쪽 여유를 정하세요.' }])
    const [cols, rows] = propCanvas(prop)
    return ok({ version: 1, kind: 'prop', char, createdAt, prop, criteria: defaultCriteria(cols, rows) })
  },
  material: (char, { material }, createdAt) => {
    if (!isMaterialSettings(material)) return fail([{ field: 'material', message: '반복 방향과 변형 수를 정하세요.' }])
    return ok({ version: 1, kind: 'material', char, createdAt, material, criteria: { ...defaultCriteria(material.tileSize * 2, material.tileSize * 2), outline: 'none' } })
  },
  tileset: (char, { tileset }, createdAt) => {
    if (!isTilesetSettings(tileset)) return fail([{ field: 'tileset', message: tilesetSizeProblem(tileset) ?? '두 재질과 경계 구성을 정하세요.' }])
    const problem = tilesetMaterialProblem(tileset)
    if (problem) return fail([{ field: 'tileset', message: problem }])
    const [cols, rows] = tilesetCanvas(tileset)
    return ok({ version: 1, kind: 'tileset', char, createdAt, tileset, criteria: { ...defaultCriteria(cols, rows), outline: 'none' } })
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
  const tileset = { ...settings, tileSize: spec.tileset.tileSize, view: spec.tileset.view }
  const [cols, rows] = tilesetCanvas(tileset)
  return ok({ ...spec, tileset, criteria: { ...spec.criteria, grid: { cols, rows } } })
}

export function replaceMap(spec: MapSpec, settings: MapSettings): Result<MapSpec> {
  if (!isMapSettings(settings)) return fail([{ field: 'map', message: mapSizeProblem(settings) ?? '맵 크기는 가로·세로 8–128칸으로 정하세요.' }])
  const map = { ...settings, tileSize: spec.map.tileSize, view: spec.map.view }
  return ok({ ...spec, map, criteria: { ...spec.criteria, grid: { cols: map.size[0], rows: map.size[1] }, description: map.description.trim() } })
}

/** A new 3D skeleton. A grid still at the old canvas (the default) follows the new canvas. */
export function replaceSkeleton(spec: CharacterSpec, skeleton: Skeleton): Result<CharacterSpec> {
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

export function setCriteria<T extends SpecFile>(spec: T, criteria: Criteria): Result<T> {
  // Each colour once: two unchanged grey swatches are one colour, and the 2–64 rule counts distinct colours.
  const colors = [...new Set(criteria.palette.colors.map((c) => c.trim().toLowerCase()))]
  const problems: Problem[] = []
  const { cols, rows } = criteria.grid
  const derived = spec.kind === 'map' ? spec.map.size : spec.kind === 'tileset' ? tilesetCanvas(spec.tileset) : spec.kind === 'material' ? [spec.material.tileSize * 2, spec.material.tileSize * 2] : spec.kind === 'prop' ? propCanvas(spec.prop) : null
  if (derived && (cols !== derived[0] || rows !== derived[1])) return fail([{ field: 'criteria.grid', message: spec.kind === 'map' ? '격자는 맵의 가로·세로 칸 수로 정합니다.' : spec.kind === 'tileset' ? '격자는 경계 구성과 한 칸 크기로 정합니다.' : spec.kind === 'material' ? '격자는 한 칸 크기의 두 배로 정합니다.' : '격자는 차지하는 칸과 위쪽 여유로 정합니다.' }])
  if ((spec.kind === 'material' || spec.kind === 'tileset' || spec.kind === 'map') && criteria.outline !== 'none') return fail([{ field: 'criteria.outline', message: spec.kind === 'map' ? '맵은 외곽선 없이 그립니다.' : '무늬는 외곽선 없이 그립니다.' }])
  if (!derived && ![cols, rows].every((n) => Number.isInteger(n) && n >= 16 && n <= 256)) {
    problems.push({ field: 'criteria.grid', message: '격자 칸 수는 16–256 사이 정수로 정합니다.' })
  }
  if (colors.length === 1 || colors.length > 64) problems.push({ field: 'criteria.palette', message: '팔레트는 2–64색으로 정합니다.' })
  const bad = colors.filter((c) => !COLOR.test(c))
  if (bad.length > 0) problems.push({ field: 'criteria.palette', message: `색은 #rrggbb 꼴로 적습니다: ${bad.join(', ')}` })
  if (spec.kind === 'map' && criteria.description.length > 2000) problems.push({ field: 'criteria.description', message: '맵 설명은 2000자 안으로 적으세요.' })
  if (problems.length > 0) return fail(problems)
  return ok({
    ...spec,
    ...(spec.kind === 'map' ? { map: { ...spec.map, description: criteria.description.trim() } } : {}),
    criteria: {
      ...criteria,
      palette: { file: criteria.palette.file, colors },
      description: criteria.description.trim(),
      equipment: spec.kind === 'material' || spec.kind === 'tileset' || spec.kind === 'map' ? [] : lines(criteria.equipment),
      mustKeep: lines(criteria.mustKeep)
    }
  })
}

/** What blocks 요청 저장. Empty = can save. */
function characterProblems(spec: CharacterSpec): Problem[] {
  const validation = validateSkeleton(spec.skeleton)
  return [...validation.broken, ...validation.notReady]
}

interface SpecFacts {
  label: string
  listLabel: string
  lockedMessage: string
  staleHint: string
  side: SideSkeleton | null
  problems: Problem[]
}

export const SPEC_FACTS: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => SpecFacts } = {
  character: (spec) => ({
    label: '캐릭터', listLabel: `캐릭터 · ${templateById(spec.skeleton.from.template)?.label ?? ''}`,
    lockedMessage: '에이전트가 시작한 뒤에는 뼈대와 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 뼈대나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: sideOf(spec), problems: characterProblems(spec)
  }),
  item: (spec) => ({
    label: '아이템', listLabel: `아이템 · ${spec.item.size}px`,
    lockedMessage: '에이전트가 시작한 뒤에는 크기와 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 크기나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  prop: (spec) => ({
    label: '프롭', listLabel: `프롭 · ${spec.prop.footprint.join('×')}칸`,
    lockedMessage: '에이전트가 시작한 뒤에는 크기와 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 크기나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  material: (spec) => ({
    label: '재질', listLabel: `재질 · ${spec.material.tileSize}px · ${spec.material.variants}종`,
    lockedMessage: '에이전트가 시작한 뒤에는 반복 방향과 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 반복 방향이나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: []
  }),
  tileset: (spec) => ({
    label: '타일셋', listLabel: `타일셋 · ${spec.tileset.tileSize}px · ${spec.tileset.layout}장`,
    lockedMessage: '에이전트가 시작한 뒤에는 두 재질과 기준을 바꿀 수 없습니다.',
    staleHint: '저장한 뒤 재질이나 기준이 바뀌었습니다. 요청을 다시 저장하세요.',
    side: null, problems: tilesetSizeProblem(spec.tileset) || !tilesetMaterialsReady(spec.tileset) ? [{ field: 'tileset', message: tilesetSizeProblem(spec.tileset) ?? tilesetMaterialProblem(spec.tileset) ?? '위와 아래 재질을 고르거나 설명하세요.' }] : []
  }),
  map: (spec) => ({
    label: '맵', listLabel: `맵 · ${spec.map.size.join('×')}칸`,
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
  return problems
}
