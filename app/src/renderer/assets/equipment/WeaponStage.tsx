import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ownSkills } from '../../../shared/characterStage'
import type { SkillFile } from '../../../shared/play/types'
import type { CharacterView, WeaponItem } from '../../../shared/types'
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
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(value)))

function Skill({ skill, art, onDown, onKey }: { skill: SkillFile | undefined; art: CharacterArt | null; onDown: (event: ReactPointerEvent<HTMLButtonElement>) => void; onKey?: () => void }) {
  return <button type="button" className="cs-piece" aria-label={skill ? `스킬 ${skill.name}` : '없는 스킬'} onPointerDown={onDown}
    onClick={(event) => { if (event.detail === 0) onKey?.() }}>
    <MotionThumb art={skill && art?.all.get(skill.motion)} width={56} height={40} /><b>{skill?.name ?? '없는 스킬'}</b></button>
}

/** A weapon's picture with the skill it puts on Z and the shots it holds, both set on the picture. */
export function WeaponStage({ gameId, item, children }: { gameId: string; item: WeaponItem; children: ReactNode }) {
  const { data, reload } = useWorkbenchQuery((wb) => wb.weaponArms(gameId), [gameId], { gameId, scopes: ['characterSettings'] })
  const { plays } = useSkills(gameId)
  const owners = [...new Set(plays?.skills.flatMap(({ skill }) => skill?.character ? [skill.character] : []))].sort().join('/')
  const { data: heroes } = useWorkbenchQuery(async (wb) => {
    const views = (await Promise.all(owners.split('/').filter(Boolean).map((name) => wb.getCharacter(gameId, name).catch(() => null)))).filter((view) => view !== null)
    const own = views.filter(({ role }) => role === 'player')
    return own.length ? own : views.filter(({ role }) => role !== 'enemy' && role !== 'boss')
  }, [gameId, owners], { gameId, scopes: ['assets'] })
  const [saved, setSaved] = useState<{ item: string; arms: WeaponArms | null } | null>(null)
  const [draft, setDraft] = useState<WeaponArms | null>(null)
  const [steps, setSteps] = useState<{ past: (WeaponArms | null)[]; future: (WeaponArms | null)[] }>({ past: [], future: [] })
  const [carried, setCarried] = useState<{ skill: SkillFile; art: CharacterArt | null } | null>(null)
  const [hot, setHot] = useState(false)
  const [pop, setPop] = useState<PopState | null>(null)
  const [notice, setNotice] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const saving = useRef(Promise.resolve())

  const stored = data && Object.hasOwn(data.weapons, item.name) ? data.weapons[item.name] : null
  // What was just set goes before a read that may be older than it.
  const now = saved?.item === item.name ? saved.arms : stored
  const arms = draft ?? now
  const locked = !data || (data.problem !== null && !Object.keys(data.weapons).length)

  const store = (next: WeaponArms | null): void => {
    setSaved({ item: item.name, arms: next })
    setNotice('')
    saving.current = saving.current.then(async () => {
      const result = await window.wb.saveWeaponArms(gameId, item.name, next).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
      if (result.ok) return
      setSaved(null)
      setNotice(`저장하지 못했습니다 · ${result.message ?? ''}`)
      reload()
    })
  }
  const commit = (next: WeaponArms | null): void => {
    if (locked || JSON.stringify(next) === JSON.stringify(now)) return
    setSteps(({ past }) => ({ past: [...past.slice(-59), now], future: [] }))
    store(next)
  }
  const step = (from: 'past' | 'future', to: 'past' | 'future'): void => {
    if (locked || !steps[from].length) return
    const next = steps[from].at(-1) ?? null
    setSteps((current) => ({ ...current, [from]: current[from].slice(0, -1), [to]: [...current[to], now] }))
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
  const pull = (event: ReactPointerEvent, next: (dx: number, dy: number) => WeaponArms | null, click?: () => void): void => {
    let last = now
    drag(event, {
      move: (dx, dy) => { last = next(dx, dy); setDraft(last) },
      end: (_event, cancelled) => { setDraft(null); if (!cancelled) commit(last) },
      click
    })
  }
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
