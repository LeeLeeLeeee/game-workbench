import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { CombatBox, CombatView, FrameBox } from '../../shared/combat'
import { canonical, drawnAtBodyHeight, hurtBoxToFeet, parseSkill, skillDefinition, type AttackBox, type SkillFile } from '../../shared/playAssets'
import type { SkillBoxFrame, SkillBoxParts } from '../../shared/skillAgentTools'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import { boxesAt, editableBoxes, groundAt, isActive, nextBoxId, wayOf } from './skillRange'
import './skillAgentTools.css'

type Display = 'current' | 'proposal' | 'alternate'
interface ProposalState {
  opened: boolean
  busy: boolean
  message: string
  parts?: SkillBoxParts
  weapon?: string
  frames: SkillBoxFrame[]
  changed: boolean
  display: Display
  /** Take the proposed hurt boxes too, and (a top view) move body-height ones to the feet as they are taken. */
  takeHurt: boolean
  hurtToFeet: boolean
}
const initial: ProposalState = { opened: false, busy: false, message: '', frames: [], changed: false, display: 'proposal', takeHurt: false, hurtToFeet: true }

/** The hurt box that taking the proposal would save: moved to the feet when that is chosen (W8-H1 close check 2 P2-1). */
export function receivedHurt(box: CombatBox, state: Pick<ProposalState, 'takeHurt' | 'hurtToFeet'>, view: CombatView): CombatBox {
  return view === 'top' && state.takeHurt && state.hurtToFeet && drawnAtBodyHeight(box) ? hurtBoxToFeet(box) : box
}
const Proposal = createContext<{
  state: ProposalState
  setState: React.Dispatch<React.SetStateAction<ProposalState>>
  weapon?: string
  request: (attack?: string | { item: string }, hurt?: string) => Promise<void>
} | null>(null)

export function AgentBoxProvider({ gameId, skill, enabled, children }: { gameId: string; skill: SkillFile; enabled: boolean; children: ReactNode }) {
  const [state, setState] = useState(initial)
  const [equipped, setEquipped] = useState<{ gameId: string; character: string; item?: string }>()
  const { character } = skill
  useEffect(() => {
    if (!enabled) return
    let active = true
    async function read() {
      try {
        const [{ held }, items] = await Promise.all([window.wb.equipment(gameId), window.wb.weaponItems(gameId)])
        const item = Object.hasOwn(held, character) ? held[character] : undefined
        if (active) setEquipped({ gameId, character, item: items.find(({ name }) => name === item)?.name })
      } catch {
        if (active) setEquipped(undefined)
      }
    }
    void read()
    return () => { active = false }
  }, [enabled, gameId, character])
  const weapon = equipped?.gameId === gameId && equipped.character === character ? equipped.item : undefined

  const request = async (attack?: string | { item: string }, hurt?: string): Promise<void> => {
    const item = typeof attack === 'object' ? attack.item : undefined
    setState((previous) => ({ ...previous, opened: true, busy: true, message: '', frames: [], changed: false,
      weapon: item }))
    try {
      if (typeof attack === 'object') {
        const result = await window.wb.gymProposeSkillBoxes(gameId, { skill, attackPart: attack })
        if (!result.ok) throw new Error(result.message)
        if (!result.frames.some(({ attack }) => attack)) throw new Error('공격 구간에 무기를 든 프레임이 없습니다.')
        setState((previous) => ({ ...previous, frames: result.frames, display: 'proposal', busy: false }))
        return
      }
      const choices = state.parts ? { ok: true as const, parts: state.parts } : await window.wb.gymSkillBoxParts(gameId, skill)
      if (!choices.ok) throw new Error(choices.message)
      const parts = { ...choices.parts, attackPart: attack ?? choices.parts.attackPart, hurtPart: hurt ?? choices.parts.hurtPart }
      setState((previous) => ({ ...previous, parts }))
      const result = await window.wb.gymProposeSkillBoxes(gameId, { skill, attackPart: parts.attackPart, hurtPart: parts.hurtPart })
      if (!result.ok) throw new Error(result.message)
      setState((previous) => ({ ...previous, frames: result.frames, display: 'proposal', busy: false }))
    } catch (error) {
      setState((previous) => ({ ...previous, message: `멈춤 · ${errorText(error)}`, busy: false }))
    }
  }
  return <Proposal.Provider value={enabled ? { state, setState, request, weapon: hasAttackBoxes(skill) ? weapon : undefined } : null}>{children}</Proposal.Provider>
}

export function AgentBoxButton({ outsideAttackSpan }: { outsideAttackSpan: boolean }) {
  const proposal = useContext(Proposal)
  const reasonId = useId()
  if (!proposal) return null
  const { weapon, state, request } = proposal
  const disabled = state.busy || outsideAttackSpan
  const describedBy = outsideAttackSpan ? reasonId : undefined
  return <>
    <Button disabled={disabled} aria-describedby={describedBy} onClick={() => void request()}>부위에서 제안</Button>
    {weapon && <Button disabled={disabled} aria-describedby={describedBy}
      onClick={() => void request({ item: weapon })}>무기에서 제안</Button>}
    {outsideAttackSpan && <span id={reasonId} className="caption">판정 구간을 상자가 있는 프레임까지 늘리면 제안할 수 있습니다.</span>}
  </>
}

const hasAttackBoxes = (skill: SkillFile): boolean => {
  const way = wayOf(skill)
  return way === 'dash' || way === 'melee' || way === null
}

export function AgentBoxOverlay({ skill, frame, layout, scale, view = 'side' }: {
  skill: SkillFile; frame: number; layout: { width: number; height: number; ax: number; floor: number }; scale: number; view?: CombatView
}) {
  const proposal = useContext(Proposal)
  const display = proposal?.state.display
  const [alternate, setAlternate] = useState(true)
  const drag = useRef<{ x: number; y: number; start: CombatBox } | null>(null)
  useEffect(() => {
    if (display !== 'alternate') return
    setAlternate(true)
    const timer = window.setInterval(() => setAlternate((visible) => !visible), 850)
    return () => window.clearInterval(timer)
  }, [display])
  if (!proposal || display === 'current' || (display === 'alternate' && !alternate)) return null
  const item = proposal.state.frames.find((value) => value.frame === frame)
  if (!item) return null
  const attack = hasAttackBoxes(skill) ? item.attack : null
  const update = (width: number, height: number): void => {
    if (!attack) return
    const clamp = (n: number): number => Math.max(1, Math.min(256, n))
    proposal.setState((previous) => ({ ...previous, changed: true, frames: previous.frames.map((row) =>
      row.frame === frame ? { ...row, attack: { ...attack, width: clamp(width), height: clamp(height) } } : row) }))
  }
  const position = (x: number, y: number) => ({ left: (layout.ax + x) * scale, top: (layout.floor + y) * scale })
  const rect = (box: CombatBox) => ({ ...position(box.x, box.y), width: box.width * scale, height: box.height * scale })
  return <div className="sk-box-suggestions" style={{ width: layout.width * scale, height: layout.height * scale }}>
    {item.hurt && <div className="sk-box-suggestion sk-body-suggestion" style={rect(receivedHurt(item.hurt, proposal.state, view))}><span>제안 · 몸</span></div>}
    {!proposal.state.weapon && <div className="sk-ground-suggestion" style={position(item.ground.x, item.ground.y)}><span>제안 · 바닥점</span></div>}
    {attack && <div className="sk-box-suggestion" style={rect(attack)}><span>제안 · 공격</span>
      <button type="button" className="sk-proposal-handle" aria-label={`${frame + 1}번 제안 공격 상자 크기 조절`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, start: attack } }}
        onPointerMove={(e) => {
          const from = drag.current
          if (from) update(from.start.width + Math.round((e.clientX - from.x) / scale), from.start.height + Math.round((e.clientY - from.y) / scale))
        }}
        onLostPointerCapture={() => { drag.current = null }}
        onKeyDown={(e) => {
          const delta = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
          if (!delta) return
          e.preventDefault()
          e.stopPropagation()
          const step = e.shiftKey ? 4 : 1
          update(attack.width + delta[0] * step, attack.height + delta[1] * step)
        }} />
    </div>}
  </div>
}

function proposedAttack(skill: SkillFile, frames: SkillBoxFrame[]): AttackBox[] {
  let boxes = editableBoxes(skill)
  const group = boxes.length ? Math.min(...boxes.map((b) => b.group)) : 1
  for (const { frame, attack } of frames) {
    if (!attack || !isActive(skill, frame)) continue
    const at = boxesAt(skill, frame, boxes).filter((b) => b.group === group)
    const used = [...boxes]
    const id = nextBoxId(used, 'part')
    boxes = [...boxes.flatMap((b) => {
      if (!at.includes(b)) return [b]
      const tail = { ...b, id: b.from < frame ? nextBoxId(used, 'part-tail') : b.id, from: frame + 1 }
      used.push(tail)
      return [...(b.from < frame ? [{ ...b, to: frame - 1 }] : []), ...(b.to > frame ? [tail] : [])]
    }), { id, group, from: frame, to: frame, box: attack }]
  }
  return boxes.sort((a, b) => a.group - b.group || a.from - b.from)
}

const boxText = (box: CombatBox | undefined | null): string => box ? `x ${box.x} y ${box.y} ${box.width}×${box.height}` : '없음'
const displays: [Display, string][] = [['current', '지금 값'], ['proposal', '에이전트 제안'], ['alternate', '번갈아 보기']]

export function AgentBoxCard({ gameId, skill, set, frame, characterTitle, view = 'side' }: {
  gameId: string; skill: SkillFile; set: (patch: Partial<SkillFile>) => void; frame: number; characterTitle: string; view?: CombatView
}) {
  const proposal = useContext(Proposal)
  if (!proposal?.state.opened) return null
  const { state, setState, request } = proposal
  const { frames, weapon } = state
  const parts = weapon ? undefined : state.parts
  const title = weapon ? '무기에서 제안' : '부위에서 제안'
  const item = frames.find((row) => row.frame === frame)
  const hasAttack = hasAttackBoxes(skill)
  const raisedHurt = view === 'top' && frames.some((row) => row.hurt && drawnAtBodyHeight(row.hurt))
  const hurtboxes: FrameBox[] = frames.flatMap(({ frame, hurt }) => hurt ? [{ id: `body-${frame + 1}`, from: frame, to: frame,
    box: receivedHurt(hurt, { takeHurt: true, hurtToFeet: proposal.state.hurtToFeet }, view) }] : [])
  const currentAttack = boxesAt(skill, frame).sort((a, b) => a.group - b.group)[0]
  const ground = groundAt(skill, frame)
  const accept = async (): Promise<void> => {
    const hitboxes = hasAttack ? proposedAttack(skill, frames) : []
    const patch = { hitboxes, hitbox: hitboxes[0]?.box ?? skill.hitbox,
      anchors: weapon ? skill.anchors : { ...skill.anchors, ground: frames.filter((row) => row.frame <= 63).map((row) => row.ground) } }
    const parsed = parseSkill(skillDefinition({ ...skill, ...patch }))
    if (!parsed.ok) { setState({ ...state, message: parsed.problems.join(' · ') }); return }
    setState({ ...state, busy: true, message: '' })
    if (!weapon && state.takeHurt) {
      try {
        const saved = await window.wb.saveHurtboxes(gameId, skill.character, skill.motion, hurtboxes)
        if (!saved.ok) throw new Error(saved.message)
      } catch (error) { setState({ ...state, message: errorText(error) }); return }
    }
    set(patch)
    setState({ ...initial, opened: true, weapon, message: '제안을 받았습니다.' })
  }
  const hasChanges = frames.length > 0
  // Parts sit on the picture, so a proposal is a height on the body; a top view reads y as the floor to the right of the
  // aim. Say so before taking it, and how many proposals lie wholly above the feet line (W8-H1 review P2-5).
  const raised = frames.filter((row) => hasAttack && row.attack && drawnAtBodyHeight(row.attack)).length
  return <section className="sk-card" aria-label={hasChanges ? '바뀐 곳' : title}>
    <div className="sk-card-head"><h2 className="sk-card-title">{hasChanges ? `바뀐 곳 · ${title}` : title}</h2>
      {state.changed && <span className="sk-meta">제안을 고침</span>}</div>
    {parts?.source === 'frames' && <p className="sk-meta">부위 리그가 없어 앞뒤 프레임에서 달라진 곳으로 제안합니다.</p>}
    {parts?.source === 'rig' && <div className="sk-row">
      <label className="sk-inline">공격 부위 <select className="input" aria-label="공격 부위" value={parts.attackPart} disabled={state.busy} onChange={(e) => void request(e.target.value, parts.hurtPart)}>
        {parts.parts.map((part) => <option key={part.id} value={part.id}>{part.label}</option>)}</select></label>
      <label className="sk-inline">맞는 범위 <select className="input" aria-label="맞는 범위" value={parts.hurtPart} disabled={state.busy} onChange={(e) => void request(parts.attackPart, e.target.value)}>
        {parts.parts.map((part) => <option key={part.id} value={part.id}>{part.label}</option>)}</select></label>
    </div>}
    {item && <ul className="sk-meta sk-proposal-changes">
      {hasAttack && item.attack && <li>공격 {currentAttack?.group ?? 1} · {frame + 1}번 상자 {boxText(currentAttack?.box)} → {boxText(item.attack)}
        {!isActive(skill, frame) && ' · 판정이 꺼져 있어 이 상자는 저장 대상에서 빠집니다.'}</li>}
      {item.hurt && <li>{characterTitle} {skill.motion} 맞는 범위 ({frame + 1}번) · {boxText(parts?.currentHurtboxes.find((b) => frame >= b.from && frame <= b.to)?.box)} → {boxText(receivedHurt(item.hurt, state, view))}<br />{characterTitle}을 맞히는 모든 스킬에 쓰입니다.</li>}
      {!weapon && frame <= 63 && <li>바닥점 {frame + 1}번 · x {ground.x} y {ground.y} → x {item.ground.x} y {item.ground.y}</li>}
    </ul>}
    {hasChanges && view === 'top' && <p className="sk-meta sk-proposal-top">위보기 게임: 제안 상자의 y는 그림의 높이가 아니라 발밑 바닥에서 겨눈 쪽 오른편 거리로 쓰입니다. 무대에 그려진 제안 자리가 게임에서 판정하는 바닥 자리입니다.
      {raised > 0 && ` 통째로 발밑 줄 위쪽에 있는 공격 상자 제안이 ${raised}개 있습니다(그림 높이에서 잡음). 받은 뒤 ‘공격 범위’ 카드의 공격 상자 [발밑으로 옮기기]로 옮길 수 있습니다.`}</p>}
    {hasChanges && <>
      <div className="sk-seg" role="group" aria-label={weapon ? '무기 제안 비교' : '부위 제안 비교'}>{displays.map(([id, label]) =>
        <button key={id} type="button" aria-pressed={state.display === id} onClick={() => setState({ ...state, display: id })}>{weapon && id === 'proposal' ? '무기 제안' : label}</button>)}</div>
      {hurtboxes.length > 0 && <label className="fx-check"><input type="checkbox" checked={state.takeHurt} onChange={(e) => setState({ ...state, takeHurt: e.target.checked })} />캐릭터의 맞는 범위도 받기({characterTitle} {skill.motion})</label>}
      {hurtboxes.length > 0 && raisedHurt && <label className="fx-check"><input type="checkbox" checked={state.hurtToFeet} disabled={!state.takeHurt} onChange={(e) => setState({ ...state, hurtToFeet: e.target.checked })} />몸 높이의 맞는 범위를 발밑으로 옮겨 받기 · 위보기 게임은 발밑 바닥으로 판정합니다</label>}
      {skill.version === 1 && <p className="sk-meta">새 형식으로 옮기면 제안을 받을 수 있습니다.</p>}
      <div className="sk-row"><Button disabled={state.busy || skill.version === 1} onClick={() => void accept()}>제안 받기</Button>
        <Button disabled={state.busy} onClick={() => setState(initial)}>버리기</Button></div>
    </>}
    {state.busy && <p className="sk-meta" role="status"><Spinner />에이전트 작업 중</p>}
    {state.message && <p className="sk-meta" role="status">{state.message}</p>}
  </section>
}
