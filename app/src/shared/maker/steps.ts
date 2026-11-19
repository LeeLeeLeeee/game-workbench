// Definitions of supported steps. A saved manifest owns the order; STEPS is for new requests.
import type { CharacterSpecFile, SpecFile } from './files'
import { kindOf, type ReadyAssetKind } from './kinds'

export type StepId = '01-design' | '02-pixel' | '03-clean' | '04-touch' | '05-joints' | '06-parts' | '05-item' | '05-prop' | '05-material' | '05-tileset' | '05-map'
export type StepState = 'pending' | 'running' | 'needs_review' | 'done' | 'failed'
export type FixType = 'joints' | 'cells' | 'grip' | 'prop' | 'material' | 'tileset' | 'map'
/**
 * Why a step failed (status.json `cause`, written by the agent's tools): design = the picture cannot be converted (blank,
 * opaque background, no grid, bad ratio); size = it does not fit the canvas at the requested height; tool = a tool broke.
 */
export type FailureCause = 'design' | 'size' | 'tool'
export const FAILURE_CAUSES: readonly FailureCause[] = ['design', 'size', 'tool']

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

const FIX_TEXT: Record<FixType, { fixLabel: string | null; unsentMessage: string | null }> = {
  joints: { fixLabel: '이 위치로 다시 요청', unsentMessage: '바꾼 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  cells: { fixLabel: null, unsentMessage: null },
  grip: { fixLabel: '이 잡는 점으로 다시 요청', unsentMessage: '옮긴 잡는 점을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  prop: { fixLabel: '이 위치와 영역으로 다시 요청', unsentMessage: '옮긴 위치와 영역을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  tileset: { fixLabel: '표시한 타일 다시 요청', unsentMessage: '표시한 타일을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  material: { fixLabel: '표시한 이음새 다시 요청', unsentMessage: '표시한 이음새를 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' },
  map: { fixLabel: '이 배치로 다시 요청', unsentMessage: '칠한 지형과 옮긴 프롭을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.' }
}

const step = (id: StepId, label: string, gate: string | null = null, pick = false, fix: FixType | null = null, redoNote: string | null = null): StepDef => ({
  id,
  label: `${id.slice(0, 2)} ${label}`,
  gate,
  pick,
  file: `requests/${id}.md`,
  outDir: id,
  fix,
  localRedo: fix !== null,
  redoNote,
  fixLabel: fix === null ? null : FIX_TEXT[fix].fixLabel,
  unsentMessage: fix === null ? null : FIX_TEXT[fix].unsentMessage
})

const PICTURE_REDO = { step: '04-touch' as const, checks: ['fits', 'palette', 'alpha', 'outlineGaps'], task: '그림 검사를 통과하지 못했습니다. 픽셀 그림을 다시 요청하세요' }
/** A size or tool failure of 02 reruns 02 with the same chosen candidate; a design failure goes back to 01. */
const CONVERSION_CAUSES = (what: string): Partial<Record<FailureCause, FailureRoute>> => ({
  size: { step: '02-pixel', task: `${what} 크기를 캔버스에 맞추지 못했습니다. 진단을 보고 같은 디자인으로 다시 요청하거나 다른 후보를 고르세요` },
  tool: { step: '02-pixel', task: `${what} 변환 도구가 실패했습니다. 진단을 보고 같은 디자인으로 다시 요청하세요` }
})

export const STEPS: readonly StepDef[] = [
  step('01-design', '디자인', null, true),
  { ...step('02-pixel', '픽셀로 옮기기'), failureRedo: { step: '01-design', task: '픽셀로 옮길 수 없는 디자인입니다. 디자인을 다시 요청하세요', causes: CONVERSION_CAUSES('픽셀 그림') } },
  step('03-clean', '자동 정리'),
  step('04-touch', '손질', '픽셀 그림'),
  step('05-joints', '관절 맞추기', '관절', false, 'joints', '관절과 뒤의 부위를 다시 합니다.'),
  // 2026-11-18: parts are for posing the asset later, so rotation checks only inform; a recombined picture that is not
  // the confirmed one (or an Aseprite file that is not) blocks the confirm.
  { ...step('06-parts', '부위 나누기·저장', '부위', false, 'cells', '부위를 다시 합니다.'), confirmChecks: ['recompose', 'aseprite'], confirmMessage: '나눈 부위를 합친 그림이 확정한 원본과 다릅니다. 부위를 다시 요청하세요.' }
]

/** A character not requested as 부위로 움직일 캐릭터 (spec.parts false): it is finished once its pixel picture is confirmed. */
export const PICTURE_STEPS: readonly StepDef[] = STEPS.slice(0, 4)
export const ITEM_STEPS: readonly StepDef[] = [...STEPS.slice(0, 4), { ...step('05-item', '아이템 저장', '마무리', false, 'grip', '마무리를 다시 합니다.'), failureRedo: PICTURE_REDO }]
export const PROP_STEPS: readonly StepDef[] = [...STEPS.slice(0, 4), { ...step('05-prop', '프롭 저장', '마무리', false, 'prop', '마무리를 다시 합니다.'), failureRedo: PICTURE_REDO }]
export const MATERIAL_STEPS: readonly StepDef[] = [
  ...STEPS.slice(0, 4).map((s) => s.id === '04-touch' ? { ...s, confirmChecks: ['fits', 'palette', 'alpha'], confirmMessage: '크기·색·빈 칸 검사를 통과한 뒤 확정하세요.' } : s),
  {
    ...step('05-material', '재질 저장', '마무리', false, 'material', '확정한 픽셀 그림을 보존하고 이음새와 변형을 다시 만듭니다.'),
    confirmChecks: 'all',
    confirmMessage: '크기·색·빈 칸·변형·가장자리 검사를 통과한 뒤 확정하세요.',
    confirmReason: { check: 'seams', legacyFail: true, caption: '이음새 실패가 있습니다. 그대로 확정하려면 이유를 적어 주세요.', message: '이음새 실패를 그대로 확정할 이유를 적어 주세요 (200자 이내).' },
    failureRedo: { ...PICTURE_REDO, checks: ['confirmedPicture'] },
    reviewTask: '이음새와 변형을 확인하세요. 이음새만 실패했다면 이유를 적고 확정하거나 다시 요청하세요'
  }
]
export const TILESET_STEPS: readonly StepDef[] = [
  ...MATERIAL_STEPS.slice(0, 4),
  {
    ...step('05-tileset', '타일셋 저장', '마무리', false, 'tileset', '확정한 픽셀 그림을 보존하고 타일의 경계를 다시 다듬습니다.'),
    confirmChecks: 'all', confirmMessage: '크기·색·빈 칸·경계 검사를 통과한 뒤 확정하세요.',
    confirmReason: { check: 'neighbours', legacyFail: true, caption: '이웃 경계 실패가 있습니다. 그대로 확정하려면 이유를 적어 주세요.', message: '이웃 경계 실패를 그대로 확정할 이유를 적어 주세요 (200자 이내).' },
    failureRedo: { ...PICTURE_REDO, checks: ['confirmedPicture'] },
    reviewTask: '검사 결과를 확인하세요. 이웃 경계만 실패했다면 이유를 적고 확정하거나 고칠 타일을 보내세요'
  }
]
export const MAP_STEPS: readonly StepDef[] = [
  STEPS[0],
  { ...step('02-pixel', '칸 색상표'), failureRedo: { step: '01-design', task: '칸 색상표를 만들 수 없는 컨셉입니다. 디자인을 다시 요청하세요', causes: CONVERSION_CAUSES('칸 색상표') } },
  { ...step('05-map', '배치 초안', '배치 초안', false, 'map', '칠한 칸과 옮긴 프롭을 보존합니다. 에이전트가 적은 이유에 맞춰 프롭이나 칸을 바꿉니다.'), confirmChecks: 'all', confirmMessage: '크기·지형·프롭 검사를 통과한 뒤 확정하세요.', reviewTaskChecks: ['inputs'], reviewTask: '고른 타일셋·프롭이 제작 뒤 바뀌었습니다. 다시 요청하면 바뀐 에셋으로 다시 만듭니다.' }
]
export const KIND_STEPS: Readonly<Record<ReadyAssetKind, readonly StepDef[]>> = { character: STEPS, item: ITEM_STEPS, prop: PROP_STEPS, material: MATERIAL_STEPS, tileset: TILESET_STEPS, map: MAP_STEPS }
export const SUPPORTED_STEP_ORDERS = [...Object.values(KIND_STEPS), PICTURE_STEPS]

/** The old one-step joints-and-parts request (05-split): its files are refused with OLD_REQUEST, never read as steps. */
export const OLD_SPLIT_STEP = '05-split'
export const OLD_REQUEST = '옛 요청은 더 이상 지원하지 않습니다.'

/** A character spec without `parts` (made before it existed) keeps its joints and parts. */
export const wantsParts = (spec: Pick<CharacterSpecFile, 'parts'>): boolean => spec.parts !== false

/** The steps a new request for this spec lists in its manifest. */
export function requestSteps(spec: SpecFile): readonly StepDef[] {
  if ((spec.kind === undefined || spec.kind === 'character') && !wantsParts(spec)) return PICTURE_STEPS
  return KIND_STEPS[kindOf(spec)]
}

const definitions = SUPPORTED_STEP_ORDERS.flat()
export const ALL_STEPS: readonly StepDef[] = definitions.filter((s, i) => definitions.findIndex((def) => def.id === s.id) === i)
export const ALL_STEP_IDS: readonly StepId[] = ALL_STEPS.map((s) => s.id)

export const STEP_IDS: readonly StepId[] = STEPS.map((s) => s.id)

export const STEP_STATES: readonly StepState[] = ['pending', 'running', 'needs_review', 'done', 'failed']

export const STATE_LABELS: Readonly<Record<StepState, string>> = {
  pending: '대기',
  running: '진행 중',
  needs_review: '확인 필요',
  done: '완료',
  failed: '실패'
}

export function stepById(id: StepId, kind?: ReadyAssetKind): StepDef {
  return (kind === undefined ? ALL_STEPS : [...KIND_STEPS[kind], ...ALL_STEPS]).find((s) => s.id === id) as StepDef
}
