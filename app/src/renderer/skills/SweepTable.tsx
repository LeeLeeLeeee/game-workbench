import { useEffect, useMemo, useRef, useState } from 'react'
import type { CombatView } from '../../shared/combat'
import type { SkillFile } from '../../shared/playAssets'
import type { CharacterView } from '../../shared/types'
import type { SkillStatus } from '../../shared/status/status'
import { canSweep, sweepCell, sweepHps, sweepJobs, sweepRules, sweepSummary, SWEEP_DISTANCES, SWEEP_WORD, type SweepAim, type SweepCell } from './skillSweep'
import { Button, Spinner } from '../ui'
import './sweep.css'

// S5 조건 바꿔 돌리기: 거리 0~96px × 피격자 HP 3단계를 앱 판정 계산으로 돌린 결과표. 칸은 글자(맞음·빗나감·죽음)만 쓴다.
// 돌리는 중에도 표 자리 높이는 같고, 칸을 누르면 그 거리로 앱 미리 보기를 연다(onPick).

/** 한 번에 계산하는 칸 수. 사이사이 화면이 진행 글자를 그린다. */
const BATCH = 3

type Run = { key: string; cells: SweepCell[]; total: number; done: boolean }

export function SweepTable({ skill, durations, target, targetTitle, view, status, aim, picked, onPick }: {
  skill: SkillFile
  /** 공격자 동작의 프레임 시간(ms). 없으면 동작을 불러오는 중. */
  durations: readonly number[] | null
  /** 피격자 등록 캐릭터(맞는 범위·경직 동작). null이면 호환 기본 맞는 범위. */
  target: CharacterView | null
  targetTitle: string
  view: CombatView
  /** What a hit of this skill puts on its target. */
  status?: SkillStatus
  aim?: SweepAim
  /** 지금 미리 보는 거리(px), 없으면 null. */
  picked: number | null
  onPick: (distance: number, cell: SweepCell) => void
}) {
  const key = useMemo(() => JSON.stringify([skill, durations, target?.name, target?.motions.map((m) => [m.name, m.hurtboxes, m.durations]), view, status, aim]), [skill, durations, target, view, status, aim])
  const [run, setRun] = useState<Run | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // 스킬·피격자·시점이 바뀌면 지난 결과는 지금 값의 결과가 아니다: 멈추고 비운다.
  useEffect(() => { clearTimeout(timer.current); setRun(null) }, [key])

  const ready = canSweep(skill)
  const start = (): void => {
    if (!durations || !ready) return
    clearTimeout(timer.current)
    const jobs = sweepJobs(skill)
    const rules = sweepRules(view, target, status)
    const frames = [...durations]
    const cells: SweepCell[] = []
    setRun({ key, cells: [], total: jobs.length, done: false })
    const step = (): void => {
      for (const job of jobs.splice(0, BATCH)) cells.push(sweepCell(skill, frames, job.distance, job.hp, rules, aim))
      const done = jobs.length === 0
      setRun({ key, cells: [...cells], total: cells.length + jobs.length, done })
      if (!done) timer.current = setTimeout(step, 0)
    }
    timer.current = setTimeout(step, 0)
  }

  const shown = run && run.key === key ? run : null
  const hps = sweepHps(skill.damage)
  const cellAt = (distance: number, hp: number): SweepCell | undefined => shown?.cells.find((cell) => cell.distance === distance && cell.hp === hp)
  const reason = !ready ? '공격 방식 고르기 전' : !durations ? '공격자 동작 읽는 중' : null

  return <section className="sk-card sw-card" aria-label="조건 바꿔 돌리기">
    <div className="sk-card-head">
      <div className="sk-row"><h3 className="sk-card-title">조건 바꿔 돌리기</h3>
        <span className="sk-meta">거리 0~96px × {targetTitle} HP 3단계</span></div>
      <span className="sw-action">{shown && !shown.done
        ? <span className="sk-meta" role="status"><Spinner />돌리는 중 {shown.cells.length}/{shown.total}</span>
        : <Button disabled={reason !== null} disabledReason={reason ?? undefined} onClick={start}>{shown ? '다시 돌리기' : '돌리기'}</Button>}</span>
    </div>
    <div className="sw-body">
      {!ready ? <p className="sk-meta">공격 방식 고르기 전</p>
        : !shown ? <p className="sk-meta">돌리기 전 · {SWEEP_DISTANCES.length * hps.length}번 계산 · 거리 = 공격자 발밑 가운데 ↔ {targetTitle} 발밑 가운데</p>
        : <table className="sw-table">
          <thead><tr><th scope="col" title={`${targetTitle} HP \\ 거리(px)`}>HP \ 거리</th>{SWEEP_DISTANCES.map((d) => <th key={d} scope="col" className="num">{d}</th>)}</tr></thead>
          <tbody>{hps.map((hp) => <tr key={hp}><th scope="row" className="num">{hp}</th>{SWEEP_DISTANCES.map((d) => {
            const cell = cellAt(d, hp)
            if (!cell) return <td key={d} className="num sw-wait">·</td>
            const label = `거리 ${d}px · HP ${hp} · ${SWEEP_WORD[cell.outcome]}${cell.hits > 1 ? ` ${cell.hits}번` : ''}`
            return <td key={d} className="num"><button type="button" className="sw-cell" aria-label={`${label} · 이 거리로 미리 보기`} title={label}
              aria-pressed={picked === d} onClick={() => onPick(d, cell)}>{SWEEP_WORD[cell.outcome]}{cell.hits > 1 ? ` ${cell.hits}` : ''}</button></td>
          })}</tr>)}</tbody>
        </table>}
    </div>
    <p className="sk-meta sw-foot">{shown?.done ? `${sweepSummary(shown.cells)}${picked !== null ? ` · ${targetTitle} 자리 ${picked}px로 미리 보는 중` : ''}` : ' '}</p>
  </section>
}
