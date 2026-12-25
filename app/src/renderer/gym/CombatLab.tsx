import { effectImageSources } from './playDraw'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { RequestMotion } from '../assets/AssetsTab'
import type { CharacterView, PlayAssetList, WeaponItem } from '../../shared/types'
import { DEFAULT_COMBAT, DEFAULT_SCENE, combatPlacementProblems, combatSceneProblems, type CombatScene, type CombatSettings, type CombatRunResult } from '../../shared/combat'
import { findSkillMotion, attackBoxes, skillEffectIds, withDelivery, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import { REACTION_LABELS, targetReactions, type ReactionKey } from '../../shared/play/types'
import { errorText } from '../input'
import { Button, ReviewLayout, ScreenHeader, Spinner, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import type { ExperimentStart, PlayLocation } from './EffectsLab'
import { NumberInput } from './NumberInput'
import { Playhead } from './playback'
import { CombatReplay, propCollider } from './CombatReplay'
import './combat.css'
import { DEFAULT_ARENA, deliveryOf, type ArenaScene, type Delivery } from '../../shared/arena'
import { useArenaLab } from './ArenaLab'
import { useAttackerItem } from './heldWeapon'
import { withHead } from '../../shared/characterStage'
import { useSnakeHeads } from '../skills/useSnakeHeads'
import type { ReplayParts } from './ArenaReplay'
import { idleMotion, reactionMotion } from '../../shared/motionUse'

/** Box fields in words (the labels showed width and height). */
const AXIS = { x: 'x', y: 'y', width: '폭', height: '높이' } as const

function NumberField({ label, value, onChange, min = 0, max = 3000 }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return <label className="combat-field"><span>{label}</span><NumberInput label={label} value={value} min={min} max={max} onCommit={onChange} /></label>
}
export function CombatSettingsFields({ value: c, onChange, showReaction = true }: { value: CombatSettings; showReaction?: boolean; onChange: (value: CombatSettings) => void }) {
  const number = (key: keyof Pick<CombatSettings, 'dashDistance' | 'dashMs' | 'stunMs' | 'recoveryMs' | 'knockMs' | 'flashStrength'>, label: string, max = 3000, min = 0) => <NumberField key={key} label={label} value={c[key]} min={min} max={max} onChange={(n) => onChange({ ...c, [key]: n })} />
  return <div className="combat-fields">
    {number('dashDistance', '돌진 거리 (px)', 256, c.delivery?.kind === 'dash' ? 1 : 0)}{number('dashMs', '돌진 시간 (ms)', 2000, 1)}
    {number('stunMs', '피격 경직 (ms)')}{number('recoveryMs', '공격 회복 (ms)')}{number('knockMs', '밀림 시간 (ms)', 2000, 1)}
    <label>정지 대상<select className="input" value={c.hitstopTarget} onChange={(e) => onChange({ ...c, hitstopTarget: e.target.value as CombatSettings['hitstopTarget'] })}><option value="both">양쪽</option><option value="attacker">공격자</option><option value="target">피격자</option></select></label>
    <label>밀림 방향<select className="input" value={c.knockDirection} onChange={(e) => onChange({ ...c, knockDirection: e.target.value as CombatSettings['knockDirection'] })}><option value="away">공격에서 멀어짐</option><option value="toward">공격 쪽으로</option></select></label>
    <label>감속<select className="input" value={c.knockEase} onChange={(e) => onChange({ ...c, knockEase: e.target.value as CombatSettings['knockEase'] })}><option value="out">점점 느리게</option><option value="linear">일정 속도</option></select></label>
    {showReaction && <label>피격 종류<select className="input" value={c.reaction} onChange={(e) => onChange({ ...c, reaction: e.target.value as CombatSettings['reaction'] })}><option value="light">가벼운 피격</option><option value="heavy">강한 피격</option><option value="down">넘어짐</option></select></label>}
    <label>번쩍임 색<input aria-label="번쩍임 색" type="color" value={c.flashColor} onChange={(e) => onChange({ ...c, flashColor: e.target.value })} /></label>
    {number('flashStrength', '번쩍임 강도 (%)', 100)}
  </div>
}

/** The sentences 스킬·피격 실험 shows in "?". */
const COMBAT_HELP: ScreenHelp = { topic: 'skill', items: [
  '값 바꿔 보기(저장 안 됨) → 실험으로 남기기 → 스킬 화면에서 에이전트에게 맡기기 → 스킬에 반영',
  '한 번 맞히기 · 앱 미리보기 · 벽과 소품은 한 줄 통로에서만 막음 · 맵을 돌아다니는 시험은 맵 전투',
  'Godot에서 판정 검사 · 내 스킬 기대값과 공통 프로브 6건',
  'Godot에서 기록 검사 · 앱과 Godot 결과 비교 · 더 보기 → Godot에서 해 보기',
  '지형 칸 편집을 켜고 칸 누르기 → 벽 · 주황 테두리 = 막히는 곳',
  '직접 조작해 기록하기 · 장면 한 번 누르기 → WASD·방향키 이동 · 마우스 조준 · Space 발사 · 15초 뒤 끝남',
  '타수는 시전마다 대상별로 셈 · 막거나 무적일 때 닿아도 1타 · 무적(보라색) 끝나면 피해',
  '다음 시전 · 재사용 대기와 동작 회복이 끝난 뒤',
  '프레임은 aixel에서 동작을 고쳐 다시 가져오기'
] }

type OnceTab = 'scene' | 'motion' | 'hit' | 'damage'
const ONCE_TABS: readonly { id: OnceTab; label: string }[] = [{ id: 'scene', label: '장면' }, { id: 'motion', label: '이동과 피격' }, { id: 'hit', label: '판정' }, { id: 'damage', label: '피해·연출' }]
type ArenaTab = 'scene' | 'map' | 'targets' | 'start'
const ARENA_TABS: readonly { id: ArenaTab; label: string }[] = [{ id: 'scene', label: '장면' }, { id: 'map', label: '맵과 장애물' }, { id: 'targets', label: '대상' }, { id: 'start', label: '시작과 재생' }]
type RunReport = Extract<CombatRunResult, { ok: true }>

/** Where 스킬·피격 실험 goes back to and what setting up an experiment said (GymTab). */
export interface CombatFrame { onList: () => void; returnTo: { label: string; onClick: () => void } | null; problem: string | null }

/** Side panel tabs, all mounted so a value being typed survives a switch (as on 자유 실험). */
function SideTabs<T extends string>({ tabs, tab, children }: { tabs: readonly { id: T; label: string }[]; tab: T; children: Record<T, ReactNode> }) {
  return <div className="review-side combat-side">{tabs.map((item) => <div key={item.id} className="sk-tab" hidden={tab !== item.id} role="region" aria-label={item.label}>{children[item.id]}</div>)}</div>
}
function TabBar<T extends string>({ tabs, tab, onTab, label }: { tabs: readonly { id: T; label: string }[]; tab: T; onTab: (tab: T) => void; label: string }) {
  return <div className="view-tabs" role="group" aria-label={label}>{tabs.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={tab === item.id} onClick={() => onTab(item.id)}>{item.label}</button>)}</div>
}
/** A Godot run's checks, for the 무대 아래 칸's Godot 검사 tab. */
function RunChecks({ gameId, report, passed }: { gameId: string; report: RunReport | null; passed: string }) {
  if (!report) return <p className="caption">검사 기록 없음</p>
  return <div className="combat-run"><b>{report.passed ? passed : '실패 항목 확인 필요'}</b>
    {report.checks.map((check) => <p className="caption" key={check.name}>{check.passed ? '✓' : '×'} {check.scope === 'common' ? '공통 · ' : check.scope === 'skill' ? '내 스킬 · ' : ''}{check.name} · {check.detail}</p>)}
    <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, report.dir)}>검사 파일 보기</Button></div>
}

export function ReactionFields({ gameId, target, reactions, reaction, onChange, onSaved, onRequestMotion }: {
  gameId: string; target: CharacterView | null; reaction: Exclude<ReactionKey, 'death'>
  reactions: CombatScene['reactions']; onChange: (value: CombatScene['reactions']) => void
  onSaved: (name: string, value: CombatScene['reactions']) => void; onRequestMotion: RequestMotion
}) {
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const defaults = { ...DEFAULT_SCENE.reactions, ...target?.reactions }
  const changed = Object.keys(REACTION_LABELS).some((key) => defaults[key as ReactionKey] !== reactions[key as ReactionKey])
  const save = async (): Promise<void> => {
    if (!target || !changed || saving) return
    setSaving(true)
    setProblem('')
    try {
      const result = await window.wb.saveReactions(gameId, target.name, reactions)
      if (!result.ok) throw new Error(result.message)
      onSaved(target.name, reactions)
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setSaving(false)
    }
  }
  return <>
    {([reaction, 'death'] as const).map((key) => {
      const death = key === 'death'
      const linked = reactions[key]
      const requestName = death ? 'die' : 'hurt'
      const canRequest = target && !linked && !reactionMotion(target.motions, requestName)
      return <div key={key}>
        <label>{REACTION_LABELS[key]}<select className="input" aria-label={death ? '사망 동작' : '피격 동작'} value={linked ?? ''}
          disabled={saving} onChange={(event) => onChange({ ...reactions, [key]: event.target.value || null })}>
          <option value="">미연결 · 원래 그림 유지</option>
          {target?.motions.map((motion) => <option key={motion.name} value={motion.name}>{motion.name}</option>)}
        </select></label>
        <div className="combat-reaction-request">{canRequest && <Button variant="text" onClick={() => onRequestMotion(target.name, requestName)}>{death ? '쓰러짐' : '피격'} 동작 만드는 곳 보기</Button>}</div>
      </div>
    })}
    {target?.reactionWarnings?.map((warning) => <p key={warning} className="caption fx-problem">{warning}</p>)}
    {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
    <div className="combat-reaction-save">
      <Button disabled={!target || !changed || saving} onClick={() => void save()}>이 캐릭터 기본으로 저장</Button>
      <p className="caption" role="status">{target && !changed ? '저장한 값과 같음' : ''}</p>
    </div>
  </>
}

export interface CombatLabStart { bundle: PlayBundle; scene: CombatScene; target: string }

/**
 * 스킬·피격 실험 (V4, FX-Lab's frame; no artboard): 화면 머리 (실험으로 남기기 as the 주 버튼, the Godot check beside it),
 * the 보기 줄 (한 번 맞히기 / 맵 전투, what the stage shows), the replay with its play line, the 무대 아래 칸 (what
 * happened, the Godot check), and the side panel's tabs with what were its left and right columns.
 */
export function CombatLab({ gameId, playLocation, start, onPlayAsset, onExperiment, onRequestMotion, frame }: {
  gameId: string; playLocation: PlayLocation | null; onPlayAsset: (value: PlayLocation) => void; onExperiment: (value: ExperimentStart) => void
  start: CombatLabStart | null
  frame: CombatFrame
  onRequestMotion: RequestMotion
}) {
  const [loaded, setAssets] = useState<Record<string, CharacterView>>({})
  // As Godot judges them (main/gym/combat.ts): a snake on its head alone.
  const heads = useSnakeHeads(gameId, loaded)
  const assets = useMemo(() => Object.fromEntries(Object.entries(loaded).map(([name, view]) => [name, heads[name] ? withHead(view, heads[name]) : view])), [loaded, heads])
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [skill, setSkill] = useState<SkillFile | null>(start?.bundle.skill ?? null)
  const [savedEffects, setSavedEffects] = useState(start?.bundle.effects ?? null)
  const [targetName, setTargetName] = useState(start?.target ?? '')
  const [scene, setScene] = useState<CombatScene>(start?.scene ?? { ...DEFAULT_SCENE, targetX: 120 })
  const [playhead] = useState(() => new Playhead())
  const [message, setMessage] = useState('')
  // The Godot runs live here, outside the two scenes: switching 한 번 맞히기 / 맵 전투 while one runs
  // keeps its 실행 중 and its result.
  const [runs, setRuns] = useState<Record<RunKind, RunSlot>>({ once: EMPTY_RUN, arena: EMPTY_RUN })
  useScreenHelp(COMBAT_HELP)
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.listCharacters(gameId), window.wb.listPlayAssets(gameId)]).then(async ([list, playList]) => {
      const results = await Promise.allSettled(list.characters.map((row) => window.wb.getCharacter(gameId, row.name)))
      if (!alive) return
      const views = results.flatMap((r) => r.status === 'fulfilled' && r.value ? [r.value] : [])
      setAssets(Object.fromEntries(views.map((v) => [v.name, v])))
      setPlays(playList)
      if (!start) {
        const selected = playList.skills.find((s) => s.id === (playLocation?.kind === 'skill' ? playLocation.id : '')) ?? playList.skills.find((s) => s.skill?.character === 'knight') ?? playList.skills.find((s) => s.skill)
        if (selected?.skill) setSkill({ ...selected.skill, combat: selected.skill.combat ?? { ...DEFAULT_COMBAT } })
        const targets = views.filter((v) => (v.kind ?? 'character') === 'character')
        const initialTarget = targets.find((v) => v.name === 'slime_lava') ?? targets.find((v) => v.name !== selected?.skill?.character) ?? targets[0]
        setTargetName(initialTarget?.name ?? '')
        setScene((current) => ({ ...current, reactions: targetReactions(initialTarget) }))
      }
      const failed = results.filter((r) => r.status === 'rejected').length
      if (failed) setMessage(`등록 에셋 ${failed}개 읽기 실패`)
    }).catch((e: unknown) => { if (alive) setMessage(errorText(e)) })
    return () => { alive = false }
  }, [gameId, playLocation?.kind, playLocation?.id, start])
  const sheets = useMemo(() => new Map(plays?.effects.flatMap(effectImageSources) ?? []), [plays])
  const { item } = useAttackerItem(gameId, skill?.character ?? null)
  const bundle: PlayBundle | null = useMemo(() => skill ? { skill, effects: savedEffects ?? plays?.effects.flatMap((e) => e.effect && skillEffectIds(skill).includes(e.id) ? [e.effect] : []) ?? [] } : null, [skill, savedEffects, plays])

  const back = { label: '스킬·이펙트', onClick: frame.onList }
  // Loading or failing, the way back to where it was opened from stays.
  const shell = (body: ReactNode): ReactNode => <div className="review-screen" role="region" aria-label="스킬·피격 실험">
    <ScreenHeader back={back} title="스킬·피격 실험" status={frame.problem ? { word: '멈춤', rest: frame.problem } : undefined}
      actions={frame.returnTo ? <Button onClick={frame.returnTo.onClick}>{frame.returnTo.label}</Button> : undefined} />
    <div className="as-message">{body}</div>
  </div>
  if (!plays) return shell(<p role="status" className="caption">{message || <><Spinner />등록 에셋 읽는 중…</>}</p>)
  if (!skill || !bundle) return shell(<><h2 className="h-section">스킬 없음</h2><p className="secondary">에셋 → 캐릭터 → 동작을 키나 거리 띠에 놓기</p></>)

  const target = assets[targetName] ?? null
  const kind: RunKind = scene.arena ? 'arena' : 'once'
  // A change to what is checked takes the scene's last result away (as each scene did); a run still going keeps going.
  const stale = (): void => setRuns((current) => ({ ...current, [kind]: { ...current[kind], report: null, message: '' } }))
  const patchScene = (patch: Partial<CombatScene>): void => { playhead.seek(0); stale(); setScene((s) => ({ ...s, ...patch })) }
  const patchSkill = (patch: Partial<SkillFile>): void => { playhead.seek(0); stale(); setSkill((s) => s ? { ...s, ...patch } : null) }
  const chooseSkill = (id: string): void => {
    const s = plays.skills.find((row) => row.id === id)?.skill
    if (!s) return
    stale()
    setSavedEffects(null)
    setSkill({ ...s, combat: s.combat ?? { ...DEFAULT_COMBAT } })
    playhead.seek(0)
  }
  const chooseTarget = (name: string): void => { setTargetName(name); patchScene({ reactions: targetReactions(assets[name]) }) }
  // Godot에서 판정 검사 / 기록 검사, or (맵 전투) 직접 조작: the scene as it is when pressed.
  const godot = (play: boolean): void => {
    const run = kind
    if (runs[run].busy) return
    const input = { bundle, scene, target: targetName }
    setRuns((current) => ({ ...current, [run]: { busy: true, report: null, message: '' } }))
    const done = (slot: RunSlot): void => setRuns((current) => ({ ...current, [run]: slot }))
    void (async (): Promise<void> => {
      try {
        if (play) {
          const result = await window.wb.gymArenaPlay(gameId, input)
          done({ ...EMPTY_RUN, message: result.ok ? `Godot에서 열림 · WASD 이동 · 마우스 조준 · Space 발사 · R 초기화 · 저장: ${result.dir}` : result.message })
          return
        }
        const result = await window.wb.gymCombatRun(gameId, input)
        done(result.ok ? { ...EMPTY_RUN, report: result } : { ...EMPTY_RUN, message: result.message })
      } catch (e) { done({ ...EMPTY_RUN, message: errorText(e) }) }
    })()
  }
  const common: LabCommon = { gameId, frame, skill, item, bundle, plays, assets, target, targetName, setTargetName: chooseTarget, scene, patchScene, patchSkill, chooseSkill, sheets, playhead,
    message, onPlayAsset, onRequestMotion, playLocation,
    onReactionsSaved: (name, reactions) => setAssets((current) => ({ ...current, [name]: { ...current[name], reactions, reactionWarnings: [] } })), run: runs[kind], godot,
    experiment: () => onExperiment({ name: `${skill.name} · 피격`, kind: 'staging', targetLabel: skill.name,
      staging: { bundle, conditions: { target: { name: targetName, motion: idleMotion(target?.motions ?? [])?.name ?? '', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 42, combat: scene } }, importedFrom: null }),
    modes: <div className="view-tabs" role="group" aria-label="장면 종류">
      <button type="button" className="view-tab" aria-pressed={!scene.arena} onClick={() => { playhead.seek(0); setScene((s) => ({ ...s, arena: undefined })) }}>한 번 맞히기</button>
      <button type="button" className="view-tab" aria-pressed={!!scene.arena} onClick={() => { if (scene.arena) return; playhead.seek(0); setScene((s) => ({ ...s, arena: structuredClone(DEFAULT_ARENA), map: s.map ?? Object.values(assets).find((v) => v.kind === 'map')?.name ?? null })) }}>맵 전투</button>
    </div> }
  return scene.arena ? <ArenaScreen {...common} scene={scene as CombatScene & { arena: ArenaScene }} /> : <OnceScreen {...common} />
}

interface LabCommon {
  gameId: string; frame: CombatFrame; skill: SkillFile; bundle: PlayBundle; plays: PlayAssetList; assets: Record<string, CharacterView>
  item: WeaponItem | null
  target: CharacterView | null; targetName: string; setTargetName: (name: string) => void; scene: CombatScene
  patchScene: (patch: Partial<CombatScene>) => void; patchSkill: (patch: Partial<SkillFile>) => void; chooseSkill: (id: string) => void
  sheets: ReadonlyMap<string, string>; playhead: Playhead; message: string; onPlayAsset: (value: PlayLocation) => void; playLocation: PlayLocation | null
  onRequestMotion: RequestMotion
  onReactionsSaved: (name: string, reactions: CombatScene['reactions']) => void
  experiment: () => void
  /** 한 번 맞히기 / 맵 전투, the 보기 줄's left. */
  modes: ReactNode
  /** This scene's Godot run (kept by CombatLab across a switch), and starting one (`play`: 맵 전투's 직접 조작). */
  run: RunSlot
  godot: (play: boolean) => void
}

type RunKind = 'once' | 'arena'
interface RunSlot { busy: boolean; report: RunReport | null; message: string }
const EMPTY_RUN: RunSlot = { busy: false, report: null, message: '' }

/** The frame both scenes share: 화면 머리, 보기 줄, the replay's parts, 무대 아래 칸 and the side panel. */
function labFrame({ common, arena, problems, problemAction, passedWord, extraMore, viewRight, side, sideHead, notices, under }: {
  common: LabCommon; arena: boolean; problems: string[]
  /** Beside a placement problem on the stage (맵 전투's 배치 초기화). */
  problemAction?: ReactNode
  passedWord: string
  extraMore: MoreItem[]; viewRight: ReactNode; side: ReactNode; sideHead: ReactNode; notices: string[]
  under: { tab: 'events' | 'godot'; onTab: (tab: 'events' | 'godot') => void }
}): (parts: ReplayParts | null) => ReactNode {
  const { skill, target, frame } = common
  const { busy, report } = common.run
  const check = (): void => common.godot(false)
  const failed = report ? report.checks.filter((item) => !item.passed).length : 0
  const status: ScreenStatus = problems.length ? { word: `배치 문제 ${problems.length}`, rest: problems[0] }
    : busy ? { word: 'Godot 실행 중', live: true }
      : report ? { word: report.passed ? passedWord : `Godot 검사 실패 ${failed}`, rest: '다음: 실험으로 남기기' }
        : { word: arena ? '맵 전투' : '한 번 맞히기', rest: '저장 안 됨 · 다음: 실험으로 남기기' }
  const more: MoreItem[] = [
    { label: '원본 스킬 편집', onSelect: () => common.onPlayAsset({ kind: 'skill', id: skill.id }) },
    ...extraMore,
    ...(frame.returnTo ? [{ label: frame.returnTo.label, onSelect: frame.returnTo.onClick }] : [])
  ]
  const head = <ScreenHeader back={{ label: '스킬·이펙트', onClick: frame.onList }} title="스킬·피격 실험"
    meta={<>스킬 {skill.name} <span aria-hidden="true">→</span> 피격자 {target?.displayName ?? common.targetName}{common.item && <> · {common.assets[skill.character]?.displayName ?? skill.character} · 들고 있는 무기: {common.item.displayName ?? common.item.name}</>}</>} status={status} more={more}
    actions={<div className="combat-check-action">
      <Button disabled={busy || !target || problems.length > 0} icon={busy ? <Spinner /> : undefined} onClick={check}>{busy ? 'Godot 실행 중…' : arena ? 'Godot에서 기록 검사' : 'Godot에서 판정 검사'}</Button>
      <span className="caption">무기 피해 보정 없이 검사</span>
    </div>}
    primary={<Button variant="primary" disabled={problems.length > 0 || !target} onClick={common.experiment}>실험으로 남기기</Button>} />
  const underStrip = (events: ReactNode): ReactNode => <section className="sk-under" aria-label="무대 아래">
    <div className="sk-under-bar"><TabBar tabs={[{ id: 'events', label: arena ? '상태' : '사건' }, { id: 'godot', label: 'Godot 검사' }] as const} tab={under.tab} onTab={under.onTab} label="무대 아래 탭" /></div>
    <div className="sk-under-panels">
      <div className="sk-under-body combat-under" hidden={under.tab !== 'events'}>{events}</div>
      <div className="sk-under-body combat-under" hidden={under.tab !== 'godot'}><RunChecks gameId={common.gameId} report={report} passed={passedWord} /></div>
    </div>
  </section>
  // A placement problem is said at the side panel's top too; the head and the inputs stay to fix it.
  const notice = [frame.problem, common.message, common.run.message, problems.length ? `배치 문제: ${problems.join(' · ')}` : null, ...notices]
    .filter((text): text is string => Boolean(text))
  return (parts) => <ReviewLayout rootLabel="스킬·피격 실험" label="판정 무대" wide head={head}
    view={<>{common.modes}<span className="view-gap" />{viewRight}{parts?.view}</>}
    stage={<div className="sk-stage-col combat-stage-col">{parts ? parts.stage : <div className="combat-problem"><p className="sk-problem">{problems.join(' · ')}</p>{problemAction}</div>}</div>}
    read={parts?.read} under={underStrip(parts?.events ?? null)} sideHead={sideHead} side={side}
    notice={notice.length ? <>{notice.map((text) => <p key={text}>{text}</p>)}</> : undefined} />
}

function OnceScreen(common: LabCommon) {
  const { gameId, skill, bundle, plays, assets, target, targetName, scene, patchScene, patchSkill, playhead, sheets } = common
  const [tab, setTab] = useState<OnceTab>('scene')
  const underTab = useUnderTab(common.run.report)
  const c = skill.combat ?? DEFAULT_COMBAT
  const motion = findSkillMotion(assets[skill.character]?.motions, skill.motion)
  const selectedDelivery = deliveryOf(skill)
  const firstBox = attackBoxes(skill)[0]
  const setActiveWindow = (activeStart: number, activeEnd: number): void => {
    const clamp = (frame: number): number => Math.max(activeStart, Math.min(activeEnd, frame))
    patchSkill({ activeStart, activeEnd, hitFrame: clamp(skill.hitFrame),
      ...(skill.version === 2 && { hitboxes: attackBoxes(skill).map((box) => ({ ...box, from: clamp(box.from), to: clamp(box.to) })) }) })
  }
  const frameMax = Math.max(0, (motion?.sheet.frameCount ?? 1) - 1)
  const problems = [...combatSceneProblems(scene), ...combatPlacementProblems(scene, propCollider(scene, assets[scene.prop ?? ''] ?? null))]
  const characters = Object.values(assets).filter((v) => (v.kind ?? 'character') === 'character')
  const side = <SideTabs tabs={ONCE_TABS} tab={tab}>{{
    scene: <div className="combat-panel">
      <label>스킬<select className="input" aria-label="판정 스킬" value={skill.id} onChange={(e) => common.chooseSkill(e.target.value)}>{plays.skills.filter((s) => s.skill).map((s) => <option key={s.id} value={s.id}>{s.skill?.name}</option>)}</select></label>
      <label>공격 방식<select className="input" value={selectedDelivery?.kind ?? ''} onChange={(e) => patchSkill(withDelivery(skill, e.target.value as Delivery['kind']))}><option value="" disabled>미정</option><option value="melee">근접</option><option value="dash">돌진</option><option value="projectile">투사체</option><option value="area">범위</option></select></label>
      <label>피격자<select className="input" aria-label="판정 피격자" value={targetName} onChange={(e) => common.setTargetName(e.target.value)}>{characters.map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label>등록 맵<select className="input" aria-label="등록 맵" value={scene.map ?? ''} onChange={(e) => patchScene({ map: e.target.value || null })}><option value="">기본 통로</option>{Object.values(assets).filter((v) => v.kind === 'map').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label>충돌 소품<select className="input" aria-label="충돌 소품" value={scene.prop ?? ''} onChange={(e) => patchScene({ prop: e.target.value || null })}><option value="">없음</option>{Object.values(assets).filter((v) => v.kind === 'prop').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <div className="combat-fields">{(['attackerX', 'targetX', 'wallX', 'propX'] as const).map((key, i) => (key !== 'propX' || scene.prop) && <NumberField key={key} label={['공격자 위치 (px)', '피격자 위치 (px)', '벽 위치 (px)', '소품 위치 (px)'][i]} value={scene[key]} min={8} max={312} onChange={(n) => patchScene({ [key]: n })} />)}
      <NumberField label="피격자 HP" value={scene.targetHp} min={1} max={9999} onChange={(n) => patchScene({ targetHp: n })} /><NumberField label="밀림 저항 (%)" value={scene.resistance} max={100} onChange={(n) => patchScene({ resistance: n })} /></div>
      <h3>피격 범위 (px · 발밑 가운데 기준)</h3><div className="combat-fields">{(['x', 'y', 'width', 'height'] as const).map((key) => <NumberField key={key} label={`피격 범위 ${AXIS[key]}`} value={scene.hurtbox[key]} min={key === 'x' || key === 'y' ? -256 : 1} max={256} onChange={(n) => patchScene({ hurtbox: { ...scene.hurtbox, [key]: n } })} />)}</div>
      <h3>맞았을 때 재생할 동작</h3>
      <ReactionFields key={targetName} gameId={gameId} target={target} reactions={scene.reactions} reaction={c.reaction}
        onChange={(reactions) => patchScene({ reactions })} onSaved={common.onReactionsSaved} onRequestMotion={common.onRequestMotion} />
    </div>,
    motion: <div className="combat-panel"><CombatSettingsFields value={c} onChange={(combat) => patchSkill({ combat })} /></div>,
    hit: <div className="combat-panel">
      <h3>발동 구간 · 프레임</h3><div className="combat-fields"><NumberField label="발동 시작 프레임" value={skill.activeStart + 1} min={1} max={frameMax + 1} onChange={(n) => setActiveWindow(n - 1, Math.max(n - 1, skill.activeEnd))} /><NumberField label="발동 끝 프레임" value={skill.activeEnd + 1} min={skill.activeStart + 1} max={frameMax + 1} onChange={(n) => setActiveWindow(skill.activeStart, n - 1)} /></div>
      {firstBox && <><h3>공격 범위 (px · 발밑 가운데 기준)</h3><div className="combat-fields">{(['x', 'y', 'width', 'height'] as const).map((key) => <NumberField key={key} label={`공격 범위 ${AXIS[key]}`} value={firstBox.box[key]} min={key === 'x' || key === 'y' ? -256 : 1} max={256} onChange={(n) => {
        const box = { ...firstBox.box, [key]: n }
        patchSkill({ hitbox: box, ...(skill.version === 2 && { hitboxes: [{ ...firstBox, box }, ...attackBoxes(skill).slice(1)] }) })
      }} />)}</div></>}
    </div>,
    damage: <div className="combat-panel"><div className="combat-fields"><NumberField label="피해량" value={skill.damage} max={9999} onChange={(n) => patchSkill({ damage: n })} /><NumberField label="재사용 시간 (ms)" value={skill.cooldownMs} max={60000} onChange={(n) => patchSkill({ cooldownMs: n })} />{(['hitstop', 'flash', 'knockback'] as const).map((key, i) => <NumberField key={key} label={['타격 정지 (ms)', '번쩍임 시간 (ms)', '밀림 거리 (px)'][i]} value={skill.staging[key]} max={[200, 240, 40][i]} onChange={(n) => patchSkill({ staging: { ...skill.staging, [key]: n } })} />)}</div></div>
  }}</SideTabs>
  const layout = labFrame({ common, arena: false, problems, passedWord: 'Godot 검사 통과', extraMore: [], viewRight: null,
    side, sideHead: <TabBar tabs={ONCE_TABS} tab={tab} onTab={setTab} label="옆 패널 탭" />, notices: [], under: underTab })
  if (problems.length) return layout(null)
  return <CombatReplay gameId={gameId} bundle={bundle} scene={scene} item={common.item} attacker={assets[skill.character] ?? null} target={target} map={assets[scene.map ?? ''] ?? null}
    prop={assets[scene.prop ?? ''] ?? null} playhead={playhead} effectSheets={sheets} layout={layout} />
}

function ArenaScreen(props: LabCommon & { scene: CombatScene & { arena: ArenaScene } }) {
  const { gameId, bundle, scene, assets, plays, targetName, setTargetName, patchScene, patchSkill, chooseSkill, sheets, playhead } = props
  const [tab, setTab] = useState<ArenaTab>('scene')
  const underTab = useUnderTab(props.run.report)
  const lab = useArenaLab({ gameId, bundle, scene, item: props.item, assets, plays, targetName, setTarget: setTargetName, patchScene, patchSkill, chooseSkill, sheets, playhead })
  const busyOrBad = props.run.busy || lab.problems.length > 0
  const layout = labFrame({ common: props, arena: true, problems: lab.problems, passedWord: '앱 ↔ Godot 재생 일치',
    problemAction: <Button onClick={lab.reset}>배치 초기화 · 조작 기록도 지움</Button>,
    extraMore: [{ label: 'Godot에서 해 보기', disabled: busyOrBad, onSelect: () => props.godot(true) }],
    viewRight: <div className="view-seg" role="group" aria-label="예시 장면"><span className="view-seg-label">예시</span>{lab.presets}</div>,
    side: <SideTabs tabs={ARENA_TABS} tab={tab}>{{
      scene: <div className="combat-panel">{lab.tabs.scene}</div>, map: <div className="combat-panel">{lab.tabs.map}</div>,
      targets: <div className="combat-panel">{lab.tabs.targets}</div>, start: <div className="combat-panel">{lab.tabs.start}</div>
    }}</SideTabs>,
    sideHead: <TabBar tabs={ARENA_TABS} tab={tab} onTab={setTab} label="옆 패널 탭" />, notices: [lab.message], under: underTab })
  // A placement problem keeps the frame (head, 보기 줄, side panel) and puts the problem on the stage.
  return <>{lab.problems.length ? layout(null) : lab.replay(layout)}</>
}

/** The 무대 아래 칸's tab: Godot 검사 when a result arrives (or is there when the scene opens again). */
function useUnderTab(report: RunReport | null): { tab: 'events' | 'godot'; onTab: (tab: 'events' | 'godot') => void } {
  const [tab, setTab] = useState<'events' | 'godot'>(report ? 'godot' : 'events')
  useEffect(() => { if (report) setTab('godot') }, [report])
  return { tab, onTab: setTab }
}
