import { effectImageSources } from '../gym/playDraw'
import { idleMotion, motionDurations } from '../../shared/motionUse'
import { hitPartName, trailWay } from '../../shared/characterStage'
import { isCharacter } from '../../shared/maker/kinds'
import type { RequestMotion } from '../assets/AssetsTab'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { deliveryOf, type Delivery } from '../../shared/arena'
import { castLead } from '../../shared/play/combatPrimitives'
import { SKILL_GAME_NAME, type SkillNamesRead } from '../../shared/skillNames'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type FrameBox } from '../../shared/combat'
import { DEFAULT_PATH_PLACEMENT, isSkillGuidePath, parsePlacement, PATH_VIEW_NOTICE, type SkillPathLink, type SkillPathLinkEntry } from '../../shared/paths'
import { AixelOpenButton } from '../assets/aixel/entry'
import { PATH_IN_AIXEL, pathOption, PATH_VIEW_LABEL, PathPlacementFields, usePathGameView, usePathListing, usePathPose } from '../assets/play/PathGuide'
import { proposalBase, type StagingConditions } from '../../shared/experiments'
import { findSkillMotion, bundleOf, canonical, mergeBundles, mergeChanges, parseSkill, sameValue, skillDefinition, skillDeliveryConflict, skillIssues, STAGING_SPECS, withDelivery, type AttackBox, type EffectFile, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import type { CombatBox } from '../../shared/play/types'
import { startShot, withNewBox } from '../../shared/skillStage'
import type { CharacterRow, CharacterView, ExperimentView, PlayAssetList, SkillEntry } from '../../shared/types'
import { SKILL_FIELD_HELP, SkillBasicFields, SkillBundleFields, SkillDamageFields, SkillEffectFields, SkillSoundFields, SkillStagingFields, SkillTimingFields } from '../assets/play/SkillFields'
import { SoundPage } from '../assets/sound/SoundPage'
import { useSoundAudio } from '../assets/sound/useSoundAudio'
import { useUnsaved } from '../control/appControl'
import { stagingToProfile } from '../gym/bundles'
import { defaultMotion, toCandidate } from '../gym/effects'
import { bundleDiff, FeedbackBox, StagingReview, useCharacters, type ExperimentFocus } from './AttemptStage'
import { CombatSettingsFields, type CombatLabStart } from '../gym/CombatLab'
import { CombatCheckVenue, GodotView, MapView, type GodotPrimary } from '../gym/SkillViews'
import { useFights } from '../gym/useFights'
import type { MotionHand } from '../../shared/weapon'
import { mapPreviewScene } from '../gym/mapPreviewScene'
import { NumberInput } from '../gym/NumberInput'
import { PlayAddonUpdate } from '../gym/PlayAddonUpdate'
import { hasFeel } from '../../shared/screenFeel'
import { Playhead, useHitSound } from '../gym/playback'
import { StageView, type StagePlay } from '../gym/StageView'
import { useAttackerItem } from '../gym/heldWeapon'
import { errorText, isEditableTarget } from '../input'
import { Button, FloatingPanel, Icon, ReviewLayout, ScreenHeader, Spinner, useHelp, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import { LiveGameLine } from '../wb/LiveGameLine'
import { useAgentRun } from '../ui/useAgentRun'
import { useQueued } from '../todo/TodoContext'
import { saveText, useAutosave } from './autosave'
import { EffectSheet } from './EffectSheet'
import { FrameMeter } from './FrameMeter'
import { SweepTable } from './SweepTable'
import { SkillTrack, TRACK_HELP, type DefaultField } from './SkillTrack'
import { useFocusTarget, type FocusTarget } from './focusTarget'
import { feedbackSoundIds, PREVIEW_RESULTS, RESULT_LABEL, type PreviewResult } from '../../shared/skillFeedback'
import { useCombatView } from '../gym/combatPlayback'
import { initialRange, RangeCard, RangeView, type RangeState, type RangeTarget } from './RangeEditor'
import { DELIVERY_KINDS, DELIVERY_WORDS, legacyRepeat, skillEffectsSummary, summaryLine, wayOf } from './skillRange'
import { currentAttempt, RefinePanel, type RequestPlan } from './RefinePanel'
import { AgentBoxButton, AgentBoxCard, AgentBoxProvider } from './AgentBoxProposal'
import { LookCard } from './LookCard'
import { SkillStage, Words } from './stage/SkillStage'
import { useSnakeHeads } from './useSnakeHeads'
import { useStatuses, type StatusEdits } from './useStatuses'
import { resolveStatus } from '../../shared/status/status'
import { StageNumber } from '../assets/character/pointer'
import { experimentStatus, runEnded } from './experimentStatus'
import './skills.css'

type View = 'app' | 'range' | 'godot' | 'map'
type Compare = 'current' | 'proposal' | 'alternate'
type Side = 'current' | 'proposal'
interface Stage { target: string; facesLeft: boolean; scene: 'hit' | 'miss' }

type SideTab = 'values' | 'range' | 'agent'
type Under = 'timeline' | 'meter' | 'sweep'
type Group = 'basic' | 'timing' | 'damage' | 'staging' | 'combat' | 'effects' | 'sounds'

const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'app', label: '앱에서 미리 보기' }, { id: 'range', label: '공격 범위' }, { id: 'godot', label: 'Godot 검사' }, { id: 'map', label: '맵에서 싸워 보기' }]
const STAGE_VIEWS = [{ id: 'app' as const, label: '무대' }, ...VIEWS.filter(({ id }) => id === 'godot' || id === 'map')]
const SIDE_TABS: readonly { id: SideTab; label: string }[] = [{ id: 'values', label: '값' }, { id: 'range', label: '범위 값' }, { id: 'agent', label: '에이전트' }]
const UNDER_TABS: readonly { id: Under; label: string }[] = [{ id: 'timeline', label: '타임라인' }, { id: 'meter', label: '프레임 미터' }, { id: 'sweep', label: '조건 바꿔 돌리기' }]
/** A timeline lane's field → the 모든 값 group that holds it (the 자주 고치는 값 and 합성 타격음 have their own places). */
const GROUP_OF = (field: DefaultField): Group | null => field.kind === 'effect' ? 'effects' : field.kind === 'sound' ? 'sounds'
  : field.kind === 'staging' && field.key !== 'hitstop' && field.key !== 'knockback' ? 'staging' : null

/** What the sheet's captions said (Skill-*.dc.html keep names, values and states on the screen). */
const SHEET_HELP: ScreenHelp = { topic: 'skill', items: [
  '값 고치기(바로 저장) → Godot로 검사 → 맵에서 싸워 보기',
  '미리 보기 · 맞음·빗나감을 골라 보여 줌 · 실제 충돌 판정은 Godot로 검사와 맵 전투에서',
  '에이전트 탭에서 요청 → 현재 값 · 제안 값 · 번갈아 보기로 비교 → 스킬에 반영',
  '공격 범위 보기 · 프레임마다 공격 범위, 피격 범위, 바닥점 · 피격 범위는 그 캐릭터를 맞히는 모든 스킬에 쓰임',
  '조건 바꿔 돌리기 · 칸을 누르면 그 거리로 미리 보기',
  'Godot로 검사 · Godot 실행 파일 없으면 게임 설정에서 정하기 · 내 게임에서 검사하려면 검사에서 게임 연결',
  '옛 형식(v1)은 고쳐도 저장 안 됨 · 새 형식으로 옮기기',
  ...TRACK_HELP, ...SKILL_FIELD_HELP] }
const GENERIC_BASIS = ['요청 바탕 · 현재 값', '다시 요청 바탕 · 현재 값']
const DECISION_HELP: ScreenHelp = { topic: 'skill', items: TRACK_HELP }
const COMPARES: readonly { id: Compare; label: string }[] = [
  { id: 'current', label: '현재 값' }, { id: 'proposal', label: '제안 값' }, { id: 'alternate', label: '번갈아 보기' }]
const SEED = 4172

const sortedEffects = (effects: readonly EffectFile[]): EffectFile[] => [...effects].sort((a, b) => a.id.localeCompare(b.id))
const sameBundle = (a: PlayBundle, b: PlayBundle): boolean => sameValue(a.skill, b.skill) && sameValue(sortedEffects(a.effects), sortedEffects(b.effects))
const withCombat = (bundle: PlayBundle): PlayBundle => ({ ...bundle, skill: { ...bundle.skill, combat: bundle.skill.combat ?? { ...DEFAULT_COMBAT } } })

/** The skill's own experiment (the one 할 일 points at, else the latest staging one about this skill), read from its files. */
function useSkillExperiment(gameId: string, skill: string, pinned: string | null): { view: ExperimentView | null; earlier: ExperimentView[]; problem: string | null; loaded: boolean; reload: () => void } {
  const [state, setState] = useState<{ view: ExperimentView | null; earlier: ExperimentView[]; problem: string | null; loaded: boolean }>({ view: null, earlier: [], problem: null, loaded: false })
  const [reads] = useState({ latest: 0 })
  const reload = useCallback(() => {
    const n = ++reads.latest
    void (async () => {
      // Every experiment about this skill: the latest (or the one asked for) is refined; the others are its history.
      const rows = await window.wb.listExperiments(gameId)
      const mine = rows.filter((row) => row.kind === 'staging' && !row.archived && row.skill === skill).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((row) => row.id)
      const id = pinned ?? mine[0] ?? null
      const ids = id === null ? mine : [id, ...mine.filter((other) => other !== id)]
      const views = await Promise.all(ids.map((other) => window.wb.getExperiment(gameId, other)))
      if (n === reads.latest) setState({ view: views[0] ?? null, earlier: views.slice(1), problem: null, loaded: true })
    })().catch((e: unknown) => { if (n === reads.latest) setState((current) => ({ ...current, problem: errorText(e) })) })
  }, [gameId, skill, pinned, reads])
  useEffect(() => {
    reload()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && (event.scope === 'gym' || event.scope === 'effects')) reload() })
  }, [gameId, reload])
  return { ...state, reload }
}

/** Effective Godot path for this game: null while asking, false when none is set. */
function useGodotReady(gameId: string): boolean | null {
  const [ready, setReady] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    window.wb.getSettings(gameId).then((view) => { if (alive) setReady(Boolean(view.godotPath) && view.godotPathExists) }, () => { if (alive) setReady(false) })
    return () => { alive = false }
  }, [gameId])
  return ready
}

/** Weapon hands by "character/motion"; null where the motion has none. */
type HandEdits = Record<string, MotionHand | null>
/** `statuses` and `hands` hold only what that step changed; null where there was none. */
interface Step { skill: SkillFile; statuses: StatusEdits; hands: HandEdits }

/**
 * 스킬 한 장: the stage with 앱 / Godot / 맵 views and 지금 값 / 에이전트 제안 / 번갈아 보기, 바뀐 곳,
 * 에이전트와 다듬기 and 값 직접 고치기 (saved by itself). 할 일 shows the same sheet in its decision layout for one
 * experiment attempt (no 값 직접 고치기 there; Enter 확정, R 다시 요청).
 */
export function SkillSheet({ gameId, entry, plays, characters, layout = 'page', focus = null, focusGameName = false, title, onClose, backLabel = '스킬·이펙트', onOpenSettings, onOpenSkill, onCombat, onOpenExperiment, onDecided, onDuplicated, onDeleted, onRequestMotion, onShowCharacter }: {
  gameId: string; entry: SkillEntry; plays: PlayAssetList; characters: CharacterRow[]
  layout?: 'page' | 'decision'
  focusGameName?: boolean
  /** 할 일's line for the experiment (실험 · …): the decision screen's title. */
  title?: string
  /** 할 일: the experiment and attempt to decide. */
  /** 할 일 or Workbench MCP: the experiment and attempt; `stage` is the replay MCP asked for (open_attempt). */
  focus?: { experiment: string; attempt: string; stage?: ExperimentFocus | null; justSavedMap?: boolean } | null
  /** 스킬·피격 실험: the contact and map scenes edited in full (placement, hurt box, reactions, targets, terrain). */
  onCombat?: (id: string, start?: CombatLabStart) => void
  onOpenExperiment?: (experiment: string, attempt: string | null) => void
  onRequestMotion?: RequestMotion
  /** Opens a character's own screen, where a snake's head is changed. */
  onShowCharacter?: (name: string) => void
  onClose?: () => void
  backLabel?: string
  onOpenSettings: () => void
  /** 할 일: open this skill's own sheet. */
  onOpenSkill?: () => void
  onDecided?: () => void
  onDuplicated?: (id: string) => void
  onDeleted?: () => void
}) {
  const decision = layout === 'decision'
  const [draft, setDraft] = useState<SkillFile | null>(entry.skill)
  /** The file as this sheet last read or wrote it: the base of the edit in progress. */
  const [base, setBase] = useState<SkillFile | null>(entry.skill)
  const [view, setView] = useState<View>(focus?.justSavedMap ? 'map' : 'app')
  const [compare, setCompare] = useState<Compare>('proposal')
  const [slot, setSlot] = useState<Side>('proposal')
  const [stage, setStage] = useState<Stage | null>(null)
  /** S5 반복표에서 고른 거리(px). null = 맞는 순간에 닿게 자동 배치. 맞음·빗나감이나 피격자를 바꾸면 자동 배치로 돌아간다. */
  const [gap, setGap] = useState<number | null>(null)
  /** S4 결과 전환(맞음·막힘·죽임·빗나감). 막힘·죽임도 무대는 맞음 장면이고, 일어나는 연출 조각만 다르다. */
  const [result, setResult] = useState<PreviewResult>('hit')
  const combatView = useCombatView(gameId)
  const pathGuide = useSkillPathGuide(gameId, entry.id, !decision && !!draft, draft?.character ?? '')
  /** S2 공격 범위: frame, tool and the unsaved hurt-box edit, kept while switching views. */
  const [range, setRange] = useState<RangeState>(() => initialRange(entry.skill ?? { hitFrame: 0 } as SkillFile))
  /** 옆 패널의 탭 (값 · 공격 범위 · 에이전트), 무대 아래 탭, 펼친 모든 값 묶음 (Skill-Values.dc.html). */
  const [sideTab, setSideTab] = useState<SideTab>(focus?.justSavedMap ? 'agent' : 'values')
  const [under, setUnder] = useState<Under>('timeline')
  const [groups, setGroups] = useState<ReadonlySet<Group>>(() => new Set(focusGameName ? ['basic'] : []))
  const [gameNameFocus, setGameNameFocus] = useState(focusGameName ? 1 : 0)
  /** 화면 머리의 "Godot로 검사": asked (runs once the Godot view has read its plan), and the view's words for it. */
  const [godotPending, setGodotPending] = useState(false)
  const [showsPreparation, setShowsPreparation] = useState(false)
  const [godotState, setGodotState] = useState<GodotPrimary | null>(null)
  /** 이 값으로 확정, handed up by the 에이전트 tab while a proposal waits (then it is the white button). */
  const [confirmState, setConfirmState] = useState<{ disabled: boolean; confirm: () => void; label: string } | null>(null)
  /** 할 일 (Todo-Experiment, V3): 실행 handed up for a request not run yet or one that failed. */
  const [runState, setRunState] = useState<{ disabled: boolean; start: () => void } | null>(null)
  /** 할 일: the side panel's foot, where 더 고칠 점 and 다시 요청 go. */
  const [footHost, setFootHost] = useState<HTMLElement | null>(null)
  const showAgent = useCallback(() => { setSideTab('agent'); setAgentOpen(true) }, [])
  /** The 값 tab's top, where a timeline pick shows its values (SkillTrack portals them here). */
  const [detailHost, setDetailHost] = useState<HTMLElement | null>(null)
  /** 확정 from the header failed (RefinePanel): shown in the side panel's notice, wherever the person is (rule 4). */
  const [confirmProblem, setConfirmProblem] = useState('')
  /** 이펙트 원본 보기 · 소리 보기: the effect or sound open in a panel over this sheet. */
  const [openEffect, setOpenEffect] = useState<string | null>(null)
  const [openSound, setOpenSound] = useState<string | null>(null)
  const [previewAudio, setPreviewAudio] = useState<{ soundOffset?: number; volume?: number }>({})
  const [soundOn, setSoundOn] = useState(false)
  const [attachedOn, setAttachedOn] = useState(false)
  const [notice, setNotice] = useState('')
  /** 타임라인의 기본 연출 줄을 누르면: 오른쪽 그 값 칸으로 옮겨 포커스한다(모든 값 창에 있으면 창을 연 뒤). */
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  const synthBox = useRef<HTMLInputElement>(null)
  const valueInputs = useRef(new Map<string, HTMLInputElement>())
  useFocusTarget(focusTarget, (field) => field.kind === 'synth' || (field.kind === 'staging' && (field.key === 'hitstop' || field.key === 'knockback')),
    () => focusTarget?.field.kind === 'synth' ? synthBox.current : focusTarget?.field.kind === 'staging' ? valueInputs.current.get(focusTarget.field.key) : null)
  // The attempt replay Workbench MCP opened, until a view or comparison is picked here.
  const [mcp, setMcp] = useState<ExperimentFocus | null>(focus?.stage ?? null)
  const stageNonce = focus?.stage?.nonce
  useEffect(() => { if (focus?.stage) setMcp(focus.stage) }, [stageNonce])
  const sound = useHitSound()
  /** ⌘Z on the skill stage: the skill and the named statuses as they were before each change, and what was undone. */
  const [history, setHistory] = useState<{ back: Step[]; forth: Step[] }>({ back: [], forth: [] })
  const [agentOpen, setAgentOpen] = useState(false)
  const [namesOpen, setNamesOpen] = useState(focusGameName)
  const [playhead] = useState(() => new Playhead())
  const experiment = useSkillExperiment(gameId, entry.id, focus?.experiment ?? null)
  const godotReady = useGodotReady(gameId)

  const fileVersion = entry.skill ? canonical(entry.skill) : entry.problem ?? ''
  const statuses = useStatuses(gameId, fileVersion)
  const skillDirty = draft !== null && canonical(draft) !== (base ? canonical(base) : ''), dirty = skillDirty || Object.keys(statuses.edits).length > 0
  useUnsaved(`skill:${entry.id}`, `스킬 ‘${draft?.name ?? entry.id}’ 저장 안 한 변경`, dirty, { gameId, tab: decision ? 'todo' : 'skills' })
  useEffect(() => {
    if (!entry.skill) return
    setBase(entry.skill)
    // Going back over what someone else wrote would throw it away.
    if (written.current !== fileVersion && draft && canonical(draft) !== fileVersion) setHistory({ back: [], forth: [] })
    // Changed elsewhere (a confirmed proposal, another window) while an edit waits to be saved: the edit goes on top of
    // the new file, its own fields winning, instead of writing the old values back over it.
    setDraft(dirty && draft && base ? mergeChanges(base, entry.skill, draft) : entry.skill)
  }, [fileVersion]) // reacts to the file only

  const written = useRef('')
  const effects = useMemo(() => new Map(plays.effects.flatMap((item) => item.effect ? [[item.id, item.effect] as const] : [])), [plays])
  const sheets = useMemo(() => new Map(plays.effects.flatMap(effectImageSources)), [plays])
  const attempt = currentAttempt(experiment.view, focus?.attempt ?? null)
  /** 지난 결과 비교: a past result shown against the current values, read only (from the history). */
  const [past, setPast] = useState<{ experiment: string; attempt: string } | null>(null)
  const pastAttempt = past ? [experiment.view, ...experiment.earlier].flatMap((item) => item && item.experiment.id === past.experiment ? item.attempts : [])
    .find((item) => item.record.id === past.attempt && item.result?.bundle) ?? null : null
  const offered = pastAttempt?.result?.bundle ?? (attempt?.state === 'review' ? attempt.result?.bundle ?? null : null)
  const attachedAudio = useSoundAudio(gameId, [...[...(draft?.sounds ?? []), ...(offered?.skill.sounds ?? [])].map((item) => item.sound),
    ...feedbackSoundIds(draft ?? {}), ...feedbackSoundIds(offered?.skill ?? {})])
  /** The skill values the proposal was made against (its chain's first input), to merge it with the values now. */
  const known = experiment.view
  const from = pastAttempt ? null : attempt?.mergeBase !== undefined ? attempt.mergeBase
    : known && attempt ? proposalBase(known.experiment, (id) => known.attempts.find((item) => item.record.id === id)?.input?.staging?.bundle ?? null, attempt.record.id).bundle : null
  const runTarget = { kind: 'experiment' as const, gameId, experiment: experiment.view?.experiment.id ?? '', attempt: attempt?.record.id ?? '' }
  const run = useAgentRun(runTarget)
  const queued = useQueued(runTarget)
  const staging = attempt?.input?.staging ?? known?.experiment.start.staging
  const conditions = staging?.conditions ?? null
  const mapStaging = pastAttempt?.input?.staging ?? staging
  const savedArena = mapStaging?.conditions.combat?.arena ? mapStaging.conditions.combat : null
  const actors = characters.filter(isCharacter)
  // The other side first: an ordinary enemy before a boss, which can be as big as the stage.
  const others = actors.filter((row) => row.name !== draft?.character)
  const attackerRole = actors.find((row) => row.name === draft?.character)?.role
  const wanted = attackerRole === 'enemy' || attackerRole === 'boss' ? ['player'] : ['enemy', 'boss']
  const opponent = wanted.map((role) => others.find((row) => row.role === role)).find(Boolean) ?? others[0] ?? actors[0]
  const fallback: Stage = { target: opponent?.name ?? '', facesLeft: false, scene: 'hit' }
  const shownStage: Stage = stage ?? (conditions ? { target: conditions.target.name, facesLeft: conditions.target.facesLeft, scene: conditions.scene } : fallback)
  // 장면이 다른 곳(조건 반복표·실험 조건)에서 바뀌면 그 장면에 맞는 결과로 읽는다.
  const shownResult: PreviewResult = (result === 'miss') === (shownStage.scene === 'miss') ? result : shownStage.scene === 'miss' ? 'miss' : 'hit'
  const mapName = savedArena ? savedArena.map ?? '' : conditions?.combat?.map ?? characters.find((row) => row.kind === 'map')?.name ?? ''
  const mapPropName = savedArena?.prop ?? ''
  const mapTargetName = (savedArena && mapStaging?.conditions.target.name) || shownStage.target
  const fights = useFights(gameId, entry.id), fight = decision ? null : fights.chosen
  const loadedViews = useCharacters(gameId, [draft?.character ?? '', offered?.skill.character ?? '', mapStaging?.bundle.skill.character ?? '', shownStage.target, mapTargetName, mapName, mapPropName,
    ...(fight ? [fight.values.attacker.name, fight.values.target.name, fight.scene.map ?? '', fight.scene.prop ?? ''] : [])])
  // Hurt boxes saved from the range card ("character/motion"): laid over the loaded characters so the condition table,
  // the replays and the card all judge with the saved box before the sheet reopens.
  const [savedHurt, setSavedHurt] = useState<Record<string, FrameBox[]>>({})
  // Weapon hands dragged on a recorded fight, laid over the same way.
  const [savedHands, setSavedHands] = useState<HandEdits>({})
  // A snake is hit on its head alone, and a walker on its body, whatever its motions say, so all of them judge with that; its own boxes stay in its file.
  const heads = useSnakeHeads(gameId, loadedViews)
  const views = useMemo(() => Object.fromEntries(Object.entries(loadedViews).map(([name, view]) => [name, view && {
    ...view, motions: view.motions.map((m) => {
      const key = `${name}/${m.name}`
      return { ...m, ...(savedHurt[key] && { hurtboxes: savedHurt[key] }), ...(heads[name] && { hurtboxes: [{ id: 'head', from: 0, to: m.sheet.frameCount - 1, box: heads[name] }] }), ...(Object.hasOwn(savedHands, key) && { hand: savedHands[key] ?? undefined }) }
    }) }])), [loadedViews, savedHurt, savedHands, heads])

  const frameCount = draft ? findSkillMotion(views[draft.character]?.motions, draft.motion)?.sheet.frameCount ?? null : null
  const issues = draft ? [...(draft.version === 1 ? ['옛 형식 · 공격 방식을 골라 새 형식으로 저장'] : []), ...(() => { const parsed = parseSkill(draft); return parsed.ok ? [] : parsed.problems })(), ...skillIssues(draft, frameCount, effects)] : []
  const save = useAutosave(draft ? canonical(draft) + JSON.stringify(statuses.edits) : '', dirty, issues.length, async () => {
    if (!draft) return { ok: false, message: '스킬 없음' }
    const snapshot = draft, sent = statuses.edits
    // As the file will read back: a new kind of attack leaves values here that are not saved.
    const saved = parseSkill(skillDefinition(snapshot))
    written.current = canonical(saved.ok ? saved.value : snapshot)
    const result = await (Object.keys(sent).length ? window.wb.saveSkill(gameId, snapshot, sent) : window.wb.saveSkill(gameId, snapshot))
    if (result.ok) { setBase(snapshot); statuses.saved(sent) }
    return result
  })
  useScreenHelp(decision ? DECISION_HELP : SHEET_HELP)
  // Rule 2: the side panel changes its tab only for what the person did. Opened with a request still under
  // way, it starts on 에이전트; an agent's state changing later (작업 중 → 결과 도착) leaves the tab the person is on.
  // Before that first read lands, a tab picked or a field in the side panel in use is the person's choice.
  const tabChosen = useRef(false)
  const choose = (tab: SideTab): void => { tabChosen.current = true; setSideTab(tab) }
  useEffect(() => {
    if (tabChosen.current || !experiment.loaded) return
    tabChosen.current = true
    const busy = typeof document !== 'undefined' && document.activeElement?.closest('.side-panel') != null
    if (!busy && attempt && attempt.state !== 'adopted' && attempt.state !== 'rejected') { setSideTab('agent'); setAgentOpen(true) }
  }, [experiment.loaded])
  // Rule 3: what the side panel newly has to show (a value asked for from the timeline, a failed 복제) closes the help.
  const closeHelp = useHelp()?.close
  const tell = (text: string): void => { setNotice(text); if (text) closeHelp?.() }
  // A timeline pick shows its values: on 값, over the help (rule 3), each time it is asked for.
  const showValues = useCallback(() => { tabChosen.current = true; closeHelp?.(); setSideTab('values') }, [closeHelp])
  const confirmFor = attempt?.record.id ?? ''
  useEffect(() => setConfirmProblem(''), [confirmFor])

  const current = draft ? bundleOf(draft, effects) : null
  // The stage shows the result of confirming, retaining edits the proposal did not change.
  const proposal = offered && from && current ? mergeBundles(from, current, offered) : offered
  const mode: Compare = proposal ? compare : 'current'
  // A result that arrives while a value is typed on the stage waits beside it: switching to it would throw the typing away.
  const waits = proposal !== null
  useLayoutEffect(() => {
    const typed = document.activeElement
    if (waits && typed instanceof HTMLInputElement && typed.closest('.ss-root, .ss-head')) setCompare('current')
  }, [waits])
  const side: Side = mode === 'alternate' ? slot : mode === 'proposal' ? 'proposal' : 'current'
  const shown = side === 'proposal' && proposal ? proposal : current
  const mapReplay = savedArena && side === 'current' ? mapStaging?.bundle ?? shown : shown
  const { item } = useAttackerItem(gameId, (view === 'range' ? draft?.character : view === 'map' && !fight ? mapReplay?.skill.character : shown?.skill.character) ?? null)
  const itemSkills = item?.combat?.skills ?? []
  const missingItemSkill = itemSkills.length > 0 && !entry.gameNames?.some((name) => itemSkills.includes(name))
  // A projectile or an area attack has no attack boxes, and the file then drops them. This screen keeps the last ones
  // until it closes, so turning the skill back into a melee or dash brings them back even after the draft was saved and
  // read again. The notice says so when they leave the file.
  // Above the early return: a file fixed while the sheet is open must not change the hook count.
  const keptBoxes = useRef<AttackBox[] | null>(null)

  if (!draft || !current || !shown) {
    return <main className="sk-sheet" aria-label="스킬 화면">
      {onClose && <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트 목록</Button>}
      <h1 className="sk-title">{entry.id}</h1>
      <p role="alert" className="sk-problem">스킬 파일 읽기 실패 · {entry.problem} · skill.json 고치기(앱은 덮어쓰지 않음)</p>
      {!decision && <SkillGameNames gameId={gameId} id={entry.id} skills={plays.skills} focus={gameNameFocus} />}
      <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/skill.json`)}>폴더 열기</Button>
    </main>
  }

  const reverts = offered && from ? bundleDiff(current, mergeBundles(from, current, offered, true)) : []
  // What the header's 이 값으로 확정 writes: the latest attempt's result (a proposal; one whose write failed is still one,
  // V3 review P1), whichever past result is being compared. Its conflict is warned of.
  const confirmBundle = confirmState ? attempt?.result?.bundle ?? null : null
  const confirmFrom = !confirmBundle || !attempt ? null : attempt.mergeBase !== undefined ? attempt.mergeBase
    : known ? proposalBase(known.experiment, (id) => known.attempts.find((item) => item.record.id === id)?.input?.staging?.bundle ?? null, attempt.record.id).bundle : null
  const confirmReverts = confirmBundle && confirmFrom ? bundleDiff(current, mergeBundles(confirmFrom, current, confirmBundle, true)) : []
  const handEdited = offered !== null && from !== null && entry.skill !== null && !sameBundle(from, bundleOf(entry.skill, effects))
  const aView = views[shown.skill.character] ?? null
  const aMotion = findSkillMotion(aView?.motions, shown.skill.motion) ?? null
  const tView = views[shownStage.target] ?? null
  const tMotionName = conditions && conditions.target.name === shownStage.target ? conditions.target.motion
    : tView ? defaultMotion(toCandidate('character', tView), 'target') : ''
  const tMotion = tView?.motions.find((m) => m.name === tMotionName) ?? tView?.motions[0] ?? null
  const play: StagePlay = { skill: shown.skill, effects: new Map(shown.effects.map((effect) => [effect.id, effect])), sheets }
  const draftMotion = findSkillMotion(views[draft.character]?.motions, draft.motion) ?? null
  const durationsOf = (m: typeof aMotion): number[] | null => m ? motionDurations(m) : null
  const rangeTarget: RangeTarget = { character: shownStage.target, title: tView?.displayName ?? shownStage.target, motion: tMotion, scale: tView?.gameScale,
    ...(heads[shownStage.target] && tView?.trail && { only: { part: hitPartName(tView.trail), way: trailWay(tView.trail) }, onHead: onShowCharacter && (() => onShowCharacter(shownStage.target)) }) }
  const mapBundle = withCombat(mapReplay ?? shown)
  const mapAttacker = views[mapBundle.skill.character] ?? null
  const mapTarget = views[mapTargetName] ?? null
  const mapAsset = views[mapName] ?? null
  const mapProp = views[mapPropName] ?? null
  const mapPlaced = savedArena ?? mapPreviewScene(mapBundle.skill, mapName || null, mapAttacker, mapTarget, combatView)
  // A boss and the hero stand still for a short time only, here as in the game.
  const mapScene = mapBundle.skill.combat?.status !== undefined && mapPlaced.arena && (mapTarget?.role === 'boss' || mapTarget?.role === 'player')
    ? { ...mapPlaced, arena: { ...mapPlaced.arena, targets: mapPlaced.arena.targets.map((one) => ({ ...one, stopLimited: true })) } } : mapPlaced
  const way = wayOf(draft)
  const changes = proposal ? bundleDiff(current, proposal) : []
  const mcpAttempt = mcp && known ? known.attempts.find((item) => item.record.id === mcp.attemptId) ?? null : null
  const loaded = (name: string): boolean => name in views
  const waiting = !loaded(shown.skill.character) ? '캐릭터 읽는 중…' : aView === null ? `${shown.skill.character} 없음` : !aMotion ? `${shown.skill.motion} 동작 없음` : null
  const sideLabel = side === 'proposal' ? '제안 값' : '현재 값'
  const attacker = aView?.displayName ?? shown.skill.character
  /** Every change here is one step of ⌘Z. */
  const put = (next: SkillFile, changed: StatusEdits = {}): void => {
    setHistory(({ back }) => ({ back: [...back.slice(-99), stepOf(changed)], forth: [] }))
    setDraft(next)
    if (Object.keys(changed).length) statuses.edit(changed)
  }
  /** The skill now, with these named statuses as they are now. */
  const stepOf = (changed: StatusEdits, hands: HandEdits = {}): Step => ({ skill: draft, statuses: Object.fromEntries(Object.keys(changed).map((id) => [id, statuses.named[id] ?? null])),
    hands: Object.fromEntries(Object.keys(hands).map((key) => [key, handAt(key)])) })
  const handAt = (key: string): MotionHand | null => {
    const [character, motion] = key.split('/')
    return views[character]?.motions.find(({ name }) => name === motion)?.hand ?? null
  }
  /** Written at once, to the character's asset.json. */
  const writeHands = (hands: HandEdits): void => {
    for (const [key, hand] of Object.entries(hands)) {
      const before = handAt(key), [character, motion] = key.split('/')
      setSavedHands((all) => ({ ...all, [key]: hand }))
      void window.wb.saveHand(gameId, character, motion, hand).catch((error: unknown) => ({ ok: false as const, message: errorText(error) })).then((result) => {
        if (result.ok) return
        setSavedHands((all) => all[key] === hand ? { ...all, [key]: before } : all)
        tell(`무기 자리를 저장하지 못했습니다 · ${result.message}`)
      })
    }
  }
  const putHand = (character: string, motion: string, hand: MotionHand | null): void => {
    const hands = { [`${character}/${motion}`]: hand }
    setHistory(({ back }) => ({ back: [...back.slice(-99), stepOf({}, hands)], forth: [] }))
    writeHands(hands)
  }
  const set = (patch: Partial<SkillFile>): void => put({ ...draft, ...patch })
  /** Values are changed on the picture. An old or undecided skill keeps the form until it can be saved. */
  const onStage = !decision && draft.version === 2 && way !== null
  const changeWay = (kind: Delivery['kind'], box?: CombatBox, shotAt?: { x: number; y: number }): void => {
    const boxes = draft.version === 2 ? draft.hitboxes ?? [] : []
    const objectWay = kind === 'projectile' || kind === 'area'
    if (objectWay && boxes.length) keptBoxes.current = boxes
    let next = withDelivery(draft, kind, combatView)
    if (shotAt) next = startShot(next, shotAt, combatView)
    const kept = !objectWay && !boxes.length ? keptBoxes.current ?? [] : []
    // A kept box comes back only whole inside the judgement frames as they are now (say which did not).
    const back = kept.filter((b) => b.from >= next.activeStart && b.to <= next.activeEnd)
    const lost = kept.filter((b) => !back.includes(b))
    if (back.length) next = { ...next, hitboxes: back, hitbox: back[0].box }
    else if (box && !boxes.length) next = withNewBox(next, box)
    set(next)
    if (objectWay && boxes.length) { setNotice(`공격 범위 ${boxes.length}개는 ${DELIVERY_WORDS[kind].name}에 안 씀 · 저장하면 빠짐 · 닫기 전에 직접 때림이나 돌진으로 돌아오면 되살림`); return }
    if (objectWay && draft.version === 1) { setNotice(`옛 형식 공격 범위는 ${DELIVERY_WORDS[kind].name}에 안 씀 · 저장하면 빠지고 되살릴 수 없음`); return }
    if (!kept.length) return
    keptBoxes.current = null
    const frames = (b: AttackBox): string => b.from === b.to ? `${b.from + 1}번` : `${b.from + 1}~${b.to + 1}번`
    const names = lost.map((b) => `상자 ${kept.indexOf(b) + 1}(${frames(b)})`).join(', ')
    setNotice(lost.length
      ? `${back.length ? `공격 범위 ${back.length}개 되살림 · ` : ''}${names}은 판정 구간(${next.activeStart + 1}~${next.activeEnd + 1}번) 밖이라 못 되살림`
      : `공격 범위 ${back.length}개 되살림`)
  }
  const step = (from: 'back' | 'forth', to: 'back' | 'forth'): void => {
    const next = history[from].at(-1)
    if (!next) return
    setHistory({ ...history, [from]: history[from].slice(0, -1), [to]: [...history[to], stepOf(next.statuses, next.hands)] })
    setDraft(next.skill)
    writeHands(next.hands)
    if (Object.keys(next.statuses).length) statuses.edit(next.statuses)
  }
  const effectEntry = openEffect === null ? null : plays.effects.find((item) => item.id === openEffect) ?? null
  const pickMotion = (character: string, motionView: CharacterView | null | undefined, motion: string): void => {
    const count = findSkillMotion(motionView?.motions, motion)?.sheet.frameCount ?? 1
    const clamp = (value: number): number => Math.max(0, Math.min(count - 1, value))
    set({ character, motion, hitFrame: clamp(draft.hitFrame), activeStart: clamp(draft.activeStart), activeEnd: clamp(draft.activeEnd),
      effects: draft.effects.map((item) => ({ ...item, frame: clamp(item.frame) })),
      ...(draft.sounds ? { sounds: draft.sounds.map((item) => ({ ...item, frame: clamp(item.frame) })) } : {}) })
  }

  const plan = (): RequestPlan => {
    if (dirty) return { blocked: issues.length ? '값 직접 고치기에 저장 안 된 값 있음' : '값 저장 중' }
    if (!entry.skill) return { blocked: '스킬 파일 읽기 실패' }
    const now = bundleOf(entry.skill, effects)
    if (known) {
      if (attempt?.state === 'review') return { experiment: known.experiment.id, from: attempt.record.id }
      // An experiment set up elsewhere (스킬·피격 실험's 실험으로 남기기) and not asked yet: its own start is the point.
      if (known.attempts.length === 0) return { experiment: known.experiment.id, from: null }
      const base = [...known.attempts].reverse().find((item) => item.result?.bundle && !item.record.rejected && sameBundle(item.result.bundle, now))
      if (base) return { experiment: known.experiment.id, from: base.record.id }
      const start = known.experiment.start.staging
      if (start && sameBundle(start.bundle, now)) return { experiment: known.experiment.id, from: null }
    }
    // The values changed since (by hand or a confirmed result with new effect copies): a new experiment from them.
    const keep = conditions && conditions.target.name === shownStage.target && conditions.scene === shownStage.scene && conditions.target.facesLeft === shownStage.facesLeft
    const next: StagingConditions = keep && conditions ? conditions
      : { target: { name: shownStage.target, motion: tMotion?.name ?? '', facesLeft: shownStage.facesLeft }, attackerFacesLeft: false, scene: shownStage.scene, seed: SEED }
    return { create: { name: `${entry.skill.name} 다듬기`.slice(0, 60), kind: 'staging', targetLabel: entry.skill.name, scene: null, staging: { bundle: now, conditions: next }, importedFrom: null } }
  }

  const basisOf = (next: RequestPlan): string | null => {
    if ('blocked' in next) return null
    if ('create' in next) return experiment.view ? '요청 뒤 값을 직접 고침 · 다시 요청은 현재 값에서 새로' : '요청 바탕 · 현재 값'
    if (next.from === null) return '다시 요청 바탕 · 현재 값'
    const n = experiment.view?.attempts.find((item) => item.record.id === next.from)?.record.n
    if (attempt?.state === 'review' && next.from === attempt.record.id) {
      return `다시 요청 바탕 · 제안 값(결과 ${n})${handEdited ? ' · 내가 고친 값은 반영해도 남음(에이전트도 바꾼 값 빼고)' : ''}`
    }
    return `다시 요청 바탕 · 현재 값(결과 ${n}에서 반영)`
  }

  // The agent's state in a word for the state line (the line keeps room for what comes next); the agent tab
  // says the rest.
  const badge = attempt === null ? null : attempt.state === 'review' ? { text: '내 차례', tone: 'turn' }
    : attempt.state === 'working' || run?.state === 'running' ? { text: '에이전트 작업 중', tone: 'work' }
    : attempt.state === 'waiting' ? { text: queued !== null ? '대기' : '요청 저장됨', tone: 'work' }
    : attempt.state === 'failed' || attempt.state === 'invalid' ? { text: '멈춤', tone: 'stop' } : null

  const pickView = (next: View): void => {
    tabChosen.current = true
    playhead.seek(0); setMcp(null); setView(next)
    // A start asked from the header waits for the Godot view's plan; leaving the view drops it.
    if (next !== 'godot') setGodotPending(false)
    if (next === 'range') setSideTab('range')
    else if (sideTab === 'range') setSideTab('values')
  }
  const compareGroup = <div className="sk-seg sk-compare" role="group" aria-label="비교">
    {COMPARES.map((item) => <button key={item.id} type="button" aria-pressed={!mcp && mode === item.id} disabled={item.id !== 'current' && (!proposal || (item.id === 'alternate' && view !== 'app'))}
      title={item.id !== 'current' && !proposal ? '제안 기다리는 중' : item.id === 'alternate' && view !== 'app' ? '앱에서 미리 보기에서만' : undefined}
      onClick={() => { setMcp(null); setCompare(item.id); setSlot('proposal') }}>{item.id === 'current' && view === 'map' && savedArena ? '실험 값' : item.label}</button>)}
  </div>
  const diffCard = proposal && <section className="sk-card sk-diff" aria-label="바뀐 곳">
    <h2 className="sk-card-title">바뀐 곳 {changes.length}개</h2>
    {changes.length ? <ul>{changes.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p className="sk-meta">현재 값과 같음</p>}
  </section>
  const mcpReplay = mcpAttempt && known && mcp && <>
    <p className="sk-meta">AI가 연 결과 {mcpAttempt.record.n} 재생 중 · 보기를 고르면 돌아감</p>
    <StagingReview key={`${mcpAttempt.record.id}:${mcpAttempt.result?.savedAt ?? 'waiting'}:${mcp.nonce}`} gameId={gameId} view={known} attempt={mcpAttempt} playhead={playhead}
      onPlayAsset={() => setMcp(null)} focus={mcp} />
    <FeedbackBox gameId={gameId} experiment={known.experiment.id} attempt={mcpAttempt} playhead={playhead} onSaved={experiment.reload} onMessage={tell} />
  </>
  const editDefault = (field: DefaultField): void => {
    tabChosen.current = true
    closeHelp?.()
    const group = GROUP_OF(field)
    if (group) setGroups((open) => new Set([...open, group]))
    if (field.kind === 'synth') setUnder('sweep')
    else setSideTab('values')
    setFocusTarget((was) => ({ field, nonce: (was?.nonce ?? 0) + 1 }))
  }
  const stageView = (under?: (timeline: ReactNode, result: PreviewResult) => ReactNode) => <StageView playhead={playhead}
    cast={{ attacker: aMotion ? { title: attacker, motion: aMotion, facesLeft: conditions?.attackerFacesLeft ?? false, item, gameId, scale: aView?.gameScale } : null,
      target: tMotion ? { title: tView?.displayName ?? shownStage.target, motion: tMotion, facesLeft: shownStage.facesLeft, scale: tView?.gameScale } : null,
      waiting, hitFrame: Math.min(shown.skill.hitFrame, (aMotion?.sheet.frameCount ?? 1) - 1), targetGap: gap, view: combatView }}
    show={{ scene: shownStage.scene, result: shownResult, seed: conditions?.seed ?? SEED, profile: stagingToProfile({ ...shown.skill.staging, ...previewAudio }), play,
      seekKey: `${shown.skill.character}|${shown.skill.motion}|${shown.skill.hitFrame}`, showHitbox: true,
      pathGuide: pathGuide.shown && pathGuide.guide && pathGuide.guide.startFrame < (aMotion?.sheet.frameCount ?? 0) ? pathGuide.guide : undefined,
      palettes: { game: aView?.gamePalette?.swatches, attacker: aView?.paletteSwatches, target: tView?.paletteSwatches } }}
    sound={{ on: soundOn, onSound: sound.play, attachedAudio, attachedOn }}
    extras={{ slot: null, alternate: mode === 'alternate', onWrap: () => setSlot((s) => s === 'current' ? 'proposal' : 'current'),
      onSwap: proposal ? () => { setCompare((c) => c === 'alternate' ? c : c === 'current' ? 'proposal' : 'current') } : undefined,
      tag: [proposal ? sideLabel : '', gap !== null ? `${tView?.displayName ?? shownStage.target} 자리 ${gap}px` : ''].filter(Boolean).join(' · ') || undefined,
      under,
      renderTimeline: (context) => <SkillTrack context={context} skill={shown.skill} result={context.result} pieceResult={gap === null ? shownResult : context.result} pathGuide={pathGuide.guide}
        editable={side === 'current' && draft.version === 2}
        lockedReason={side !== 'current' ? '제안 값 보는 중 · 고치려면 현재 값으로' : '옛 형식(v1) · 새 형식으로 옮긴 뒤 고치기'}
        options={{ effects: plays.effects.flatMap((item) => item.effect ? [{ id: item.id, name: item.effect.name }] : []),
          sounds: (plays.sounds ?? []).flatMap((item) => item.sound ? [{ id: item.id, name: item.sound.name }] : []), targetName: tView?.displayName ?? shownStage.target, item }}
        onChange={set} onEditDefault={decision ? undefined : editDefault} detailHost={decision ? null : detailHost} onDetail={decision ? undefined : showValues} /> }} />
  const targetPick = <label className="sk-inline"><span className="sk-meta">피격자</span><select className="input" aria-label="피격자" value={shownStage.target} onChange={(e) => { setGap(null); setStage({ ...shownStage, target: e.target.value }) }}>
    {!actors.some((row) => row.name === shownStage.target) && shownStage.target && <option value={shownStage.target}>{shownStage.target}</option>}
    {actors.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
  const resultPick = (stageResult: PreviewResult) => <div className="sk-seg" role="group" aria-label="장면">
    {PREVIEW_RESULTS.map((item) => <button key={item} type="button" aria-pressed={(gap === null ? shownResult : stageResult) === item}
      onClick={() => { setGap(null); setResult(item); setStage({ ...shownStage, scene: item === 'miss' ? 'miss' : 'hit' }) }}>{RESULT_LABEL[item]}</button>)}
  </div>
  const checks = <>
    <label className="fx-check"><input type="checkbox" checked={shownStage.facesLeft} onChange={(e) => setStage({ ...shownStage, facesLeft: e.target.checked })} />피격자 그림이 왼쪽을 보고 있음</label>
    <label className="fx-check"><input ref={synthBox} id="sk-synth-sound" type="checkbox" checked={soundOn} onChange={(e) => { if (e.target.checked) sound.unlock(); setSoundOn(e.target.checked) }} />합성 타격음</label>
    {soundOn && <>
      <ValueRow label="합성 타격음 시점" unit="ms" value={previewAudio.soundOffset ?? shown.skill.staging.soundOffset} min={-60} max={120} onCommit={(soundOffset) => setPreviewAudio({ ...previewAudio, soundOffset })} />
      <ValueRow label="합성 타격음 음량" unit="%" value={previewAudio.volume ?? shown.skill.staging.volume} min={0} max={100} onCommit={(volume) => setPreviewAudio({ ...previewAudio, volume })} />
    </>}
    <label className="fx-check"><input type="checkbox" checked={attachedOn} onChange={(e) => { if (e.target.checked) attachedAudio.unlock(); setAttachedOn(e.target.checked) }} />붙인 소리 듣기</label>
  </>
  const sweep = <SweepTable skill={shown.skill} status={resolveStatus(shown.skill, statuses.named)} durations={aMotion ? durationsOf(aMotion) : null} target={tView} targetTitle={tView?.displayName ?? shownStage.target}
    view={combatView} aim={!onStage ? undefined : aView?.role === 'enemy' || aView?.role === 'boss' ? 'enemy' : 'hero'} picked={gap} onPick={(distance, cell) => { setGap(distance); setStage({ ...shownStage, scene: cell.outcome === 'miss' ? 'miss' : 'hit' }); playhead.play(0) }} />
  const godotView = <><p className="sk-meta">무기 피해 보정 없이 검사</p><GodotView gameId={gameId} bundle={withCombat(shown)} attacker={aView} target={tView} targetName={shownStage.target} scene={conditions?.combat && !conditions.combat.arena ? conditions.combat : { ...DEFAULT_SCENE, targetX: 120 }}
    motionTarget={heads[shownStage.target] ? loadedViews[shownStage.target] ?? undefined : undefined}
    playhead={playhead} sheets={sheets} ready={godotReady} onOpenSettings={onOpenSettings} label={sideLabel} onCombat={onCombat ? () => onCombat(entry.id) : undefined}
    characters={characters} saved={!dirty && save.kind === 'saved'} onOpenExperiment={onOpenExperiment} onPreparation={setShowsPreparation}
    primary={decision ? undefined : { pending: godotPending, onTaken: () => setGodotPending(false), onState: setGodotState }} /></>
  const undo = { can: history.back.length > 0, run: () => step('back', 'forth'), canRedo: history.forth.length > 0, redo: () => step('forth', 'back') }
  const fightEdits = !onStage || side !== 'current' ? null : { skill: put, hand: putHand, sharing: (character: string, motion: string) => plays.skills.flatMap(({ id, skill }) =>
    skill && id !== entry.id && skill.character === character && (skill.motion === motion || idleMotion(views[character]?.motions ?? [])?.name === motion) ? [skill.name] : []) }
  const mapView = <MapView gameId={gameId} named={statuses.named} item={item} bundle={mapBundle} attacker={mapAttacker} target={mapTarget} targetName={mapTargetName} map={fight ? views[fight.scene.map ?? ''] ?? null : mapAsset} prop={fight ? views[fight.scene.prop ?? ''] ?? null : mapProp}
    fights={decision ? null : fights} now={{ bundle: withCombat(shown), named: statuses.named, item, attacker: aView, view: combatView }} fightAttacker={fight ? views[fight.values.attacker.name] ?? null : null} fightTarget={fight ? views[fight.values.target.name] ?? null : null} edits={fightEdits}
    undo={fightEdits && <FightUndo undo={undo} />}
    scene={mapScene} playhead={playhead} sheets={sheets} ready={godotReady} onOpenSettings={onOpenSettings} label={side === 'current' && savedArena ? '실험 값' : sideLabel}
    onCombat={onCombat ? () => onCombat(entry.id, savedArena ? { bundle: mapBundle, scene: savedArena, target: mapTargetName } : undefined) : undefined} />
  // The basis that only says "from the values now" is in the help; one that names a result or a hand edit stays.
  const basis = basisOf(plan())
  const refine = <RefinePanel gameId={gameId} view={experiment.view} earlier={experiment.earlier} attemptId={focus?.attempt ?? null} plan={plan}
    basis={!decision && basis !== null && GENERIC_BASIS.includes(basis) ? null : basis} reverts={pastAttempt ? [] : reverts} decision={decision}
    quiet confirmBlocked={dirty || save.kind === 'saving'} onPrimary={setConfirmState} onReveal={decision ? undefined : showAgent} onFailure={setConfirmProblem}
    onRun={decision ? setRunState : undefined} footHost={decision ? footHost : undefined} onPast={(experimentId, attemptId) => { setMcp(null); setCompare('proposal'); setPast({ experiment: experimentId, attempt: attemptId }) }} past={past}
    onChanged={experiment.reload} onDecided={onDecided} />
  const pastNote = pastAttempt && <p className="sk-meta" role="status">결과 {pastAttempt.record.n}을 현재 값과 비교 중 · 읽기만
    {' '}<button type="button" className="sk-link" onClick={() => setPast(null)}>비교 끝내기</button></p>

  // ── 스킬 한 장 (Skill-Sheet.dc.html): 화면 머리, 보기 줄, 무대와 그 아래 탭, 옆 패널의 값 · 공격 범위 · 에이전트 ──
  const effectName = (id: string): string | undefined => effects.get(id)?.name
  const showMapSummary = view === 'map' && !mcpAttempt && savedArena !== null
  const summarySkill = showMapSummary ? mapBundle.skill : draft
  const summaryMotion = showMapSummary ? findSkillMotion(mapAttacker?.motions, summarySkill.motion) ?? null : draftMotion
  const summaryEffectName = showMapSummary ? (id: string) => mapBundle.effects.find((effect) => effect.id === id)?.name : effectName
  const [attackStyle, ...summaryParts] = summaryLine(summarySkill, durationsOf(summaryMotion), summaryEffectName).split(' · ')
  const summary = summaryParts.join(' · ')
  const [badgeWord, ...badgeRest] = badge?.text.split(' · ') ?? []
  // Rule 5: 굵은 상태 · 다음: … · 요약. The line is cut at its end, so what turns things on comes before the summary.
  // 옛 형식 always says first that edits are not saved, the agent's state after it.
  const legacy = draft.version === 1
  const savedMap = focus?.justSavedMap && view === 'map' && !attempt
  const saving = save.kind === 'saving'
  const draftStatus = saving ? '스킬 변경 저장 중' : dirty || save.kind === 'error' ? '스킬 변경 저장 안 됨' : ''
  const word = draftStatus || (savedMap ? '실험 저장됨' : legacy ? '옛 형식' : badge ? badgeWord : '저장됨')
  const said = [
    savedMap && draftStatus ? '실험 저장됨' : '',
    legacy ? (savedMap || draftStatus ? '옛 형식 · 고쳐도 저장되지 않음' : '고쳐도 저장되지 않음') : '',
    draftStatus || legacy ? badge?.text ?? '' : badgeRest.join(' · ')
  ].filter(Boolean).join(' · ')
  // 다음: only for the 주 버튼 (rule 5 narrowed): 이 값으로 확정 when it is the one, else what turns Godot로 검사 on. An off
  // 보조 버튼's reason is in its title and "?".
  // 옛 형식 with no way: choosing one is what lets edits be saved, so it comes before the Godot condition.
  const next = confirmState ? confirmState.label : way === null ? '공격 방식 고르기' : godotReady === false ? '게임 설정에서 Godot 실행 파일 정하기' : ''
  const status: ScreenStatus = { word, live: true, rest: <>
    {onStage ? said || (next ? '' : '고치면 바로 저장됩니다') : said && <>{said} · </>}{onStage && said && next && ' · '}
    {next && <><span className="screen-head-next">다음: {next}</span>{!onStage && ' · '}</>}
    {!onStage && <span title={summary}>{summary}</span>}<CombatCheckVenue gameId={gameId} skill={draft} />
  </> }
  const removeSkill = async (): Promise<void> => {
    try {
      const allowed = await window.wb.deleteSkill(gameId, draft.id, true)
      if (!allowed.ok) { tell(allowed.message); return }
      if (!window.confirm(`스킬 “${draft.name}”을 지울까요? 붙인 이펙트는 남습니다.`)) return
      const result = await window.wb.deleteSkill(gameId, draft.id)
      if (result.ok) onDeleted?.()
      else tell(result.message)
    } catch (error) { tell(errorText(error)) }
  }
  const more: MoreItem[] = [
    { label: '복제', onSelect: () => void window.wb.createSkill(gameId, { ...draft, name: `${draft.name} 복사`.slice(0, 40) }).then((result) => result.ok ? onDuplicated?.(result.id) : tell(result.message), (error: unknown) => tell(errorText(error))) },
    { label: '삭제', onSelect: () => void removeSkill() },
    { label: '폴더 열기', onSelect: () => void window.wb.revealInFinder(gameId, `${entry.dir}/skill.json`) }]
  const godot = view === 'godot' && !mcpAttempt && godotState ? godotState
    : { label: 'Godot로 검사', disabled: godotReady !== true, reason: godotReady === false ? 'Godot 실행 파일 없음 · 게임 설정에서 정하기' : null }
  const godotButton = <Button variant={confirmState ? 'ghost' : 'primary'} disabled={godot.disabled} title={godot.reason ?? undefined}
    onClick={() => { pickView('godot'); setGodotPending(true) }}>{godot.label}</Button>
  // Any effect of this skill with layers/ sheets asks for the layer effect add-on.
  const usesLayerEffect = (draft?.effects ?? []).some((ref) => Object.keys(plays.effects.find((item) => item.id === ref.effect)?.layerImages ?? {}).length > 0)
  // On the stage the add-on is asked for only by a skill that has something an older game cannot play.
  const usesEffects = draft.effects.length > 0 || !!deliveryOf(draft)?.bodyEffect || !!deliveryOf(draft)?.endEffect
  const usesAdditions = (['warn', 'trail', 'safe', 'guard', 'shots', 'shotHeight', 'aim', 'status'] as const).some((key) => draft.combat?.[key] !== undefined)
  const locked = side !== 'current' ? '제안 값 보는 중 · 고치려면 현재 값으로' : null
  const olderFeature = usesLayerEffect ? 'effectLayers' : !onStage || usesEffects ? 'effects' : null
  const addonNotice = <div className="sk-head-addon" aria-hidden={view === 'godot' && !mcpAttempt && showsPreparation}>
    <PlayAddonUpdate gameId={gameId} features={[...(olderFeature ? [olderFeature] as const : []), ...(draft.combat?.status === undefined ? [] : resolveStatus(draft, statuses.named)?.effect ? ['statusEffect'] as const : ['status'] as const), ...(hasFeel(draft) ? ['screenFeel'] as const : [])]} install inline />
  </div>
  const openGameNames = (): void => {
    if (onStage) { setNamesOpen(!namesOpen); setGameNameFocus((request) => request + 1); return }
    if (view === 'godot') pickView('app')
    showValues()
    setGroups((open) => new Set([...open, 'basic']))
    setGameNameFocus((request) => request + 1)
  }
  const gameNamesButton = <Button variant="text" onClick={openGameNames}>{entry.gameNames?.length ? `게임에서 부르는 이름 · ${entry.gameNames.join(', ')}` : '코드에서 부를 이름 정하기'}</Button>
  const head = <ScreenHeader back={onClose ? { label: backLabel, onClick: onClose } : undefined} title={onStage
    ? <span className="ss-head"><Words key={draft.name} value={draft.name} label="스킬 이름" most={40} className="ss-title" locked={locked !== null} onValue={(name) => put({ ...draft, name })} /></span> : draft.name}
    notice={onStage ? undefined : <>{!decision && gameNamesButton}{addonNotice}</>}
    meta={`스킬 · ${attackStyle}`} status={status} more={more}
    actions={confirmState ? godotButton : undefined}
    primary={confirmState ? <Button variant="primary" keycapAfter="Enter" disabled={confirmState.disabled} onClick={confirmState.confirm}>{confirmState.label}</Button> : godotButton} />
  const godotStage = view === 'godot' && !mcpAttempt
  const hideSide = onStage ? !agentOpen : !decision && godotStage && sideTab === 'values'
  const viewBar = <>
    <div className="view-tabs" role="group" aria-label="보기">
      {(onStage ? STAGE_VIEWS : VIEWS).map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={!mcp && view === item.id} onClick={() => pickView(item.id)}>{item.label}</button>)}
    </div>
    {onStage && (usesEffects || usesAdditions || hasFeel(draft)) && addonNotice}
    <span className="view-gap" />
    {onStage && gameNamesButton}
    {(!onStage || proposal || (view === 'map' && savedArena)) && compareGroup}
    {onStage ? <Button variant="text" aria-pressed={agentOpen} onClick={() => { tabChosen.current = true; setAgentOpen(!agentOpen) }}>에이전트</Button>
      : hideSide && <Button variant="text" onClick={() => choose('agent')}>에이전트</Button>}
  </>
  const underTabs = (timeline: ReactNode, stageResult: PreviewResult) => <section className="sk-under" aria-label="무대 아래">
    <div className="sk-under-bar">
      <div className="view-tabs" role="group" aria-label="무대 아래 탭">
        {UNDER_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={under === item.id} onClick={() => setUnder(item.id)}>{item.label}</button>)}
      </div>
      <span className="view-gap" />
      {targetPick}
      {resultPick(stageResult)}
    </div>
    {/* The three panels share one cell, so switching them never moves the stage (the tallest sets the height). */}
    <div className="sk-under-panels">
      <div className="sk-under-body" data-off={under !== 'timeline' || undefined}>
        {!decision && pathGuide.controls(aMotion?.sheet.frameCount ?? 0)}{timeline}
      </div>
      <div className="sk-under-body" data-off={under !== 'meter' || undefined}>
        {aMotion && <FrameMeter skill={shown.skill} durations={durationsOf(aMotion) ?? []} hit={stageResult !== 'miss'} playhead={playhead} />}
      </div>
      <div className="sk-under-body sk-under-sweep" data-off={under !== 'sweep' || undefined}><div className="sk-stage-options">{checks}</div>{sweep}</div>
    </div>
  </section>
  const toggleGroup = (group: Group): void => {
    // A lane's request is used once: a group opened again by hand does not jump to an old field.
    setFocusTarget(null)
    setGroups((open) => { const next = new Set(open); if (next.has(group)) next.delete(group); else next.add(group); return next })
  }
  const combat = draft.combat ?? DEFAULT_COMBAT
  const staged = (key: keyof SkillFile['staging']): string => `${STAGING_SPECS.find((spec) => spec.key === key)?.label.split(' ')[0] ?? key} ${draft.staging[key]}`
  const groupRows: readonly { id: Group; title: string; summary: string; body: () => ReactNode }[] = [
    { id: 'basic', title: '기본', summary: [views[draft.character]?.displayName ?? draft.character, draft.motion, way ? DELIVERY_WORDS[way].name : '공격 방식 미정', entry.gameNames?.length ? `게임: ${entry.gameNames.join(', ')}` : '게임에서 안 씀'].join(' · '),
      body: () => <SkillBasicFields draft={draft} set={set} characters={actors} aView={views[draft.character]} aMotion={draftMotion} pickMotion={pickMotion} onRequestMotion={onRequestMotion} view={combatView} onWay={changeWay}
        gameNames={!decision && <SkillGameNames gameId={gameId} id={entry.id} skills={plays.skills} focus={gameNameFocus} />} /> },
    { id: 'timing', title: '발동', summary: `시작 ${draft.activeStart + 1}번 · 맞는 컷 ${draft.hitFrame + 1}번 · 끝 ${draft.activeEnd + 1}번`,
      body: () => <SkillTimingFields draft={draft} set={set} aMotion={draftMotion} frameCount={frameCount} effects={plays.effects.flatMap(item => item.effect ? [{ id: item.id, name: item.effect.name }] : [])} /> },
    { id: 'damage', title: '피해와 재사용', summary: `${draft.cooldownMs}ms`, body: () => <SkillDamageFields draft={draft} set={set} /> },
    { id: 'staging', title: '연출', summary: ['hitstop', 'flash', 'knockback', 'shake'].map((key) => staged(key as keyof SkillFile['staging'])).join(' · '),
      body: () => <SkillStagingFields draft={draft} set={set} focus={focusTarget} /> },
    { id: 'combat', title: '이동과 피격', summary: `경직 ${combat.stunMs} · 회복 ${combat.recoveryMs} · 밀림 ${combat.knockMs}`,
      body: () => <section className="fx-panel" aria-label="이동과 피격"><CombatSettingsFields showReaction={false} value={combat} onChange={(next) => set({ combat: next })} /></section> },
    { id: 'effects', title: '붙인 이펙트', summary: skillEffectsSummary(draft, effectName),
      body: () => <SkillEffectFields draft={draft} set={set} plays={plays} effects={effects} aMotion={draftMotion} frameCount={frameCount} onOpenEffect={setOpenEffect} focus={focusTarget} /> },
    { id: 'sounds', title: '붙인 소리', summary: String(draft.sounds?.length ?? 0),
      body: () => <SkillSoundFields draft={draft} set={set} plays={plays} aMotion={draftMotion} frameCount={frameCount} onShowSound={setOpenSound} focus={focusTarget} /> }]
  const singleEffects = groupRows.find((group) => group.id === 'effects')
  const otherGroups = groupRows.filter((group) => group.id !== 'effects')
  const groupRow = (group: (typeof groupRows)[number]) => <div key={group.id} className="sk-group">
    <button type="button" className="sk-group-head" aria-expanded={groups.has(group.id)} onClick={() => toggleGroup(group.id)}>
      <Icon name={groups.has(group.id) ? 'chevronDown' : 'chevronRight'} size={14} /><b>{group.title}</b><span className="sk-meta" title={group.id === 'effects' ? group.summary : undefined}>{group.summary}</span></button>
    {groups.has(group.id) && <div className="sk-group-body">{group.body()}</div>}
  </div>
  const wayCard = way === null ? <section className="sk-card sk-way" aria-label="공격 방식">
    <h2 className="sk-card-title">공격 방식 미정</h2>
    <p className="sk-meta">공격 방식 고르기 전 · 저장 안 됨</p>
    <div className="sk-way-grid" role="group" aria-label="공격 방식 고르기">
      {DELIVERY_KINDS.map((kind) => <button key={kind} type="button" className="sk-way-option" onClick={() => { set(withDelivery(draft, kind, combatView)); setNotice(`공격 방식 ${DELIVERY_WORDS[kind].name} · 처음 시험 배치 ${DELIVERY_WORDS[kind].layout}`) }}>
        <b>{DELIVERY_WORDS[kind].name}</b><span>{DELIVERY_WORDS[kind].hint}</span></button>)}
    </div>
    {(draft.combat?.dashDistance ?? 0) > 0 && <p className="sk-meta">돌진 전진 {draft.combat?.dashDistance}px</p>}
  </section> : draft.version === 1 ? <section className="sk-card sk-way" aria-label="공격 방식">
    <h2 className="sk-card-title">옛 형식 · {DELIVERY_WORDS[way].name}</h2>
    {legacyRepeat(draft)
      ? <p className="sk-meta">반복 타격(최대 {deliveryOf(draft)?.maxHits}번, {deliveryOf(draft)?.intervalMs}ms 간격) · 게임 코드에서 새 형식으로 옮긴 뒤 저장</p>
      : <><p className="sk-meta">저장 안 됨 · 새 형식으로 옮기기</p>
        <Button onClick={() => { set(withDelivery(draft, way, combatView)); setNotice(`공격 방식 ${DELIVERY_WORDS[way].name} · 새 형식으로 저장`) }}>새 형식으로 옮기기</Button></>}
  </section> : null
  // Anything done in the side panel before the request list is first read keeps its tab, a scroll included.
  const touched = (): void => { tabChosen.current = true }
  const agentCards = <>
    {diffCard}
    {pastNote}
    {refine}
    <LookCard key={`${gameId}/${draft.id}`} gameId={gameId} named={statuses.named} bundle={mapBundle} scene={mapScene} attacker={mapAttacker} target={mapTarget}
      map={mapAsset} prop={mapProp} effectSheets={sheets} author={side === 'proposal' && !pastAttempt ? run?.agent : undefined} />
  </>
  const boxCard = <AgentBoxCard gameId={gameId} skill={draft} frame={Math.min(range.frame, (draftMotion?.sheet.frameCount ?? 1) - 1)}
    characterTitle={views[draft.character]?.displayName ?? draft.character} set={(patch) => { setHistory(({ back }) => ({ back: [...back.slice(-99), stepOf({})], forth: [] })); setDraft((prior) => prior && { ...prior, ...patch }) }} view={combatView} />
  const panel = <>
    <div className="sk-tab" hidden={sideTab !== 'values' || godotStage}>
      <div ref={setDetailHost} className="sk-detail-host" />
      {wayCard}
      <section className="sk-values" aria-label="값 직접 고치기">
        <h2 className="side-panel-title">자주 고치는 값</h2>
        <ValueRow id="sk-value-hitstop" inputRef={(el) => { if (el) valueInputs.current.set('hitstop', el) }} label="타격 정지" unit="ms" value={draft.staging.hitstop} min={0} max={200} onCommit={(hitstop) => set({ staging: { ...draft.staging, hitstop } })} />
        <ValueRow id="sk-value-knockback" inputRef={(el) => { if (el) valueInputs.current.set('knockback', el) }} label="밀림" unit="px" value={draft.staging.knockback} min={0} max={40} onCommit={(knockback) => set({ staging: { ...draft.staging, knockback } })} />
        <ValueRow label="피해량" unit="" value={draft.damage} min={0} max={9999} onCommit={(damage) => set({ damage })} />
        {!dirty && issues.length > 0 && <ul className="sk-problem" role="alert">{issues.map((item) => <li key={item}>{item}</li>)}</ul>}
        <SkillBundleFields key={entry.id} draft={draft} set={set} plays={plays} effects={effects} />
        {singleEffects && groupRow(singleEffects)}
        <div className="sk-groups" role="group" aria-label="모든 값">
          <div className="sk-card-head"><h2 className="side-panel-title">모든 값</h2><span className="sk-meta">묶음 {otherGroups.length}개</span></div>
          {otherGroups.map(groupRow)}
        </div>
      </section>
    </div>
    <div className="sk-tab" hidden={sideTab !== 'range'}>
      <RangeCard gameId={gameId} skill={draft} set={set} target={rangeTarget} state={range} setState={setRange} onTool={() => pickView('range')} view={combatView}
        onHurtSaved={(character, motion, boxes) => setSavedHurt((saved) => ({ ...saved, [`${character}/${motion}`]: boxes }))} />
      {boxCard}
    </div>
    <div className="sk-tab" hidden={sideTab !== 'agent'}>
      {agentCards}
    </div>
  </>
  const soundPicks = <>
    <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(e) => { if (e.target.checked) sound.unlock(); setSoundOn(e.target.checked) }} />합성 타격음</label>
    <label className="fx-check"><input type="checkbox" checked={attachedOn} onChange={(e) => { if (e.target.checked) attachedAudio.unlock(); setAttachedOn(e.target.checked) }} />붙인 소리</label>
    <span className="ss-pop-row"><StageNumber text={`타격음 크기 ${draft.staging.volume}%`} value={draft.staging.volume} label="합성 타격음 크기 %" onValue={(volume) => set({ staging: { ...draft.staging, volume: Math.round(Math.max(0, Math.min(100, volume))) } })} />
      <StageNumber text={`맞고 ${draft.staging.soundOffset / 1000}초 뒤`} value={draft.staging.soundOffset / 1000} label="합성 타격음 시점 초" onValue={(at) => set({ staging: { ...draft.staging, soundOffset: Math.round(Math.max(-60, Math.min(120, at * 1000))) } })} /></span>
  </>
  const skillStage = onStage && <SkillStage key={entry.id} gameId={gameId} skill={shown.skill} locked={locked} onChange={put}
    undo={undo}
    onWay={changeWay} onMotion={(character, motion) => pickMotion(character, views[character], motion)} onRequestMotion={onRequestMotion && aView ? () => onRequestMotion(aView.name, shown.skill.motion) : undefined}
    attacker={aView} target={tView} item={item} rows={actors} view={combatView} plays={plays} effects={new Map([...effects, ...play.effects])} sheets={sheets}
    result={shownResult} onResult={(next) => { setResult(next); setStage({ ...shownStage, scene: next === 'miss' ? 'miss' : 'hit' }) }} gap={gap} onGap={setGap}
    onTarget={(target) => { setGap(null); setStage({ ...shownStage, target }) }} facesLeft={shownStage.facesLeft} onFacesLeft={(facesLeft) => setStage({ ...shownStage, facesLeft })}
    range={{ target: rangeTarget, state: range, set: setRange, onSaved: (character, motion, boxes) => setSavedHurt((saved) => ({ ...saved, [`${character}/${motion}`]: boxes })) }}
    guide={pathGuide.shown ? pathGuide.guide : undefined} guideControls={pathGuide.controls(aMotion?.sheet.frameCount ?? 0)} playhead={playhead}
    sound={{ synth: soundOn, play: sound.play, volume: shown.skill.staging.volume, attached: attachedAudio, attachedOn, controls: soundPicks }}
    meter={(hit) => aMotion && <FrameMeter skill={shown.skill} durations={durationsOf(aMotion) ?? []} hit={hit} playhead={playhead} lead={castLead(shown.skill)} />} sweep={sweep}
    tag={proposal ? sideLabel : undefined} onWrap={mode === 'alternate' ? () => setSlot((s) => s === 'current' ? 'proposal' : 'current') : undefined}
    onOpenEffect={setOpenEffect} onOpenSound={setOpenSound} statuses={statuses} onStatus={({ skill, statuses: changed }) => put(skill, changed)} setPicture={(close) => <SkillBundleFields draft={draft} set={(patch) => { set(patch); close() }} plays={plays} effects={effects} />} waiting={waiting} />
  const sideHead = <div className="view-tabs" role="group" aria-label="옆 패널 탭">
    {SIDE_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={sideTab === item.id} onClick={() => { if (item.id === 'values' && godotStage) pickView('app'); choose(item.id) }}>{item.label}</button>)}
  </div>
  // Rule 4: what the header's actions report, in the side panel's notice above the help, an editor and any tab. The
  // conflict before 확정 is RefinePanel's warning, moved here with its words.
  const conflict = confirmReverts.length > 0
  const deliveryConflict = confirmBundle && confirmFrom && skillDeliveryConflict(confirmFrom.skill, current.skill, confirmBundle.skill)
  // A past result is on the stage while the header confirms the latest one: say which one 확정 writes.
  // Attempt numbers start again in each experiment (request): the experiment is compared too, and named apart.
  const latestExperiment = known?.experiment.id ?? null
  const pastOther = past !== null && past.experiment !== latestExperiment
  const which = confirmState !== null && pastAttempt !== null && attempt !== null && (pastOther || pastAttempt.record.id !== attempt.record.id)
  // 할 일: a result made with pictures that changed since cannot be confirmed; why is said here.
  const blocked = decision && attempt?.state === 'review' ? attempt.adoptBlock : null
  const draftProblems = dirty && issues.length > 0
  const sideNotice = draftProblems || save.kind === 'error' || notice || confirmProblem || conflict || deliveryConflict || which || blocked || missingItemSkill ? <>
    {draftProblems && <ul className="sk-problem">{issues.map((item) => <li key={item}>{item}</li>)}</ul>}
    {save.kind === 'error' && <p>{saveText(save)}</p>}
    {missingItemSkill && <p>이 무기의 스킬 목록에 없음</p>}
    {blocked && <p>{blocked}</p>}
    {notice && <p className="sk-side-notice"><span>{notice}</span>
      <Button variant="icon" aria-label="알림 닫기" icon={<Icon name="close" size={14} />} onClick={() => setNotice('')} /></p>}
    {confirmProblem && <p>{confirmProblem}</p>}
    {which && <p>{pastOther ? `보고 있는 것: 지난 요청의 결과 ${pastAttempt.record.n} · 반영할 것: 최신 요청의 결과 ${attempt.record.n}`
      : `보고 있는 것: 결과 ${pastAttempt.record.n} · 반영할 것: 최신 결과 ${attempt.record.n}`}</p>}
    {deliveryConflict && <p>실험 뒤 공격 방식이 바뀜 · 반영하면 현재 공격 방식은 두고 나머지 제안 값만</p>}
    {conflict && <><p>반영하면 직접 고친 값 {confirmReverts.length}곳이 제안 값으로 바뀝니다.</p>
      <ul>{confirmReverts.map((line) => <li key={line}>{line}</li>)}</ul></>}
  </> : undefined
  const overlay = <>
    {/* 이펙트 원본 보기 (2026-11-17, read-only since M35c): the effect's own sheet over this one, so the stage stays in view. Its saves come back to
        this stage the way they did after the effect page: the file watcher reloads the effect list this sheet plays. */}
    {openEffect !== null && <FloatingPanel id="skill-effect-editor" title={`이펙트 원본 보기 · ${effectEntry?.effect?.name ?? openEffect}`} onClose={() => setOpenEffect(null)}
      size={{ width: 600, height: Math.min(820, window.innerHeight - 152), y: 128 }}>
      {effectEntry ? <EffectSheet key={effectEntry.id} gameId={gameId} entry={effectEntry} characters={characters} embedded onDeleted={() => setOpenEffect(null)} />
        : <p className="sk-meta" role="status"><Spinner />이펙트 읽는 중… · 파일이 지워졌으면 창 닫기</p>}
    </FloatingPanel>}
    {openSound !== null && <FloatingPanel id="skill-sound-detail" title={`소리 상세 · ${plays.sounds?.find((item) => item.id === openSound)?.sound?.name ?? openSound}`} onClose={() => setOpenSound(null)}
      size={{ width: 460, height: Math.min(540, window.innerHeight - 184), y: 160 }}>
      <SoundPage key={openSound} gameId={gameId} id={openSound} embedded />
    </FloatingPanel>}
  </>
  const decisionFrame = (): { head: ReactNode; side: ReactNode; foot: ReactNode } => {
    const n = attempt?.record.n
    const decisionStatus = experimentStatus({ view: experiment.view, attempt, run, queued, changes: changes.length })
    const working = attempt !== null && (run?.state === 'running' || (attempt.state === 'working' && !runEnded(attempt, run)) || queued !== null)
    const primary = confirmState ? <Button variant="primary" keycapAfter="Enter" disabled={confirmState.disabled} onClick={confirmState.confirm}>{confirmState.label}</Button>
      : runState ? <Button variant="primary" disabled={runState.disabled} onClick={runState.start}>실행</Button>
        : working ? <Button variant="primary" disabled title="결과 기다리는 중">스킬에 반영</Button> : undefined
    const decisionHead = <ScreenHeader title={title ?? experiment.view?.experiment.name ?? draft.name} meta={`연출 실험${n ? ` · 결과 ${n}` : ''}`}
      status={decisionStatus} actions={onOpenSkill && <Button onClick={onOpenSkill}>이 스킬 화면 열기</Button>} primary={primary} />
    const diffList = proposal && <section className="review-section sk-diff-list" aria-label="바뀐 곳">
      <div className="as-section-head"><h2 className="side-panel-title">바뀐 곳 {changes.length}</h2><span className="caption">현재 값 → 제안 값</span></div>
      {changes.length ? <ul>{changes.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p className="caption">현재 값과 같음</p>}
    </section>
    return { head: decisionHead, side: <div className="review-side sk-decision-side">{diffList}{pastNote}{refine}</div>, foot: <div ref={setFootHost} className="sk-decision-foot" /> }
  }

  // 할 일 › 실험 결정 (Todo-Experiment.dc.html, V3): the same stage and 보기 줄; the 화면 머리 says the attempt's state and
  // has its next step as the 주 버튼; the side panel has 바뀐 곳 and 요청과 결과, with 다시 요청 at its foot. No 값 tab
  // (이 스킬 화면 열기 goes to the skill's own sheet).
  const decided = decision ? decisionFrame() : null
  return <AgentBoxProvider key={`${gameId}/${draft.id}/${draft.character}/${draft.motion}`} gameId={gameId} skill={draft} enabled={!decision} onlyHead={heads[draft.character] !== undefined}>
    <ReviewLayout rootLabel="스킬 화면" label="스킬 무대" wide={!decision} head={decided?.head ?? <>{head}<LiveGameLine gameId={gameId} of={{ skill: draft.id }} /></>} view={viewBar} sideHead={decided || onStage ? undefined : sideHead} notice={onStage && !agentOpen ? undefined : sideNotice} hideSide={hideSide}
      side={decided?.side ?? (onStage ? <>{agentCards}{way === 'melee' || way === 'dash' ? <section className="sk-card" aria-label="상자 제안"><div className="sk-card-head"><h2 className="sk-card-title">그림에서 상자 찾기</h2></div><div className="sk-row"><AgentBoxButton outsideAttackSpan={false} /></div></section> : null}{boxCard}</> : panel)} foot={decided?.foot} onSideUse={touched} overlay={overlay}
      stage={<div className={`sk-stage-col sk-stage-${mcpAttempt ? 'mcp' : view}`}>
        {experiment.problem && <p role="alert" className="sk-problem">실험 기록 읽기 실패 · {experiment.problem}</p>}
        {mcpReplay}
        {onStage && !agentOpen && sideNotice && <div className="ss-notice" role="alert">{sideNotice}</div>}
        {onStage && namesOpen && <div className="ss-names"><SkillGameNames gameId={gameId} id={entry.id} skills={plays.skills} focus={gameNameFocus} /><Button variant="text" onClick={() => setNamesOpen(false)}>닫기</Button></div>}
        {!mcpAttempt && view === 'app' && (skillStage || stageView(underTabs))}
        {!mcpAttempt && view === 'range' && <RangeView skill={draft} set={set} attacker={draftMotion} attackerScale={views[draft.character]?.gameScale} item={item} gameId={gameId} target={rangeTarget} gap={gap} state={range} setState={setRange} view={combatView} />}
        {!mcpAttempt && view === 'godot' && godotView}
        {!mcpAttempt && view === 'map' && mapView}
      </div>} />
  </AgentBoxProvider>
}

/** ↶ ↷ of the map tab: the same steps as the stage's. */
function FightUndo({ undo }: { undo: { can: boolean; run: () => void; canRedo: boolean; redo: () => void } }) {
  const latest = useRef(undo); latest.current = undo
  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      if (isEditableTarget(event.target) || event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.code !== 'KeyZ') return
      event.preventDefault()
      if (event.shiftKey) latest.current.redo(); else latest.current.run()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
  return <><Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!undo.can} onClick={undo.run} />
    <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!undo.canRedo} onClick={undo.redo} /></>
}

function useSkillPathGuide(gameId: string, skillId: string, visible: boolean, character: string) {
  const { view, problem: viewProblem } = usePathGameView(gameId, visible)
  const enabled = visible && view === 'side'
  const [shown, setShown] = useState(true)
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<SkillPathLinkEntry | null>(null)
  const [edit, setEdit] = useState<SkillPathLink | null>(null)
  const [busy, setBusy] = useState(false)
  const [readProblem, setReadProblem] = useState('')
  const [problem, setProblem] = useState('')
  const { listing, problem: listingProblem } = usePathListing(gameId, enabled && open)
  const pose = usePathPose(gameId, enabled && edit ? character : '')
  const selected = edit ?? saved?.link
  const selectedRef = selected ? pathOption(selected.path) : ''
  const applied = useMemo(() => selected && edit
    ? { ...selected, placement: { ...selected.placement, targetHeightPx: selected.placement.targetHeightPx ?? pose?.heightPx } }
    : selected, [edit, pose?.heightPx, selected])
  const needsTargetHeight = !!(edit && character && applied?.placement.targetHeightPx === undefined)
  const positioned = applied ? parsePlacement(applied.placement) : null
  const usingCopy = saved?.link.sha256 === selected?.sha256 && saved?.original === false

  useEffect(() => {
    if (!enabled) return
    let active = true
    let latest = 0
    async function refresh() {
      const id = ++latest
      try {
        const result = await window.wb.getSkillPathLink(gameId, skillId)
        if (!active || id !== latest) return
        if (result.ok) setSaved(result.value)
        setReadProblem(result.ok ? '' : result.message)
      } catch (error) { if (active && id === latest) setReadProblem(errorText(error)) }
    }
    void refresh()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && event.scope === 'effects') void refresh()
    })
    return () => { active = false; off() }
  }, [enabled, gameId, skillId])

  async function choose(ref: string) {
    const found = listing.revisions.find((item) => pathOption(item) === ref)
    if (!found) return
    setBusy(true)
    setProblem('')
    try {
      const result = await window.wb.getPath(gameId, found)
      if (!result.ok) { setProblem(result.message); return }
      if (!isSkillGuidePath(result.value.path)) {
        setProblem('발 기준 옆모습의 시간 있는 경로만')
        return
      }
      setEdit({ ...result.value, version: 1, startFrame: selected?.startFrame ?? 0, placement: DEFAULT_PATH_PLACEMENT })
    } catch (error) { setProblem(errorText(error)) } finally { setBusy(false) }
  }

  async function save() {
    if (!enabled || !edit || !applied || needsTargetHeight || !positioned?.ok) return
    setBusy(true)
    setProblem('')
    try {
      const { path, sha256, placement, startFrame } = applied
      const result = await window.wb.saveSkillPathLink(gameId, skillId, { ref: { id: path.id, revision: path.revision }, sha256, placement, startFrame })
      if (!result.ok) { setProblem(result.message); return }
      setSaved(result.value)
      setEdit(null)
    } catch (error) { setProblem(errorText(error)) } finally { setBusy(false) }
  }

  function controls(frames: number) {
    const options = selected && (usingCopy || !listing.revisions.some((item) => pathOption(item) === selectedRef))
      ? [selected.path, ...listing.revisions.filter((item) => pathOption(item) !== selectedRef)] : listing.revisions
    const startValid = applied !== undefined && applied.startFrame < frames
    return <details className="tr-path-guide" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>미리 보기 참고선{selected ? ` · ${selected.path.name} · ${selected.path.revision}판` : ''}</summary>
      {!enabled ? <div className="path-view-note" role="status">
        {view !== null && <strong>현재 게임 시점 · {PATH_VIEW_LABEL[view]}</strong>}
        <span>{viewProblem || (view === null ? '게임 시점 읽는 중' : PATH_VIEW_NOTICE)}</span>
      </div> : <>
        <div className="path-fields">
          <label>참고 경로 판<select value={selectedRef} disabled={busy} onChange={(e) => void choose(e.target.value)}>
            <option value="" disabled>경로 판 고르기</option>
            {options.map((item) => <option key={pathOption(item)} value={pathOption(item)}>{item.name} · {item.revision}판</option>)}
          </select></label>
          {selected && <label>참고선 시작 프레임<select value={selected.startFrame} disabled={busy} onChange={(e) => {
            setEdit({ ...selected, startFrame: Number(e.target.value) })
          }}>
            {!startValid && <option value={selected.startFrame} disabled>{selected.startFrame + 1}번 (현재 동작에 없음)</option>}
            {Array.from({ length: frames }, (_, frame) => <option key={frame} value={frame}>{frame + 1}번</option>)}
          </select></label>}
        </div>
        {!selected && <p className="caption">{PATH_IN_AIXEL}</p>}
        {!selected && <div><AixelOpenButton gameId={gameId} target={{ screen: 'path' }} label="aixel에서 경로 그리기" /></div>}
        {(problem || readProblem || listingProblem || listing.problems[0]) &&
          <p className="caption" role="status">{problem || readProblem || listingProblem || listing.problems[0]}</p>}
        {usingCopy && <p className="caption" role="status">원본 없음 · 저장된 사본</p>}
        {selected && <>
          <PathPlacementFields path={selected.path} placement={selected.placement} measuredHeightPx={edit ? pose?.heightPx : undefined}
            heightHelp={needsTargetHeight ? (pose === null ? '대상 키를 읽지 못했습니다. 키를 직접 입력하세요.' : '대상 키 읽는 중 · 직접 입력할 수 있습니다.') : undefined}
            onChange={(placement) => setEdit({ ...selected, placement })} />
          {!startValid && <p className="caption">시작 프레임이 현재 동작에 없음</p>}
          {positioned && !positioned.ok && <p className="caption">{positioned.message}</p>}
          <div className="path-actions">
            <label><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} /> 미리 보기 참고선 표시</label>
            <Button disabled={busy || !edit || needsTargetHeight || !positioned?.ok || !startValid} onClick={() => void save()}>참고선 저장</Button>
            {saved && !edit && <span className="caption" role="status">참고선 저장함</span>}
          </div>
        </>}
      </>}
    </details>
  }
  return { guide: enabled && !needsTargetHeight && positioned?.ok ? applied : undefined, shown, controls }
}

function ValueRow({ id, inputRef, label, unit, value, min, max, onCommit }: { id?: string; inputRef?: Ref<HTMLInputElement>; label: string; unit: string; value: number; min: number; max: number; onCommit: (value: number) => void }) {
  return <label className="sk-value"><span>{label}</span><span className="sk-value-input"><NumberInput id={id} inputRef={inputRef} value={value} min={min} max={max} label={unit ? `${label} (${unit})` : label} onCommit={onCommit} />{unit && <span className="sk-meta">{unit}</span>}</span></label>
}

function SkillGameNames({ gameId, id, skills, focus }: { gameId: string; id: string; skills: SkillEntry[]; focus: number }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus > 0) input.current?.focus()
  }, [focus])
  const [read, setRead] = useState<SkillNamesRead | null>(null)
  const [name, setName] = useState('')
  const [move, setMove] = useState(false)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let active = true
    void window.wb.skillNames(gameId).then((value) => { if (active) setRead(value) },
      (error) => { if (active) setProblem(errorText(error)) })
    return () => { active = false }
  }, [gameId])

  const table = read?.table.skills ?? {}
  const names = Object.entries(table).filter(([, entry]) => entry.skill === id).map(([key]) => key)
  const owner = Object.hasOwn(table, name) ? table[name].skill : null
  const ownerName = skills.find((entry) => entry.id === owner)?.skill?.name ?? owner
  const badName = name !== '' && !SKILL_GAME_NAME.test(name)
  const save = async (next: string[], adding = false): Promise<void> => {
    if (!read || saving) return
    setSaving(true)
    setProblem('')
    try {
      const result = await window.wb.setSkillNames(gameId, id, next, read.sha256)
      setMove(false)
      if (!result.ok) setProblem(result.message)
      else if (adding) setName('')
      setRead(await window.wb.skillNames(gameId))
    } catch (error) { setProblem(errorText(error)) } finally { setSaving(false) }
  }
  return <section className="xp-field" aria-label="게임에서 부르는 이름">
    <span className="fx-lbl">게임에서 부르는 이름</span>
    <div className="pa-row">{names.map((key) => <Button key={key} aria-label={`${key} 이름 빼기`} disabled={saving}
      onClick={() => void save(names.filter((item) => item !== key))}>{key} ×</Button>)}</div>
    <form className="pa-row" onSubmit={(event) => {
      event.preventDefault()
      if (!name || badName || owner === id || saving) return
      if (owner) setMove(true)
      else void save([...names, name], true)
    }}>
      <input ref={input} className="input" aria-label="게임에서 부르는 이름" value={name} disabled={saving} aria-invalid={badName || undefined}
        onChange={(event) => { setName(event.target.value); setMove(false); setProblem('') }} />
      <Button type="submit" disabled={!read || !name || badName || owner === id || move || saving}>더하기</Button>
    </form>
    {badName && <p className="caption">영문 소문자로 시작 · 소문자·숫자·_ · 48자 이내</p>}
    {move && ownerName && <div className="pa-row"><span>{name} · 쓰는 중: {ownerName}</span>
      <Button disabled={saving} onClick={() => void save([...names, name], true)}>이 스킬로 옮기기</Button></div>}
    {problem && <p role="alert">{problem}</p>}
  </section>
}
