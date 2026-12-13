import type { WeaponItem } from '../../shared/types'
import type { CharacterRow } from '../../shared/types'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CombatCheck, CombatPrepareResult, CombatRunInput, CombatRunResult, CombatScene, Expectation, SkillCase } from '../../shared/combat'
import type { SkillAgentReport } from '../../shared/gymAgent'
import { canonical, type PlayBundle } from '../../shared/playAssets'
import { motionWord } from '../../shared/skillFeedback'
import type { CharacterView } from '../../shared/types'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import { ArenaReplay } from './ArenaReplay'
import { eventName } from './combatPlayback'
import { SkillGamePreparation, usePlayConnection } from './PlayConnection'
import { useSessionSlot } from '../wb/SessionMemoryContext'
import './gym.css'
import { Playhead } from './playback'

/** Skill sheet views that run the skill in a scene: Godot에서 맞는지 검사, 맵에서 싸워 보기. Moved out of skills/SkillSheet.tsx so gym work and skill-editor work stay in separate files. */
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

/** The screen's 주 버튼 for this view (스킬 화면 머리의 "Godot로 검사"): its words and whether it can start now. */
export interface GodotPrimary { label: string; disabled: boolean; reason: string | null }

type Prepared = Extract<CombatPrepareResult, { ok: true }>
type Report = Extract<CombatRunResult, { ok: true }> & { input: CombatRunInput; key: string; plan: Prepared; finishedAt: Date }

const shortDate = (date: Date) => [date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
/** The last combat check per `game/skill/venue`, kept while the app is open, and who shows it. */
const useReports = () => useSessionSlot('combat-reports', () => ({ reports: new Map<string, Report>(), listeners: new Set<() => void>() }))
const defaultOrder = ['inside', 'outside', 'wall', 'empty']

export function CombatCheckVenue({ gameId, skill }: { gameId: string; skill: PlayBundle['skill'] }) {
  const { reports, listeners: reportListeners } = useReports()
  const [, refresh] = useState(0)
  useEffect(() => {
    const listener = (): void => refresh((value) => value + 1)
    reportListeners.add(listener)
    return () => { reportListeners.delete(listener) }
  }, [reportListeners])
  const current = (report: Report | undefined) => report && !report.outdated && canonical(report.input.bundle.skill) === canonical(skill) ? report : null
  const game = current(reports.get(`${gameId}/${skill.id}/game`))
  if (game) return <> · 내 게임에서 검사함 {shortDate(game.finishedAt)}</>
  return current(reports.get(`${gameId}/${skill.id}/workbench`)) ? <> · 기본 장면에서만 검사함</> : null
}

function expectationText(expect: Expectation): string {
  const conditions: string[] = []
  for (const [id, target] of Object.entries(expect.targets ?? {})) {
    const facts = [
      target.hpAfter === undefined ? '' : `HP ${target.hpAfter}`,
      target.damageTaken === undefined ? '' : target.damageTaken === 0 ? 'HP 그대로' : `HP ${target.damageTaken} 감소`,
      target.hitCount === undefined ? '' : target.hitCount === 0 ? '명중 없음' : `${target.hitCount}회 맞음`,
      target.blockCount === undefined ? '' : `${target.blockCount}회 막음`,
      target.endX === undefined ? '' : `끝 위치 가로 ${target.endX}px`,
      target.endY === undefined ? '' : `끝 위치 세로 ${target.endY}px`,
      target.unchangedPosition ? '자리 그대로' : ''
    ].filter(Boolean)
    conditions.push(`${id} · ${facts.join(', ')}`)
  }
  for (const { kind, targetId, group, frame, motionId, count } of expect.events ?? []) {
    conditions.push(`${targetId ? targetId + ' ' : ''}${motionId ? motionWord(motionId) : eventName[kind]} ${count ? count + '회' : '없음'}${group === undefined ? '' : ` (그룹 ${group})`}${frame === undefined ? '' : ` · ${frame + 1}번 그림`}`)
  }
  if (expect.wall) conditions.push(`${expect.wall.targetId} 벽 앞에 멈춤`)
  return conditions.join(' · ')
}

function checkText(check: CombatCheck | undefined, entry: SkillCase): string {
  if (!check) return '실행 전'
  if (!check.expectedPassed) return `실패 · ${check.detail}`
  const hp = check.godotActual?.targets.flatMap((end) => {
    const start = entry.scene.targets.find((target) => target.id === end.id)
    return start && start.hp !== end.hp ? [`${end.id} HP ${start.hp} → ${end.hp}`] : []
  }) ?? []
  return ['통과', ...hp].join(' · ')
}

function CaseReplay({ gameId, selection, attacker, target, targetName, sheets }: Pick<ViewProps, 'gameId' | 'attacker' | 'target' | 'targetName' | 'sheets'> & {
  selection: { entry: SkillCase; input: CombatRunInput; check?: CombatCheck; jump: boolean; agent?: boolean }
}) {
  const { entry, input, check, jump } = selection
  const [playhead] = useState(() => new Playhead())
  const [asset, setAsset] = useState<CharacterView | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (entry.targetAsset === targetName) return
    let active = true
    void window.wb.getCharacter(gameId, entry.targetAsset).then(
      (asset) => { if (active) { setAsset(asset); setLoaded(true) } }, () => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [gameId, entry.targetAsset, targetName])
  const focus = useMemo(() => {
    if (!jump) {
      const event = check?.godotActual?.events.find((row) => row.kind === 'hit')
      return event && { event, time: event.timeMs }
    }
    const index = check?.differenceIndex
    const event = selection.agent ? check?.godotActual?.events.find((row) =>
      ['hit', 'block', 'invincible', 'miss', 'wall'].includes(row.kind)) ?? null
      : index === undefined ? null : check?.appActual?.events[index] ?? check?.godotActual?.events[index] ?? null
    return { event, time: event?.timeMs ?? entry.scene.durationMs }
  }, [jump, check, entry.scene.durationMs, selection.agent])
  const victim = entry.targetAsset === targetName ? target : asset
  return <>
    <ArenaReplay gameId={gameId} scene={{ ...input.scene, arena: entry.scene }} bundle={input.bundle}
      attacker={attacker} target={victim} playhead={playhead} effectSheets={sheets} inspect caseView={entry.view}
      placementOnly={!check?.godotActual} comparison={check} focus={focus} />
    {entry.targetAsset !== targetName && loaded && !asset && <p role="alert">피격자 에셋 {entry.targetAsset}을 찾을 수 없습니다.</p>}
  </>
}

/** Godot에서 맞는지 검사: saved expectations and native results use the same case definitions. */
export function GodotView({ gameId, bundle, attacker, target, targetName, scene, sheets, ready, onOpenSettings, onCombat, primary, characters = [], saved = true, onOpenExperiment, onPreparation }: ViewProps & {
  characters?: CharacterRow[]; saved?: boolean; onOpenExperiment?: (experiment: string, attempt: string | null) => void
  onPreparation?: (shown: boolean) => void
  /**
   * The run button lives in the screen's 화면 머리 (Skill-Godot.dc.html): this view says what it shows, and runs once
   * when `pending` (asked from the header, maybe before the plan was read).
   */
  primary?: { pending: boolean; onTaken: () => void; onState: (state: GodotPrimary) => void }
}) {
  const connectionData = usePlayConnection(gameId)
  const connection = connectionData?.connection
  const { reports, listeners: reportListeners } = useReports()
  const [requestedVenue, setRequestedVenue] = useState<'workbench' | 'game'>('workbench')
  const gameAllowed = bundle.skill.version === 2
  const venue = gameAllowed ? requestedVenue : 'workbench'
  const needsSetup = venue === 'game' && !connection?.ready
  const showsPreparation = venue === 'game' && !!connection && !connectionData?.error
  useEffect(() => {
    onPreparation?.(showsPreparation)
    return () => onPreparation?.(false)
  }, [showsPreparation, onPreparation])
  const scope = `${gameId}/${bundle.skill.id}/${venue}`
  const input: CombatRunInput = { bundle, scene, target: targetName, venue }
  const inputKey = canonical({ ...input, scenePath: venue === 'game' ? connection?.scene : undefined })
  const [loadedPlan, setPlan] = useState<{ key: string; refresh: number; result: CombatPrepareResult } | null>(null)
  const [lastReport, setLastReport] = useState(() => ({ scope, report: reports.get(scope) }))
  const [selection, setSelection] = useState<{ id: string; jump: boolean; serial: number } | null>(null)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState<{ id: string; done: number; total: number; checks: CombatCheck[] } | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [agentReport, setAgentReport] = useState<SkillAgentReport | null>(null)
  const [agentSelection, setAgentSelection] = useState<{ entry: SkillCase; check: CombatCheck } | null>(null)
  const request = useRef<string | null>(null)
  const inputRef = useRef<CombatRunInput>(input)
  inputRef.current = input
  const replay = useRef<HTMLDivElement>(null)
  const report = lastReport.scope === scope ? lastReport.report : reports.get(scope)
  const skillId = bundle.skill.id
  useEffect(() => {
    let active = true, serial = 0
    setAgentReport(null)
    setAgentSelection(null)
    const load = (): void => {
      const revision = ++serial
      void window.wb.gymSkillAgentReport?.(gameId, skillId).then(
        (next) => { if (active && serial === revision) setAgentReport(next) },
        () => { if (active && serial === revision) setAgentReport(null) }
      )
    }
    load()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && ['gym', 'effects', 'assets'].includes(event.scope)) load()
    })
    return () => { active = false; off() }
  }, [gameId, skillId])
  useEffect(() => {
    if (needsSetup) return
    let active = true, serial = 0
    const prepare = (): void => {
      const revision = ++serial
      void window.wb.gymCombatPrepare(gameId, inputRef.current).then(
        (result) => { if (active && serial === revision) setPlan({ key: inputKey, refresh, result }) },
        (error) => { if (active && serial === revision) setPlan({ key: inputKey, refresh, result: { ok: false, message: errorText(error) } }) }
      )
    }
    const timer = setTimeout(prepare, 0)
    const unsubscribe = window.wb.onChanged((event) => {
      if (event.gameId === gameId && ['settings', 'assets', 'effects', 'gym'].includes(event.scope)) prepare()
    })
    return () => { active = false; clearTimeout(timer); unsubscribe() }
  }, [gameId, inputKey, refresh, needsSetup])
  useEffect(() => window.wb.onGymCombatProgress((event) => {
    if (event.gameId !== gameId || event.requestId !== request.current) return
    setRunning((run) => run && { ...run, done: event.done, total: event.total, checks: [...run.checks, event.check] })
  }), [gameId])
  const plan = loadedPlan?.key === inputKey && loadedPlan.refresh === refresh ? loadedPlan.result : null
  const prepared = plan?.ok ? plan : null
  const agentOutdated = !!agentReport && (agentReport.outdated || !!prepared && !!agentReport.checks.skillSha256 &&
    prepared.skillSha256 !== agentReport.checks.skillSha256)
  const outdated = report && (report.outdated || report.key !== inputKey || plan?.ok === false || (prepared && report.fingerprint !== prepared.fingerprint))
  const run = async (): Promise<void> => {
    if (needsSetup || !prepared || request.current) return
    const id = crypto.randomUUID()
    request.current = id
    setMessage('')
    setRunning({ id, done: 0, total: prepared.cases.length + prepared.unavailable.length, checks: [] })
    try {
      const result = await window.wb.gymCombatRun(gameId, { ...input, requestId: id })
      if (!result.ok) { setMessage(result.message); return }
      const completed = { ...result, input, key: inputKey, plan: prepared, finishedAt: new Date() }
      reports.set(scope, completed)
      for (const listener of reportListeners) listener()
      setLastReport({ scope, report: completed })
    } catch (error) { setMessage(errorText(error)) }
    finally { request.current = null; setRunning(null); setCancelling(false) }
  }
  const cancel = async (): Promise<void> => {
    if (!running) return
    setCancelling(true)
    try {
      const result = await window.wb.gymCombatCancel(gameId, running.id)
      if (!result.ok && request.current === running.id) { setMessage(result.message); setCancelling(false) }
    } catch (error) { setMessage(errorText(error)); setCancelling(false) }
  }
  const runLabel = running ? running.total ? `Godot 실행 중 ${running.done}/${running.total}` : 'Godot에서 공통 규칙 실행 중' :
    prepared && !prepared.cases.length ? '공통 규칙만 Godot로 검사' : 'Godot로 검사'
  const runOff = needsSetup || !!running || saving || ready !== true || !prepared
  const runReason = needsSetup ? '내 게임 검사 준비를 마치면 켜집니다' : ready === false ? '게임 설정에서 Godot 실행 파일을 정하면 켜집니다' : plan?.ok === false ? '검사 배치를 읽을 수 없습니다' : null
  const onState = primary?.onState
  useEffect(() => { onState?.({ label: runLabel, disabled: runOff, reason: runReason }) }, [onState, runLabel, runOff, runReason])
  const pending = primary?.pending ?? false
  const taken = primary?.onTaken
  useEffect(() => {
    if (!pending || !taken) return
    if (needsSetup || ready === false || plan?.ok === false) { taken(); return }
    if (runOff) return
    taken()
    void run()
  })
  const save = async (): Promise<void> => {
    if (!prepared) return
    setSaving(true); setMessage('')
    try {
      const result = await window.wb.saveSkillChecks(gameId, bundle.skill.id, {
        version: 1, cases: prepared.cases, unavailable: prepared.unavailable, skillSha256: prepared.skillSha256, createdAt: new Date().toISOString()
      })
      if (result.ok) setRefresh((value) => value + 1)
      else setMessage(result.message)
    } catch (error) { setMessage(errorText(error)) }
    finally { setSaving(false) }
  }
  const checks = running?.checks ?? report?.checks ?? []
  const otherSkill = checks.some((check) => check.scope === 'skill' && !!check.skillId && check.skillId !== bundle.skill.id)
  const common6 = checks.filter((row) => row.scope === 'common')
  const savedReport = running ? null : report
  const tablePlan = (outdated || !prepared) && savedReport ? savedReport.plan : prepared
  const rows = [...(tablePlan?.cases ?? []), ...(tablePlan?.unavailable ?? [])]
  if (!tablePlan?.saved || tablePlan.unavailable.length) rows.sort((a, b) => defaultOrder.indexOf(a.id) - defaultOrder.indexOf(b.id))
  const chosen = tablePlan?.cases.find((row) => row.id === selection?.id) ??
    rows.find((row): row is SkillCase => !('reason' in row))
  const chosenCheck = checks.find((check) => check.caseId === chosen?.id && check.scope === 'skill')
  const useReport = !!savedReport && (tablePlan === savedReport.plan || !!chosenCheck?.godotActual)
  const jump = (id: string, different: boolean): void => {
    setAgentSelection(null)
    setSelection((previous) => ({ id, jump: different, serial: (previous?.serial ?? 0) + 1 }))
    if (different) replay.current?.scrollIntoView({ block: 'nearest' })
  }
  const adopt = async (entry: SkillCase): Promise<void> => {
    if (!agentReport || agentOutdated || saving) return
    setSaving(true)
    setMessage('')
    try {
      const result = await window.wb.gym.saveSkillChecks(gameId, skillId, {
        kind: 'adopt', caseId: entry.id, skillSha256: agentReport.skillSha256, proposedAt: agentReport.checks.createdAt
      })
      if (result.ok) {
        setRefresh((value) => value + 1)
        setMessage(`${entry.name} 배치를 검사에 넣었습니다.`)
      } else setMessage(result.message)
    } catch (error) { setMessage(errorText(error)) }
    finally { setSaving(false) }
  }
  const venueRow = <div className="sk-row combat-check-venue">
    <label htmlFor="combat-check-venue">실행할 곳</label>
    <select id="combat-check-venue" value={venue} disabled={!!running || saving} onChange={(event) => {
      setRequestedVenue(event.target.value === 'game' ? 'game' : 'workbench')
      setSelection(null)
      setMessage('')
    }} aria-describedby={!gameAllowed ? 'combat-check-venue-guide' : undefined}>
      <option value="workbench">Workbench 기본 장면</option>
      <option value="game" disabled={!gameAllowed}>내 게임의 전투 장면</option>
    </select>
    {venue === 'game' && <span className="sk-meta">{connection?.scene}</span>}
    {!gameAllowed && <span id="combat-check-venue-guide" className="sk-meta">판정 스킬을 저장하면 내 게임에서 검사할 수 있습니다.</span>}
  </div>
  const preparation = venue === 'game' && <SkillGamePreparation gameId={gameId} connection={connection} error={connectionData?.error}
    skill={bundle.skill.id} attacker={bundle.skill.character} characters={characters} saved={saved} onOpenExperiment={onOpenExperiment} />
  const runRow = ready === false ? <GodotGuide onOpenSettings={onOpenSettings} />
    : (!primary || running || (report && !outdated)) && <div className="sk-row">
      {!primary && <Button disabled={runOff} icon={running ? <Spinner /> : undefined} onClick={() => void run()}>{runLabel}</Button>}
      {primary && running && <span className="sk-meta" role="status"><Spinner />{runLabel}</span>}
      {running && <Button disabled={cancelling} onClick={() => void cancel()}>{cancelling ? '취소 중…' : '취소'}</Button>}
      {!running && report && !outdated && <b role="status">{venue === 'game'
        ? report.passed ? '내 게임에서 통과' : '내 게임 · 결과 확인 필요'
        : report.passed ? '기본 장면에서 통과' : '기본 장면 · 결과 확인 필요'}</b>}
    </div>
  if (needsSetup) return <div className="sk-view combat-check-view">
    {preparation}
    {primary ? <div className="sk-row combat-check-foot">{venueRow}</div> : venueRow}
  </div>
  return <div className="sk-view combat-check-view">
    {!primary && <div className="sk-row">
      <strong>이 스킬로 검사 · {bundle.skill.name}</strong>
    </div>}
    {!primary && venueRow}
    {preparation}
    {runRow}
    {/* Rule 1 (U3 review): the 상황 and 배치 tables scroll in their own box; the replay and the rows of buttons stay in view. */}
    <div className="combat-check-tables">
    {outdated && <b role="status">스킬을 고친 뒤의 결과가 아님 · 다시 검사</b>}
    {/* 쓴 스킬 only when the game ran another skill on some row (내 게임); otherwise one line says which skill ran. */}
    {rows.length > 0 && primary && !otherSkill && <p className="sk-meta">이 스킬로 검사 · {bundle.skill.name}</p>}
    {rows.length > 0 ? <table className="gym-table combat-check-table" aria-label="스킬 검사 상황">
      {otherSkill
        ? <colgroup><col style={{ width: '19%' }} /><col style={{ width: '30%' }} /><col style={{ width: '24%' }} /><col style={{ width: '14%' }} /><col style={{ width: '13%' }} /></colgroup>
        : <colgroup><col style={{ width: '21%' }} /><col style={{ width: '36%' }} /><col style={{ width: '29%' }} /><col style={{ width: '14%' }} /></colgroup>}
      <thead><tr><th>상황</th><th>기대 문장</th><th>Godot 결과</th>{otherSkill && <th>쓴 스킬</th>}<th>앱 계산</th></tr></thead>
      <tbody>{rows.map((row) => {
        const check = checks.find((check) => check.scope === 'skill' && check.caseId === row.id)
        const unavailable = 'reason' in row
        const failed = check?.expectedPassed === false
        return <tr key={row.id} data-picked={!agentSelection && chosen?.id === row.id}>
          <td>{unavailable ? row.name : <button type="button" className="combat-check-link" aria-pressed={!agentSelection && chosen?.id === row.id} onClick={() => jump(row.id, false)}>{failed && <strong>실패 · </strong>}{row.name}</button>}</td>
          <td><div>{unavailable ? '—' : expectationText(row.expect)}</div></td>
          <td><div>{unavailable ? `적용 불가 · ${row.reason}` : checkText(check, row)}</div></td>
          {otherSkill && <td><div>{!check?.skillId || check.skillId === bundle.skill.id ? bundle.skill.name : `다른 스킬 (${check.skillId})`}</div></td>}
          <td>{check?.parity === false ? <button type="button" className="combat-check-link" aria-label={`${row.name} · 앱 계산과 다름`} onClick={() => jump(row.id, true)}>다름 ›</button> : check?.parity ? '같음' : '—'}</td>
        </tr>
      })}</tbody>
    </table> : <p className="sk-meta">{plan ? prepared ? '공격 방식을 정하면 상황이 만들어집니다.' : '검사 배치를 읽을 수 없습니다.' : '검사 배치를 읽는 중입니다.'}</p>}
    {!primary && saveRow()}
    {agentReport && <section className="gym-block" aria-label="에이전트가 찾은 배치">
      <h2 className="h-card">에이전트가 찾은 배치</h2>
      {agentReport.intent && <p className="sk-meta">{agentReport.intent}</p>}
      {agentOutdated && <p role="status" className="sk-meta">스킬을 고친 뒤의 결과가 아님</p>}
      <table className="gym-table combat-check-table">
        <thead><tr><th>상황</th><th>기대 문장</th><th>Godot 결과</th><th>검사에 넣기</th></tr></thead>
        <tbody>{agentReport.checks.cases.map((entry) => {
          const check = agentReport.results.find((row) => row.caseId === entry.id)
          const sameCase = (row: SkillCase) => canonical({ ...row, id: '' }) === canonical({ ...entry, id: '' })
          const added = prepared?.saved && prepared.cases.some(sameCase)
          return <tr key={entry.id}>
            <td>{entry.name}</td><td>{expectationText(entry.expect)}</td>
            <td>{checkText(check, entry)} {check?.godotActual && <button type="button" className="combat-check-link" disabled={agentOutdated}
              onClick={() => { setAgentSelection({ entry, check }); replay.current?.scrollIntoView({ block: 'nearest' }) }}>장면 보기 ›</button>}</td>
            <td>{added ? '검사에 넣음' : <Button disabled={!prepared || saving || !!running || agentOutdated}
              aria-label={`${entry.name} 검사에 넣기`} onClick={() => void adopt(entry)}>검사에 넣기</Button>}</td>
          </tr>
        })}</tbody>
      </table>
      {agentReport.notApplicable.length > 0 && <ul>{agentReport.notApplicable.map((entry) => <li key={entry.id}>{entry.name} · {entry.reason}</li>)}</ul>}
      {agentReport.mutations.length > 0 && <div className="sk-meta">
        <strong>검사 품질 · 변형 {agentReport.mutations.filter((row) => row.detectedBy.length > 0).length}/{agentReport.mutations.filter((row) => !row.reason).length}개 검출</strong>
        <ul>{agentReport.mutations.map((row) => <li key={row.kind}>
          {row.kind === 'projectile' ? '투사체로 바꾼 사본' : '피해를 두 배로 한 사본'} · {row.reason ??
            (row.detectedBy.length ? row.detectedBy.map((id) => agentReport.checks.cases.find((entry) => entry.id === id)?.name ?? id).join(', ') : '검출하지 못함')}
        </li>)}</ul>
      </div>}
    </section>}
    </div>
    {!primary && common()}
    {plan && !plan.ok && <p role="alert" className="sk-problem">{plan.message}</p>}
    {message && <p role="status" className="sk-meta">{message}</p>}
    {!primary && <div className="sk-row">
      {onCombat && <Button variant="text" className="sk-link" onClick={onCombat}>장면 자세히 고치기 (위치·피격 영역·맞았을 때 동작)</Button>}
      {report && !running && <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, report.dir)}>검사 파일 보기</Button>}
    </div>}
    <div className="combat-case-replay" ref={replay}>
      {agentSelection && !agentOutdated ? <CaseReplay key={`agent-${agentSelection.entry.id}`} gameId={gameId} attacker={attacker} target={target} targetName={targetName} sheets={sheets}
        selection={{ ...agentSelection, input, agent: true, jump: true }} />
      : chosen && <CaseReplay key={`${chosen.id}/${selection?.serial ?? 0}/${chosenCheck?.godotActual ? 'record' : 'placement'}`}
        gameId={gameId} attacker={attacker} target={target} targetName={targetName} sheets={sheets}
        selection={{ entry: chosen, input: useReport ? savedReport.input : input, check: chosenCheck, jump: chosen.id === selection?.id && selection.jump }} />}
    </div>
    {primary && <div className="sk-row combat-check-foot">
      {venueRow}
      {common()}
      <span className="fx-grow" />
      {onCombat && <Button variant="text" className="sk-link" onClick={onCombat}>장면 자세히 고치기</Button>}
      {report && !running && <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, report.dir)}>검사 파일 보기</Button>}
      {saveRow()}
    </div>}
  </div>

  function saveRow() {
    return prepared && !!prepared.cases.length && <div className="sk-row">
      <span className="sk-meta" role="status">{primary ? prepared.saved ? '저장한 배치' : '기본 배치 · 이번 실행에만' : prepared.saved ? '저장한 배치와 기대' : '기본 배치 · 이번 실행에만 씀'}</span>
      {!prepared.saved && <Button disabled={saving || !!running} onClick={() => void save()}>이 배치와 기대 저장</Button>}
      {prepared.placementOutdated && <span className="sk-meta">{prepared.createdAt ? `${new Date(prepared.createdAt).toLocaleDateString('ko-KR')} · ` : ''}예전 스킬 기준으로 만든 배치 · 지금 범위와 다를 수 있음</span>}
    </div>
  }
  function common() {
    return <details className="combat-common">
      <summary>공통 전투 규칙 6건 · {common6.length ? common6.every((row) => row.passed) ? '모두 통과' : '결과 확인 필요' : '실행 전'}</summary>
      <p className="sk-meta">고정 시험 스킬(probe-dash, 피해 10)로 공통 규칙을 검사합니다.</p>
      <ul>{(common6.length ? common6 : ['거리 안', '거리 밖', '벽 앞', '경직', '사망', '소품'].map((name) => ({ name, passed: false, detail: '' }))).map((row) =>
        <li key={row.name}>{row.name} · {common6.length ? `${row.passed ? '통과' : '실패'} · ${row.detail}` : '실행 전'}</li>)}</ul>
    </details>
  }
}

/** 맵에서 싸워 보기: the skill on a map with three targets, and the same scene opened in Godot to play by hand. */
export function MapView({ gameId, bundle, attacker, target, targetName, map, item, scene, playhead, sheets, ready, onOpenSettings, onCombat }: ViewProps & { map: CharacterView | null; item?: WeaponItem | null }) {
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
  return <div className="sk-view sk-map-view">
    {ready === false && <GodotGuide onOpenSettings={onOpenSettings} />}
    {item && <p className="sk-meta">{attacker?.displayName ?? bundle.skill.character} · 들고 있는 무기: {item.displayName ?? item.name}</p>}
    <ArenaReplay gameId={gameId} bundle={bundle} scene={{ ...scene, arena }} attacker={attacker} item={item} target={target} map={map} playhead={playhead} effectSheets={sheets} inspect quiet effectRows />
    <div className="sk-row">
      {onCombat && <Button variant="text" className="sk-link" onClick={onCombat}>맵 장면 자세히 고치기</Button>}
      <span className="fx-grow" />
      {ready !== false && <Button disabled={busy || ready === null} onClick={() => void open()}>Godot에서 직접 싸워 보기</Button>}
    </div>
    {message && <p role="status" className="sk-meta">{message}</p>}
  </div>
}
