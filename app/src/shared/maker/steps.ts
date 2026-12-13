// Definitions of supported steps. A saved manifest owns the order; STEPS is for new requests.
import type { CharacterSpecFile, SpecFile } from './files'
import rules from '../rules/workflowRules.json'
import { kindOf, type ReadyAssetKind } from './kinds'

export type StepId = '01-design' | '02-pixel' | '03-clean' | '04-touch' | '05-joints' | '06-parts' | '05-item' | '06-poses' | '07-directions' | '05-prop' | '05-material' | '05-tileset' | '05-wall' | '05-map'
export type StepState = 'pending' | 'running' | 'needs_review' | 'done' | 'failed'
export type FixType = 'joints' | 'cells' | 'grip' | 'poses' | 'prop' | 'material' | 'tileset' | 'map'
/**
 * Why a step failed (status.json `cause`, written by the agent's tools): design = the picture cannot be converted (blank,
 * opaque background, no grid, bad ratio); size = it does not fit the canvas at the requested height; tool = a tool broke.
 */
export type FailureCause = 'design' | 'size' | 'tool'
export const FAILURE_CAUSES: readonly FailureCause[] = rules.causes as readonly FailureCause[]

/** Where a failed step is asked again from, and what the user is told. */
export interface FailureRoute {
  step: StepId
  task: string
}

export interface StepDef {
  id: StepId
  /** '01 디자인'. */
  label: string
  /** What the user confirms here ('기준 그림'); null when the step does not stop for a confirm. */
  gate: string | null
  /** Allows candidate approval: normally 2 or more; tilesets also review their single sample. */
  pick: boolean
  /** Request file, relative to the character folder. */
  file: string
  /** Output folder, relative to the character folder. */
  outDir: string
  fix: FixType | null
  /** A local redo keeps the confirmed picture; earlier steps reset everything after them. */
  localRedo: boolean
  redoNote: string | null
  fixLabel: string | null
  unsentMessage: string | null
  confirmChecks?: readonly string[] | 'all'
  confirmMessage?: string
  confirmReason?: { check: string; caption: string; message: string; legacyFail?: boolean }
  /** `causes`: a recorded cause that sends the redo elsewhere; a missing or other cause uses `step`. */
  failureRedo?: FailureRoute & { checks?: readonly string[]; causes?: Partial<Record<FailureCause, FailureRoute>> }
  reviewTask?: string
  reviewTaskChecks?: readonly string[]
}

export const PROP_LIGHT_FIX_LABEL = '이 위치, 영역, 빛으로 다시 요청'

const FIX_TEXT: Record<FixType, { fixLabel: string | null; unsentMessage: string | null }> = {
  joints: { fixLabel: '옮긴 관절 위치로 다시 요청', unsentMessage: '바꾼 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  cells: { fixLabel: null, unsentMessage: null },
  grip: { fixLabel: '이 잡는 점으로 다시 요청', unsentMessage: '옮긴 잡는 점을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  poses: { fixLabel: '옮긴 잡는 점으로 다시 요청', unsentMessage: '옮긴 잡는 점을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  prop: { fixLabel: '이 위치와 영역으로 다시 요청', unsentMessage: '옮긴 위치와 영역을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  tileset: { fixLabel: '표시한 타일 다시 요청', unsentMessage: '표시한 타일을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  material: { fixLabel: '표시한 이음새 다시 요청', unsentMessage: '표시한 이음새를 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  map: { fixLabel: '이 배치로 다시 요청', unsentMessage: '칠한 지형과 옮긴 프롭을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' }
}

interface StepRule {
  fix?: FixType
  local?: boolean
  gateChecks?: StepDef['confirmChecks']
  kindGates?: Partial<Record<ReadyAssetKind, readonly string[]>>
  pictureChecks?: 'picture' | readonly string[]
}
const STEP_RULES = rules.stepRules as Readonly<Record<StepId, StepRule>>

/** A step label as the user reads it: 「칸 색상표」, without the step number agents' request files keep (「02 칸 색상표」). */
export const stepName = (label: string): string => label.replace(/^\d\d /, '')

function step(id: StepId, label: string, gate: string | null = null, pick = false, redoNote: string | null = null): StepDef {
  const rule = STEP_RULES[id]
  const fix = rule.fix ?? null
  return {
    id,
    label: `${id.slice(0, 2)} ${label}`,
    gate,
    pick,
    file: `requests/${id}.md`,
    outDir: id,
    fix,
    localRedo: rule.local ?? false,
    redoNote,
    fixLabel: fix === null ? null : FIX_TEXT[fix].fixLabel,
    unsentMessage: fix === null ? null : FIX_TEXT[fix].unsentMessage,
    ...(rule.gateChecks === undefined ? {} : { confirmChecks: rule.gateChecks })
  }
}

function pictureRedo(id: StepId): StepDef['failureRedo'] {
  const checks = STEP_RULES[id].pictureChecks
  return { step: '04-touch', checks: checks === 'picture' ? rules.pictureChecks : checks, task: '그림 검사를 통과하지 못했습니다. 픽셀 그림을 다시 요청하세요' }
}

/** A size or tool failure of 02 reruns 02 with the same chosen candidate; a design failure goes back to 01. */
const CONVERSION_CAUSES = (what: string): Partial<Record<FailureCause, FailureRoute>> => ({
  size: { step: '02-pixel', task: `${what}을 정한 크기에 맞추지 못했습니다. 아래 ‘에이전트 진단’을 보고 같은 디자인으로 다시 요청하거나 다른 후보를 고르세요` },
  tool: { step: '02-pixel', task: `${what} 변환 도구가 실패했습니다. 진단을 보고 같은 디자인으로 다시 요청하세요` }
})

const STEP_DEFS: Readonly<Record<StepId, StepDef>> = {
  '01-design': step('01-design', '디자인', null, true),
  '02-pixel': { ...step('02-pixel', '픽셀로 옮기기'), failureRedo: { step: '01-design', task: '픽셀로 옮길 수 없는 디자인입니다. 디자인을 다시 요청하세요', causes: CONVERSION_CAUSES('픽셀 그림') } },
  '03-clean': step('03-clean', '자동 정리'),
  '04-touch': step('04-touch', '손질', '픽셀 그림'),
  '05-joints': step('05-joints', '관절 맞추기', '관절', false, '관절과 뒤의 부위를 다시 합니다.'),
  // Rotation checks only inform. Recomposition and the Aseprite file block confirmation.
  '06-parts': {
    ...step('06-parts', '부위 나누기·저장', '부위', false, '부위를 다시 합니다.'),
    confirmMessage: '나눈 부위를 합친 그림이 기준 그림과 다릅니다. 부위를 다시 요청하세요.'
  },
  '05-item': { ...step('05-item', '아이템 저장', '마무리', false, '마무리를 다시 합니다.'), failureRedo: pictureRedo('05-item') },
  '06-poses': {
    ...step('06-poses', '무기 자세', '무기 자세', false, '확정한 아이콘을 보존하고 네 자세를 다시 만듭니다.'),
    confirmMessage: rules.stepRules['06-poses'].gateMessage
  },
  '07-directions': {
    ...step('07-directions', '방향 만들기', '방향 그림', false, '확정한 기준 그림을 보존하고 방향 그림을 다시 만듭니다.'),
    confirmMessage: rules.stepRules['07-directions'].gateMessage
  },
  '05-prop': { ...step('05-prop', '프롭 저장', '마무리', false, '마무리를 다시 합니다.'), failureRedo: pictureRedo('05-prop') },
  '05-material': {
    ...step('05-material', '재질 저장', '마무리', false, '확정한 픽셀 그림을 보존하고 이음새와 변형을 다시 만듭니다.'),
    confirmMessage: '크기·색·빈 칸·변형·가장자리 검사를 통과한 뒤 확정하세요.',
    confirmReason: { check: rules.stepRules['05-material'].reasonCheck, legacyFail: rules.stepRules['05-material'].reasonLegacyFail,
      caption: '이음새 실패가 있습니다. 그대로 확정하려면 이유를 적어 주세요.', message: '이음새 실패를 그대로 확정할 이유를 적어 주세요.' },
    failureRedo: pictureRedo('05-material'),
    reviewTask: '이음새와 변형을 확인하세요. 이음새만 실패했다면 이유를 적고 확정하거나 다시 요청하세요'
  },
  '05-tileset': {
    ...step('05-tileset', '타일셋 저장', '마무리', false, '확정한 픽셀 그림을 보존하고 타일의 경계를 다시 다듬습니다.'),
    confirmMessage: '크기·색·빈 칸·경계 검사를 통과한 뒤 확정하세요.',
    confirmReason: { check: rules.stepRules['05-tileset'].reasonCheck, legacyFail: rules.stepRules['05-tileset'].reasonLegacyFail,
      caption: '이웃 경계 실패가 있습니다. 그대로 확정하려면 이유를 적어 주세요.', message: '이웃 경계 실패를 그대로 확정할 이유를 적어 주세요.' },
    failureRedo: pictureRedo('05-tileset'),
    reviewTask: '검사 결과를 확인하세요. 이웃 경계만 실패했다면 이유를 적고 확정하거나 고칠 타일을 보내세요'
  },
  '05-wall': {
    ...step('05-wall', '벽 세트 저장', '마무리', false, '확정한 픽셀 그림으로 벽 조각을 다시 자릅니다.'),
    confirmMessage: '크기·색·윤곽·이음·Aseprite 검사를 통과한 뒤 확정하세요.',
    failureRedo: pictureRedo('05-wall'),
    reviewTask: '견본 방에서 벽의 이음과 인물 가림을 확인하세요'
  },
  '05-map': {
    ...step('05-map', '배치 초안', '배치 초안', false, '칠한 칸과 옮긴 프롭을 보존합니다. 에이전트가 적은 이유에 맞춰 프롭이나 칸을 바꿉니다.'),
    confirmMessage: '크기·지형·프롭 검사를 통과한 뒤 확정하세요.',
    reviewTaskChecks: ['inputs'], reviewTask: '고른 타일셋·프롭이 제작 뒤 바뀌었습니다. 다시 요청하면 바뀐 에셋으로 다시 만듭니다.'
  }
}
const MAP_PIXEL = {
  ...step('02-pixel', '칸 색상표', '칸 색상표'),
  confirmChecks: rules.stepRules['02-pixel'].kindGates.map,
  confirmMessage: '크기·색·빈 칸 검사를 통과한 뒤 확정하세요.',
  reviewTask: '고른 디자인과 지형 칸을 비교하고 칸 색상표를 확정하세요',
  failureRedo: { step: '01-design' as const, task: '칸 색상표를 만들 수 없는 디자인입니다. 디자인을 다시 요청하세요', causes: CONVERSION_CAUSES('칸 색상표') }
}

function stepsFor(kind: ReadyAssetKind): readonly StepDef[] {
  return (rules.kindSteps[kind] as readonly StepId[]).map((id) => {
    if (kind === 'map' && id === '02-pixel') return MAP_PIXEL
    const checks = STEP_RULES[id].kindGates?.[kind]
    if (checks === undefined) return STEP_DEFS[id]
    return { ...STEP_DEFS[id], confirmChecks: checks, confirmMessage: '크기·색·빈 칸 검사를 통과한 뒤 확정하세요.' }
  })
}

export const STEPS = stepsFor('character')
/** A character not requested as 부위로 움직일 캐릭터 (spec.parts false): it is finished once its pixel picture is confirmed. */
export const PICTURE_STEPS: readonly StepDef[] = (rules.pictureSteps as readonly StepId[]).map((id) => STEP_DEFS[id])
const PARTS_DIRECTION_STEPS = (rules.partsDirectionSteps as readonly StepId[]).map(id => STEP_DEFS[id])
const PICTURE_DIRECTION_STEPS = (rules.pictureDirectionSteps as readonly StepId[]).map(id => STEP_DEFS[id])
export const ITEM_STEPS = stepsFor('item')
export const WEAPON_ITEM_STEPS = (rules.weaponItemSteps as readonly StepId[]).map((id) => STEP_DEFS[id])
export const PROP_STEPS = stepsFor('prop')
export const MATERIAL_STEPS = stepsFor('material')
export const TILESET_STEPS = stepsFor('tileset')
export const WALL_STEPS = stepsFor('wall')
export const MAP_STEPS = stepsFor('map')
/** Rooms created in the editor begin directly at placement. */
export const ROOM_STEPS: readonly StepDef[] = (rules.roomSteps as readonly StepId[]).map((id) => STEP_DEFS[id])
export const KIND_STEPS: Readonly<Record<ReadyAssetKind, readonly StepDef[]>> = { character: STEPS, item: ITEM_STEPS, prop: PROP_STEPS, material: MATERIAL_STEPS, tileset: TILESET_STEPS, wall: WALL_STEPS, map: MAP_STEPS }
export const SUPPORTED_STEP_ORDERS = [...Object.values(KIND_STEPS), PICTURE_STEPS, PARTS_DIRECTION_STEPS, PICTURE_DIRECTION_STEPS, WEAPON_ITEM_STEPS, ROOM_STEPS]

/** The old one-step joints-and-parts request (05-split): its files are refused with OLD_REQUEST, never read as steps. */
export const OLD_SPLIT_STEP = rules.retiredSteps[0]
export const OLD_REQUEST = '예전 방식으로 만든 요청이라 이어서 할 수 없습니다.'

/** A character spec without `parts` (made before it existed) keeps its joints and parts. */
export const wantsParts = (spec: Pick<CharacterSpecFile, 'parts'>): boolean => spec.parts !== false

export const QUARTER_PARTS_MESSAGE = '쿼터뷰 캐릭터는 그림까지만 만들 수 있습니다. 관절·부위 만들기를 끄세요.'

/** The steps a new request for this spec lists in its manifest. */
export function requestSteps(spec: SpecFile): readonly StepDef[] {
  if ('skeleton' in spec) {
    if (spec.directions) return wantsParts(spec) ? PARTS_DIRECTION_STEPS : PICTURE_DIRECTION_STEPS
    if (!wantsParts(spec)) return PICTURE_STEPS
  }
  if (spec.kind === 'item' && spec.item.madeFor !== undefined) return WEAPON_ITEM_STEPS
  return KIND_STEPS[kindOf(spec)]
}

const definitions = SUPPORTED_STEP_ORDERS.flat()
export const ALL_STEPS: readonly StepDef[] = definitions.filter((s, i) => definitions.findIndex((def) => def.id === s.id) === i)
export const ALL_STEP_IDS: readonly StepId[] = ALL_STEPS.map((s) => s.id)

export const STEP_IDS: readonly StepId[] = STEPS.map((s) => s.id)

export const STEP_STATES: readonly StepState[] = ['pending', 'running', 'needs_review', 'done', 'failed']

export function stepById(id: StepId, kind?: ReadyAssetKind): StepDef {
  return (kind === undefined ? ALL_STEPS : [...KIND_STEPS[kind], ...ALL_STEPS]).find((s) => s.id === id) as StepDef
}
