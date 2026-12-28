import type { StepId } from './steps'
// Asset kinds and the game's view (docs/asset-kinds-plan.md): 새 에셋 picks a kind first, and every kind follows the
// same request → 01–04 steps with its own setup and last step.

export type AssetKind = 'character' | 'item' | 'prop' | 'material' | 'tileset' | 'wall' | 'map'
export const ITEM_SIZES = [8, 16, 24, 32, 48, 64] as const
export type ItemSize = (typeof ITEM_SIZES)[number]

export interface KindCard {
  id: AssetKind
  label: string
  /** One line of examples under the card. */
  examples: string
  /** Can be made now; the others show 다음에 만듭니다. */
  ready: boolean
}

export const ASSET_KINDS = [
  { id: 'character', label: '캐릭터', examples: '고블린, 기사, 동물', ready: true },
  { id: 'item', label: '아이템', examples: '칼, 물약, 열쇠', ready: true },
  { id: 'prop', label: '소품', examples: '나무, 돌, 상자, 집', ready: true },
  { id: 'material', label: '재질', examples: '철판, 천, 풀, 돌바닥', ready: true },
  { id: 'tileset', label: '타일셋', examples: '풀↔흙 경계, 벽', ready: true },
  { id: 'wall', label: '벽 세트', examples: '석벽, 목재 벽, 서가 벽', ready: true },
  { id: 'map', label: '방', examples: '마을, 숲', ready: true }
] as const satisfies readonly KindCard[]

export type ReadyAssetKind = Extract<(typeof ASSET_KINDS)[number], { ready: true }>['id']
export const READY_ASSET_KINDS: readonly ReadyAssetKind[] = ASSET_KINDS.filter((k) => k.ready).map((k) => k.id)
export const isReadyAssetKind = (value: unknown): value is ReadyAssetKind => READY_ASSET_KINDS.some((kind) => kind === value)

export interface AssetIds {
  drafts: string[]
  registered: { name: string; kind: ReadyAssetKind }[]
}

/** A remake keeps the registered folder's exact name and kind. Other collisions are case-insensitive. */
export function assetIdTaken(ids: AssetIds, name: string, remakeKind?: ReadyAssetKind): boolean {
  const lower = name.toLowerCase()
  return ids.drafts.some((draft) => draft.toLowerCase() === lower)
    || ids.registered.some((asset) => asset.name.toLowerCase() === lower && (asset.name !== name || asset.kind !== remakeKind))
}

/** Old specs without a kind are characters. */
export const kindOf = (spec: { kind?: ReadyAssetKind }): ReadyAssetKind => spec.kind ?? 'character'

/** The kinds whose design and conversion are pictures of a single asset. */
export const singlePixelArt = (kind: ReadyAssetKind): boolean => kind === 'character' || kind === 'item' || kind === 'prop'

/** What differs between the ready kinds in their spec and their record, looked up instead of comparing kinds. */
export interface KindPolicy {
  /** Made on the game's tile size (자세히 정하기's 한 칸 크기). */
  readonly usesGameTileSize: boolean
  /** Why an outline is refused (drawn without one); null when the kind takes one. */
  readonly noOutline: string | null
  /** 장비·소품 lines belong to it (a pattern or a map has none). */
  readonly usesEquipment: boolean
  /** The criteria description's limit and what to say past it; null = no limit. */
  readonly descriptionLimit: { max: number; message: string } | null
  /** What to say when the grid is not the one the kind derives (null: the grid is chosen). */
  readonly gridRule: string | null
  /** The finishing step only this kind has, by which an old manifest without a spec kind is recognised. */
  readonly finishStepId: StepId | null
}

const PATTERN_OUTLINE = '무늬는 외곽선 없이 그립니다.'
export const KIND_POLICY: Readonly<Record<ReadyAssetKind, KindPolicy>> = {
  character: { usesGameTileSize: false, noOutline: null, usesEquipment: true, descriptionLimit: null, gridRule: null, finishStepId: null },
  item: { usesGameTileSize: false, noOutline: null, usesEquipment: true, descriptionLimit: null, gridRule: null, finishStepId: '05-item' },
  prop: { usesGameTileSize: true, noOutline: null, usesEquipment: true, descriptionLimit: null, gridRule: '격자는 차지하는 칸과 위쪽 여유로 정합니다.', finishStepId: '05-prop' },
  material: { usesGameTileSize: true, noOutline: PATTERN_OUTLINE, usesEquipment: false, descriptionLimit: null, gridRule: '격자는 한 칸 크기의 두 배로 정합니다.', finishStepId: '05-material' },
  tileset: { usesGameTileSize: true, noOutline: PATTERN_OUTLINE, usesEquipment: false, descriptionLimit: null, gridRule: '격자는 경계 구성과 한 칸 크기로 정합니다.', finishStepId: '05-tileset' },
  wall: { usesGameTileSize: true, noOutline: '벽 조각은 외곽선 없이 그립니다.', usesEquipment: false, descriptionLimit: null, gridRule: '격자는 벽 높이와 조각 구성으로 정합니다.', finishStepId: '05-wall' },
  map: { usesGameTileSize: true, noOutline: '맵은 외곽선 없이 그립니다.', usesEquipment: false, descriptionLimit: { max: 2000, message: '맵 설명은 2000자 안으로 적으세요.' }, gridRule: '격자는 맵의 가로·세로 칸 수로 정합니다.', finishStepId: '05-map' }
}

/** One view per game: its assets are drawn from the same camera. */
export type CameraView = 'side' | 'top-down' | 'quarter'

export const CAMERA_VIEWS: readonly { id: CameraView; label: string; note: string }[] = [
  { id: 'side', label: '옆모습', note: '2D 횡스크롤' },
  { id: 'top-down', label: '탑다운', note: '위에서 비스듬히 · 2D RPG' },
  { id: 'quarter', label: '쿼터뷰', note: '2.5D · 아이소메트릭' }
]

export const CAMERA_VIEW_IDS: readonly CameraView[] = CAMERA_VIEWS.map((v) => v.id)

/** <game>/art/make/_game.json — the app's; the agent reads the view from it. */
export interface GameMakeFile {
  version: 1
  view: CameraView
  tileSize?: number
  characterHeightRatio?: number
  smoothHeight?: number
  floorThickness?: number
}

export const DEFAULT_TILE_SIZE = 16
export const validFloorThickness = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 64
export const validTileSize = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 8 && value <= 64
export const hasOddQuarterTileSize = (view: unknown, tileSize: number): boolean => view === 'quarter' && tileSize % 2 !== 0
export const QUARTER_TILE_SIZE_MESSAGE = '쿼터뷰의 한 칸 크기는 짝수로 정하세요.'

export const validCharacterHeightRatio = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && Number.isSafeInteger(value * 4)
export const TEMPLATE_HUMAN_HEIGHT = 64
export const SMALL_CHARACTER_HEIGHT_NOTICE = '키가 작으면 부위를 움직일 때 관절 이음이 벌어질 수 있습니다. aixel의 회전 점검 단계에서 확인하세요.'
export const formatHeightRatio = (height: number, tileSize: number): string =>
  `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(height / tileSize)}배`
export function heightDifference(height: number, reference: number, label: string): string {
  const difference = Math.round((height - reference) * 10) / 10
  if (difference === 0) return `${label}과 같음`
  return `${label}보다 ${Math.abs(difference)}px ${difference > 0 ? '큼' : '작음'}`
}
export const evenCharacterHeight = (height: number): number => Math.round(height / 2) * 2
/** Only the dot biped template is limited by the 256px drawing. */
export const gameReferenceHeight = (make: Pick<GameMakeFile, 'tileSize' | 'characterHeightRatio' | 'smoothHeight'>, smooth = true): number => {
  if (smooth && make.smoothHeight !== undefined) return make.smoothHeight
  return make.characterHeightRatio === undefined ? TEMPLATE_HUMAN_HEIGHT : evenCharacterHeight((make.tileSize ?? DEFAULT_TILE_SIZE) * make.characterHeightRatio)
}
// The smallest biped's joints must fit in separate pixels and the largest must fit in a 256px drawing.
export const MAX_HUMAN_HEIGHT = 113.75
export const validHumanHeight = (height: unknown): height is number => typeof height === 'number' && height >= 12 && height <= MAX_HUMAN_HEIGHT

export function characterHeightProblem(tileSize: number, ratio: number): string | null {
  if (!validCharacterHeightRatio(ratio)) return '캐릭터 기준 키는 0.25배 단위의 양수로 정하세요.'
  return validHumanHeight(tileSize * ratio) ? null : '사람 기준 키가 12–113.75px가 되도록 배수를 정하세요.'
}

/** A game without _game.json: the side view, which every character so far was drawn in. */
export const DEFAULT_GAME_MAKE: GameMakeFile = { version: 1, view: 'side' }

export const isCharacter = (asset: { kind?: ReadyAssetKind }): boolean => (asset.kind ?? 'character') === 'character'
