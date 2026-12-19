import { useMemo, useState } from 'react'
import { DEFAULT_COMBAT } from '../../../shared/combat'
import { deliveryOf } from '../../../shared/arena'
import { findSkillMotion, type SkillFile } from '../../../shared/playAssets'
import type { CharacterRow, CharacterView, EffectEntry, SkillEntry } from '../../../shared/types'
import { motionDurations } from '../../gym/effects'
import { NumberInput } from '../../gym/NumberInput'
import { useCharacters } from '../../skills/AttemptStage'
import { DELIVERY_WORDS, gameFrames, reachOf, timingOf, wayOf, skillEffectsSummary, type Timing } from '../../skills/skillRange'
import { errorText } from '../../input'
import { Spinner } from '../../ui'

// S5 스킬 표: 스킬·이펙트 목록의 '목록' 보기. 계산 열(준비/판정/회복, 닿는 거리, 다음 공격까지, 초당 피해)은 앱이 계산하고,
// 피해·재사용 시간은 칸에서 바로 고쳐 saveSkill로 저장한다. 옛 형식(공격 방식 미정)은 저장할 수 없어 글자로만 보인다.

type SortKey = 'character' | 'name' | 'prep' | 'reach' | 'damage' | 'ready' | 'cooldown' | 'dps'
type Saving = { state: 'saving' } | { state: 'saved' } | { state: 'failed'; message: string }

interface Row {
  entry: SkillEntry
  skill: SkillFile | null
  character: string
  timing: Timing | null
  /** 동작을 아직 못 읽었거나 없을 때의 글자. */
  motionNote: string | null
}

const seconds = (value: number): string => (value / 1000).toFixed(2)

/** 닿는 거리 열: 직접 때림은 상자 앞 끝, 돌진은 그 위에 돌진 거리, 바닥은 반경, 날림은 거리 없음. */
function reachText(skill: SkillFile): { text: string; value: number } {
  const way = wayOf(skill)
  const delivery = deliveryOf(skill)
  if (way === 'area') return { text: `반경 ${delivery?.radius ?? 0}px`, value: delivery?.radius ?? 0 }
  if (way === 'projectile') return { text: '날아감', value: Number.POSITIVE_INFINITY }
  const reach = reachOf(skill)
  if (way === 'dash') {
    const dash = (skill.combat ?? DEFAULT_COMBAT).dashDistance
    return { text: `${reach}px + 돌진 ${dash}`, value: reach + dash }
  }
  return { text: `${reach}px`, value: reach }
}

const dps = (skill: SkillFile, timing: Timing): number => timing.readyHit > 0 ? skill.damage / (timing.readyHit / 1000) : 0

export function SkillTable({ gameId, skills, effects, characters, grouped, onOpen, onSaved }: {
  gameId: string
  /** 캐릭터별로 묶기, in the list's 보기 줄. */
  grouped: boolean
  skills: SkillEntry[]
  effects: EffectEntry[]
  characters: CharacterRow[]
  onOpen: (id: string, focusGameName?: boolean) => void
  /** 저장한 뒤 목록을 다시 읽는다. */
  onSaved: () => void
}) {
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: 'name', up: true })
  const [saving, setSaving] = useState<Record<string, Saving>>({})
  /** 저장한 값: 목록을 다시 읽기 전까지 칸이 옛 값으로 돌아가 보이지 않게 덮어 보인다. 실패하면 지운다. */
  const [edits, setEdits] = useState<Record<string, Partial<SkillFile>>>({})
  const [lastProblem, setLastProblem] = useState('')
  const names = useMemo(() => [...new Set(skills.flatMap((entry) => entry.skill ? [entry.skill.character] : []))].sort(), [skills])
  const views = useCharacters(gameId, names)
  const display = (name: string): string => characters.find((row) => row.name === name)?.displayName ?? views[name]?.displayName ?? name
  const effectNames = new Map(effects.map((entry) => [entry.id, entry.effect?.name]))

  const rows: Row[] = skills.map((entry) => {
    const skill = entry.skill ? { ...entry.skill, ...edits[entry.id] } : null
    if (!skill) return { entry, skill, character: '', timing: null, motionNote: null }
    const view: CharacterView | null | undefined = views[skill.character]
    const motion = findSkillMotion(view?.motions, skill.motion)
    const durations = motion ? motionDurations({ durations: motion.durations, fps: motion.fps, frameCount: motion.sheet.frameCount }) : null
    const motionNote = view === undefined ? '불러오는 중' : !view ? '캐릭터 없음' : !motion ? `${skill.motion} 동작 없음` : null
    return { entry, skill, character: display(skill.character), timing: durations ? timingOf(skill, durations) : null, motionNote }
  })

  const value = (row: Row, key: SortKey): number | string => {
    const { skill, timing } = row
    if (key === 'character') return row.character
    if (key === 'name') return skill?.name ?? row.entry.id
    if (!skill) return Number.NEGATIVE_INFINITY
    if (key === 'damage') return skill.damage
    if (key === 'cooldown') return skill.cooldownMs
    if (key === 'reach') return reachText(skill).value
    if (!timing) return Number.NEGATIVE_INFINITY
    return key === 'prep' ? timing.prep : key === 'ready' ? timing.readyHit : dps(skill, timing)
  }
  const compare = (a: Row, b: Row): number => {
    const x = value(a, sort.key), y = value(b, sort.key)
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ko')
    return sort.up ? order : -order
  }
  const sorted = [...rows].sort((a, b) => grouped ? a.character.localeCompare(b.character, 'ko') || compare(a, b) : compare(a, b))

  const save = async (skill: SkillFile, patch: Partial<SkillFile>): Promise<void> => {
    const fail = (message: string): void => {
      setSaving((all) => ({ ...all, [skill.id]: { state: 'failed', message } }))
      setEdits((all) => { const rest = { ...all }; delete rest[skill.id]; return rest })
      setLastProblem(`${skill.name} 저장 실패 · ${message}`)
    }
    setEdits((all) => ({ ...all, [skill.id]: { ...all[skill.id], ...patch } }))
    setSaving((all) => ({ ...all, [skill.id]: { state: 'saving' } }))
    try {
      const result = await window.wb.saveSkill(gameId, { ...skill, ...patch })
      if (!result.ok) return fail(result.message)
      setSaving((all) => ({ ...all, [skill.id]: { state: 'saved' } }))
      setLastProblem('')
      onSaved()
    } catch (error) { fail(errorText(error)) }
  }

  const head = (key: SortKey | null, label: string, numeric = false) => {
    const className = numeric ? 'num' : undefined
    if (!key) return <th scope="col" className={className}>{label}</th>
    const on = sort.key === key
    return <th scope="col" className={className} aria-sort={on ? (sort.up ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="st-sort" onClick={() => setSort(on ? { key, up: !sort.up } : { key, up: true })}>{label}{on ? (sort.up ? ' ↑' : ' ↓') : ''}</button></th>
  }

  return <section className="st" aria-label="스킬 표">
    <table className="st-table">
      <colgroup><col className="st-c-char" /><col className="st-c-name" /><col className="st-c-game" /><col className="st-c-way" /><col className="st-c-meter" /><col className="st-c-reach" />
        <col className="st-c-dmg" /><col className="st-c-ready" /><col className="st-c-cd" /><col className="st-c-dps" /><col className="st-c-fx" /></colgroup>
      <thead><tr>
        {head('character', '캐릭터')}{head('name', '스킬')}{head(null, '게임 이름')}{head(null, '방식')}{head('prep', '준비/판정/회복')}{head('reach', '닿는 거리')}
        {head('damage', '피해', true)}{head('ready', '다음 공격까지')}{head('cooldown', '재사용 ms', true)}{head('dps', '초당 피해', true)}{head(null, '이펙트')}
      </tr></thead>
      <tbody>{sorted.map((row) => {
        const { entry, skill, timing } = row
        const gameNames = entry.gameNames?.join(', ')
        const open = (): void => onOpen(entry.id)
        if (!skill) return <tr key={entry.id} onClick={open}>
          <td>—</td><td><button type="button" className="st-name" onClick={(event) => { event.stopPropagation(); open() }}>{entry.id}</button></td>
          <td title={gameNames}>{gameNames ?? '게임에서 안 씀'}</td><td colSpan={8} className="st-problem">읽기 오류 · {entry.problem}</td></tr>
        const way = wayOf(skill)
        const editable = skill.version === 2
        const status = saving[skill.id]
        const meter = timing ? `${gameFrames(timing.prep)} / ${gameFrames(timing.active)} / ${gameFrames(timing.recovery)}` : row.motionNote ?? ''
        const ready = timing ? (timing.readyMiss === timing.readyHit ? `${seconds(timing.readyHit)}초` : `${seconds(timing.readyMiss)}~${seconds(timing.readyHit)}초`) : row.motionNote ?? ''
        const fx = skillEffectsSummary(skill, (id) => effectNames.get(id))
        const stop = { onClick: (event: { stopPropagation: () => void }) => event.stopPropagation() }
        return <tr key={entry.id} onClick={open}>
          <td title={skill.character}>{row.character}</td>
          <td><span className="st-name-cell"><button type="button" className="st-name" title={`${skill.name} · 스킬 열기`} aria-label={skill.name} onClick={(event) => { event.stopPropagation(); open() }}><span className="st-name-text">{skill.name}</span><span className="st-name-open"> · 스킬 열기</span></button>
            {!editable && <span className="st-old">· 옛 형식</span>}
            <span className="st-save" title={status?.state === 'failed' ? status.message : undefined}>{status?.state === 'saving' ? <><Spinner />저장 중</> : status?.state === 'saved' ? '저장됨' : status?.state === 'failed' ? '실패' : ''}</span></span></td>
          <td title={gameNames}>{gameNames || <span className="st-name-cell"><span className="st-game-none">게임에서 안 씀 ·</span><button type="button" className="st-name st-name-act" onClick={(event) => { event.stopPropagation(); onOpen(entry.id, true) }}>이름 정하기</button></span>}</td>
          <td>{way ? DELIVERY_WORDS[way].name : '공격 방식 미정'}</td>
          <td className="st-mono" title="게임 프레임(60분의 1초)">{meter}</td>
          <td>{reachText(skill).text}</td>
          <td className="num" {...stop}>{editable
            ? <NumberInput value={skill.damage} min={0} max={9999} label={`${skill.name} 피해`} onCommit={(damage) => void save(skill, { damage })} />
            : <span title="옛 형식(v1)은 새 형식으로 옮기면 고칠 수 있습니다">{skill.damage}</span>}</td>
          <td title={timing && timing.readyMiss !== timing.readyHit ? '빗나감~맞음(타격 정지 포함)' : undefined}>{ready}</td>
          <td className="num" {...stop}>{editable
            ? <NumberInput value={skill.cooldownMs} min={0} max={60000} label={`${skill.name} 재사용 시간 ms`} onCommit={(cooldownMs) => void save(skill, { cooldownMs })} />
            : <span title="옛 형식(v1)은 새 형식으로 옮기면 고칠 수 있습니다">{skill.cooldownMs}</span>}</td>
          <td className="num">{timing ? dps(skill, timing).toFixed(1) : ''}</td>
          <td title={fx}>{fx}</td>
        </tr>
      })}</tbody>
    </table>
    <p className="caption st-foot" role="status">{lastProblem || '\u00a0'}</p>
  </section>
}
