import { type WallSettings } from './wall'
// spec.json rules (architecture §1-4). Only rooms are made and changed here; the other kinds are read from old make folders.
// An old character keeps its 3D skeleton, and its side view is computed from it (sideOf).
import { ASSET_NAME, HEX_COLOR } from '../validators'
import { forSpec, type CharacterSpecFile, type Criteria, type ItemSettings, type MustKeep, type ItemSpecFile, type PropSpecFile, type MaterialSpecFile, type TilesetSpecFile, type WallSpecFile, type MapSpecFile, type SpecByKind, type SpecFile } from './files'
import { isMapSettings, mapSizeProblem, type MapSettings } from './map'
import { tilesetSampleCanvas, tilesetMaterialProblem, tilesetMaterialsReady, tilesetSizeProblem, type TilesetSettings } from './tileset'
import { type MaterialSettings } from './material'
import { propCanvas, type PropSettings } from './prop'
import { KIND_POLICY, kindOf, type ReadyAssetKind } from './kinds'
import { projectSide, type SideSkeleton } from './projection'
import { fail, ok, type Problem, type Result } from './result'
import { validateSkeleton, type Skeleton } from './skeleton3d'
import type { TemplateId } from './templates'

function canSwapWeapon(skeleton: Skeleton): boolean {
  return skeleton.body === 'biped' && skeleton.bones.some((bone) => bone.group === 'arm' && bone.side === 'near')
}

const WEAPON_BODY_PROBLEM: Problem = { field: 'weapon', message: '바꿔 끼우는 무기는 가까운 쪽 팔이 있는 두 발 뼈대에서 고를 수 있습니다.' }
const WEAPON_BONE_PROBLEM: Problem = { field: 'weapon', message: '바꿔 끼우는 무기를 쓰려면 뼈대에서 무기를 떼세요.' }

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
/** Includes older start shapes so the IPC boundary can reject them explicitly. */
export type SpecStart = StartByKind[ReadyAssetKind] | CharacterStart
export type AssetSetup = MapStart

const NAME_PROBLEM: Problem = { field: 'char', message: '이름은 영어 소문자로 시작하고 소문자·숫자·밑줄(_)만 써서 2–32자로 짓습니다.' }

export const sideOf = (spec: CharacterSpec): SideSkeleton => projectSide(spec.skeleton)

export function newSpec(char: string, { map }: MapStart, createdAt: string): Result<MapSpec> {
  if (!ASSET_NAME.test(char)) return fail([NAME_PROBLEM])
  if (!isMapSettings(map)) return fail([{ field: 'map', message: mapSizeProblem(map) ?? '맵 크기는 가로·세로 8–128칸으로 정하세요.' }])
  const [cols, rows] = map.size
  return ok({
    version: 1, kind: 'map', char, createdAt, map,
    criteria: {
      grid: { cols, rows },
      palette: { file: null, colors: [] },
      light: 'top-left',
      outline: 'none',
      artStyle: null,
      description: map.description.trim(),
      equipment: [],
      mustKeep: []
    }
  })
}

export function replaceMap(spec: MapSpec, settings: MapSettings): Result<MapSpec> {
  if (!isMapSettings(settings)) return fail([{ field: 'map', message: mapSizeProblem(settings) ?? '맵 크기는 가로·세로 8–128칸으로 정하세요.' }])
  const map = { ...settings, tileSize: spec.map.tileSize, view: spec.map.view }
  return ok({ ...spec, map, criteria: { ...spec.criteria, grid: { cols: map.size[0], rows: map.size[1] }, description: map.description.trim() } })
}

const lines = (xs: string[]): string[] => xs.map((x) => x.trim()).filter((x) => x !== '')

/** 꼭 남길 디테일 as saved: trimmed text, empty ones dropped, the colour lowercase. */
const keepItems = (xs: MustKeep[]): MustKeep[] =>
  xs.map((x) => ({ text: x.text.trim(), color: x.color === null ? null : x.color.trim().toLowerCase() })).filter((x) => x.text !== '')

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
    label: '소품',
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
