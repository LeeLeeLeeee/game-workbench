import { AssetRoleSelect } from './AssetRoleSelect'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { AIXEL_ASEPRITE_BLOCK, isAssetFps } from '../../shared/assetsStatus'
import type { AgentTarget, AutoRun } from '../../shared/agents'
import { queuePositionLabel } from '../../shared/agents'
import { AIXEL_MOTION_BLOCK, DIRECTION_LABELS, animationMotionTitle, characterMotionSummary, directionPicture, directionReference, isBasePicture, missingMotionDirectionsNotice, type AnimationRequest, type AnimationView } from '../../shared/animation'
import type { MakerAttachment } from '../../shared/contracts/maker'
import type { DirectionId } from '../../shared/contracts/assets'
import type { CharacterListView, CharacterView, MotionView, WeaponItem } from '../../shared/types'
import { errorText, isEditableTarget, positiveInt } from '../input'
import { AixelNewVersionLink, useAixelNotices } from './aixel/entry'
import { Button, Keycap, ReviewLayout, ReviewListContext, ScreenHeader, Spinner, useHelp, useNarrow, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import { RunBatchAction, useRunBatch } from '../ui/RunBatch'
import { controlTarget, decisionKeyIgnored } from '../ui/decisionKeys'
import { ASSET_KINDS } from '../../shared/maker/kinds'
import { AsepriteButton } from './AsepriteButton'
import { RenameDialog } from './maker/MakerActions'
import { AnimationJobView, AnimationRequestForm, REQUEST_HELP, RequestRecord, useAnimationJobs, useAnimationRequest } from './AnimationPanel'
import { directionRequest } from './directionRequest'
import { STATIC_HELP, StaticProps, StaticReadBar, StaticStage, StaticViewBar, useStaticState, type StaticView } from './StaticAssetPreview'
import { useAssetOverview } from './home/AssetsHome'
import type { NewAssetSeed } from './home/NewAsset'
import { NewRoomForm, RoomEditor, type RoomAssetRequest } from './maker/RoomEditor'
import { useSheetBitmap } from './sprite'
import { AutoChecks, visibleAssetChecks } from './player/AutoChecks'
import { NONE, highlightPixels, type Highlight } from './player/highlight'
import { LightCard } from './player/LightCard'
import { PaletteCard } from './player/PaletteCard'
import { PlayerReadBar, PlayerViewBar, SpriteStage, characterMotionLabel, compareOptions, scaleOptions, type Compare } from './player/SpritePlayer'
import { EquipmentPanel, useEquipment } from './equipment/EquipmentPanel'
import { ItemCombatCard } from './equipment/ItemCombatCard'
import { useNormalLighting } from './player/useNormalLighting'
import { effectKindsFor, effectTargetFile, effectTargetKey } from '../../shared/assetEffects'
import { selectShaderEffects } from '../../shared/effectShader'
import { EffectClockRead, EffectReadout, EffectSpriteStage, EffectStaticStage, EffectViewControls, ViewTabs } from './effects/EffectStage'
import { useEffectClock } from './effects/effectClock'
import { useAssetEffects } from './effects/useAssetEffects'
import { useEffectMaterial } from './effects/useEffectMaterial'
import { materialStatus } from './effects/materialStatus'
import { EffectPanel, MaterialBox } from './effects/EffectPanel'
import './assets.css'
import './asset-sheet.css'

interface DirectionBatchGroup {
  motion: string
  requests: (AnimationRequest & { direction: DirectionId })[]
  reasons: string[]
}

function DirectionBatch({ gameId, asset, groups, reload }: {
  gameId: string; asset: string; groups: DirectionBatchGroup[]; reload: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [snapshot, setSnapshot] = useState<DirectionBatchGroup[]>([])
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState('')
  const count = groups.reduce((sum, group) => sum + group.requests.length, 0)
  const requests = snapshot.flatMap(group => group.requests)
  const send = async () => {
    dialog.current?.close()
    setSending(true)
    setResult('')
    let created = 0
    const failures: string[] = []
    for (const request of requests) {
      let reason: string
      try {
        const reply = await window.wb.animationCreate(gameId, asset, request)
        if (reply.ok) { created++; continue }
        reason = reply.message
      } catch (error) { reason = errorText(error) }
      failures.push(`${DIRECTION_LABELS[request.direction]} 실패: ${reason}`)
      if (reason === '중단된 에셋 등록을 먼저 복구하세요.') break
    }
    await reload()
    setResult([`${created}건 요청함`, ...failures].join(' · '))
    setSending(false)
  }
  return <div className="as-direction-batch">
    <div>
      {(sending || count >= 2) && <Button variant="text" disabled={sending} onClick={() => {
        setSnapshot(groups)
        dialog.current?.showModal()
      }}>빠진 방향 모두 요청 ({sending ? requests.length : count}건)</Button>}
    </div>
    <p role="status" className="caption" title={result}>{result}</p>
    <dialog ref={dialog} className="mk-manage-dialog" aria-labelledby={title} onKeyDown={event => event.stopPropagation()}>
      <form onSubmit={event => { event.preventDefault(); void send() }}>
        <h2 id={title}>빠진 방향 모두 요청</h2>
        <ul>
          {snapshot.flatMap(({ motion, requests, reasons }) => [
            ...(requests.length ? [<li key={`${motion}-targets`}>{motion} · {requests.map(request => DIRECTION_LABELS[request.direction]).join(', ')}</li>] : []),
            ...reasons.map(reason => <li key={`${motion}-${reason}`}>{motion} · {reason}. 목록에서 하나씩 요청하세요.</li>)
          ])}
        </ul>
        <p className="caption">에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.</p>
        <footer className="mk-manage-footer">
          <Button onClick={() => dialog.current?.close()}>취소</Button>
          <Button type="submit" variant="primary">{requests.length}건 요청</Button>
        </footer>
      </form>
    </dialog>
  </div>
}

function AnimationRunBatch({ gameId, asset, jobs, reload }: {
  gameId: string; asset: string; jobs: AnimationView[]; reload: () => Promise<void>
}) {
  const targets = jobs.filter(job => job.state === 'requested' && !job.stale && !job.superseded &&
    !job.running && job.queued === undefined && job.lastRun === undefined)
    .map((job): AgentTarget => ({ kind: 'animation', gameId, asset, id: job.spec.id }))
  const batch = useRunBatch(gameId, targets, reload)
  return <div className="as-list-group as-run-batch">
    <h2 className="as-list-head">새 동작 {jobs.length}</h2>
    <RunBatchAction count={targets.length} {...batch} />
  </div>
}

function isLightHandle(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.lightHandle !== undefined
}

/** A frame cell or the 재생 button: parts of the player, which leave Space to it (2차 V1 decision). */
function playerControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.as-frame, .as-play') !== null
}

/** Keys typed in the 새 동작 요청 form (its chips, checkboxes) belong to it, not to the stage. */
function inRequestForm(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.as-request') !== null
}

export interface AssetLocation { name: string; motion: string; frame: number }
export type RequestMotion = (character: string, motionName: string) => void

interface AssetsTabProps {
  initialLocation?: AssetLocation | null
  initialRequestMotion?: string
  onRequestOpened: () => void
  registrationMigrated?: boolean
  onGym: (location: AssetLocation) => void
  gameId: string
  /** Character to open first (restored last location); falls back to the first one. */
  initialCharacter: string | null
  onOpenSettings: (tab?: 'palette') => void
  onLibrary: () => void
  onNewRoomAsset?: (request: RoomAssetRequest) => void
  backLabel?: string
  initialRoomTool?: RoomAssetRequest['tool']
  /** Opens the make page of an asset made in this game (관절·부위 다시 요청). */
  onMake?: (char: string, registered?: boolean) => void
  onNew: (seed: NewAssetSeed) => void
  /** aixel에서 가져오기 at one aixel asset (새 판 알림). */
  onAixelImport?: (assetId: string | null) => void
}

function pickCharacter(list: CharacterListView, wanted: string | null): string | null {
  if (wanted && list.characters.some((c) => c.name === wanted)) return wanted
  return list.characters[0]?.name ?? null
}

function patchMotion(view: CharacterView | null, name: string, patch: (m: MotionView) => MotionView): CharacterView | null {
  if (!view) return view
  return { ...view, motions: view.motions.map((m) => (m.name === name ? patch(m) : m)) }
}

export function AttachmentAction({ gameId, asset, onOpen }: { gameId: string; asset: string; onOpen: () => void }) {
  const [attachment, setAttachment] = useState<MakerAttachment | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Only the latest read's failure: a later read that works takes it away (붙이기's own failure stays in `error`). */
  const [readError, setReadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [selected, setSelected] = useState('')
  useEffect(() => {
    let revision = 0
    let lastRun = ''
    let alive = true
    const load = async () => {
      const request = ++revision
      try {
        const next = await window.wb.makerAttachment(gameId, asset)
        if (alive && request === revision) { setAttachment(next); setReadError(null) }
      } catch {
        if (alive && request === revision) {
          setAttachment(null)
          setReadError('붙일 수 있는지 확인하지 못했습니다.')
        }
      }
    }
    const unwatch = window.wb.onChanged(event => {
      if (event.gameId === gameId && ['maker', 'assets', 'settings'].includes(event.scope)) void load()
    })
    const unwatchRun = window.wb.onAgentRun(run => {
      const { target } = run
      if (target.kind !== 'make' || target.gameId !== gameId || target.char !== asset) return
      const state = run.id + run.state
      if (state === lastRun) return
      lastRun = state
      void load()
    })
    void load()
    return () => { alive = false; unwatch(); unwatchRun() }
  }, [gameId, asset])

  const poses = attachment?.kind === 'poses' ? attachment : null
  const madeFor = poses?.characters.some(character => character.name === selected) ? selected : ''

  async function attach() {
    setSaving(true)
    setError(null)
    try {
      const result = await window.wb.makerAttach(gameId, asset, poses ? madeFor : undefined)
      if (result.ok) onOpen()
      else setError(result.problems[0]?.message ?? '제작 단계를 붙이지 못했습니다.')
    } catch {
      setError('제작 단계를 붙이지 못했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const message = attachment?.reason ?? readError ?? error
  return <>
    {attachment && !attachment.reason && <>
      {poses && <label className="caption">
        들 캐릭터{' '}
        <select value={madeFor} disabled={saving} onChange={event => setSelected(event.target.value)}>
          <option value="">고르기</option>
          {poses.characters.map(character => <option key={character.name} value={character.name}>{character.title}</option>)}
        </select>
      </label>}
      <Button disabled={saving || (poses !== null && !madeFor)} onClick={() => void attach()}>
        {poses ? '무기 자세 붙이기' : '방향 세트 붙이기'}
      </Button>
    </>}
    {message && <span className="caption" role="status">{message}</span>}
  </>
}

function supportsEquipment(view: CharacterView): boolean {
  return (view.kind ?? 'character') === 'character' &&
    (view.aixelManaged === true || view.swapWeapon === true || view.motions.some((motion) => motion.hand !== undefined))
}

/** A registered asset (에셋 › 게임에 들어간 것): loads it, then shows its sheet (AssetSheet). */
export function AssetsTab({ gameId, initialCharacter, initialLocation, initialRequestMotion, onRequestOpened, registrationMigrated, onGym, onOpenSettings, onLibrary, backLabel = '에셋', initialRoomTool, onNewRoomAsset, onMake, onNew, onAixelImport }: AssetsTabProps) {
  const [initial] = useState(initialCharacter)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [character, setCharacter] = useState<CharacterView | null>(null)
  const [weapons, setWeapons] = useState<WeaponItem[] | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const loadList = useCallback(async () => {
    try {
      const next = await window.wb.listCharacters(gameId)
      setList(next)
      setError(null)
      setSelected((current) => pickCharacter(next, current ?? initial))
    } catch (e) {
      setError(errorText(e))
    }
  }, [gameId, initial])

  useEffect(() => {
    void loadList()
  }, [loadList])

  useEffect(
    () =>
      window.wb.onChanged((event) => {
        if (event.gameId !== gameId) return
        if (event.scope !== 'assets' && event.scope !== 'settings') return
        void loadList()
        setRevision((r) => r + 1)
      }),
    [gameId, loadList]
  )

  useEffect(() => {
    if (!selected) return
    let alive = true
    window.wb.getCharacter(gameId, selected).then(
      async (view) => {
        const items = view && (supportsEquipment(view) || view.kind === 'item')
          ? await window.wb.weaponItems(gameId).catch(() => null) : []
        if (!alive) return
        setWeapons(items)
        setCharacter(view)
      },
      (e: unknown) => {
        if (alive) setError(errorText(e))
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, selected, revision])

  useEffect(() => {
    if (selected) void window.wb.setLast({ gameId, tab: 'assets', item: selected })
  }, [gameId, selected])

  const requestMotion = character?.name === initialCharacter ? initialRequestMotion : undefined
  const requestOpened = Boolean(requestMotion && character?.name === selected && !error)
  useEffect(() => {
    if (requestOpened) onRequestOpened()
  }, [requestOpened, onRequestOpened])

  const frame = (children: ReactNode, title = '에셋'): ReactNode => <div className="review-screen" role="region" aria-label="게임에 넣은 에셋">
    <ScreenHeader back={{ label: backLabel, onClick: onLibrary }} title={title} />
    <div className="as-message">{children}</div>
  </div>
  if (list && list.characters.length === 0) return frame(<p className="caption">등록 에셋을 찾을 수 없습니다.</p>)
  if (error) return frame(<p role="alert">{error}</p>)
  if (!list || !character || character.name !== selected) return frame(<p className="caption" role="status"><Spinner />에셋을 불러오는 중…</p>, selected ?? '에셋')
  return <AssetSheet key={JSON.stringify([gameId, character.name])} gameId={gameId} character={character} weapons={weapons}
    registeredAssets={list.characters} normalMaps={list.normalMaps ?? false} initialLocation={initialLocation ?? null}
    initialRequestMotion={requestMotion}
    registrationMigrated={registrationMigrated && character.name === initialCharacter}
    onCharacter={setCharacter} onReload={() => { setRevision((r) => r + 1); void loadList() }}
    onGym={onGym} onOpenSettings={onOpenSettings} onLibrary={onLibrary} backLabel={backLabel} initialRoomTool={initialRoomTool} onNewRoomAsset={onNewRoomAsset} onMake={onMake} onNew={onNew} onAixelImport={onAixelImport} />
}

/** A failing check's words for the 상태 한 줄: how many fail across the asset, then the first one. */
function checkStatus(checks: MotionView['checks']): ScreenStatus | null {
  const failing = checks.filter((c) => c.status === 'fail')
  if (failing.length === 0) return null
  return { word: `자동 검사 실패 ${failing.length}`, rest: `${failing[0].label} · ${failing[0].detail}` }
}

/** A request's state in the 목록 칸, in 할 일's words (Asset-Pending.dc.html: `내 차례 · 초안`). */
function jobState(job: AnimationView): string {
  if (job.superseded) return '이전 요청'
  if (job.state === 'requested' && !job.stale && !job.running) {
    if (job.queued !== undefined) return `대기 · ${queuePositionLabel(job.queued)}`
    if (job.lastRun === undefined) return '실행 기다림'
  }
  if (!job.stale && !job.running && (job.state === 'requested' || job.state === 'working')) {
    return job.lastRun === 'failed' ? '멈춤 · 실행 실패' : '멈춤'
  }
  const word = job.state === 'review' && !job.stale ? '내 차례' : job.running ? '에이전트 작업 중'
    : job.state === 'edited' && !job.stale ? '고친 뒤 검사 전' : '멈춤'
  const more = job.stale ? '옛 그림 기준' : job.state === 'review' && job.facts.verdict === 'draft' ? '초안' : job.state === 'failed' ? '실패' : ''
  return more ? `${word} · ${more}` : word
}

function directionJobState(job: AnimationView): string {
  if (job.running) return '만드는 중'
  if (job.queued !== undefined) return '대기'
  if (job.stale || job.state === 'failed' || job.state === 'working' || (job.state === 'requested' && job.lastRun !== undefined)) return '요청 멈춤'
  if (job.state === 'review') return '확인 대기'
  if (job.state === 'edited') return '다시 검사 대기'
  return '실행 기다림'
}

const SHEET_HELP = [
  '자동 검사는 그림 파일을 저장하면 바로 다시 합니다. 실패한 팔레트·투명 배경 줄을 누르면 그 픽셀을 그림에 표시합니다.',
  '쓴 색을 누르면 그림에서 그 색이 쓰인 자리를 표시합니다. 비교 팔레트에 없는 색은 점선으로 보이고 ‘팔레트 밖’으로 셉니다.',
  '게임 팔레트와 비교는 알려 주기만 하고 검사 실패로 치지 않습니다.'
]
/** The effects tab's keys: no L there (the effects sit on the drawn shading). */
const EFFECT_KEYS_HELP = 'Space 재생과 일시정지, ← → 프레임, ↑ ↓ 동작을 옮깁니다.'
const PLAYER_HELP = [
  '프레임 줄 위의 가는 띠는 프레임마다 재생 시간의 비율입니다. 프레임 그림을 누르면 그 프레임에서 멈춥니다.',
  'Space 재생과 일시정지, ← → 프레임, ↑ ↓ 동작을 옮깁니다. 노멀맵이 있으면 L로 빛 계산을 켜고 끕니다.'
]
/** The effects tab's sentences (design-notes "?에 넣을 글"). */
const EFFECT_HELP = [
  '효과의 px는 확대하기 전 그림의 한 픽셀입니다.',
  '적용 순서: 위에서 아래로 켠 효과만 차례로 적용합니다. 빛 번짐은 그 줄까지 만들어진 그림에서 밝은 곳을 찾습니다.',
  '저장: 고치는 대로 asset-effects.json에 저장합니다. 원본 PNG와 Aseprite 파일은 바뀌지 않습니다.',
  '캐릭터는 고른 동작 하나에, 프롭과 맵은 그림 한 장 전체에 효과가 붙습니다. 다른 동작을 고르면 묻지 않고 그 동작의 효과를 엽니다.',
  '열었을 때로 되돌리기는 이 화면을 연 뒤 고른 대상에 한 것을 모두 되돌립니다. 누른 뒤에는 같은 자리의 ‘되돌리기 전으로’로 돌아옵니다.',
  // Godot에서 연결 (design-notes "?에 넣을 글"; the 지원하는 연결 / 지원하지 않음 note at the top of effect.gdshader,
  // effectShader.ts godotEffectShader, F2a-fix3-picks).
  'Godot에서 연결: 캐릭터는 그 동작을 재생하는 노드의, 맵과 프롭은 그 그림을 보이는 노드의 Material에 effect.tres를 넣습니다.',
  '지원하는 연결: Sprite2D(그림 한 장 전체, 또는 region_rect나 hframes/vframes로 고른 한 프레임. 반전, 배율, centered, offset 포함), AnimatedSprite2D(SpriteFrames의 한 프레임. 트림한 AtlasTexture와 margin 포함), 직접 그리기(사각형 하나에 그림 한 장이나 한 프레임. 원본보다 크게 그리면 fx_rect_scale에 그리는 크기 ÷ 원본 크기).',
  '지원하지 않음: 한 사각형에 여러 프레임을 한꺼번에 그리기, 그림보다 넓은 영역에 투명 여백을 더해 그리기, 트림한 아틀라스 프레임에 안개.'
]

/**
 * 등록 에셋 한 장 (Asset-Sheet, Asset-Base, Asset-Static, Asset-Pending .dc.html): 화면 머리, the motions (and requests
 * not yet in the game) in the 목록 칸, the stage with its 보기 줄 and 읽는 줄, and checks and colours in the side panel.
 * 애니메이션 만들기 opens its form in the side panel (Asset-AnimNew); a request opens its review (Asset-MotionReview).
 */
function AssetSheet({ gameId, character, weapons, registeredAssets, normalMaps: gameNormalMaps, initialLocation, initialRequestMotion, registrationMigrated, onCharacter, onReload, onGym, onOpenSettings, onLibrary, backLabel, initialRoomTool, onNewRoomAsset, onMake, onNew, onAixelImport }: {
  registrationMigrated?: boolean
  initialRequestMotion?: string
  gameId: string; character: CharacterView; normalMaps: boolean; initialLocation: AssetLocation | null
  weapons: WeaponItem[] | null
  registeredAssets: CharacterListView['characters']
  onCharacter: (update: (view: CharacterView | null) => CharacterView | null) => void
  onReload: () => void
  onGym: (location: AssetLocation) => void; onOpenSettings: (tab?: 'palette') => void; onLibrary: () => void; backLabel: string; initialRoomTool?: RoomAssetRequest['tool']; onNewRoomAsset?: (request: RoomAssetRequest) => void; onMake?: (char: string, registered?: boolean) => void
  onNew: (seed: NewAssetSeed) => void
  onAixelImport?: (assetId: string | null) => void
}) {
  const aixelNew = useAixelNotices(gameId).notices?.newVersions.find((entry) => entry.asset === character.name)
  const { overview } = useAssetOverview(gameId)
  const narrow = useNarrow()
  const [motionName, setMotionName] = useState<string | null>(initialLocation?.name === character.name ? initialLocation.motion : null)
  const [frame, setFrame] = useState(initialLocation?.name === character.name ? initialLocation.frame : 0)
  const [playing, setPlaying] = useState(!initialRequestMotion || character.aixelManaged === true)
  /** The request whose review is open (새 동작 확인); null shows the sheet. */
  const [jobId, setJobId] = useState<string | null>(null)
  /** 새 동작 요청 is open in the side panel. */
  const [requestOpen, setRequesting] = useState(Boolean(initialRequestMotion) && !character.aixelManaged)
  const requesting = requestOpen && !character.aixelManaged
  /** Counts what is picked on the stage while the form is open (a frame, a step, a motion): picking the shown frame again
   *  still takes the 기준 back from a draft, and nothing else does (V1 re-review P2-1). */
  const [stagePick, setStagePick] = useState(0)
  const pickedOnStage = (): void => { if (requesting) setStagePick((n) => n + 1) }
  /** Where the focus goes once the request form opens or closes (V1 review P2-6). */
  const focusAfter = useRef<'form' | 'opener' | null>(requesting ? 'form' : null)
  const makeButton = useRef<HTMLButtonElement>(null)
  const moreTrigger = useRef<HTMLButtonElement>(null)
  /** What creating a request said about the agent run, shown on its review. */
  const [created, setCreated] = useState<{ id: string; autoRun?: AutoRun }>()
  const [directionMessage, setDirectionMessage] = useState<{ motion: string; text: string }>()
  const [compare, setCompare] = useState<Compare>('poses')
  const [scale, setScale] = useState(0)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [effectRoom, setEffectRoom] = useState({ width: 0, height: 0 })
  const [sideTab, setSideTab] = useState<'checks' | 'light' | 'equipment'>('checks')
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [fpsDraft, setFpsDraft] = useState('')
  const staticState = useStaticState()
  const [viewTab, setViewTab] = useState<'picture' | 'effects' | 'room'>(() => character.hasRoomWork || initialRoomTool ? 'room' : 'picture')
  const [creatingRoom, setCreatingRoom] = useState(false)
  /** 비교 원본 on the effects tab; null = the kind's default (on for characters and props, off for maps). */
  const [effectCompare, setEffectCompare] = useState<boolean | null>(null)
  const [effectActual, setEffectActual] = useState(false)
  const [effectScale, setEffectScale] = useState(1)
  /** A static picture's effects clock plays on its own (a character's follows its frames). */
  const [effectPlaying, setEffectPlaying] = useState(true)
  /** A target in asset-effects.json whose picture is gone (lead decision 1), picked in the 목록 칸's last group. */
  const [missingKey, setMissingKey] = useState<string | null>(null)
  const effects = useAssetEffects(gameId, character.name)
  const clock = useEffectClock()

  const motions = character.motions
  const kind = character.kind ?? 'character'
  const isCharacter = kind === 'character'
  const primaryImage = kind === 'tileset' || kind === 'material' ? 'tiles' : null
  const requestedIndex = motions.findIndex((m) => m.name === motionName)
  const motionIndex = requestedIndex >= 0 ? requestedIndex : Math.max(0, motions.findIndex((m) => m.name === primaryImage))
  const motion: MotionView | null = motions[motionIndex] ?? null
  const motionKey = motion ? `${character.name}/${motion.name}` : null
  const count = Math.max(1, motion?.sheet.frameCount ?? 1)
  const shown = frame % count
  const typedFps = positiveInt(fpsDraft)
  const fps = isAssetFps(typedFps) ? typedFps : (motion?.fps ?? 12)
  const durations = motion ? motion.durations ?? Array.from({ length: count }, () => Math.round(1000 / fps)) : []
  const animations = useAnimationJobs(gameId, isCharacter ? character.name : null)
  const effectKinds = effectKindsFor(kind)
  const effectsTab = viewTab === 'effects' && effectKinds.length > 0
  const motionKeys = new Set(motions.map((m) => effectTargetKey(kind, m.name)))
  /** Targets with effects whose picture is not there (lead decision 1): listed apart, never moved to another picture. */
  const missingTargets = effectKinds.length > 0 ? effects.keys.filter((key) => !motionKeys.has(key)).sort((a, b) => a.localeCompare(b)) : []
  // With no picture left at all, the effects tab opens on the first target whose picture is gone (F1 review P2-4).
  const missing = !effectsTab ? null : missingKey !== null && missingTargets.includes(missingKey) ? missingKey : motions.length === 0 ? missingTargets[0] ?? null : null
  const effectTarget = missing ?? (motion ? effectTargetKey(kind, motion.name) : null)
  const effectCount = (name: string): number => effects.list(effectTargetKey(kind, name)).length
  /** Requests not yet in the game, old pictures' ones too (2차 질문 5): with the window's tabs gone, none is lost. */
  const pending = animations.jobs.filter((j) => j.state !== 'published')
  const toReview = pending.filter((j) => j.state === 'review' && !j.stale)
  const job = pending.find((j) => j.spec.id === jobId) ?? null
  /** The newest registered request of the motion shown (옆 패널 "제작 요청 기록"). */
  const record = motion ? animations.jobs.filter((j) => j.state === 'published' && j.spec.motion === motion.name).at(-1) ?? null : null

  useEffect(() => {
    setFpsDraft(motion ? String(motion.fps) : '')
  }, [motionKey, motion?.fps])

  useEffect(() => {
    if (!isCharacter || !playing || !motionKey || jobId !== null) return
    const id = window.setTimeout(() => {
      if (shown === count - 1 && motion?.loop === false) { setPlaying(false); return }
      setFrame((f) => (f + 1) % count)
    }, motion?.durations?.[shown] ?? 1000 / fps)
    return () => window.clearTimeout(id)
  }, [isCharacter, playing, motionKey, fps, count, shown, motion?.durations, motion?.loop, jobId])

  const bitmap = useSheetBitmap(motion?.sheet.image ?? null)
  const pixels = useMemo(() => (motion ? highlightPixels(highlight, motion, bitmap) : NONE), [highlight, motion, bitmap])
  const frameOutline = useMemo(() => pixels.filter((p) => p.frame === shown + 1), [pixels, shown])
  const normalMaps = isCharacter && gameNormalMaps
  const lighting = useNormalLighting({ gameId, motion, bitmap, shown, normalMaps, frameOutline })
  const { lit, litFrame, lightsShown } = lighting
  const hasEquipment = supportsEquipment(character)
  const equipment = useEquipment(gameId, hasEquipment ? character.name : null, weapons, motion, shown,
    (name, hand) => onCharacter((view) => patchMotion(view, name, (entry) => ({ ...entry, hand }))))

  const directionLayout = character.directions
  const directedReference = motion && directionLayout && motion.sheet.frameCount > 1
    ? directionReference(motions, directionLayout, motion.dir ?? directionLayout.base) : undefined
  const reference = directedReference ?? motions.find((entry) => entry.sheet.frameCount === 1 && isBasePicture(entry.name)) ?? null
  const compares = motion ? compareOptions(motion, reference) : []
  const shownCompare = compares.includes(compare) ? compare : compares[0] ?? null
  const widest = motion ? Math.max(motion.sheet.frameWidth, shownCompare === 'base' ? reference?.sheet.frameWidth ?? 0 : 0) : 1
  const tallest = motion ? Math.max(motion.sheet.frameHeight, shownCompare === 'base' ? reference?.sheet.frameHeight ?? 0 : 0) : 1
  const scales = scaleOptions(widest, tallest, room.width, room.height, equipment.pad)
  // The largest 배율 that fits unless one that fits was picked (Asset-Sheet: 3배 at 1440, 2배 at 1100).
  const shownScale = scales.includes(scale) ? scale : scales[scales.length - 1]

  /** The 목록 칸's rows in order: the motions, then the requests not yet in the game. ↑↓ move through them. */
  type Row = { motion: string | null; job: string | null; missing: string | null }
  const variants = new Map<string, MotionView[]>()
  for (const entry of motions) {
    if (!entry.of || !motions.some(base => base.name === entry.of && !base.of)) continue
    const group = variants.get(entry.of)
    if (group) group.push(entry)
    else variants.set(entry.of, [entry])
  }
  const groupedMotions = motions.flatMap(entry => {
    if (entry.of && variants.get(entry.of)?.includes(entry)) return []
    return [entry, ...(variants.get(entry.name) ?? [])]
  })
  const rows: Row[] = [...groupedMotions.map((m) => ({ motion: m.name, job: null, missing: null })), ...pending.map((j) => ({ motion: null, job: j.spec.id, missing: null })),
    ...(effectsTab ? missingTargets.map((key) => ({ motion: null, job: null, missing: key })) : [])]
  const rowAt = jobId !== null ? rows.findIndex((r) => r.job === jobId) : missing !== null ? rows.findIndex((r) => r.missing === missing) : rows.findIndex((r) => r.motion === motion?.name)
  const selectRow = (index: number): void => {
    const row = rows[index]
    if (!row) return
    if (row.job !== null) { setJobId(row.job); setRequesting(false); return }
    setJobId(null)
    setMissingKey(row.missing)
    if (row.missing !== null) return
    setMotionName(row.motion)
    setFrame(0)
    pickedOnStage()
  }
  /** A frame picked (pressed, or ← →) shows its effects at the frame's start; pausing leaves the clock where it was. */
  const showFrame = (index: number): void => {
    setPlaying(false)
    setFrame(index)
    clock.set(durations.slice(0, index).reduce((sum, ms) => sum + ms, 0))
  }
  const step = (delta: number): void => {
    showFrame((shown + delta + count) % count)
    pickedOnStage()
  }
  const changeFps = (text: string): void => {
    setFpsDraft(text)
    const n = positiveInt(text)
    if (!motion || !isAssetFps(n)) return
    const name = motion.name
    void window.wb.setFps(gameId, character.name, name, n)
    onCharacter((view) => patchMotion(view, name, (m) => ({ ...m, fps: n })))
  }
  // 애니메이션 만들기: the stage stays beside the form and pauses on the shown frame, which becomes the 기준 프레임. The form
  // is kept while this screen is open (looking at other rows keeps it); making the request or Esc drops it.
  const form = useAnimationRequest({ gameId, character, initialRequestMotion, sourceMotion: motion?.name ?? '', sourceFrame: shown, stagePick, jobs: animations.jobs,
    onReload: animations.reload, onCreated: (id, autoRun) => { form.reset(); focusAfter.current = null; setRequesting(false); setJobId(id); setCreated({ id, autoRun }) } })
  const closeHelp = useHelp()?.close
  const openRequest = (): void => {
    if (character.aixelManaged) return
    // An editor opened into the side panel closes the help, which would hide it (1차 rule, V1 review P2-5).
    closeHelp?.()
    form.refreshName()
    setPlaying(false); setJobId(null); setRequesting(true); setViewTab('picture')
    focusAfter.current = 'form'
  }
  const openDirection = (base: string, direction: DirectionId): void => {
    openRequest()
    form.openDirection(base, direction)
  }
  const closeRequest = (): void => { form.reset(); setRequesting(false); focusAfter.current = 'opener' }
  useEffect(() => {
    const where = focusAfter.current
    if (where === null) return
    focusAfter.current = null
    if (where === 'form') document.querySelector<HTMLElement>('.as-request :is(input, select, textarea)')?.focus()
    else (makeButton.current ?? moreTrigger.current)?.focus()
  }, [requesting])

  // Keyboard per plan-v1 §3; never while typing in a field or using the request form. On a request's review only ↑↓
  // (its own Enter and R decide). Registered once per mount; the handler reads this render's state through the ref.
  const playerKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  playerKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isEditableTarget(e.target) || inRequestForm(e.target)) return
    if (e.code.startsWith('Arrow') && isLightHandle(e.target)) return
    if (document.querySelector('section.help') !== null) return
    switch (e.code) {
      case 'ArrowUp':
        selectRow(Math.max(0, rowAt - 1))
        break
      case 'ArrowDown':
        selectRow(Math.min(rows.length - 1, rowAt + 1))
        break
      case 'Enter':
        // Enter is the 주 버튼 (V1 review P2-8): on the request form, 제작 요청 만들기 when it is on.
        // On the effects tab the 주 버튼 (머티리얼 만들기) has no Enter, and the request form is not on screen (F1 review P2-5).
        if (effectsTab || !requesting || jobId !== null || decisionKeyIgnored(e) || !form.canCreate) return
        form.create()
        break
      case 'Space':
        // The frame cells and 재생 are the player's own: Space there plays or pauses (lead, 2차 V1) instead of pressing them.
        if (controlTarget(e.target) && !playerControl(e.target)) return
        // A static picture's effects clock plays and pauses on its own (AssetFx-Map).
        if (jobId === null && effectsTab && !isCharacter && missing === null) { setEffectPlaying((p) => !p); break }
        if (jobId !== null || !isCharacter || count < 2 || !motion) return
        if (!playing && motion.loop === false && shown === count - 1) setFrame(0)
        setPlaying((p) => !p)
        break
      case 'ArrowLeft':
      case 'ArrowRight':
        if (jobId !== null || !isCharacter || count < 2) return
        step(e.code === 'ArrowLeft' ? -1 : 1)
        break
      case 'KeyL':
        // The effects tab works on the drawn shading (lead decision 8).
        if (jobId !== null || !normalMaps || effectsTab) return
        if (!e.repeat) lighting.setView(lit ? 'drawn' : 'light')
        break
      default:
        return
    }
    e.preventDefault()
  }
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => playerKey.current(e)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // The target's Godot material (F2): read on the effects tab for a motion or picture that is there (not 기준그림).
  const isReference = isCharacter && motion?.sheet.frameCount === 1 && (motion.of === '기준그림' || motion.name === reference?.name)
  const materialTarget = effectsTab && missing === null && !isReference ? effectTarget : null
  const material = useEffectMaterial(gameId, character.name, materialTarget, effects.savedVersion, materialTarget !== null && effects.unsaved(materialTarget),
    materialTarget === null ? '' : JSON.stringify(effects.list(materialTarget)), () => materialTarget === null ? Promise.resolve(false) : effects.whenSaved(materialTarget))
  const madeAt = material.view?.madeAt ?? null
  const help = useMemo<ScreenHelp>(() => ({ topic: 'motion', items: effectsTab
    ? [...EFFECT_HELP, ...(madeAt ? [`머티리얼을 만든 시각: ${new Date(madeAt).toLocaleString('ko-KR')}`] : []), ...(isCharacter ? [PLAYER_HELP[0], EFFECT_KEYS_HELP] : [])]
    : [...SHEET_HELP, ...(isCharacter ? PLAYER_HELP : STATIC_HELP), ...(requesting ? REQUEST_HELP : [])] }), [isCharacter, requesting, effectsTab, madeAt])

  // The effects' clock (impl-plan F1 "시간"): a character's runs while its frames play and stops where it is when paused
  // (the stage never moves on pausing); a picked frame sets it (showFrame). A static picture's runs on its own 재생.
  // A new target starts at 0.
  const clockRuns = effectsTab && missing === null && (isCharacter ? playing && count > 1 : effectPlaying)
  useEffect(() => { clock.play(clockRuns) }, [clock, clockRuns])
  useEffect(() => { clock.set(0) }, [clock, effectTarget])
  useScreenHelp(help)

  const kindLabel = ASSET_KINDS.find((k) => k.id === kind)?.label ?? '에셋'
  const title = character.displayName ?? character.name
  const [renaming, setRenaming] = useState(false)
  const isMap = kind === 'map'
  const registered = overview?.registered.find((row) => row.name === character.name)
  const mapPicture = isMap && viewTab === 'picture'
  const canRemake = isMap ? mapPicture && registered?.mapDesign : registered?.made
  const remakeButton = onMake && canRemake
    ? <Button onClick={() => onMake(character.name)}>{isMap ? '디자인부터 다시 만들기' : '고쳐서 다시 만들기'}</Button> : null
  const newAssetAction = registered?.aixelManaged ? <span className="caption">aixel에서 관리</span>
    : (!isMap || mapPicture) && registered?.made === false && <>
    <span className="caption">제작 기록 없음</span>
    <Button onClick={() => onNew({ kind, name: character.name, title })}>새 에셋에서 만들기</Button>
  </>
  const mapGuide = mapPicture && overview ? registered?.mapDesign
    ? '다시 요청하면 방 편집에서 저장한 배치를 이어 씁니다.'
    : '인물·벽·출구 배치는 방 편집 탭에서 고칩니다.' : null
  const more: MoreItem[] = [
    { label: '이름 변경', onSelect: () => setRenaming(true) },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, character.dir) },
    ...(isCharacter ? [{ label: '동작 요청 다시 읽기', onSelect: () => void animations.reload() }] : [])
  ]
  if (isCharacter && motion) more.push({ label: '검사 장면에서 시험', onSelect: () => onGym({ name: character.name, motion: motion.name, frame: shown }) })
  if (isCharacter && !character.aixelManaged && toReview.length > 0 && !requesting) more.push({ label: '애니메이션 만들기', onSelect: openRequest, disabled: !motion })
  const back = { label: backLabel, onClick: onLibrary }
  const tabs = effectKinds.length > 0 || isMap
    ? <ViewTabs tab={viewTab} onTab={setViewTab} effects={effectKinds.length > 0} room={isMap} /> : null
  const createRoomButton = isMap && <Button onClick={() => {
    setCreatingRoom((open) => !open)
    setViewTab('room')
  }}>이 방으로 새 방</Button>
  const assetActions = <>{remakeButton}{createRoomButton}</>
  if (isMap && viewTab === 'room') return <RoomEditor key={character.name} gameId={gameId} name={character.name} title={title}
    tabs={tabs} actions={assetActions} backLabel={backLabel} initialTool={initialRoomTool} onNewRoomAsset={onNewRoomAsset} onOpenMaterial={onMake} onBack={onLibrary} form={creatingRoom ? (sourceSize) => <NewRoomForm gameId={gameId}
      source={character.name} sourceSize={sourceSize} onCancel={() => setCreatingRoom(false)} onCreated={(name) => {
        setCreatingRoom(false)
        onMake?.(name)
      }} /> : undefined} />

  const directionNotice = directionLayout && missingMotionDirectionsNotice(
    motions.map(({ name, of, dir, sheet }) => ({ name, of, dir, frameCount: sheet.frameCount })),
    directionLayout
  )
  const motionRows = groupedMotions.map(entry => {
    if (!directionLayout || entry.of || entry.sheet.frameCount < 2) return { entry, summary: null, available: [] }
    const present = directionLayout.drawn.filter(dir => dir === directionLayout.base || variants.get(entry.name)?.some(m => m.dir === dir))
    const summary = [`만든 방향 ${present.length}/${directionLayout.drawn.length}: ${present.map(dir => DIRECTION_LABELS[dir]).join(', ')}`]
    const unrequested = directionLayout.drawn.filter(dir => {
      if (present.includes(dir)) return false
      const request = pending.find(job => !job.superseded && job.spec.of === entry.name && job.spec.direction === dir)
      if (!request) return true
      summary.push(`${DIRECTION_LABELS[dir]} ${directionJobState(request)}`)
      return false
    })
    if (unrequested.length) summary.push(`${unrequested.map(dir => DIRECTION_LABELS[dir]).join(', ')} 없음`)
    const available = !character.aixelManaged && entry.sheet.frameCount <= 16 ? unrequested.filter(dir => directionReference(motions, directionLayout, dir)) : []
    return { entry, summary: summary.join(' · '), available }
  })
  const batchGroups = motionRows.filter(row => row.available.length > 0).map(({ entry, available }) => {
    const group: DirectionBatchGroup = { motion: animationMotionTitle(entry.name), requests: [], reasons: [] }
    for (const dir of available) {
      const { request, reason } = directionRequest(character, animations.jobs, entry.name, dir)
      if (request) group.requests.push(request)
      else if (reason && !group.reasons.includes(reason)) group.reasons.push(reason)
    }
    return group
  })
  const listColumn = <nav aria-label={isCharacter ? '동작' : '이미지 파일'} className="workspace-list as-list">
    <h2 className="as-list-head">{isCharacter ? <span>{characterMotionSummary(motions)}</span> : <><span>이미지 파일</span><span>{motions.length}</span></>}</h2>
    {directionNotice && <p className="caption as-list-keys">{directionNotice}</p>}
    {!character.aixelManaged && motionRows.some(row => row.summary !== null) && <DirectionBatch gameId={gameId} asset={character.name} groups={batchGroups} reload={animations.reload} />}
    {motionRows.map(({ entry, summary, available }, index) => {
      // `8프레임 · 효과 2` on both tabs; a picture with effects drops its size, which the 화면 머리 says (AssetFx-Map).
      const fx = effectKinds.length > 0 ? effectCount(entry.name) : 0
      const meta = [isCharacter ? `${entry.sheet.frameCount}프레임` : fx > 0 ? null : `${entry.sheet.sheetWidth}×${entry.sheet.sheetHeight}`,
        entry.autoBadge.text !== '통과' ? entry.autoBadge.text : null, normalMaps && !entry.light ? '노멀맵 없음' : null, fx > 0 ? `효과 ${fx}` : null,
        effects.saveFailures.has(effectTargetKey(kind, entry.name)) ? '저장 실패' : null]
      const rowLabel = isCharacter ? characterMotionLabel(entry) : entry.name
      const row = <button key={entry.name} type="button" className="as-row" aria-current={jobId === null && missing === null && entry.name === motion?.name ? 'true' : undefined}
        onClick={() => selectRow(index)} title={`${rowLabel} · 자동 검사 ${entry.autoBadge.text}`}>
        <span className="as-row-name">{rowLabel}</span>
        <span className="as-row-meta">{meta.filter(Boolean).join(' · ')}</span>
      </button>
      if (summary === null) return row
      return <div key={entry.name}>
        {row}
        <p className="caption as-list-keys">{summary}</p>
        {available.map(dir =>
          <Button key={dir} variant="text" onClick={() => openDirection(entry.name, dir)}>{DIRECTION_LABELS[dir]} 방향 요청</Button>)}
      </div>
    })}
    {pending.length > 0 && <>
      {!character.aixelManaged && <AnimationRunBatch key={character.name} gameId={gameId} asset={character.name} jobs={pending} reload={animations.reload} />}
      {pending.map((j) => <button key={j.spec.id} type="button" className="as-row" aria-current={jobId === j.spec.id ? 'true' : undefined}
        onClick={() => { setJobId(j.spec.id); setRequesting(false) }} title={`${j.spec.motion} · ${jobState(j)}${j.message ? ` · ${j.message}` : ''}`}>
        <span className="as-row-name">{j.spec.motion}</span>
        <span className="as-row-meta">{j.running && <Spinner />}
          {!j.superseded && pending.some(older => older.superseded && older.spec.id === j.spec.parent) && '최신 요청 · '}
          {jobState(j)}</span>
      </button>)}
    </>}
    {effectsTab && missingTargets.length > 0 && <>
      {/* Effects whose picture is gone (lead decision 1): kept in the file, shown apart, never moved to another picture. */}
      <h2 className="as-list-head as-list-group"><span>원본 없음</span><span>{missingTargets.length}</span></h2>
      {missingTargets.map((key) => <button key={key} type="button" className="as-row" aria-current={missing === key ? 'true' : undefined}
        onClick={() => selectRow(rows.findIndex((r) => r.missing === key))} title={`${key} · 원본을 찾을 수 없음`}>
        <span className="as-row-name">{key}</span>
        <span className="as-row-meta">효과 {effects.list(key).length}{effects.saveFailures.has(key) ? ' · 저장 실패' : ''}</span>
      </button>)}
    </>}
    <span className="as-list-gap" />
    {rows.length > 1 && <p className="caption as-list-keys"><Keycap>↑</Keycap><Keycap>↓</Keycap> 동작 옮기기</p>}
  </nav>

  // 새 동작 확인 (Asset-MotionReview): 할 일's review screen with this asset's 목록 칸.
  if (job) {
    return <ReviewListContext.Provider value={listColumn}>
      <AnimationJobView key={job.spec.id} gameId={gameId} asset={character.name} job={job}
        decision={{ title: `${title} · ${animationMotionTitle(job.spec.motion, job.spec.of)}${job.spec.targetFrames ? ` · ${job.spec.targetFrames.join(', ')}번만 고침` : ''}`, status: { word: jobState(job), rest: job.message }, error: animations.error || null, back, autoRun: created?.id === job.spec.id ? created.autoRun : undefined, rootLabel: '게임에 넣은 에셋' }}
        onChanged={() => void animations.reload()}
        onPublished={(name, message) => {
          setJobId(null); setMotionName(name); setFrame(0); setPlaying(true); setCreated(undefined)
          setDirectionMessage(message ? { motion: name, text: message } : undefined)
          onReload(); void animations.reload()
        }}
        // The new request opens once the list has it, with the retry's 자동 실행 notice as creating gives it (:545).
        onRetried={(id, autoRun) => void animations.reload().finally(() => { setJobId(id); setCreated({ id, autoRun }) })}
        onDeleted={() => { setJobId(null); setCreated(undefined); void animations.reload() }} />
    </ReviewListContext.Provider>
  }

  const checks = motions.flatMap((motion) => visibleAssetChecks(motion, isCharacter))
  const status: ScreenStatus = registrationMigrated ? { word: '등록 기록을 옮겼습니다',
    rest: isMap ? '방 편집을 열어 방을 고치고 다시 넣을 수 있습니다' : '이 화면에서 게임에 들어간 파일을 확인하세요', live: true, wrap: true }
    : character.aixelManaged ? { word: 'aixel에서 관리', rest: isCharacter ? '동작은 aixel에서 만듭니다' : undefined }
    : isCharacter && toReview.length > 0 ? { word: '내 차례', rest: `다음: 새 동작 확인 · ${toReview.map((j) => j.spec.motion).join(', ')}` }
    : checkStatus(checks) ?? (isCharacter && motions.every((m) => m.sheet.frameCount === 1) ? { word: '기준 그림만', rest: '다음: 애니메이션 만들기' }
      : { word: kind === 'material' ? '등록함' : '게임에 넣음', rest: checks.every((c) => c.status === 'pass') ? '자동 검사 모두 통과' : '자동 검사 통과 · 확인할 줄 있음' })
  const usage = kind === 'material' ? '타일셋의 위·아래 재질로 고를 수 있습니다'
    : kind === 'prop' ? '맵 배치 초안과 방 편집에서 놓을 수 있습니다' : null
  const combatMotions = isCharacter && (character.role === 'player' || character.role === 'enemy')
    ? (['idle', 'walk', 'attack'] as const).map((name, index) =>
      `${['대기', '걷기', '공격'][index]} ${motions.some(motion => motion.name === name || motion.of === name) ? '있음' : '없음'}`)
    : []
  const head = (override?: { status: ScreenStatus; primary: ReactNode }): ReactNode => <ScreenHeader back={back} title={title} meta={`${kindLabel} · ${character.summary}`}
    notice={onAixelImport && aixelNew ? <AixelNewVersionLink notice={aixelNew} onOpen={onAixelImport} /> : undefined}
    status={override?.status ?? ((mapGuide ?? usage) ? { ...status, wrap: true, rest: <>{status.rest} · <span>{mapGuide ?? usage}</span></> } : status)} more={more} moreTriggerRef={moreTrigger}
    actions={<>
      {renaming && <RenameDialog asset={{ gameId, name: character.name, source: 'registered' }} name={title} dir={character.dir} onClose={() => setRenaming(false)} save={async (name) => {
        const result = await window.wb.assetRename(gameId, character.name, name)
        if (result.ok) {
          onCharacter(view => view?.name === character.name ? { ...view, displayName: name.trim() } : view)
          onReload()
        }
        return result
      }} />}
      {remakeButton}
      {onMake && registered?.made && (isCharacter || kind === 'item') && <AttachmentAction key={`attachment:${character.name}`} gameId={gameId} asset={character.name} onOpen={() => onMake(character.name)} />}
      {newAssetAction}{createRoomButton}
      {(isCharacter || kind === 'prop' || kind === 'item') && <AssetRoleSelect key={`role:${character.name}`} gameId={gameId} name={character.name} role={character.role}
        onSaved={role => onCharacter(view => view?.name === character.name ? { ...view, role } : view)} />}
      {!!combatMotions.length && <span className="caption">게임이 쓰는 동작 · {combatMotions.join(', ')}</span>}
      <AsepriteButton key={`aseprite:${character.name}`} gameId={gameId} name={character.name} source="registered" motion={motion?.name}
        blockReason={character.aixelManaged ? AIXEL_ASEPRITE_BLOCK : undefined} />
    </>}
    primary={override ? override.primary : !isCharacter ? null : toReview.length > 0
      ? <Button variant="primary" onClick={() => setJobId(toReview[0].spec.id)}>새 동작 확인</Button>
      : <Button ref={makeButton} variant="primary" disabled={!motion || character.aixelManaged} aria-description={character.aixelManaged ? AIXEL_MOTION_BLOCK : undefined} onClick={openRequest}>애니메이션 만들기</Button>} />

  if (effectsTab && effectTarget !== null) {
    // 효과 탭 (AssetFx-*.dc.html): the same 목록 칸 and 화면 머리; the stage shows the effects, the side panel their order and values.
    // The motion or picture shown; null for a target whose picture is gone.
    const shownMotion = missing === null ? motion : null
    const targetLabel = missing ?? (shownMotion ? (isCharacter ? characterMotionLabel(shownMotion) : shownMotion.name) : '')
    const list = effects.list(effectTarget)
    const picked = list.find((e) => e.id === effects.selected(effectTarget)) ?? null
    const ignoredGlows = selectShaderEffects(list).ignoredGlowIds
    const probeId = picked?.kind === 'glow' && picked.on && !ignoredGlows.includes(picked.id) ? picked.id : null
    const compareOn = effectCompare ?? kind !== 'map'
    const missingPath = missing !== null ? `${character.dir}/${effectTargetFile(kind, missing)}` : ''
    const locked = !effects.loaded ? '불러오는 중' : effects.problem ?? (missing !== null ? '원본을 찾을 수 없음' : isReference ? '기준 그림' : null)
    // A target whose picture is gone keeps only × (빼기), to clear what is left in the file (lead, F1 answer 2).
    const removeOnly = effects.loaded && effects.problem === null && missing !== null
    // What the material is for (AssetFx-Export): 효과 없음, 없음, 만드는 중, 만들어짐, 다시 만들기 필요, 실패.
    const active = selectShaderEffects(list).active.length
    const fxMaterial = materialStatus({ label: targetLabel, isCharacter, effects: list.length, active, making: material.making, failure: material.failure,
      saveFailed: materialTarget !== null && effects.saveFailures.has(materialTarget), view: material.view })
    const canMake = materialTarget !== null && fxMaterial.canMake
    // A list that did not save stays on screen as changed; the 상태 한 줄 names the targets, the 알림 칸 says why (F1 review P2-1).
    const failed = [...effects.saveFailures]
    const fxStatus: ScreenStatus = effects.problem ? { word: '효과 파일을 읽을 수 없음', rest: `다음: ${character.dir}/asset-effects.json 고치기` }
      : failed.length > 0 ? { word: '효과 저장 실패', rest: failed.map(([target]) => target).join(', ') }
      : missing !== null ? { word: '원본을 찾을 수 없음', rest: missingPath }
      : isReference ? { word: '기준 그림', rest: '다음: 동작 고르기' }
      : fxMaterial.status
    const fxScales = shownMotion ? scaleOptions(shownMotion.sheet.frameWidth, shownMotion.sheet.frameHeight, effectRoom.width, effectRoom.height) : [1]
    const fxScale = fxScales.includes(scale) ? scale : fxScales[fxScales.length - 1]
    const fxView = <>{tabs}{shownMotion !== null && <EffectViewControls compare={compareOn} onCompare={setEffectCompare}
      scales={isCharacter ? { options: fxScales, scale: fxScale, onScale: setScale } : null}
      actual={isCharacter ? null : { on: effectActual, onToggle: () => setEffectActual((a) => !a), scale: effectScale }} />}</>
    const fxStage = shownMotion === null ? <div className="as-stage"><div className="ae-missing"><b>원본을 찾을 수 없습니다</b><span className="secondary">{missingPath}</span></div></div>
      : isCharacter ? <EffectSpriteStage characterName={character.name} motion={shownMotion} bitmap={bitmap} frame={shown} scale={fxScale} compare={compareOn}
        effects={list} probeId={probeId} clock={clock} onRoom={setEffectRoom} stripPlace={motions.some((m) => m.sheet.frameCount > 1)} narrow={narrow}
        durations={durations} onFrame={showFrame} />
      : <EffectStaticStage label={kindLabel} motion={shownMotion} bitmap={bitmap} compare={compareOn} actual={effectActual} effects={list} probeId={probeId}
        clock={clock} onScale={setEffectScale} />
    // The FPS is read only here: the effects tab writes asset-effects.json and nothing else (F1 review P3-6).
    const fxRead = shownMotion === null ? undefined : <>
      {isCharacter ? <PlayerReadBar motion={shownMotion} frame={shown} playing={playing} durations={durations} narrow={narrow} fps={{ draft: String(fps), onChange: null }}
        onPlaying={(play) => { if (play && shownMotion.loop === false && shown === count - 1) setFrame(0); setPlaying(play) }} onStep={step} intents={false} />
        : <EffectClockRead playing={effectPlaying} onPlaying={setEffectPlaying} clock={clock} />}
      <EffectReadout effect={picked} ignored={picked !== null && ignoredGlows.includes(picked.id)} clock={clock} narrow={narrow} />
    </>
    const failure = material.failure ? `${material.failure} 전에 만든 파일은 그대로 있습니다.` : null
    const problem = effects.problem ?? failure ?? material.openError ?? animations.error
    return <ReviewListContext.Provider value={listColumn}>
      <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" head={head({ status: fxStatus, primary: <Button variant="primary" disabled={!canMake} onClick={material.make}>머티리얼 만들기</Button> })} view={fxView} stage={fxStage} read={fxRead}
        notice={problem || failed.length > 0 || effects.saveDropped.size > 0 ? <div className="animation-error ae-notice">
          {/* A plain failure reason keeps the full error on hover (lead, F3). */}
          {problem && <p title={problem === failure ? material.failureDetail ?? undefined : undefined}>{problem}</p>}
          {failed.map(([target, why]) => <p key={target}>{target}의 효과를 저장하지 못했습니다. 화면의 목록은 파일과 다릅니다. {why}</p>)}
          {[...effects.saveDropped].map(([target, why]) => <p key={`dropped-${target}`}>{target}: {why} 에셋을 다시 열면 지금 폴더의 효과가 보입니다.</p>)}
        </div> : undefined}
        side={<EffectPanel effects={effects} target={effectTarget} label={targetLabel} kinds={effectKinds} locked={locked} removeOnly={removeOnly} narrow={narrow} />}
        foot={materialTarget !== null ? <MaterialBox label={targetLabel} material={material} /> : undefined} />
    </ReviewListContext.Provider>
  }

  if (!motion) {
    return <ReviewListContext.Provider value={listColumn}>
      <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" head={head()} stage={<p className="secondary">보여 줄 그림 파일이 없습니다.</p>} side={null}
        view={isMap || (effectKinds.length > 0 && missingTargets.length > 0) ? tabs : undefined} />
    </ReviewListContext.Provider>
  }

  const staticView: StaticView | null = isCharacter ? null : { ...staticState, kind, motion, presentation: character.presentation }
  const view = staticView ? <>{tabs}<StaticViewBar view={staticView} /></>
    : <>{tabs}<PlayerViewBar compares={compares} compare={shownCompare} onCompare={setCompare} scales={scales} scale={shownScale} onScale={setScale}
      light={normalMaps ? { lit, onView: lighting.setView } : null} /></>
  const stage = staticView ? <StaticStage view={staticView} pixels={pixels} />
    : <SpriteStage asset={{ characterName: character.name, motion, reference, bitmap }} frame={shown} scale={shownScale} compare={shownCompare} onRoom={setRoom}
      pad={equipment.pad} held={equipment.held}
      handPoint={!requesting && sideTab === 'equipment' && equipment.editing ? equipment.hand?.at : undefined}
      onHandPick={!requesting && sideTab === 'equipment' && equipment.editing ? equipment.pick : undefined}
      stripPlace={motions.some((m) => m.sheet.frameCount > 1)} narrow={narrow} durations={durations} onFrame={(i) => { showFrame(i); pickedOnStage() }}
      lighting={{
        stageImage: litFrame ?? bitmap,
        stageFrame: litFrame ? 0 : shown,
        lights: lightsShown ? lighting.state : null,
        onLightSelect: lighting.select,
        onLightMove: (index, x, y) => lighting.patch(index, { x, y })
      }}
      overlay={{ stageOutline: lighting.stageOutline, highlight }} />
  const read = staticView ? <StaticReadBar view={staticView} pixels={pixels} />
    : <PlayerReadBar motion={motion} frame={shown} playing={playing} durations={durations} narrow={narrow} fps={{ draft: fpsDraft, onChange: changeFps }}
      onPlaying={(play) => { if (play && motion.loop === false && shown === count - 1) setFrame(0); setPlaying(play) }} onStep={step} />
  const combatItem = character.kind === 'item' ? weapons?.find((item) => item.name === character.name) : undefined
  const checksSide = <div className="review-side as-side">
    <AutoChecks motion={motion} label={isCharacter ? characterMotionLabel(motion) : motion.name} isCharacter={isCharacter} highlight={highlight} onHighlight={setHighlight} onOpenSettings={onOpenSettings} />
    {isCharacter && !motion.light && !isBasePicture(motion.name) && !directionPicture(motion) &&
      <p className="caption">{motion.name}_n.png(노멀맵)를 넣으면 빛 계산이 켜집니다.</p>}
    <PaletteCard character={character} motion={motion} highlight={highlight} onHighlight={setHighlight} onOpenSettings={onOpenSettings} />
    {staticView && <StaticProps view={staticView} />}
    {combatItem && <ItemCombatCard gameId={gameId} item={combatItem} />}
    {/* Keyed by the request: a 삭제 confirmation never moves on to another motion's request (V1 review P2-1). */}
    {record && <RequestRecord key={record.spec.id} gameId={gameId} asset={character.name} job={record} onDeleted={() => void animations.reload()} />}
  </div>
  const activeSide = sideTab === 'equipment' && hasEquipment ? 'equipment' : sideTab === 'light' && normalMaps ? 'light' : 'checks'
  const side = activeSide === 'equipment'
    ? <EquipmentPanel equipment={equipment} registeredAssets={registeredAssets} frame={shown} count={count} onEdit={() => { setPlaying(false); equipment.start() }} />
    : activeSide === 'light' ? <div className="review-side as-side"><LightCard motion={motion} lighting={lighting} /></div> : checksSide
  const sideHead = normalMaps || hasEquipment ? <>
    <button type="button" className="view-tab" aria-pressed={activeSide === 'checks'} onClick={() => setSideTab('checks')}>검사·색</button>
    {normalMaps && <button type="button" className="view-tab" aria-pressed={activeSide === 'light'} onClick={() => setSideTab('light')}>빛</button>}
    {hasEquipment && <button type="button" className="view-tab" aria-pressed={activeSide === 'equipment'} onClick={() => setSideTab('equipment')}>장비</button>}
  </> : undefined
  const notice = animations.error ? <p className="animation-error">{animations.error}</p>
    : directionMessage && directionMessage.motion === motion?.name ? <p className="caption" role="status">{directionMessage.text}</p> : undefined

  if (requesting) {
    const sourceName = form.request.sourceMotion
    const sourceMotion = character.motions.find((entry) => entry.name === sourceName)
    const fromPicture = !form.draftSource && (isBasePicture(sourceName) || directionPicture(sourceMotion ?? { name: sourceName }))
    const basis = fromPicture ? '기준 그림에서 시작'
      : `기준 ${form.draftSource ? `아직 안 넣은 ${form.draftSource.spec.motion}` : sourceName} ${form.request.sourceFrame + 1}번 프레임`
    return <ReviewListContext.Provider value={listColumn}>
      <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" view={view} stage={stage} read={read} sideHead={sideHead}
        head={head({
          status: { word: '새 동작 요청', rest: <><span aria-live="polite">{form.next ?? '제작 요청 만들기'}</span> · {basis}</> },
          primary: <Button variant="primary" keycapAfter="Enter" disabled={!form.canCreate} onClick={form.create}>제작 요청 만들기</Button>
        })}
        notice={form.error || animations.error ? <p className="animation-error">{form.error || animations.error}</p> : undefined}
        side={<AnimationRequestForm form={form} onClose={closeRequest} />} />
    </ReviewListContext.Provider>
  }
  return <ReviewListContext.Provider value={listColumn}>
    <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" head={head()} view={view} stage={stage} read={read} side={side} sideHead={sideHead} notice={notice} />
  </ReviewListContext.Provider>
}
