import { useCallback, useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ARENA_H, ARENA_W, DEFAULT_ARENA, deliveryOf, legacyArenaDelivery, type ArenaScene, type ArenaTarget } from '../../shared/arena'
import { DEFAULT_COMBAT, combatSceneProblems, type CombatScene } from '../../shared/combat'
import { withDelivery, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import type { CharacterRow, CharacterView, PlayAssetList, WeaponItem } from '../../shared/types'
import { Face } from '../assets/character/CharacterScreen'
import { Pop, StageNumber, drag } from '../assets/character/pointer'
import '../skills/stage/skill-stage.css'
import { ArenaHandles, WallPaint, onMap, withFlight, withProp, withTarget, type ArenaChosen, type ArenaEdit, type ArenaPull } from './ArenaHandles'
import { ArenaStage, type ReplayParts } from './ArenaReplay'
import { ArenaTimeline } from './ArenaTimeline'
import { useArenaPicture } from './arenaPicture'
import { useCombatView } from './combatPlayback'
import { PlacePicks, SkillPick } from './OnceStage'
import type { Playhead } from './playback'

/** 맵 전투's parts for 스킬·피격 실험's frame (V4): the example scenes and the replay, where everything is changed on the map and its timeline. */
export interface ArenaLabParts {
  presets: ReactNode
  /** The replay laid out by the frame. */
  replay: (layout: (parts: ReplayParts) => ReactNode) => ReactNode
  problems: string[]
  /** 배치 초기화: the targets, obstacles and the recorded input back to the defaults. */
  reset: () => void
  message: string
}
type Pressed = { what: ArenaChosen | 'skill' | 'map' | 'place-prop'; label: string; x: number; y: number }
const WAYS = [['melee', '때리기'], ['projectile', '쏘기'], ['dash', '돌진'], ['area', '바닥']] as const
const DEFENSES = [['normal', '그대로 맞음'], ['block', '막음'], ['invincible', '처음에 무적']] as const
const PROP = { x: 140, y: 144, width: 24, height: 18, kind: 'prop' as const }
const clamp = (value: number, low: number, high: number): number => Math.round(Math.max(low, Math.min(high, value)))

export function useArenaLab({ gameId, bundle, scene, assets, rows, plays, targetName, setTarget, patchScene, patchSkill, chooseSkill, sheets, playhead, item }: {
  item: WeaponItem | null; rows: readonly CharacterRow[]
  gameId: string; bundle: PlayBundle; scene: CombatScene & { arena: ArenaScene }; assets: Record<string, CharacterView>; plays: PlayAssetList
  targetName: string; setTarget: (name: string) => void; patchScene: (value: Partial<CombatScene>) => void
  patchSkill: (value: Partial<SkillFile>) => void; chooseSkill: (id: string) => void; sheets: ReadonlyMap<string, string>; playhead: Playhead
}): ArenaLabParts {
  const [painting, setPainting] = useState(false), [message, setMessage] = useState('')
  const [draft, setDraft] = useState<ArenaEdit | null>(null), [chosen, setChosen] = useState<ArenaChosen | null>(null), [open, setOpen] = useState<Pressed | null>(null)
  const { arena } = scene, skill = bundle.skill, view = useCombatView(gameId), problems = combatSceneProblems(scene)
  const shownBundle = useMemo(() => draft?.skill ? { ...bundle, skill: draft.skill } : bundle, [bundle, draft?.skill])
  const shownScene = useMemo(() => draft?.arena ? { ...scene, arena: { ...scene.arena, ...draft.arena } } : scene, [scene, draft?.arena])
  const picture = useArenaPicture(gameId, { bundle: shownBundle, scene: shownScene, attacker: assets[skill.character] ?? null, target: assets[targetName] ?? null, item,
    map: assets[scene.map ?? ''] ?? null, prop: assets[scene.prop ?? ''] ?? null, effectSheets: sheets }, view, false)
  useEffect(() => { setMessage('') }, [bundle, scene, targetName])
  const close = useCallback(() => setOpen(null), [])
  const change = (patch: Partial<ArenaScene>): void => patchScene({ arena: { ...arena, ...patch } })
  const commit = (next: ArenaEdit): void => {
    if (next.arena) change(next.arena)
    if (next.skill) patchSkill(next.skill)
  }
  const press = (what: Pressed['what'], label: string, node: Element, beside = false): void => {
    const { left, right, top, width, bottom } = node.getBoundingClientRect()
    if (what !== 'skill' && what !== 'map' && what !== 'place-prop') setChosen(what)
    setOpen(beside ? { what, label, x: right + 180, y: top } : { what, label, x: left + width / 2, y: bottom + 6 })
  }
  const pull: ArenaPull = (event, make, click) => {
    const wide = event.currentTarget.closest('.arena-stage-paint')?.clientWidth ?? ARENA_W
    let next: ArenaEdit | null = null
    drag(event, { click, move: (dx, dy) => {
      next = make(dx * ARENA_W / wide, dy * ARENA_W / wide)
      setOpen(null)
      // Everyone is pulled where they start; what the attack does is watched at the moment on show.
      playhead.seek(next.arena ? 0 : playhead.t)
      setDraft(next)
    }, end: (_at, cancelled) => { setDraft(null); if (!cancelled && next) commit(next) } })
  }
  const remove = (id: string): void => { setOpen(null); setChosen(null); change({ targets: arena.targets.filter((target) => target.id !== id) }) }
  const addTarget = (at: { x: number; y: number }): void => {
    const id = 'ABCDEFGH'.split('').find((letter) => !arena.targets.some((target) => target.id === letter))
    if (!id || arena.targets.length >= 8) return
    change({ targets: [...arena.targets, { ...DEFAULT_ARENA.targets[0], id, ...at }] })
    setChosen({ target: id })
  }
  const newTarget = (event: ReactPointerEvent): void => drag(event, { click: () => addTarget({ x: 270, y: 170 }), end: (at, cancelled) => {
    const area = document.querySelector('.am-root .arena-stage-paint')?.getBoundingClientRect()
    if (cancelled || !area || at.clientX < area.left || at.clientX > area.right || at.clientY < area.top || at.clientY > area.bottom) return
    addTarget(onMap((at.clientX - area.left) / area.width * ARENA_W, (at.clientY - area.top) / area.height * ARENA_H))
  } })
  const number = (text: string, value: number, label: string, low: number, high: number, set: (value: number) => void): ReactNode =>
    <StageNumber key={label} text={text} value={value} label={label} onValue={(next) => set(clamp(next, low, high))} />
  const place = (at: { x: number; y: number }, set: (at: { x: number; y: number }) => void): ReactNode =>
    <>{number(`가로 ${at.x}`, at.x, '가로 자리', 0, ARENA_W, (x) => set({ ...at, x }))}{number(`세로 ${at.y}`, at.y, '세로 자리', 0, ARENA_H, (y) => set({ ...at, y }))}</>

  const attackerPop = (): ReactNode => {
    const way = deliveryOf(skill), delivery = way ?? legacyArenaDelivery(skill), combat = skill.combat ?? DEFAULT_COMBAT, { staging } = skill
    const flight = (patch: Parameters<typeof withFlight>[1]): void => patchSkill(withFlight(skill, patch))
    const flies = delivery.kind === 'projectile' || delivery.kind === 'area', manyHits = skill.version === 1 && !!way && (delivery.kind !== 'projectile' || delivery.pierce)
    return <div className="ss-pop-column">
      <div className="ss-pop-row" role="group" aria-label="공격 방식">{WAYS.map(([kind, name]) => <button key={kind} type="button" aria-pressed={way?.kind === kind} onClick={() => patchSkill(withDelivery(skill, kind))}>{name}</button>)}</div>
      <div className="ss-pop-row">{place(arena.attacker, (at) => change({ attacker: onMap(at.x, at.y) }))}</div>
      <div className="ss-pop-row">{number(`피해 ${skill.damage}`, skill.damage, '피해', 0, 9999, (damage) => patchSkill({ damage }))}
        {number(`${staging.knockback}px 밀림`, staging.knockback, '밀리는 거리 px', 0, 40, (knockback) => patchSkill({ staging: { ...staging, knockback } }))}
        {number(`경직 ${combat.stunMs}ms`, combat.stunMs, '경직 ms', 0, 3000, (stunMs) => patchSkill({ combat: { ...combat, stunMs } }))}</div>
      {(flies || (skill.version === 1 && way)) && <div className="ss-pop-row">
        {delivery.kind === 'projectile' && number(`1초에 ${delivery.speed}px`, delivery.speed, '1초에 날아가는 px', 10, 600, (speed) => flight({ speed }))}
        {number(`반지름 ${delivery.radius}px`, delivery.radius, '반지름 px', 1, 120, (radius) => flight({ radius }))}
        {flies && number(`${delivery.lifetimeMs}ms 동안`, delivery.lifetimeMs, '남아 있는 시간 ms', 40, 6000, (lifetimeMs) => flight({ lifetimeMs }))}
        {delivery.kind === 'projectile' && <button type="button" aria-pressed={delivery.pierce} onClick={() => flight({ pierce: !delivery.pierce })}>뚫고 지나감</button>}
      </div>}
      {manyHits && <div className="ss-pop-row">{number(`한 대상 ${delivery.maxHits}번까지`, delivery.maxHits, '한 대상이 맞는 수', 1, 20, (maxHits) => flight({ maxHits }))}
        {delivery.maxHits > 1 && number(`${delivery.intervalMs}ms마다`, delivery.intervalMs, '다시 맞는 간격 ms', 40, 3000, (intervalMs) => flight({ intervalMs }))}</div>}
    </div>
  }
  const targetPop = (target: ArenaTarget): ReactNode => {
    const set = (patch: Partial<ArenaTarget>): void => change(withTarget(arena, target.id, patch))
    return <div className="ss-pop-column">
      <div className="ss-pop-row">{number(`체력 ${target.hp}`, target.hp, '체력', 1, 9999, (hp) => set({ hp }))}{number(`밀림 저항 ${target.resistance}%`, target.resistance, '밀림 저항 %', 0, 100, (resistance) => set({ resistance }))}
        {place(target, (at) => set(onMap(at.x, at.y)))}</div>
      <div className="ss-pop-row" role="group" aria-label="맞는 방식">{DEFENSES.map(([defense, name]) => <button key={defense} type="button" aria-pressed={target.defense === defense} onClick={() => set({ defense })}>{name}</button>)}
        {target.defense === 'block' && number(`피해 ${target.blockPercent}% 줄임`, target.blockPercent, '줄이는 피해 %', 0, 100, (blockPercent) => set({ blockPercent }))}
        {target.defense === 'invincible' && number(`${target.invincibleMs}ms 동안`, target.invincibleMs, '무적 시간 ms', 0, 15000, (invincibleMs) => set({ invincibleMs }))}</div>
      <div className="ss-pop-row" role="group" aria-label="대상 그림">{rows.filter(({ name }) => assets[name] && (assets[name].kind ?? 'character') === 'character').map((row) => <Face key={row.name} row={row} current={row.name === targetName} onPick={() => setTarget(row.name)} />)}
        <button type="button" onClick={() => remove(target.id)}>빼기</button></div>
    </div>
  }
  const placed = arena.obstacles.find(({ kind }) => kind === 'prop'), all = Object.values(assets)
  const popBody = (what: Pressed['what']): ReactNode => {
    if (what === 'skill') return <div className="ss-pop-row" role="group" aria-label="스킬">{plays.skills.flatMap((row) => row.skill ? [<SkillPick key={row.id} skill={row.skill} view={assets[row.skill.character] ?? null} on={row.id === skill.id} onPick={() => { close(); chooseSkill(row.id) }} />] : [])}</div>
    if (what === 'map') return <PlacePicks title="등록 맵" none="기본 격자" views={all.filter(({ kind }) => kind === 'map')} value={scene.map} onPick={(map) => { close(); patchScene({ map }) }} />
    if (what === 'attacker') return attackerPop()
    if (what === 'prop') return placed && <div className="ss-pop-row">{place(placed, ({ x, y }) => change(withProp(arena, x, y)))}<button type="button" onClick={() => { close(); setChosen(null); pickProp(null) }}>빼기</button></div>
    if (what === 'place-prop') return <PlacePicks title="충돌 소품" none="없음" views={all.filter(({ kind }) => kind === 'prop')} value={scene.prop} onPick={(name) => { close(); pickProp(name) }} />
    const target = arena.targets.find(({ id }) => id === what.target)
    return target ? targetPop(target) : null
  }
  const pickProp = (prop: string | null): void => patchScene({ prop, arena: { ...arena, obstacles: [...arena.obstacles.filter(({ kind }) => kind !== 'prop'), ...(prop ? [placed ?? PROP] : [])] } })
  const walls = arena.obstacles.some(({ kind }) => kind === 'terrain')
  const tools = <div className="ss-statuses am-tools" role="group" aria-label="맵에 놓는 것">
    <button type="button" aria-label={`스킬 ${skill.name}`} title="스킬 고르기" onClick={(event) => press('skill', '스킬 고르기', event.currentTarget, true)}><Icon d="M4 20 16 8M13 5l6 6M6 14l4 4" /><span>스킬</span></button>
    <button type="button" aria-label="맵 고르기" onClick={(event) => press('map', '맵 고르기', event.currentTarget, true)}><Icon d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" /><span>맵</span></button>
    <button type="button" aria-label="소품 고르기" onClick={(event) => press('place-prop', '소품 고르기', event.currentTarget, true)}><Icon d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9" /><span>소품</span></button>
    <button type="button" aria-pressed={painting} onClick={() => { close(); setChosen(null); playhead.seek(0); setPainting(!painting) }}><Icon d="M3 5h18v14H3zM3 12h18M9 5v7M15 12v7" /><span>벽 칠하기</span></button>
    <button type="button" aria-label="대상 더하기" title="맵으로 끌어 놓기" disabled={arena.targets.length >= 8} onPointerDown={newTarget} onClick={(event) => { if (event.detail === 0) addTarget({ x: 270, y: 170 }) }}><Icon d="M12 5v14M5 12h14" /><span>대상</span></button>
  </div>
  return {
    problems, message, reset: () => change(structuredClone(DEFAULT_ARENA)),
    presets: <><button type="button" className="view-pick" onClick={() => { chooseSkill('lava-bolt'); change(structuredClone(DEFAULT_ARENA)) }}>용암탄</button>
      <button type="button" className="view-pick" onClick={() => { chooseSkill('lava-burst'); change({ ...structuredClone(DEFAULT_ARENA), aim: { x: 225, y: 115 }, inputs: [{ time: 0, dx: 0, dy: 0, fire: true, aimX: 225, aimY: 115 }] }) }}>폭발과 방어</button></>,
    replay: (layout) => <ArenaStage gameId={gameId} picture={picture} playhead={playhead} onRecord={(record) => change(record)} onLive={() => { setOpen(null); setChosen(null); setPainting(false) }}
      handles={(state) => painting
        ? <WallPaint arena={arena} onDraft={(obstacles) => setDraft(obstacles && { arena: { obstacles } })} onDone={(obstacles) => change({ obstacles })} onBlocked={() => setMessage('캐릭터가 서 있는 칸에는 벽을 놓을 수 없습니다')} />
        : <ArenaHandles picture={picture} state={state} chosen={chosen} edit={{ arena, skill, change: commit }} pull={pull} onRemove={remove}
          onPress={(what, node) => press(what, what === 'attacker' ? '공격하는 쪽' : what === 'prop' ? '소품' : `대상 ${typeof what === 'object' ? what.target : ''}`, node)} />}
      layout={(parts) => layout({ ...parts,
        stage: <div className="ss-root am-root" onKeyDown={(event) => { if (event.key !== 'Escape') return; if (open) close(); else if (chosen) setChosen(null); else setPainting(false) }} onPointerDown={(event) => { if (event.target instanceof HTMLCanvasElement) setChosen(null) }}>
          {parts.stage}{tools}
          {painting && <div className="ss-ask"><span>끌어서 벽을 칠하고, 벽에서 시작하면 지웁니다</span><button type="button" className="view-pick" disabled={!walls} onClick={() => change({ obstacles: arena.obstacles.filter(({ kind }) => kind !== 'terrain') })}>벽 모두 지우기</button><button type="button" className="view-pick" onClick={() => setPainting(false)}>다 됐어요</button></div>}
          {open && <Pop key={open.label} pop={{ x: open.x, y: open.y, label: open.label, content: popBody(open.what) }} onClose={close} />}
        </div>,
        events: <><ArenaTimeline picture={picture} skill={skill} playhead={playhead} onDraft={setDraft} onChange={commit} />{parts.events}</> })} />
  }
}
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
