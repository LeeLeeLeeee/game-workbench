import { effectImageSources } from './playDraw'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RequestMotion } from '../assets/AssetsTab'
import type { CharacterRow, CharacterView, PlayAssetList, WeaponItem } from '../../shared/types'
import { DEFAULT_COMBAT, DEFAULT_SCENE, combatPlacementProblems, combatSceneProblems, type CombatScene, type CombatRunResult } from '../../shared/combat'
import { skillEffectIds, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import { targetReactions } from '../../shared/play/types'
import { errorText, isEditableTarget } from '../input'
import { Button, Icon, ReviewLayout, ScreenHeader, Spinner, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import type { ExperimentStart, PlayLocation } from './EffectsLab'
import { Playhead } from './playback'
import { OnceStage } from './OnceStage'
import { propCollider } from './propCollider'
import './combat.css'
import { DEFAULT_ARENA, type ArenaScene } from '../../shared/arena'
import { useArenaLab } from './ArenaLab'
import { useAttackerItem } from './heldWeapon'
import { withHead } from '../../shared/characterStage'
import { useSnakeHeads } from '../skills/useSnakeHeads'
import { idleMotion } from '../../shared/motionUse'

/** The sentences 스킬·피격 실험 shows in "?". */
const COMBAT_HELP: ScreenHelp = { topic: 'skill', items: [
  '값 바꿔 보기(저장 안 됨) → 실험으로 남기기 → 스킬 화면에서 에이전트에게 맡기기 → 스킬에 반영',
  '한 번 맞히기 · 앱 미리보기 · 벽과 소품은 한 줄 통로에서만 막음 · 맵을 돌아다니는 시험은 맵 전투',
  'Godot에서 판정 검사 · 내 스킬 기대값과 공통 프로브 6건',
  'Godot에서 기록 검사 · 앱과 Godot 결과 비교 · 더 보기 → Godot에서 해 보기',
  '맵 전투 · 캐릭터와 소품을 끌어 옮기고, 누르면 값을 고침 · 벽 칠하기로 막히는 곳을 칠함',
  '직접 조작해 기록하기 · 장면 한 번 누르기 → WASD·방향키 이동 · 마우스 조준 · Space 발사 · 15초 뒤 끝남',
  '타수는 시전마다 대상별로 셈 · 막거나 무적일 때 닿아도 1타 · 무적(보라색) 끝나면 피해',
  '다음 시전 · 재사용 대기와 동작 회복이 끝난 뒤',
  '프레임은 aixel에서 동작을 고쳐 다시 가져오기'
] }

type RunReport = Extract<CombatRunResult, { ok: true }>

/** Where 스킬·피격 실험 goes back to and what setting up an experiment said (GymTab). */
export interface CombatFrame { onList: () => void; returnTo: { label: string; onClick: () => void } | null; problem: string | null }

/** A Godot run's checks, for the 무대 아래 칸's Godot 검사 tab. */
function RunChecks({ gameId, report, passed }: { gameId: string; report: RunReport | null; passed: string }) {
  if (!report) return <p className="caption">검사 기록 없음</p>
  return <div className="combat-run"><div className="combat-run-head"><b>{report.passed ? passed : '실패 항목 확인 필요'}</b>
      <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, report.dir)}>검사 파일 보기</Button></div>
    {report.checks.map((check) => <p className="caption" key={check.name}>{check.passed ? '✓' : '×'} {check.scope === 'common' ? '공통 · ' : check.scope === 'skill' ? '내 스킬 · ' : ''}{check.name} · {check.detail}</p>)}
  </div>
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
  const [rows, setRows] = useState<readonly CharacterRow[]>([])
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
  /** What each change was made from, and what was undone. */
  const [steps, setSteps] = useState<{ back: LabStep[]; forth: LabStep[] }>({ back: [], forth: [] })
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
      setRows(list.characters)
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
  const step: LabStep = { skill, savedEffects, scene, targetName }
  const mark = (): void => setSteps(({ back }) => ({ back: [...back.slice(-99), step], forth: [] }))
  const walk = (from: 'back' | 'forth', to: 'back' | 'forth'): void => {
    const next = steps[from].at(-1)
    if (!next) return
    setSteps({ ...steps, [from]: steps[from].slice(0, -1), [to]: [...steps[to], step] })
    stale()
    setSkill(next.skill); setSavedEffects(next.savedEffects); setScene(next.scene); setTargetName(next.targetName)
  }
  const patchScene = (patch: Partial<CombatScene>): void => { if (scene.arena) playhead.seek(0); mark(); stale(); setScene((s) => ({ ...s, ...patch })) }
  const patchSkill = (patch: Partial<SkillFile>): void => { playhead.seek(0); mark(); stale(); setSkill((s) => s ? { ...s, ...patch } : null) }
  const chooseSkill = (id: string): void => {
    const s = plays.skills.find((row) => row.id === id)?.skill
    if (!s) return
    mark()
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
  const common: LabCommon = { gameId, frame, skill, item, bundle, plays, assets, rows, setSkill: (next) => { mark(); stale(); setSkill(next) },
    undo: { can: steps.back.length > 0, run: () => walk('back', 'forth'), canRedo: steps.forth.length > 0, redo: () => walk('forth', 'back') }, target, targetName, setTargetName: chooseTarget, scene, patchScene, patchSkill, chooseSkill, sheets, playhead,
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

interface LabStep { skill: SkillFile; savedEffects: PlayBundle['effects'] | null; scene: CombatScene; targetName: string }
interface LabCommon {
  rows: readonly CharacterRow[]; setSkill: (skill: SkillFile) => void; undo: { can: boolean; run: () => void; canRedo: boolean; redo: () => void }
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

/** The 화면 머리 both scenes share, and what has to be told over the stage. */
function labHead({ common, arena, problems, passedWord, extraMore, notices }: { common: LabCommon; arena: boolean; problems: string[]; passedWord: string; extraMore: MoreItem[]; notices: string[] }): { head: ReactNode; notice: string[] } {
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
  const notice = [frame.problem, common.message, common.run.message, problems.length ? `배치 문제: ${problems.join(' · ')}` : null, ...notices]
    .filter((text): text is string => Boolean(text))
  return { head, notice }
}

function OnceScreen(common: LabCommon) {
  const { gameId, skill, bundle, plays, assets, target, targetName, scene, patchScene, playhead, sheets } = common
  const [show, setShow] = useState({ ranges: true, effects: true })
  const problems = [...combatSceneProblems(scene), ...combatPlacementProblems(scene, propCollider(scene, assets[scene.prop ?? ''] ?? null))]
  const { head, notice } = labHead({ common, arena: false, problems, passedWord: 'Godot 검사 통과', extraMore: [], notices: [] })
  const check = (key: keyof typeof show, label: string): ReactNode => <label className="fx-check"><input type="checkbox" checked={show[key]} onChange={(event) => setShow({ ...show, [key]: event.target.checked })} />{label}</label>
  return <ReviewLayout rootLabel="스킬·피격 실험" label="판정 무대" wide hideSide head={head} side={null}
    view={<>{common.modes}<span className="view-gap" />{check('ranges', '공격·피격 범위 보기')}{check('effects', '효과')}</>}
    stage={<div className="sk-stage-col sk-stage-app">
      {notice.length > 0 && <div className="ss-notice" role="alert">{notice.map((text) => <p key={text}>{text}</p>)}</div>}
      <OnceStage key={skill.id} gameId={gameId} skill={skill} bundle={bundle} plays={plays} sheets={sheets} assets={assets} rows={common.rows} item={common.item} target={target} targetName={targetName} onTarget={common.setTargetName}
        scene={scene} onScene={patchScene} onSkill={common.setSkill} onPickSkill={common.chooseSkill} undo={common.undo} show={show} playhead={playhead}
        onReactionsSaved={common.onReactionsSaved} onRequestMotion={common.onRequestMotion} onOpenEffect={(id) => common.onPlayAsset({ kind: 'effect', id })}
        godot={{ id: 'godot', label: 'Godot 검사', open: common.run.report, body: () => <RunChecks gameId={gameId} report={common.run.report} passed="Godot 검사 통과" /> }} />
    </div>} />
}

function ArenaScreen(props: LabCommon & { scene: CombatScene & { arena: ArenaScene } }) {
  const { gameId, bundle, scene, assets, plays, targetName, setTargetName, patchScene, patchSkill, chooseSkill, sheets, playhead, undo } = props
  const { report } = props.run, [tab, setTab] = useUnderTab(report), passedWord = '앱 ↔ Godot 재생 일치'
  const lab = useArenaLab({ gameId, bundle, scene, item: props.item, assets, rows: props.rows, plays, targetName, setTarget: setTargetName, patchScene, patchSkill, chooseSkill, sheets, playhead })
  const { head, notice } = labHead({ common: props, arena: true, problems: lab.problems, passedWord, notices: [lab.message],
    extraMore: [{ label: 'Godot에서 해 보기', disabled: props.run.busy || lab.problems.length > 0, onSelect: () => props.godot(true) }, { label: '배치 초기화 · 조작 기록도 지움', onSelect: lab.reset }] })
  const keys = useRef(undo)
  keys.current = undo
  useEffect(() => {
    const down = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.code !== 'KeyZ' || isEditableTarget(event.target)) return
      event.preventDefault()
      if (event.shiftKey) keys.current.redo(); else keys.current.run()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  return lab.replay((parts) => <ReviewLayout rootLabel="스킬·피격 실험" label="판정 무대" wide hideSide head={head} side={null}
    view={<>{props.modes}<span className="view-gap" /><div className="view-seg" role="group" aria-label="예시 장면"><span className="view-seg-label">예시</span>{lab.presets}</div>{parts.view}
      <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!undo.can} onClick={undo.run} />
      <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!undo.canRedo} onClick={undo.redo} /></>}
    stage={<div className="sk-stage-col combat-stage-col">
      {notice.length > 0 && <div className="ss-notice" role="alert">{notice.map((text) => <p key={text}>{text}</p>)}{lab.problems.length > 0 && <Button onClick={lab.reset}>배치 초기화 · 조작 기록도 지움</Button>}</div>}
      {parts.stage}</div>}
    read={parts.read} under={<section className="sk-under" aria-label="무대 아래">
      <div className="sk-under-bar"><div className="view-tabs" role="group" aria-label="무대 아래 탭">{([['events', '시간줄'], ['godot', 'Godot 검사']] as const).map(([id, label]) =>
        <button key={id} type="button" className="view-tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div></div>
      <div className="sk-under-panels">
        <div className="sk-under-body combat-under" hidden={tab !== 'events'}>{parts.events}</div>
        <div className="sk-under-body combat-under" hidden={tab !== 'godot'}><RunChecks gameId={gameId} report={report} passed={passedWord} /></div>
      </div>
    </section>} />)
}

/** The 무대 아래 칸's tab: Godot 검사 when a result arrives (or is there when the scene opens again). */
function useUnderTab(report: RunReport | null) {
  const pair = useState<'events' | 'godot'>(report ? 'godot' : 'events'), setTab = pair[1]
  useEffect(() => { if (report) setTab('godot') }, [report, setTab])
  return pair
}
