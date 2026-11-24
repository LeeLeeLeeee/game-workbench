import { isCharacter } from '../../shared/maker/kinds'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DEFAULT_ARENA } from '../../shared/arena'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type CombatCheck, type CombatScene } from '../../shared/combat'
import { proposalBase, type StagingConditions } from '../../shared/experiments'
import { bundleOf, canonical, mergeBundles, mergeChanges, parseSkill, sameValue, skillIssues, type EffectFile, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import type { CharacterRow, CharacterView, ExperimentView, PlayAssetList, SkillEntry } from '../../shared/types'
import { SkillDefinitionFields, SkillEffectFields, SkillSoundFields, SkillStagingFields } from '../assets/play/SkillFields'
import { SoundPage } from '../assets/sound/SoundPage'
import { useSoundAudio } from '../assets/sound/useSoundAudio'
import { useUnsaved } from '../control/appControl'
import { ArenaReplay } from '../gym/ArenaReplay'
import { stagingToProfile } from '../gym/bundles'
import { CombatReplay } from '../gym/CombatReplay'
import { defaultMotion } from '../gym/effects'
import { bundleDiff, FeedbackBox, StagingReview, useCharacters, type ExperimentFocus } from './AttemptStage'
import { CombatSettingsFields } from '../gym/CombatLab'
import { NumberInput, Playhead, StageView, useHitSound, type StagePlay } from '../gym/StageView'
import { errorText } from '../input'
import { Button, FloatingPanel, Icon, Spinner } from '../ui'
import { useAgentRun } from '../ui/useAgentRun'
import { useQueued } from '../todo/TodoContext'
import { saveText, useAutosave } from './autosave'
import { EffectSheet } from './EffectSheet'
import { currentAttempt, RefinePanel, type RequestPlan } from './RefinePanel'
import './skills.css'

type View = 'app' | 'godot' | 'map'
type Compare = 'current' | 'proposal' | 'alternate'
type Side = 'current' | 'proposal'
interface Stage { target: string; facesLeft: boolean; scene: 'hit' | 'miss' }

const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'app', label: '앱에서 미리 보기' }, { id: 'godot', label: 'Godot에서 맞는지 검사' }, { id: 'map', label: '맵에서 싸워 보기' }]
const COMPARES: readonly { id: Compare; label: string }[] = [
  { id: 'current', label: '지금 값' }, { id: 'proposal', label: '에이전트 제안' }, { id: 'alternate', label: '번갈아 보기' }]
const SEED = 4172

const sortedEffects = (effects: readonly EffectFile[]): EffectFile[] => [...effects].sort((a, b) => a.id.localeCompare(b.id))
const sameBundle = (a: PlayBundle, b: PlayBundle): boolean => sameValue(a.skill, b.skill) && sameValue(sortedEffects(a.effects), sortedEffects(b.effects))
const withCombat = (bundle: PlayBundle): PlayBundle => ({ ...bundle, skill: { ...bundle.skill, combat: bundle.skill.combat ?? { ...DEFAULT_COMBAT } } })

/** The skill's own experiment (the one 할 일 points at, else the latest staging one about this skill), read from its files. */
function useSkillExperiment(gameId: string, skill: string, pinned: string | null): { view: ExperimentView | null; earlier: ExperimentView[]; problem: string | null; reload: () => void } {
  const [state, setState] = useState<{ view: ExperimentView | null; earlier: ExperimentView[]; problem: string | null }>({ view: null, earlier: [], problem: null })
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
      if (n === reads.latest) setState({ view: views[0] ?? null, earlier: views.slice(1), problem: null })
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

/**
 * 스킬 한 장 (Skill.dc.html): the stage with 앱 / Godot / 맵 views and 지금 값 / 에이전트 제안 / 번갈아 보기, 바뀐 곳,
 * 에이전트와 다듬기 and 값 직접 고치기 (saved by itself). 할 일 shows the same sheet in its decision layout for one
 * experiment attempt (no 값 직접 고치기 there; Enter 확정, R 다시 요청).
 */
export function SkillSheet({ gameId, entry, plays, characters, layout = 'page', focus = null, onClose, onOpenSettings, onOpenSkill, onCombat, onDecided, onDuplicated, onDeleted }: {
  gameId: string; entry: SkillEntry; plays: PlayAssetList; characters: CharacterRow[]
  layout?: 'page' | 'decision'
  /** 할 일: the experiment and attempt to decide. */
  /** 할 일 or Workbench MCP: the experiment and attempt; `stage` is the replay MCP asked for (open_attempt). */
  focus?: { experiment: string; attempt: string; stage?: ExperimentFocus | null } | null
  /** 스킬·피격 실험: the contact and map scenes edited in full (placement, hurt box, reactions, targets, terrain). */
  onCombat?: (id: string) => void
  onClose?: () => void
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
  const [view, setView] = useState<View>('app')
  const [compare, setCompare] = useState<Compare>('proposal')
  const [slot, setSlot] = useState<Side>('proposal')
  const [stage, setStage] = useState<Stage | null>(null)
  const [expanded, setExpanded] = useState(false)
  /** 이펙트 원본 편집 · 소리 보기: the effect or sound open in a panel over this sheet. */
  const [openEffect, setOpenEffect] = useState<string | null>(null)
  const [openSound, setOpenSound] = useState<string | null>(null)
  const [previewAudio, setPreviewAudio] = useState<{ soundOffset?: number; volume?: number }>({})
  const [soundOn, setSoundOn] = useState(false)
  const [attachedOn, setAttachedOn] = useState(false)
  const [notice, setNotice] = useState('')
  // The attempt replay Workbench MCP opened, until a view or comparison is picked here.
  const [mcp, setMcp] = useState<ExperimentFocus | null>(focus?.stage ?? null)
  const stageNonce = focus?.stage?.nonce
  useEffect(() => { if (focus?.stage) setMcp(focus.stage) }, [stageNonce])
  const sound = useHitSound()
  const [playhead] = useState(() => new Playhead())
  const experiment = useSkillExperiment(gameId, entry.id, focus?.experiment ?? null)
  const godotReady = useGodotReady(gameId)

  const fileVersion = entry.skill ? canonical(entry.skill) : entry.problem ?? ''
  const dirty = draft !== null && canonical(draft) !== (base ? canonical(base) : '')
  useUnsaved(`skill:${entry.id}`, `스킬 ‘${draft?.name ?? entry.id}’ 저장 안 한 변경`, dirty, { gameId, tab: decision ? 'todo' : 'skills' })
  useEffect(() => {
    if (!entry.skill) return
    setBase(entry.skill)
    // Changed elsewhere (a confirmed proposal, another window) while an edit waits to be saved: the edit goes on top of
    // the new file, its own fields winning, instead of writing the old values back over it.
    setDraft(dirty && draft && base ? mergeChanges(base, entry.skill, draft) : entry.skill)
  }, [fileVersion]) // reacts to the file only

  const effects = useMemo(() => new Map(plays.effects.flatMap((item) => item.effect ? [[item.id, item.effect] as const] : [])), [plays])
  const sheets = useMemo(() => new Map(plays.effects.flatMap((item) => item.sheetImage ? [[item.id, item.sheetImage] as const] : [])), [plays])
  const attempt = currentAttempt(experiment.view, focus?.attempt ?? null)
  /** 지난 결과 비교: a past result shown against the current values, read only (from the history). */
  const [past, setPast] = useState<{ experiment: string; attempt: string } | null>(null)
  const pastAttempt = past ? [experiment.view, ...experiment.earlier].flatMap((item) => item && item.experiment.id === past.experiment ? item.attempts : [])
    .find((item) => item.record.id === past.attempt && item.result?.bundle) ?? null : null
  const offered = pastAttempt?.result?.bundle ?? (attempt?.state === 'review' ? attempt.result?.bundle ?? null : null)
  const attachedAudio = useSoundAudio(gameId, [...(draft?.sounds ?? []), ...(offered?.skill.sounds ?? [])].map((item) => item.sound))
  /** The skill values the proposal was made against (its chain's first input), to merge it with the values now. */
  const known = experiment.view
  const from = pastAttempt ? null : attempt?.mergeBase !== undefined ? attempt.mergeBase
    : known && attempt ? proposalBase(known.experiment, (id) => known.attempts.find((item) => item.record.id === id)?.input?.staging?.bundle ?? null, attempt.record.id).bundle : null
  const runTarget = { kind: 'experiment' as const, gameId, experiment: experiment.view?.experiment.id ?? '', attempt: attempt?.record.id ?? '' }
  const run = useAgentRun(runTarget)
  const queued = useQueued(runTarget)
  const conditions: StagingConditions | null = attempt?.input?.staging?.conditions ?? experiment.view?.experiment.start.staging?.conditions ?? null
  const actors = characters.filter(isCharacter)
  const fallback: Stage = { target: actors.find((row) => row.name !== draft?.character)?.name ?? actors[0]?.name ?? '', facesLeft: false, scene: 'hit' }
  const shownStage: Stage = stage ?? (conditions ? { target: conditions.target.name, facesLeft: conditions.target.facesLeft, scene: conditions.scene } : fallback)
  const mapName = conditions?.combat?.map ?? characters.find((row) => row.kind === 'map')?.name ?? ''
  const views = useCharacters(gameId, [draft?.character ?? '', offered?.skill.character ?? '', shownStage.target, mapName])

  const frameCount = draft ? views[draft.character]?.motions.find((m) => m.name === draft.motion)?.sheet.frameCount ?? null : null
  const issues = draft ? [...(() => { const parsed = parseSkill(draft); return parsed.ok ? [] : parsed.problems })(), ...skillIssues(draft, frameCount, effects)] : []
  const save = useAutosave(draft ? canonical(draft) : '', dirty, issues.length, async () => {
    if (!draft) return { ok: false, message: '스킬이 없습니다.' }
    const snapshot = draft
    const result = await window.wb.saveSkill(gameId, snapshot)
    if (result.ok) setBase(snapshot)
    return result
  })

  if (!draft) {
    return <main className="sk-sheet" aria-label="스킬 화면">
      {onClose && <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트 목록</Button>}
      <h1 className="sk-title">{entry.id}</h1>
      <p role="alert" className="sk-problem">이 스킬 파일을 읽을 수 없습니다: {entry.problem}</p>
      <p className="sk-meta">파일을 자동으로 고치거나 기본값으로 덮어쓰지 않습니다.</p>
      <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/skill.json`)}>파일 위치 열기</Button>
    </main>
  }

  const current = bundleOf(draft, effects)
  // 확정 keeps a value edited by hand after the proposal unless the agent changed it too: the stage and 바뀐 곳 show
  // what 확정 would write, and the values it would set back are listed before it.
  const proposal = offered && from ? mergeBundles(from, current, offered) : offered
  const reverts = offered && from ? bundleDiff(current, mergeBundles(from, current, offered, true)) : []
  const handEdited = offered !== null && from !== null && entry.skill !== null && !sameBundle(from, bundleOf(entry.skill, effects))
  const mode: Compare = proposal ? compare : 'current'
  const side: Side = mode === 'alternate' ? slot : mode === 'proposal' ? 'proposal' : 'current'
  const shown = side === 'proposal' && proposal ? proposal : current
  const aView = views[shown.skill.character] ?? null
  const aMotion = aView?.motions.find((m) => m.name === shown.skill.motion) ?? null
  const tView = views[shownStage.target] ?? null
  const tMotionName = conditions && conditions.target.name === shownStage.target ? conditions.target.motion
    : tView ? defaultMotion({ name: tView.name, kind: 'character', motions: tView.motions.map((m) => ({ name: m.name, frameCount: m.sheet.frameCount })) }, 'target') : ''
  const tMotion = tView?.motions.find((m) => m.name === tMotionName) ?? tView?.motions[0] ?? null
  const play: StagePlay = { skill: shown.skill, effects: new Map(shown.effects.map((effect) => [effect.id, effect])), sheets }
  const changes = proposal ? bundleDiff(current, proposal) : []
  const mcpAttempt = mcp && known ? known.attempts.find((item) => item.record.id === mcp.attemptId) ?? null : null
  const loaded = (name: string): boolean => name in views
  const waiting = !loaded(shown.skill.character) ? '캐릭터를 불러오는 중…' : aView === null ? `${shown.skill.character}를 찾을 수 없습니다.` : !aMotion ? `${shown.skill.motion} 동작이 없습니다.` : null
  const sideLabel = side === 'proposal' ? '에이전트 제안' : '지금 값'
  const attacker = aView?.displayName ?? shown.skill.character
  const set = (patch: Partial<SkillFile>): void => setDraft({ ...draft, ...patch })
  const effectEntry = openEffect === null ? null : plays.effects.find((item) => item.id === openEffect) ?? null
  const pickMotion = (character: string, motionView: CharacterView | null | undefined, motion: string): void => {
    const count = motionView?.motions.find((m) => m.name === motion)?.sheet.frameCount ?? 1
    const clamp = (value: number): number => Math.max(0, Math.min(count - 1, value))
    set({ character, motion, hitFrame: clamp(draft.hitFrame), activeStart: clamp(draft.activeStart), activeEnd: clamp(draft.activeEnd),
      effects: draft.effects.map((item) => ({ ...item, frame: clamp(item.frame) })),
      ...(draft.sounds ? { sounds: draft.sounds.map((item) => ({ ...item, frame: clamp(item.frame) })) } : {}) })
  }

  const plan = (): RequestPlan => {
    if (dirty) return { blocked: issues.length ? '값 직접 고치기에 저장되지 않은 값이 있습니다. 문제를 고친 뒤 요청하세요.' : '고친 값을 저장하는 중입니다. 잠시 뒤 다시 요청하세요.' }
    if (!entry.skill) return { blocked: '스킬 파일을 읽을 수 없어 요청할 수 없습니다.' }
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
    if ('create' in next) return experiment.view ? '요청한 뒤에 값을 직접 고쳤기 때문에, 다시 요청하면 지금 값에서 새로 시작합니다.' : '요청하면 지금 값을 바탕으로 맡깁니다.'
    if (next.from === null) return '다시 요청은 지금 값을 바탕으로 합니다.'
    const n = experiment.view?.attempts.find((item) => item.record.id === next.from)?.record.n
    if (attempt?.state === 'review' && next.from === attempt.record.id) {
      return `다시 요청은 에이전트 제안(결과 ${n})을 바탕으로 합니다.${handEdited ? ' 제안이 온 뒤 내가 고친 값은 확정해도 남습니다. 에이전트도 바꾼 값만 에이전트 값이 됩니다.' : ''}`
    }
    return `다시 요청은 지금 값(결과 ${n}에서 확정한 값)을 바탕으로 합니다.`
  }

  const badge = attempt === null ? null : attempt.state === 'review' ? { text: '내 차례 · 에이전트 제안을 비교해 보세요', tone: 'turn' }
    : attempt.state === 'working' || run?.state === 'running' ? { text: '에이전트 작업 중', tone: 'work' }
    : attempt.state === 'waiting' ? { text: queued !== null ? '대기 · 자동으로 이어서 실행할 차례를 기다립니다' : '요청 저장됨 · 아직 실행 안 함', tone: 'work' }
    : attempt.state === 'failed' || attempt.state === 'invalid' ? { text: '멈춤 · 에이전트가 쓸 수 있는 결과를 내지 못했습니다', tone: 'stop' } : null

  return <main className={`sk-sheet${decision ? ' sk-decision' : ''}`} aria-label="스킬 화면">
    {!decision && <header className="sk-head">
      <div>
        {onClose ? <Button variant="text" className="sk-back" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트</Button> : <div className="sk-meta">스킬·이펙트</div>}
        <h1 className="sk-title">{draft.name}</h1>
        <p className="sk-sub">스킬 · {views[draft.character]?.displayName ?? draft.character}의 {draft.motion} 동작 · 맞는 프레임 {draft.hitFrame + 1} · 이펙트 {draft.effects.length}개 사용</p>
      </div>
      {badge && <div className="sk-badge" data-tone={badge.tone} role="status">{badge.text === '에이전트 작업 중' && <Spinner />}{badge.text}</div>}
    </header>}
    {experiment.problem && <p role="alert" className="sk-problem">실험 기록을 읽지 못했습니다: {experiment.problem}</p>}

    <div className="sk-body">
      <section className="sk-stage" aria-label="무대">
        <div className="sk-toggles">
          <div className="sk-seg" role="group" aria-label="보기">
            {VIEWS.map((item) => <button key={item.id} type="button" aria-pressed={!mcp && view === item.id} onClick={() => { playhead.seek(0); setMcp(null); setView(item.id) }}>{item.label}</button>)}
          </div>
          <div className="sk-seg sk-compare" role="group" aria-label="비교">
            {COMPARES.map((item) => <button key={item.id} type="button" aria-pressed={!mcp && mode === item.id} disabled={item.id !== 'current' && (!proposal || (item.id === 'alternate' && view !== 'app'))}
              title={item.id !== 'current' && !proposal ? '에이전트 제안이 오면 켜집니다' : item.id === 'alternate' && view !== 'app' ? '번갈아 보기는 앱에서 미리 보기에서 됩니다' : undefined}
              onClick={() => { setMcp(null); setCompare(item.id); setSlot('proposal') }}>{item.label}</button>)}
          </div>
        </div>

        {/* Above the stage (not under it as in Skill.dc.html): the stage carries its own time line and would push it out of view. */}
        {proposal && <section className="sk-card sk-diff" aria-label="바뀐 곳">
          <h2 className="sk-card-title">바뀐 곳 {changes.length}개</h2>
          {changes.length ? <ul>{changes.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p className="sk-meta">지금 값과 같습니다.</p>}
        </section>}
        {mcpAttempt && known && mcp && <>
          <p className="sk-meta">AI가 열어 달라고 한 결과 {mcpAttempt.record.n}을 재생하고 있습니다. 위에서 ‘앱에서 미리 보기’ 같은 보기를 고르면 원래 화면으로 돌아갑니다.</p>
          <StagingReview key={`${mcpAttempt.record.id}:${mcpAttempt.result?.savedAt ?? 'waiting'}:${mcp.nonce}`} gameId={gameId} view={known} attempt={mcpAttempt} playhead={playhead}
            onPlayAsset={() => setMcp(null)} focus={mcp} />
          <FeedbackBox gameId={gameId} experiment={known.experiment.id} attempt={mcpAttempt} playhead={playhead} onSaved={experiment.reload} onMessage={setNotice} />
        </>}
        {!mcpAttempt && view === 'app' && <StageView playhead={playhead} attacker={aMotion ? { title: attacker, motion: aMotion, facesLeft: conditions?.attackerFacesLeft ?? false } : null}
          target={tMotion ? { title: tView?.displayName ?? shownStage.target, motion: tMotion, facesLeft: shownStage.facesLeft } : null}
          waiting={waiting} hitFrame={Math.min(shown.skill.hitFrame, (aMotion?.sheet.frameCount ?? 1) - 1)} scene={shownStage.scene} seed={conditions?.seed ?? SEED}
          profile={stagingToProfile({ ...shown.skill.staging, ...previewAudio })} play={play} slot={null} soundOn={soundOn} onSound={sound.play} attachedAudio={attachedAudio} attachedOn={attachedOn}
          alternate={mode === 'alternate'} onWrap={() => setSlot((s) => s === 'current' ? 'proposal' : 'current')}
          onSwap={proposal ? () => { setCompare((c) => c === 'alternate' ? c : c === 'current' ? 'proposal' : 'current') } : undefined}
          seekKey={`${shown.skill.character}|${shown.skill.motion}|${shown.skill.hitFrame}`} showHitbox tag={proposal ? sideLabel : undefined} />}
        {!mcpAttempt && view === 'godot' && <GodotView gameId={gameId} bundle={withCombat(shown)} attacker={aView} target={tView} targetName={shownStage.target} scene={conditions?.combat && !conditions.combat.arena ? conditions.combat : { ...DEFAULT_SCENE, targetX: 120 }}
          playhead={playhead} sheets={sheets} ready={godotReady} onOpenSettings={onOpenSettings} label={sideLabel} onCombat={onCombat ? () => onCombat(entry.id) : undefined} />}
        {!mcpAttempt && view === 'map' && <MapView gameId={gameId} bundle={withCombat(shown)} attacker={aView} target={tView} targetName={shownStage.target} map={views[mapName] ?? null}
          scene={conditions?.combat?.arena ? conditions.combat : { ...DEFAULT_SCENE, map: mapName || null, arena: structuredClone(DEFAULT_ARENA) }}
          playhead={playhead} sheets={sheets} ready={godotReady} onOpenSettings={onOpenSettings} label={sideLabel} onCombat={onCombat ? () => onCombat(entry.id) : undefined} />}

        {!mcpAttempt && view === 'app' && <div className="sk-stage-options">
          <label className="sk-inline"><span className="sk-meta">피격자</span><select className="input" aria-label="피격자" value={shownStage.target} onChange={(e) => setStage({ ...shownStage, target: e.target.value })}>
            {!actors.some((row) => row.name === shownStage.target) && shownStage.target && <option value={shownStage.target}>{shownStage.target}</option>}
            {actors.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
          <div className="sk-seg" role="group" aria-label="장면">
            <button type="button" aria-pressed={shownStage.scene === 'hit'} onClick={() => setStage({ ...shownStage, scene: 'hit' })}>맞음</button>
            <button type="button" aria-pressed={shownStage.scene === 'miss'} onClick={() => setStage({ ...shownStage, scene: 'miss' })}>빗나감</button>
          </div>
          <label className="fx-check"><input type="checkbox" checked={shownStage.facesLeft} onChange={(e) => setStage({ ...shownStage, facesLeft: e.target.checked })} />피격자 그림이 왼쪽을 보고 있음</label>
          <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(e) => { if (e.target.checked) sound.unlock(); setSoundOn(e.target.checked) }} />합성 타격음</label>
          {soundOn && <>
            <ValueRow label="합성 타격음 시점 보정" unit="ms" value={previewAudio.soundOffset ?? shown.skill.staging.soundOffset} min={-60} max={120} onCommit={(soundOffset) => setPreviewAudio({ ...previewAudio, soundOffset })} />
            <ValueRow label="합성 타격음 음량" unit="%" value={previewAudio.volume ?? shown.skill.staging.volume} min={0} max={100} onCommit={(volume) => setPreviewAudio({ ...previewAudio, volume })} />
          </>}
          <label className="fx-check"><input type="checkbox" checked={attachedOn} onChange={(e) => { if (e.target.checked) attachedAudio.unlock(); setAttachedOn(e.target.checked) }} />붙인 소리 듣기</label>
        </div>}

      </section>

      <aside className="sk-side" aria-label="다듬기">
        {pastAttempt && <p className="sk-meta" role="status">결과 {pastAttempt.record.n}을 지금 값과 비교하는 중입니다(읽기만 합니다).
          {' '}<button type="button" className="sk-link" onClick={() => setPast(null)}>비교 끝내기</button></p>}
        <RefinePanel gameId={gameId} view={experiment.view} earlier={experiment.earlier} attemptId={focus?.attempt ?? null} plan={plan} basis={basisOf(plan())} reverts={pastAttempt ? [] : reverts} decision={decision}
          onPast={(experimentId, attemptId) => { setMcp(null); setCompare('proposal'); setPast({ experiment: experimentId, attempt: attemptId }) }} past={past}
          onChanged={experiment.reload} onDecided={onDecided} />
        {decision ? onOpenSkill && <Button variant="text" className="sk-link" onClick={onOpenSkill}>이 스킬 화면 열기 (값 직접 고치기)</Button>
          : <section className="sk-card sk-values" aria-label="값 직접 고치기">
            <div className="sk-card-head"><h2 className="sk-card-title">값 직접 고치기</h2><span className="sk-meta" role="status">{save.kind === 'saving' && <Spinner />}{saveText(save)}</span></div>
            <ValueRow label="타격 정지" unit="ms" value={draft.staging.hitstop} min={0} max={200} onCommit={(hitstop) => set({ staging: { ...draft.staging, hitstop } })} />
            <ValueRow label="밀림" unit="px" value={draft.staging.knockback} min={0} max={40} onCommit={(knockback) => set({ staging: { ...draft.staging, knockback } })} />
            <ValueRow label="피해량" unit="" value={draft.damage} min={0} max={9999} onCommit={(damage) => set({ damage })} />
            {issues.length > 0 && !expanded && <ul className="sk-problem" role="alert">{issues.map((item) => <li key={item}>{item}</li>)}</ul>}
            <button type="button" className="sk-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '자주 쓰는 값만 보기' : '모든 값 펼치기 (맞는 프레임, 이펙트, 소리, 공격 영역)'}</button>
            {/* The full list floats over the screen (2026-11-17); it edits the same draft as the values above, saved the same way. */}
            {expanded && <FloatingPanel id="skill-all-values" title={`모든 값 · ${draft.name || entry.id}`} onClose={() => setExpanded(false)}
              size={{ width: 720, height: Math.min(840, window.innerHeight - 120), y: 96 }}>
              <div className="sk-all-cols">
                <div className="sk-all-col">
                  <SkillDefinitionFields draft={draft} set={set} characters={actors} aView={views[draft.character]} aMotion={views[draft.character]?.motions.find((m) => m.name === draft.motion) ?? null}
                    frameCount={frameCount} pickMotion={pickMotion} issues={issues} />
                  <SkillEffectFields draft={draft} set={set} plays={plays} effects={effects} aMotion={views[draft.character]?.motions.find((m) => m.name === draft.motion) ?? null} frameCount={frameCount}
                    onOpenEffect={setOpenEffect} />
                </div>
                <div className="sk-all-col">
                  <SkillSoundFields draft={draft} set={set} plays={plays} aMotion={views[draft.character]?.motions.find((m) => m.name === draft.motion) ?? null} frameCount={frameCount}
                    onShowSound={setOpenSound} />
                  <SkillStagingFields draft={draft} set={set} />
                  <section className="fx-panel" aria-label="이동과 피격"><h2 className="h-card">이동과 피격</h2>
                    <CombatSettingsFields showReaction={false} value={draft.combat ?? DEFAULT_COMBAT} onChange={(combat) => set({ combat })} /></section>
                </div>
              </div>
              <div className="sk-row">
                <Button onClick={() => void window.wb.createSkill(gameId, { ...draft, name: `${draft.name} 복사`.slice(0, 40) }).then((result) => result.ok ? onDuplicated?.(result.id) : setNotice(result.message))}>복제</Button>
                <Button onClick={() => { if (!window.confirm(`스킬 “${draft.name}”을 지울까요? 붙인 이펙트는 지우지 않습니다.`)) return; void window.wb.deleteSkill(gameId, draft.id).then((result) => result.ok ? onDeleted?.() : setNotice(result.message)) }}>삭제</Button>
                <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/skill.json`)}>파일 위치</Button>
              </div>
              {notice && <p role="alert" className="sk-problem">{notice}</p>}
            </FloatingPanel>}
          </section>}
      </aside>
    </div>
    {/* 이펙트 원본 편집 (2026-11-17): the effect's own sheet over this one, so the stage stays in view. Its saves come back to
        this stage the way they did after the effect page: the file watcher reloads the effect list this sheet plays. */}
    {openEffect !== null && <FloatingPanel id="skill-effect-editor" title={`이펙트 원본 편집 · ${effectEntry?.effect?.name ?? openEffect}`} onClose={() => setOpenEffect(null)}
      size={{ width: 600, height: Math.min(820, window.innerHeight - 152), y: 128 }}>
      {effectEntry ? <EffectSheet key={effectEntry.id} gameId={gameId} entry={effectEntry} characters={characters} embedded onDuplicated={setOpenEffect} onDeleted={() => setOpenEffect(null)} />
        : <p className="sk-meta" role="status"><Spinner />이펙트를 불러오는 중… 파일이 지워졌다면 이 창을 닫으세요.</p>}
    </FloatingPanel>}
    {openSound !== null && <FloatingPanel id="skill-sound-detail" title={`소리 상세 · ${plays.sounds?.find((item) => item.id === openSound)?.sound?.name ?? openSound}`} onClose={() => setOpenSound(null)}
      size={{ width: 460, height: Math.min(540, window.innerHeight - 184), y: 160 }}>
      <SoundPage key={openSound} gameId={gameId} id={openSound} embedded />
    </FloatingPanel>}
  </main>
}

function ValueRow({ label, unit, value, min, max, onCommit }: { label: string; unit: string; value: number; min: number; max: number; onCommit: (value: number) => void }) {
  return <label className="sk-value"><span>{label}</span><span className="sk-value-input"><NumberInput value={value} min={min} max={max} label={unit ? `${label} (${unit})` : label} onCommit={onCommit} />{unit && <span className="sk-meta">{unit}</span>}</span></label>
}

function GodotGuide({ onOpenSettings }: { onOpenSettings: () => void }) {
  return <div className="sk-guide" role="note">
    <p>Godot이 연결되지 않아 실제 Godot에서 확인할 수 없습니다. 아래 재생은 앱이 같은 규칙으로 계산한 것입니다.</p>
    <p className="sk-meta">게임 설정에서 Godot 실행 파일을 지정하면 이 자리에서 바로 검사합니다.</p>
    <Button onClick={onOpenSettings}>게임 설정 열기</Button>
  </div>
}

interface ViewProps {
  gameId: string; bundle: PlayBundle; attacker: CharacterView | null; target: CharacterView | null; targetName: string; scene: CombatScene
  playhead: Playhead; sheets: ReadonlyMap<string, string>; ready: boolean | null; onOpenSettings: () => void; label: string
  /** The full scene editor (스킬·피격 실험) for this skill. */
  onCombat?: () => void
}

/** Godot에서 맞는지 검사: the contact replay, and the same input run by Godot's own physics on demand. */
function GodotView({ gameId, bundle, attacker, target, targetName, scene, playhead, sheets, ready, onOpenSettings, label, onCombat }: ViewProps) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [report, setReport] = useState<{ dir: string; passed: boolean; checks: CombatCheck[]; label: string } | null>(null)
  const run = async (): Promise<void> => {
    setBusy(true); setMessage(''); setReport(null)
    try {
      const result = await window.wb.gymCombatRun(gameId, { bundle, scene, target: targetName })
      if (result.ok) setReport({ ...result, label }); else setMessage(result.message)
    } catch (e) { setMessage(errorText(e)) } finally { setBusy(false) }
  }
  return <div className="sk-view">
    {ready === false ? <GodotGuide onOpenSettings={onOpenSettings} /> : <div className="sk-row">
      <Button disabled={busy || ready === null || !target} icon={busy ? <Spinner /> : undefined} onClick={() => void run()}>{busy ? 'Godot 실행 중…' : `${label}으로 Godot 검사`}</Button>
      <span className="sk-meta">Godot을 띄워 거리 안·밖, 벽, 경직을 검사합니다. 검사용 장면에서만 돌립니다.</span>
    </div>}
    {report && <div role="status" className="sk-report"><b>{report.label} · {report.passed ? 'Godot 검사 통과' : '실패 항목 확인 필요'}</b>
      {report.checks.map((check) => <p className="sk-meta" key={check.name}>{check.passed ? '✓' : '×'} {check.name} · {check.detail}</p>)}
      <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, report.dir)}>검사 파일 보기</Button></div>}
    {message && <p role="alert" className="sk-problem">{message}</p>}
    {onCombat && <Button variant="text" className="sk-link" onClick={onCombat}>장면 자세히 고치기 (위치·피격 영역·맞았을 때 동작)</Button>}
    <CombatReplay bundle={bundle} scene={scene} attacker={attacker} target={target} playhead={playhead} effectSheets={sheets} />
  </div>
}

/** 맵에서 싸워 보기: the skill on a map with three targets, and the same scene opened in Godot to play by hand. */
function MapView({ gameId, bundle, attacker, target, targetName, map, scene, playhead, sheets, ready, onOpenSettings, onCombat }: ViewProps & { map: CharacterView | null }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const arena = scene.arena
  const open = async (): Promise<void> => {
    setBusy(true); setMessage('')
    try {
      const result = await window.wb.gymArenaPlay(gameId, { bundle, scene, target: targetName })
      setMessage(result.ok ? `Godot 게임 장면을 열었습니다. WASD 이동 · 마우스 조준 · Space 발사 · R 초기화. 저장: ${result.dir}` : result.message)
    } catch (e) { setMessage(errorText(e)) } finally { setBusy(false) }
  }
  if (!arena) return <p className="sk-meta">이 스킬에는 맵 전투 장면이 없습니다.</p>
  return <div className="sk-view">
    {ready === false ? <GodotGuide onOpenSettings={onOpenSettings} /> : <div className="sk-row">
      <Button disabled={busy || ready === null} onClick={() => void open()}>Godot에서 직접 싸워 보기</Button>
      <span className="sk-meta">같은 맵·대상·스킬로 Godot 창을 엽니다.</span>
    </div>}
    {message && <p role="status" className="sk-meta">{message}</p>}
    {onCombat && <Button variant="text" className="sk-link" onClick={onCombat}>맵 장면 자세히 고치기 (대상·방어·지형)</Button>}
    <ArenaReplay bundle={bundle} scene={{ ...scene, arena }} attacker={attacker} target={target} map={map} playhead={playhead} effectSheets={sheets} />
  </div>
}
