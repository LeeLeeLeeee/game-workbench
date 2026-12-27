import { useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { simulateArena, type ArenaScene, type ArenaShape, type ArenaState } from '../../shared/arena'
import { DEFAULT_COMBAT, type CombatScene, type CombatView } from '../../shared/combat'
import { fightHits, fightValues, pastCharacter, sameFightValues, totalDamage, type FightDraft, type FightHit, type FightScene } from '../../shared/fightRecord'
import { attackBoxes, findSkillMotion, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import { arenaRules, damageForGroup } from '../../shared/arenaCombat'
import { motionDurations } from '../../shared/motionUse'
import { resolveStatus } from '../../shared/status/status'
import * as edit from '../../shared/skillStage'
import type { CharacterView, WeaponItem } from '../../shared/types'
import { editHand, handFrames, placeHand, type MotionHand } from '../../shared/weapon'
import { arrowKeys, drag, StageNumber } from '../assets/character/pointer'
import { useRoom } from '../assets/character/useCharacterGame'
import { Button } from '../ui'
import { ArenaStage, type PastArena } from './ArenaReplay'
import { attackerCut, sampleArena, NOW_COLOR, PAST_COLOR, useArenaPicture, type ArenaMarks, type ArenaPicture } from './arenaPicture'
import { combatLabel } from './combatPlayback'
import { fightExtent, shapeBounds, type FightCamera, type FightLook } from './fightCamera'
import { reachOf, setReach } from './fightReach'
import { usePlayhead, type Playhead } from './playback'
import { useFirstDifference } from './useFirstDifference'
import type { ChosenFight } from './useFights'
import type { NamedStatuses } from './useSkillStatus'

/** The values now, as the skill screen has them. */
export interface FightNow { bundle: PlayBundle; named: NamedStatuses; item: WeaponItem | null; attacker: CharacterView | null; view: CombatView }
/** What the stage may change; each call is one step of the screen's ⌘Z. */
export interface FightEdit {
  skill: (next: SkillFile) => void
  hand: (character: string, motion: string, hand: MotionHand | null) => void
  /** Names of the other skills that play this motion. */
  sharing: (character: string, motion: string) => string[]
}
type Mode = PastArena['mode']

export const fightSeconds = ({ scene }: Pick<FightDraft, 'scene'>): string => `${(scene.arena.durationMs / 1000).toFixed(1)}초`
const dayOf = (iso: string): string => { const day = new Date(iso); return `${day.getMonth() + 1}월 ${day.getDate()}일` }

/** What was just played by hand, with every value it was played with. */
export function recordedFight(arena: ArenaScene, scene: CombatScene, now: FightNow, target: CharacterView, name: string): FightDraft | null {
  if (!now.attacker) return null
  const placed: FightScene = { ...scene, arena }, { skill } = now.bundle
  const attack = findSkillMotion(now.attacker.motions, skill.motion), status = resolveStatus(skill, now.named)
  const rules = { ...arenaRules(now.view, placed, target, now.item?.combat?.damage), ...(status && { status }) }
  const hits = fightHits(simulateArena(skill, skill.combat ?? DEFAULT_COMBAT, arena, attack ? motionDurations(attack) : [100], rules, false, true))
  return { name, scene: placed, hits, values: fightValues({ ...now, attacker: now.attacker, target }) }
}

/** A recorded fight by its own values against the same input by the values now. `recorded`: the attacker it was recorded with, as the skill may have another one now. */
export function FightView({ gameId, fight, now, recorded, target, map, prop, playhead, sheets, edits, onRecord }: {
  gameId: string; fight: ChosenFight; now: FightNow & { attacker: CharacterView }; recorded: CharacterView; target: CharacterView; map: CharacterView | null; prop: CharacterView | null
  playhead: Playhead; sheets: ReadonlyMap<string, string>; edits: FightEdit | null; onRecord: (arena: ArenaScene) => void
}) {
  const [mode, setMode] = useState<Mode>('over')
  const [tried, setTried] = useState<{ skill?: SkillFile; hand?: { motion: string; hand: MotionHand | null } }>({})
  const { scene, values } = fight
  const pastBundle = useMemo(() => ({ skill: values.skill, effects: values.effects }), [values])
  const pastAttacker = useMemo(() => pastCharacter(recorded, values.attacker), [recorded, values])
  const pastTarget = useMemo(() => pastCharacter(target, values.target), [target, values])
  const bundle = useMemo(() => tried.skill ? { ...now.bundle, skill: tried.skill } : now.bundle, [now.bundle, tried.skill])
  const attacker = useMemo(() => tried.hand ? { ...now.attacker, motions: now.attacker.motions.map((motion) =>
    motion.name === tried.hand?.motion ? { ...motion, hand: tried.hand.hand ?? undefined } : motion) } : now.attacker, [now.attacker, tried.hand])
  const past = useArenaPicture(gameId, { bundle: pastBundle, scene, attacker: pastAttacker, target: pastTarget, item: values.item, named: values.statuses, map, prop, effectSheets: sheets }, values.view, true)
  const current = useArenaPicture(gameId, { bundle, scene, attacker, target, item: now.item, named: now.named, map, prop, effectSheets: sheets }, now.view, true)
  const same = useMemo(() => sameFightValues(values, fightValues({ bundle, named: now.named, item: now.item, attacker, target, view: now.view })), [values, bundle, now.named, now.item, attacker, target, now.view])
  const extent = useMemo(() => fightExtent([past, current]), [past, current])
  const { found } = useFirstDifference(past, current, extent, same)
  // While a handle is dragged the stage keeps its place, whatever the values tried do.
  const kept = useRef(extent), trying = tried.skill !== undefined || tried.hand !== undefined
  if (!trying) kept.current = extent
  const held = kept.current, room = useRoom(gameId, now.attacker.name)
  const look = useMemo((): FightLook => ({ extent: held, room: now.view === 'side' ? room : null, floor: scene.arena.attacker.y, home: scene.arena.attacker.x }), [held, room, now.view, scene])
  const pastHits = useMemo(() => fightHits(past.replay), [past.replay]), hits = useMemo(() => fightHits(current.replay), [current.replay])
  const rulesChanged = fight.id !== undefined && JSON.stringify(pastHits) !== JSON.stringify(fight.hits)

  const lost = findSkillMotion(pastAttacker.motions, values.skill.motion) ? null : values.skill.motion
  if (lost) return <p role="alert" className="sk-meta">기록할 때 쓴 ‘{lost}’ 동작이 지금은 없거나 컷 수가 바뀌어 견줄 수 없습니다</p>

  const drawMarks = (marks: ArenaMarks, state: ArenaState, under: ArenaState | null, before: boolean): void => {
    const show = (moment: ArenaState, picture: ArenaPicture, was: boolean): void => {
      const reach = reachOf(picture.bundle.skill, moment, picture.view)
      if (reach?.shape) outline(marks, reach.shape, was ? PAST_COLOR : NOW_COLOR, was, !!moment.attackShapes?.length)
    }
    if (under) show(under, past, true)
    show(state, before ? past : current, before)
    const topOf = (id: string): number => marks.overlay.point({ x: 0, y: Math.min(held.main.top, held.rest.get(id)?.top ?? held.main.top) }).y
    drawHitPoints(marks, topOf, state, under, before, scene.arena.targets)
  }
  const skill = bundle.skill
  const handles = (state: ArenaState, camera: Pick<FightCamera, 'x' | 'y' | 'width' | 'height'>) => {
    if (!edits) return null
    const reach = reachOf(skill, state, now.view), before = reachOf(values.skill, state, now.view), cut = attackerCut(current, state)
    const frames = cut && now.item ? handFrames(cut.motion.hand, cut.motion.sheet.frameCount, now.item.hold) : []
    const hand = cut && frames[cut.cut]
    const reachBy = (px: number): SkillFile => setReach(now.bundle.skill, px)
    const spot = (at: { x: number; y: number }): CSSProperties => ({ left: `${percent((at.x - camera.x) / camera.width)}%`, top: `${percent((at.y - camera.y) / camera.height)}%` })
    const pixelsPer = (event: ReactPointerEvent<HTMLElement>): number => (event.currentTarget.parentElement?.clientWidth || camera.width) / camera.width
    const pullReach = (event: ReactPointerEvent<HTMLElement>): void => {
      if (!reach) return
      const perPx = pixelsPer(event), { way, px } = reach
      let next: SkillFile | null = null
      drag(event, {
        move: (dx, dy) => { next = reachBy(px + (dx * way.x + dy * way.y) / perPx); setTried({ skill: next }) },
        end: (_event, cancelled) => { setTried({}); if (!cancelled && next) edits.skill(next) }
      })
      playhead.seek(playhead.t)
    }
    const handAt = (x: number, y: number): MotionHand | null => {
      const { frameWidth, frameHeight } = cut!.motion.sheet
      const inside = (value: number, size: number): number => Math.max(0, Math.min(size - 1, Math.round(value)))
      return editHand(cut!.motion.hand, placeHand(frames, cut!.cut, [inside(x, frameWidth), inside(y, frameHeight)]), now.item?.hold)
    }
    const pullHand = (event: ReactPointerEvent<HTMLElement>): void => {
      if (!cut || !hand) return
      const perPx = pixelsPer(event), [x, y] = hand.at, motion = cut.motion.name
      let next: MotionHand | null = null
      drag(event, {
        move: (dx, dy) => { next = handAt(x + dx * cut.way / cut.size / perPx, y + dy / cut.size / perPx); setTried({ hand: { motion, hand: next } }) },
        end: (_event, cancelled) => { setTried({}); if (!cancelled && next) edits.hand(attacker.name, motion, next) }
      })
      playhead.seek(playhead.t)
    }
    // Beside the weapon, away from where it points, so that a small one stays in sight.
    const pose = hand && now.item?.poseSet.poses[hand.pose], grip = cut && hand ? cut.place(hand.at) : null
    const tip = pose?.tip ? [(pose.tip[0] - pose.grip[0]) * cut!.way, pose.tip[1] - pose.grip[1]] : [cut?.way ?? 1, 0], far = Math.hypot(tip[0], tip[1]) || 1
    const away = { x: -tip[0] / far * GRIP_AWAY, y: -tip[1] / far * GRIP_AWAY }
    const foot = reach?.shape ? shapeBounds(reach.shape).bottom : reach?.end.y ?? 0
    return <>
      {reach && <>
        <button type="button" className="ss-knob ss-up fight-reach" style={spot(reach.end)} aria-label={`닿는 거리 ${Math.round(reach.px)}px`} onPointerDown={pullReach}
          onKeyDown={arrowKeys((dx, dy) => { playhead.seek(playhead.t); edits.skill(reachBy(reach.px + (dx * (reach.way.x < 0 ? -1 : 1) || -dy))) })} />
        <span className="ss-text fight-reach-text" style={spot({ x: reach.end.x, y: foot })}>닿는 거리 {before && Math.round(before.px) !== Math.round(reach.px) ? `${Math.round(before.px)} → ` : ''}{Math.round(reach.px)}px</span>
      </>}
      {grip && <svg className="fight-lead" aria-hidden="true" style={spot(grip)}><line x1="0" y1="0" x2={away.x} y2={away.y} /><circle r="3" /></svg>}
      {grip && <button type="button" className="ss-knob fight-grip" style={{ ...spot(grip), translate: `${away.x}px ${away.y}px` }} aria-label={`무기 자리 · ${cut!.cut + 1}번 컷`} onPointerDown={pullHand}
        onKeyDown={arrowKeys((dx, dy) => { playhead.seek(playhead.t); edits.hand(attacker.name, cut!.motion.name, handAt(hand!.at[0] + dx * cut!.way, hand!.at[1] + dy)) })} />}
    </>
  }
  const total = totalDamage(pastHits), nowTotal = totalDamage(hits), change = nowTotal - total
  return <>
    <ArenaStage gameId={gameId} picture={current} past={{ picture: past, mode, look, drawMarks, label: fight.savedAt ? `전 · ${dayOf(fight.savedAt)} 기록할 때` : '전 · 방금 기록할 때' }} playhead={playhead} inspect quiet effectRows
      handles={handles} onRecord={onRecord} stopWord="조작 끝내기" under={<div className="fight-under">
        <div className="sk-row fight-row">
          <div className="sk-seg" role="group" aria-label="견주어 보기">
            <button type="button" aria-pressed={mode === 'over'} onClick={() => setMode('over')}>겹쳐 보기</button>
            <button type="button" aria-pressed={mode === 'side'} onClick={() => setMode('side')}>나란히</button>
          </div>
          <Button aria-label="한 프레임 앞" onClick={() => playhead.seek(Math.max(0, playhead.t - 1000 / 60))}>‹</Button>
          <Button aria-label="한 프레임 뒤" onClick={() => playhead.seek(Math.min(scene.arena.durationMs, playhead.t + 1000 / 60))}>›</Button>
          <Button disabled={found?.time == null} onClick={() => { if (found?.time != null) playhead.seek(found.time) }}>
            {!found ? '그림을 견주는 중…' : found.time === null ? '달라진 곳이 없습니다' : '처음 달라진 컷으로'}</Button>
          {found?.pictureOnly && <span className="sk-meta" role="status">그림만 달라졌습니다</span>}
          <span className="fx-grow" />
          <span className="fight-sum">준 피해 <b data-side="past">전 {total}</b> → <b data-side="now">지금 {nowTotal}</b>{change !== 0 && ` (${change > 0 ? '+' : '−'}${Math.abs(change)})`}</span>
          {edits && damageGroups(skill).map(({ group, damage }) => {
            const set = (value: number): void => { if (value >= 0) edits.skill(edit.setDamage(now.bundle.skill, group, value)) }, word = group === null ? '피해' : `${group}번 공격 피해`
            return <span key={group ?? 'all'} className="fight-damage"><Button variant="icon" aria-label={`${word} 줄이기`} onClick={() => set(damage - 1)}>−</Button>
              <StageNumber text={`${word} ${damage}`} value={damage} label={word} onValue={set} />
              <Button variant="icon" aria-label={`${word} 늘리기`} onClick={() => set(damage + 1)}>＋</Button></span>
          })}
        </div>
        <Lanes playhead={playhead} arena={scene.arena} past={past} now={current} pastHits={pastHits} hits={hits} from={found?.time ?? null} />
        {fight.picturesChanged && <p className="sk-meta">그림은 지금 것으로 보입니다</p>}
        {rulesChanged && <p className="sk-meta" role="status">앱의 싸움 계산이 바뀌어, 전의 값으로 다시 해도 기록할 때와 맞은 때나 피해가 다릅니다</p>}
        {edits && now.item && <HandNote playhead={playhead} picture={current} attacker={attacker} sharing={edits.sharing} />}
      </div>} />
  </>
}

/** Damage as the skill gives it: its own, and each attack's that has another. */
function damageGroups(skill: SkillFile): { group: number | null; damage: number }[] {
  const own = skill.version === 2 ? skill.hits?.filter(({ damage }) => damage !== undefined) ?? [] : []
  const groups = new Set([...attackBoxes(skill).map(({ group }) => group), ...(skill.version === 2 ? skill.hits ?? [] : []).map(({ group }) => group)])
  const shared = groups.size === 0 || [...groups].some((group) => !own.some((hit) => hit.group === group))
  return [...(shared ? [{ group: null, damage: skill.damage }] : []), ...own.map(({ group }) => ({ group, damage: damageForGroup(skill, group) }))]
}

const percent = (part: number): number => Math.max(0, Math.min(1, part)) * 100
/** Screen pixels from the weapon to its handle. */
const GRIP_AWAY = 38
const BAR = { width: 92, height: 6 }

/** Hit points over the figures, those at one height in one row, side by side when they stand close. */
function drawHitPoints({ ctx, overlay, width }: ArenaMarks, topOf: (id: string) => number, state: ArenaState, under: ArenaState | null, before: boolean, start: readonly { id: string; hp: number }[]): void {
  for (const top of new Set(state.targets.map(({ id }) => topOf(id)))) {
    const row = state.targets.filter(({ id }) => topOf(id) === top).map((one) => ({ one, x: overlay.point(one).x - BAR.width / 2 })).sort((a, b) => a.x - b.x)
    row.forEach((item, index) => { if (index) item.x = Math.max(item.x, row[index - 1].x + BAR.width + 12) })
    row.toReversed().forEach((item, index, back) => { item.x = Math.min(item.x, index ? back[index - 1].x - BAR.width - 12 : width - BAR.width - 6) })
    for (const { one, x } of row) {
      const was = under?.targets.find(({ id }) => id === one.id)?.hp, left = Math.max(6, Math.round(x))
      combatLabel(ctx, `${one.id} · HP ${one.hp}${was !== undefined && was !== one.hp ? ` (전 ${was})` : ''}`, left, top - 30, width)
      const full = Math.max(1, start.find(({ id }) => id === one.id)?.hp ?? one.hp)
      const bar = (y: number, hp: number, color: string): void => {
        ctx.fillStyle = '#000'; ctx.fillRect(left, y, BAR.width, BAR.height + 2)
        ctx.fillStyle = color; ctx.fillRect(left + 1, y + 1, Math.round((BAR.width - 2) * Math.max(0, Math.min(1, hp / full))), BAR.height)
      }
      if (was !== undefined) bar(top - 25, was, PAST_COLOR)
      bar(top - 15, one.hp, before ? PAST_COLOR : NOW_COLOR)
    }
  }
}

function outline({ ctx, overlay }: ArenaMarks, shape: ArenaShape, color: string, dashed: boolean, on: boolean): void {
  ctx.save()
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dashed ? [6, 5] : [])
  ctx.beginPath()
  if (shape.kind === 'circle') {
    const at = overlay.point(shape), edge = overlay.point({ x: shape.x + shape.radius, y: shape.y })
    ctx.arc(at.x, at.y, edge.x - at.x, 0, Math.PI * 2)
  } else {
    shape.corners.map((point) => overlay.point(point)).forEach(({ x, y }, index) => { if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.closePath()
  }
  if (on) { ctx.globalAlpha = 0.25; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1 }
  ctx.stroke(); ctx.restore()
}

/** Where dragging the weapon is written, and what else plays that motion. */
function HandNote({ playhead, picture, attacker, sharing }: { playhead: Playhead; picture: ArenaPicture; attacker: CharacterView; sharing: FightEdit['sharing'] }) {
  const time = usePlayhead(playhead), shown = attackerCut(picture, sampleArena(picture.replay, time, picture.arena.durationMs))
  if (!shown) return null
  const others = sharing(attacker.name, shown.motion.name)
  return <p className="sk-meta">무기 자리는 {attacker.displayName ?? attacker.name}의 ‘{shown.motion.name}’ 동작 {shown.cut + 1}번 컷에 저장됩니다{others.length > 0 && ` · 같은 동작을 쓰는 스킬도 함께 바뀝니다: ${others.join(', ')}`}</p>
}

function Lanes({ playhead, arena, past, now, pastHits, hits, from }: {
  playhead: Playhead; arena: ArenaScene; past: ArenaPicture; now: ArenaPicture; pastHits: FightHit[]; hits: FightHit[]; from: number | null
}) {
  const time = usePlayhead(playhead), total = arena.durationMs
  const at = (ms: number): string => `${Math.min(100, ms / total * 100)}%`
  const walks = useMemo(() => arena.inputs.flatMap(({ time: start, dx, dy }, index) => dx || dy ? [{ start, end: Math.min(total, arena.inputs[index + 1]?.time ?? total) }] : [])
    .reduce<{ start: number; end: number }[]>((joined, walk) => {
      const last = joined.at(-1)
      return last?.end === walk.start ? [...joined.slice(0, -1), { start: last.start, end: walk.end }] : [...joined, walk]
    }, []), [arena, total])
  return <div className="fight-lanes" aria-label="전과 지금의 싸움" onPointerDown={(event) => {
    const box = event.currentTarget.getBoundingClientRect()
    const seek = (x: number): void => playhead.seek(Math.max(0, Math.min(total, (x - box.left - LANE_NAME) / (box.width - LANE_NAME) * total)))
    seek(event.clientX)
    drag(event, { move: (_dx, _dy, moved) => seek(moved.clientX) })
  }}>
    {([['past', '전', past, pastHits], ['now', '지금', now, hits]] as const).map(([side, name, picture, given]) => {
      const length = picture.durations.reduce((sum, ms) => sum + ms, 0), byTime = new Map<number, number>()
      for (const hit of given) byTime.set(hit.time, (byTime.get(hit.time) ?? 0) + hit.damage)
      return <div key={side} className="fight-lane" data-side={side}><b>{name}</b><div>
        {walks.map(({ start, end }) => <span key={`w${start}`} className="fight-walk" style={{ left: at(start), width: at(end - start) }}>걷기</span>)}
        {(picture.replay.at(-1)?.events ?? []).filter(({ kind }) => kind === 'cast').map(({ time: start }) => <span key={`c${start}`} className="fight-cast" style={{ left: at(start), width: at(Math.min(length, total - start)) }}>공격</span>)}
        {[...byTime].map(([start, damage]) => <i key={start} style={{ left: at(start) }}>−{damage}</i>)}
      </div></div>
    })}
    <div className="fight-marks">
      {from !== null && <span className="fight-changed" style={{ left: at(from) }} title={`처음 달라짐 ${(from / 1000).toFixed(2)}초`} />}
      <span className="fight-now" style={{ left: at(time) }} />
    </div>
  </div>
}
const LANE_NAME = 40
