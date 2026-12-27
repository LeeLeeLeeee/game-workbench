import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ownSkills } from '../../../shared/characterStage'
import type { SkillFile } from '../../../shared/play/types'
import type { CharacterView, WeaponItem } from '../../../shared/types'
import { itemDamage } from '../../../shared/arenaCombat'
import type { ItemCombat } from '../../../shared/weapon'
import { MAGAZINE_MAX, RELOAD_DEFAULT, RELOAD_MAX, RELOAD_STEP, RESERVE_MAX, type WeaponArms } from '../../../shared/weapons'
import { errorText } from '../../input'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { MotionThumb, useCharacterArt, type CharacterArt } from '../character/characterArt'
import { Pop, StageNumber, arrowKeys, drag, type PopState } from '../character/pointer'
import { useSkills } from '../character/useCharacterGame'
import './weapon-stage.css'

/** px of travel for one shot, and how wide the row of shots can get. */
const SHOT = 12, ROW = 380
const RELOAD_PX = 6 // for each 100 ms
const HIT_ROW = 200
type Damage = ItemCombat['damage']
const NO_CHANGE: Damage = { add: 0, multiply: 1 }
interface Values { arms: WeaponArms | null; damage: Damage }
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(value)))

function Skill({ skill, art, onDown, onKey }: { skill: SkillFile | undefined; art: CharacterArt | null; onDown: (event: ReactPointerEvent<HTMLButtonElement>) => void; onKey?: () => void }) {
  return <button type="button" className="cs-piece" aria-label={skill ? `스킬 ${skill.name}` : '없는 스킬'} onPointerDown={onDown}
    onClick={(event) => { if (event.detail === 0) onKey?.() }}>
    <MotionThumb art={skill && art?.all.get(skill.motion)} width={56} height={40} /><b>{skill?.name ?? '없는 스킬'}</b></button>
}

/** A weapon's picture with the skill it puts on Z, how hard it makes that hit and the shots it holds, all set on the picture. */
export function WeaponStage({ gameId, item, children }: { gameId: string; item: WeaponItem; children: ReactNode }) {
  const { data, reload } = useWorkbenchQuery((wb) => wb.weaponArms(gameId), [gameId], { gameId, scopes: ['characterSettings'] })
  const { plays } = useSkills(gameId)
  const owners = [...new Set(plays?.skills.flatMap(({ skill }) => skill?.character ? [skill.character] : []))].sort().join('/')
  const { data: heroes } = useWorkbenchQuery(async (wb) => {
    const views = (await Promise.all(owners.split('/').filter(Boolean).map((name) => wb.getCharacter(gameId, name).catch(() => null)))).filter((view) => view !== null)
    const own = views.filter(({ role }) => role === 'player')
    return own.length ? own : views.filter(({ role }) => role !== 'portrait' && role !== 'enemy' && role !== 'boss')
  }, [gameId, owners], { gameId, scopes: ['assets'] })
  const [saved, setSaved] = useState<Values | null>(null)
  const [draft, setDraft] = useState<Values | null>(null)
  const [steps, setSteps] = useState<{ past: Values[]; future: Values[] }>({ past: [], future: [] })
  const [carried, setCarried] = useState<{ skill: SkillFile; art: CharacterArt | null } | null>(null)
  const [hot, setHot] = useState(false)
  const [pop, setPop] = useState<PopState | null>(null)
  const [notice, setNotice] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const saving = useRef(Promise.resolve())

  const stored = data && Object.hasOwn(data.weapons, item.name) ? data.weapons[item.name] : null
  // What was just set goes before a read that may be older than it.
  const kept: Values = { arms: stored, damage: item.combat?.damage ?? NO_CHANGE }
  const values = saved ?? kept
  const now = values.arms, damage = (draft ?? values).damage
  const arms = (draft ?? values).arms
  const caughtUp = saved !== null && same(saved, kept)
  useEffect(() => { if (caughtUp) setSaved(null) }, [caughtUp])
  const locked = !data || (data.problem !== null && !Object.keys(data.weapons).length)

  const store = (next: Values): void => {
    const before = values
    setSaved(next)
    setNotice('')
    saving.current = saving.current.then(async () => {
      const failed = (error: unknown): { ok: false; message: string } => ({ ok: false, message: errorText(error) })
      let result = same(next.arms, before.arms) ? { ok: true as const } : await window.wb.saveWeaponArms(gameId, item.name, next.arms).catch(failed)
      if (result.ok && !same(next.damage, before.damage)) {
        // The names of the game's own skills are set beside this, so the last ones are read again.
        result = await window.wb.weaponItems(gameId).then((all) => window.wb.saveItemCombat(gameId, item.name,
          { damage: next.damage, skills: all.find(({ name }) => name === item.name)?.combat?.skills ?? [] })).catch(failed)
      }
      if (result.ok) return
      setSaved(null)
      setNotice(`저장하지 못했습니다 · ${result.message ?? ''}`)
      reload()
    })
  }
  const commitValues = (next: Values): void => {
    if (same(next, values) || (locked && !same(next.arms, values.arms))) return
    setSteps(({ past }) => ({ past: [...past.slice(-59), values], future: [] }))
    store(next)
  }
  const commit = (next: WeaponArms | null): void => commitValues({ ...values, arms: next })
  const commitDamage = (next: Damage): void => commitValues({ ...values, damage: next })
  const step = (from: 'past' | 'future', to: 'past' | 'future'): void => {
    const next = steps[from].at(-1)
    if (!next || (locked && !same(next.arms, values.arms))) return
    setSteps((current) => ({ ...current, [from]: current[from].slice(0, -1), [to]: [...current[to], values] }))
    store(next)
  }
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.code !== 'KeyZ' || event.defaultPrevented || document.querySelector('dialog[open]') ||
        event.target instanceof HTMLInputElement) return
      event.preventDefault()
      if (event.shiftKey) step('future', 'past')
      else step('past', 'future')
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })

  const change = (patch: Partial<WeaponArms>): WeaponArms | null => now && { ...now, ...patch }
  const withMagazine = (value: number): WeaponArms | null => change({ magazine: value < 1 ? undefined : clamp(value, 1, MAGAZINE_MAX) })
  const withReserve = (value: number): WeaponArms | null => change({ reserve: clamp(value, 0, RESERVE_MAX) })
  const withReload = (ms: number): WeaponArms | null => change({ reloadMs: clamp(ms / RELOAD_STEP, 1, RELOAD_MAX / RELOAD_STEP) * RELOAD_STEP })
  /** A handle being dragged: the picture follows, and the change is saved when it is let go. */
  const pullValues = (event: ReactPointerEvent, next: (dx: number, dy: number) => Partial<Values>, click?: () => void): void => {
    let last = values
    drag(event, {
      move: (dx, dy) => { last = { ...values, ...next(dx, dy) }; setDraft(last) },
      end: (_event, cancelled) => { setDraft(null); if (!cancelled) commitValues(last) },
      click
    })
  }
  const pull = (event: ReactPointerEvent, next: (dx: number, dy: number) => WeaponArms | null, click?: () => void): void =>
    pullValues(event, (dx, dy) => ({ arms: next(dx, dy) }), click)
  const over = (at: PointerEvent): boolean => {
    const box = stage.current?.querySelector('.wa-picture')?.getBoundingClientRect()
    return !!box && at.clientX >= box.left && at.clientX <= box.right && at.clientY >= box.top && at.clientY <= box.bottom
  }
  /** Takes a skill to the weapon, or away from it. */
  const carry = (event: ReactPointerEvent, skill: SkillFile, art: CharacterArt | null, off = false): void => drag(event, {
    click: () => { if (!off) use(skill) },
    move: (_dx, _dy, at) => {
      setCarried({ skill, art })
      setHot(over(at))
      if (ghost.current) { ghost.current.style.left = `${at.clientX}px`; ghost.current.style.top = `${at.clientY}px` }
    },
    end: (at, cancelled) => {
      setCarried(null)
      setHot(false)
      if (cancelled) return
      if (!off && over(at)) use(skill)
      if (off && !over(at)) commit(null)
    }
  })
  const use = (skill: SkillFile): void => commit({ ...now, skill: skill.id })

  const all = plays?.skills.flatMap(({ skill }) => skill ? [skill] : []) ?? []
  const linked = arms && all.find(({ id }) => id === arms.skill)
  const shots = arms?.magazine
  const wide = shots ? Math.min(SHOT, ROW / shots) : SHOT
  // The hit shown: the skill on Z, else the first the hero has, else ten.
  const hit = linked ?? heroes?.flatMap(({ name }) => ownSkills(plays?.skills ?? [], name))[0]
  const base = hit?.damage ?? 10, total = itemDamage(base, damage)
  // Kept while dragging, so that the bar moves with the pointer.
  const { damage: { multiply, add } } = values
  const hitPx = Math.min(12, HIT_ROW / Math.max(1, base, base * multiply, itemDamage(base, values.damage)))
  const withMultiply = (value: number): Damage => ({ ...values.damage, multiply: Math.max(0, Math.round(value * 10) / 10) })
  const withAdd = (value: number): Damage => ({ ...values.damage, add: Math.max(-9999, Math.min(9999, Math.round(value))) })
  const reloadMs = arms?.reloadMs ?? RELOAD_DEFAULT
  const problem = notice || data?.problem || (arms && plays && !linked ? '이 무기의 스킬이 없습니다. 게임에서 Z는 캐릭터의 원래 공격입니다.' : '')

  return <div ref={stage} className="cs-stage wa-stage" role="group" aria-label="무기 정하기">
    <div className="wa-picture" data-carry={carried !== null || undefined} data-hot={hot || undefined}>
      {children}
      {carried && <span className="wa-drop">이 무기의 Z 공격으로</span>}
    </div>
    {problem && <p className="wa-problem" role="alert">{problem}</p>}
    <div className="wa-board">
      <div className="wa-link" role="group" aria-label="이 무기의 Z 공격">
        <span className="cs-key"><span>Z</span></span>
        {arms ? <LinkedSkill heroes={heroes ?? []} skill={linked ?? undefined} onDown={(event, art) => {
          const node = event.currentTarget
          if (linked) carry(event, linked, art, true)
          node.focus()
        }} onRemove={() => commit(null)} /> : <span className="wa-hint">아래 스킬을 무기에 끌어 놓으세요</span>}
        {arms && <button type="button" className="wa-off" onClick={() => commit(null)}>빼기</button>}
      </div>
      <div className="wa-damage" role="group" aria-label="피해">
        <span className="wa-hit" style={{ width: Math.max(base, base * damage.multiply, total) * hitPx }}>
          <span className="wa-total" style={{ width: total * hitPx }} aria-hidden="true" />
          <span className="wa-base" style={{ left: base * hitPx }} aria-hidden="true" />
          <button type="button" className="wa-times cs-handle" style={{ left: base * damage.multiply * hitPx }} aria-label={`피해 ${damage.multiply}배, 끌어서 바꾸기`}
            onPointerDown={(event) => pullValues(event, (dx) => ({ damage: withMultiply(multiply + dx / hitPx / Math.max(1, base)) }))}
            onKeyDown={arrowKeys((dx, dy) => commitDamage(withMultiply(multiply + (dx || -dy) / 10)))}>×</button>
          <button type="button" className="wa-plus cs-handle" style={{ left: total * hitPx }} aria-label={`더하는 피해 ${damage.add}, 끌어서 바꾸기`}
            onPointerDown={(event) => pullValues(event, (dx) => ({ damage: withAdd(add + dx / hitPx) }))}
            onKeyDown={arrowKeys((dx, dy) => commitDamage(withAdd(add + (dx || -dy))))}>+</button>
        </span>
        <span>{hit ? `${hit.name} ` : '피해 '}{base}</span>
        <StageNumber text={`× ${damage.multiply}`} value={damage.multiply} label="피해 곱하기" plain={damage.multiply === 1} onValue={(value) => commitDamage({ ...values.damage, multiply: Math.max(0, value) })} />
        <StageNumber text={`${damage.add < 0 ? '−' : '+'} ${Math.abs(damage.add)}`} value={damage.add} label="피해 더하기" plain={damage.add === 0} onValue={(value) => commitDamage({ ...values.damage, add: value })} />
        <strong aria-label={`맞으면 ${total}`}>= {total}</strong>
      </div>
      {arms && <div className="wa-ammo">
        <div className="wa-shots" role="group" aria-label="탄창">
          <span className="wa-row" style={{ '--wide': `${wide}px` } as CSSProperties} aria-hidden="true">
            {shots ? Array.from({ length: shots }, (_, index) => <i key={index} />) : <i className="wa-none" />}</span>
          <button type="button" className="wa-end cs-handle" aria-label={shots ? `탄창 ${shots}발, 끌어서 바꾸기` : '탄약 없음, 끌어서 탄창 만들기'}
            onPointerDown={(event) => pull(event, (dx) => withMagazine((now?.magazine ?? 0) + Math.round(dx / SHOT)))}
            onKeyDown={arrowKeys((dx, dy) => commit(withMagazine((now?.magazine ?? 0) + (dx || -dy))))} />
          <StageNumber text={shots ? `${shots}발` : '탄약 없음'} value={shots ?? 0} label="탄창" plain={!shots} onValue={(value) => commit(withMagazine(value))} />
        </div>
        {shots !== undefined && <>
          <div className="wa-shots" role="group" aria-label="예비탄">
            <button type="button" className="wa-pile cs-handle" data-plain={arms.reserve === undefined || undefined}
              aria-label={arms.reserve === undefined ? '예비탄 끝없음, 끌어서 수 정하기' : `예비탄 ${arms.reserve}발, 끌어서 바꾸기`}
              onPointerDown={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                pull(event, (dx, dy) => withReserve((now?.reserve ?? shots * 3) + (dx - dy) / 4), () => {
                  if (arms.reserve !== undefined) setPop({ x: box.left + box.width / 2, y: box.top - 8, above: true, label: '예비탄', content:
                    <button type="button" onClick={() => { setPop(null); commit(change({ reserve: undefined })) }}>끝없이</button> })
                })
              }}
              onKeyDown={arrowKeys((dx, dy) => commit(withReserve((now?.reserve ?? shots * 3) + (dx || -dy))))}><i /><i /><i /></button>
            <StageNumber text={arms.reserve === undefined ? '예비탄 끝없음' : `예비탄 ${arms.reserve}발`} value={arms.reserve ?? shots * 3} label="예비탄" plain={arms.reserve === undefined}
              onValue={(value) => commit(withReserve(value))} />
          </div>
          <div className="wa-shots" role="group" aria-label="장전">
            <span className="wa-reload" style={{ width: Math.min(ROW, reloadMs / RELOAD_STEP * RELOAD_PX) }} aria-hidden="true" />
            <button type="button" className="wa-end cs-handle" aria-label={`장전 ${reloadMs / 1000}초, 끌어서 바꾸기`}
              onPointerDown={(event) => pull(event, (dx) => withReload(reloadMs + dx / RELOAD_PX * RELOAD_STEP))}
              onKeyDown={arrowKeys((dx, dy) => commit(withReload(reloadMs + (dx || -dy) * RELOAD_STEP)))} />
            <StageNumber text={`장전 ${reloadMs / 1000}초`} value={reloadMs / 1000} label="장전" plain={arms.reloadMs === undefined} onValue={(value) => commit(withReload(value * 1000))} />
          </div>
        </>}
      </div>}
      <div className="wa-skills" role="group" aria-label="스킬">
        {heroes?.map((view) => <HeroSkills key={view.name} view={view} skills={ownSkills(plays?.skills ?? [], view.name).filter(({ id }) => id !== arms?.skill)} onDown={carry} onKey={use} />)}
        {plays && heroes && !heroes.length && <span className="wa-hint">먼저 주인공의 스킬을 만드세요</span>}
      </div>
      <div className="wa-steps">
        <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!steps.past.length} onClick={() => step('past', 'future')} />
        <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!steps.future.length} onClick={() => step('future', 'past')} />
      </div>
    </div>
    {pop && <Pop pop={pop} onClose={() => setPop(null)} />}
    <div ref={ghost} className="cs-ghost" hidden={!carried}>{carried && <MotionThumb art={carried.art?.all.get(carried.skill.motion)} width={58} height={58} />}</div>
  </div>
}

function LinkedSkill({ heroes, skill, onDown, onRemove }: {
  heroes: CharacterView[]; skill: SkillFile | undefined; onDown: (event: ReactPointerEvent<HTMLButtonElement>, art: CharacterArt | null) => void; onRemove: () => void
}) {
  const art = useCharacterArt(heroes.find(({ name }) => name === skill?.character) ?? null)
  return <span onKeyDown={(event) => { if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); onRemove() } }}>
    <Skill skill={skill} art={art} onDown={(event) => onDown(event, art)} /></span>
}

function HeroSkills({ view, skills, onDown, onKey }: {
  view: CharacterView; skills: SkillFile[]; onDown: (event: ReactPointerEvent, skill: SkillFile, art: CharacterArt | null) => void; onKey: (skill: SkillFile) => void
}) {
  const art = useCharacterArt(view)
  return <>{skills.map((skill) => <Skill key={skill.id} skill={skill} art={art} onDown={(event) => onDown(event, skill, art)} onKey={() => onKey(skill)} />)}</>
}
