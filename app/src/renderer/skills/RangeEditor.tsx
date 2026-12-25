import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import type { HitPartName } from '../../shared/characterStage'
import type { CombatBox, CombatView, FrameBox } from '../../shared/combat'
import { attackBoxToFeet, drawnAtBodyHeight, hurtBoxToFeet, type AttackBox, type SkillFile } from '../../shared/playAssets'
import type { MotionView, WeaponItem } from '../../shared/types'
import { useSheetBitmap } from '../assets/sprite'
import { formatGameScale } from '../assets/assetScale'
import { Button, Spinner } from '../ui'
import { AgentBoxButton, AgentBoxOverlay } from './AgentBoxProposal'
import {
  boxesAt, defaultHurtbox, editableBoxes, facingBack, firstContact, groundAt, insideDistance, isActive, nextBoxId, outsideBoxes,
  setGround, splitBox, toggleActive, wayOf
} from './skillRange'
import { firstHitFrame, radiusJudgement, radiusPreview, type RadiusCircle } from './skillSweep'
import { drawCombatShapes } from '../gym/combatPlayback'
import { deliveryOf } from '../../shared/arena'
import { motionDurations } from '../../shared/motionUse'
import { sprite, spriteSize } from '../gym/effectsDraw'
import { actorSprite, useHeldWeapon } from '../gym/heldWeapon'

// S2 공격 범위: 그림 위에서 프레임별 공격 상자, 피격자의 맞는 범위, 바닥점을 고친다. 공격 = 흰 실선, 맞는 범위 = pearl 실선,
// 바닥점 = 흰 십자, 늘 글자를 붙인다 (design.md 2-5 결정 1). 위보기(쿼터뷰) 게임에서는 상자가 몸 높이가 아니라 발밑 바닥 자리다:
// y는 겨눈 쪽의 오른편(오른쪽을 겨누면 화면 아래), 피격자는 공격자를 보고 서서 상자가 앞뒤와 위아래 모두 뒤집힌다.

export type RangeTool = 'attack' | 'hurt' | 'ground'
export interface RangeState {
  frame: number
  tool: RangeTool
  selected: string | null
  onion: boolean
  /**
   * Hurt boxes edited but not saved to the targets' asset.json, by character and motion (`hurtKey`): an edit stays with
   * the target it was made on while another target is shown or edited.
   */
  hurt: Record<string, FrameBox[]>
  note: string
}
export const initialRange = (skill: SkillFile): RangeState => ({ frame: skill.hitFrame, tool: 'attack', selected: null, onion: true, hurt: {}, note: '' })

/** `scale`: the target's game scale (CharacterView.gameScale); its picture is drawn that size, its boxes are not. */
export interface RangeTarget { character: string; title: string; motion: MotionView | null; scale?: number
  /** The game moves it by its parts: it is hit only on this one, which is changed in 「이동 미리보기」 of its own screen. */
  only?: { part: HitPartName; way: string }
  onHead?: () => void }
/** Why the hurt boxes of such a character cannot be changed here. */
export const headNote = ({ title, only }: RangeTarget): string => only ? `게임에서는 ${title}의 ${only.part}만 맞습니다. 동작마다 정한 맞는 범위는 「${only.way}」를 끄면 다시 쓰입니다` : ''
export const hurtKey = (target: RangeTarget): string => `${target.character}/${target.motion?.name ?? ''}`
/** The unsaved hurt-box edit when it belongs to this target, else null. */
export const hurtEdit = (target: RangeTarget, state: RangeState): FrameBox[] | null => target.only ? null : state.hurt[hurtKey(target)] ?? null
/** The state with this target's unsaved edit set, or dropped when `boxes` is null. */
export function withHurtEdit(state: RangeState, target: RangeTarget, boxes: FrameBox[] | null): RangeState {
  const { [hurtKey(target)]: _dropped, ...others } = state.hurt
  return { ...state, hurt: boxes ? { ...others, [hurtKey(target)]: boxes } : others, note: '' }
}

type Patch = (patch: Partial<SkillFile>) => void

const PEARL = '#d4d4d5'
const FONT = '11px Inter, "Noto Sans KR", sans-serif'
const MARGIN = 12
const BAND = 14

function useImage(src: string | null): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    if (!src) { setImage(null); return }
    let alive = true
    const next = new Image()
    next.onload = () => { if (alive) setImage(next) }
    next.src = src
    return () => { alive = false }
  }, [src])
  return image
}

/** The editable hurt boxes: this target's edit in progress, else the motion's own (saved ones included), else one default box over every frame. */
export function hurtList(target: RangeTarget, state: RangeState, view: CombatView = 'side'): { boxes: FrameBox[]; fallback: boolean } {
  const edit = hurtEdit(target, state)
  if (edit) return { boxes: edit, fallback: false }
  const own = target.motion?.hurtboxes
  if (own) return { boxes: own, fallback: false }
  return { boxes: [{ id: 'body', from: 0, to: Math.max(0, (target.motion?.sheet.frameCount ?? 1) - 1), box: defaultHurtbox(view) }], fallback: true }
}

interface Layout { width: number; height: number; floor: number; ax: number; tx: number }
/** Screen reach from a foot: `back`/`front` from the attacker's (left/right), `tBack`/`tFront` from the target's. */
interface Reach { back: number; front: number; tBack: number; tFront: number }
/**
 * `above` and `below`: how far boxes reach over and under the feet line (a top view's floor boxes reach both ways), so the
 * stage keeps room for them beside the pictures. `reach`: how far boxes reach behind and ahead of each
 * foot, the attacker's attack boxes and the target's hurt boxes as drawn (a scaled-down picture no longer
 * covers them). `aScale` and `tScale`: the pictures' game scales.
 */
function layoutOf(a: MotionView, t: MotionView | null, distance: number, above: number, below: number, reach: Reach, circle: RadiusCircle | null | undefined, item: WeaponItem | null,
  aScale: number, tScale: number, aFeet: number, tFeet: number): Layout {
  const half = a.sheet.frameWidth * aScale / 2
  let left = Math.max(half, reach.back), right = Math.max(half, reach.front)
  if (item && a.hand) {
    for (const hand of a.hand.frames) {
      if (!hand) continue
      const [gx, gy] = item.poseSet.poses[hand.pose].grip
      const x = (hand.at[0] - gx) * aScale - half
      const y = (hand.at[1] - gy) * aScale - aFeet
      left = Math.max(left, -x)
      right = Math.max(right, x + item.size * aScale)
      above = Math.max(above, -y)
      below = Math.max(below, y + item.size * aScale)
    }
  }
  const h = Math.ceil(Math.max(aFeet, tFeet, above, circle ? circle.radius - circle.y : 0))
  below = Math.max(below, a.sheet.frameHeight * aScale - aFeet, (t?.sheet.frameHeight ?? 0) * tScale - tFeet)
  const ax = MARGIN + Math.max(Math.ceil(left), circle ? Math.ceil(circle.radius - circle.x) : 0, Math.ceil(reach.tBack - distance))
  const tx = ax + distance
  const width = Math.max(ax + Math.ceil(right), tx + Math.ceil(Math.max((t?.sheet.frameWidth ?? 0) * tScale / 2, reach.tFront)),
    circle ? ax + Math.ceil(circle.x + circle.radius) : 0) + MARGIN
  if (circle) below = Math.max(below, circle.y + circle.radius)
  return { width, height: h + Math.max(BAND, Math.ceil(below) + 6) + 6, floor: h + 6, ax, tx }
}

type Drag = { kind: 'box'; id: string; mode: 'move' | 'resize' | 'new'; x: number; y: number; start: CombatBox } |
  { kind: 'hurt'; id: string; mode: 'move' | 'resize'; x: number; y: number; start: CombatBox }

/** 공격 범위 보기 (무대 열). */
export function RangeView({ skill, set, attacker, attackerScale = 1, item, gameId, target, state, setState, gap, view = 'side' }: {
  skill: SkillFile; set: Patch; attacker: MotionView | null; attackerScale?: number; item: WeaponItem | null; gameId: string
  target: RangeTarget; state: RangeState; setState: (next: RangeState) => void; gap: number | null; view?: CombatView
}) {
  const tool = target.only && state.tool === 'hurt' ? 'attack' : state.tool
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const viewport = useSyncExternalStore((fn) => { window.addEventListener('resize', fn); return () => window.removeEventListener('resize', fn) }, () => window.innerHeight)
  const drag = useRef<Drag | null>(null)
  const aImage = useSheetBitmap(attacker?.sheet.image ?? null)
  const weapon = useHeldWeapon(gameId, attacker?.hand ? item : null)
  const tImage = useImage(target.motion?.sheet.image ?? null)
  const way = wayOf(skill)
  const legacy = skill.version === 1
  const boxless = way === 'projectile' || way === 'area'
  const top = view === 'top'
  // A top view's v1 box is judged centred on the aim line (arenaCombat); draw and count it there too.
  const boxes = editableBoxes(skill).map((b) => legacy && top ? { ...b, box: { ...b.box, y: -b.box.height / 2 } } : b)
  const frame = Math.min(state.frame, (attacker?.sheet.frameCount ?? 1) - 1)
  const hurt = hurtList(target, state, view)
  const targetScale = target.scale ?? 1
  const aHeight = attacker?.sheet.frameHeight ?? 0
  const tHeight = target.motion?.sheet.frameHeight ?? 0
  const aGround = top ? undefined : attacker?.groundY
  const tGround = top ? undefined : target.motion?.groundY
  const aFeet = (aGround ?? aHeight) * attackerScale
  const tFeet = (tGround ?? tHeight) * targetScale
  const attackY = (b: CombatBox): number => b.y + (top ? 0 : (b.groundY ?? aHeight) * attackerScale - aFeet)
  const hurtY = (b: CombatBox): number => b.y + (top || hurt.fallback ? 0 : (b.groundY ?? tHeight) * targetScale - tFeet)
  const hurtboxes = hurt.fallback ? undefined : hurt.boxes.map((b) => ({ ...b, box: { ...b.box, y: hurtY(b.box) } }))
  const durations = useMemo(() => attacker ? motionDurations(attacker) : null, [attacker])
  const radius = useMemo(() => durations ? radiusPreview(skill, durations, gap, view, target.motion, hurtboxes) : null,
    [skill, durations, gap, view, target.motion, hurtboxes])
  const circle = radius?.circle
  const distance = radius?.distance ?? gap ?? insideDistance(skill)
  const hurtNow = hurt.boxes.filter((b) => b.from <= 0 && 0 <= b.to)
  // Screen extents from the feet line: attack boxes as drawn, hurt boxes turned round (up and down swap from above).
  const ups = [...boxes.map((b) => -attackY(b.box)), ...hurtNow.map((b) => top ? b.box.y + b.box.height : -hurtY(b.box))]
  const downs = [...boxes.map((b) => attackY(b.box) + b.box.height), ...hurtNow.map((b) => top ? -b.box.y : hurtY(b.box) + b.box.height)]
  const hurtTurned = hurtNow.map((b) => facingBack(b.box, 0, view))
  const reach: Reach = {
    back: Math.max(0, ...boxes.map((b) => -b.box.x)), front: Math.max(0, ...boxes.map((b) => b.box.x + b.box.width)),
    tBack: Math.max(0, ...hurtTurned.map((b) => -b.x)), tFront: Math.max(0, ...hurtTurned.map((b) => b.x + b.width))
  }
  const lay = attacker ? layoutOf(attacker, target.motion, distance, Math.max(0, ...ups), Math.max(0, ...downs), reach, circle, item, attackerScale, targetScale, aFeet, tFeet) : null
  // Whole steps up to 6; a stage wider than its box shrinks to fit instead of being cut at both ends.
  const fit = lay ? Math.min((width - 2) / lay.width, Math.max(180, viewport * 0.4) / lay.height) : 1
  const scale = fit >= 1 ? Math.min(6, Math.floor(fit)) : Math.max(0.1, fit)

  useLayoutEffect(() => {
    const element = wrapRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  // World → screen: attack boxes from the attacker's foot (+x forward), hurt boxes from the target's foot, mirrored (it faces back;
  // from above it turns half a circle, so up and down swap too).
  const attackRect = (b: CombatBox, l: Layout): CombatBox => ({ x: l.ax + b.x, y: l.floor + attackY(b), width: b.width, height: b.height })
  // The target's box in screen terms is the judgement's own turn (facingBack); it undoes itself, so it maps back too.
  const turned = (b: CombatBox): CombatBox => ({ ...b, ...facingBack(b, 0, view) })
  const hurtRect = (b: CombatBox, l: Layout): CombatBox => {
    const t = turned({ ...b, y: hurtY(b) })
    return { ...t, x: l.tx + t.x, y: l.floor + t.y }
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !lay || !attacker) return
    const s = scale, dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(lay.width * s * dpr); canvas.height = Math.round(lay.height * s * dpr)
    canvas.style.width = `${lay.width * s}px`; canvas.style.height = `${lay.height * s}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#0b0f15'; ctx.fillRect(0, 0, lay.width * s, lay.height * s)
    // From the side the floor is below the feet; from above all of it is floor and the line through both feet is the aim.
    ctx.fillStyle = '#1a202a'; ctx.fillRect(0, top ? 0 : lay.floor * s, lay.width * s, (top ? lay.height : lay.height - lay.floor) * s)
    ctx.fillStyle = '#2b323d'; ctx.fillRect(0, lay.floor * s, lay.width * s, 1)
    if (aImage) {
      const actor = actorSprite(aImage, attacker, weapon, attackerScale)
      const size = spriteSize(actor)
      const x = lay.ax - size.width / 2, y = lay.floor - aFeet
      ctx.save()
      ctx.scale(s, s)
      if (state.onion && frame > 0) sprite(ctx, actor, frame - 1, x, y, false, 0, 0.3)
      sprite(ctx, actor, frame, x, y, false, 0)
      ctx.restore()
    }
    const tm = target.motion
    if (tImage && tm) {
      const w = tm.sheet.frameWidth, h = tm.sheet.frameHeight, dw = w * targetScale, dh = h * targetScale
      ctx.save(); ctx.translate((lay.tx + dw / 2) * s, 0); ctx.scale(-1, 1)
      ctx.drawImage(tImage, 0, 0, w, h, 0, (lay.floor - tFeet) * s, dw * s, dh * s)
      ctx.restore()
    }
    const rect = (r: CombatBox, color: string, label: string, below: boolean, right: boolean, alpha = 1): void => {
      ctx.globalAlpha = alpha
      ctx.strokeStyle = color; ctx.lineWidth = 1
      ctx.strokeRect(Math.round(r.x * s) + 0.5, Math.round(r.y * s) + 0.5, Math.max(1, Math.round(r.width * s) - 1), Math.max(1, Math.round(r.height * s) - 1))
      if (label) {
        ctx.font = FONT; ctx.fillStyle = color; ctx.textBaseline = below ? 'top' : 'bottom'; ctx.textAlign = right ? 'right' : 'left'
        ctx.fillText(label, right ? Math.round((r.x + r.width) * s) - 1 : Math.round(r.x * s) + 1, below ? Math.round((r.y + r.height) * s) + 2 : Math.round(r.y * s) - 2)
        ctx.textAlign = 'left'
      }
      ctx.globalAlpha = 1
    }
    if (circle) drawCombatShapes(ctx, [circle], 'attack', '', {
      point: (p) => ({ x: (lay.ax + p.x) * s, y: (lay.floor + p.y) * s }), width: lay.width * s
    })
    if (!boxless) {
      if (state.onion && frame > 0) for (const b of boxesAt(skill, frame - 1, boxes)) rect(attackRect(b.box, lay), '#ffffff', '', false, false, 0.35)
      for (const b of boxesAt(skill, frame, boxes)) rect(attackRect(b.box, lay), '#ffffff', `공격 ${b.group} · 상자 ${boxes.indexOf(b) + 1}${state.selected === b.id && tool === 'attack' ? ' · 고름' : ''}`, false, false)
    }
    for (const b of hurtNow) rect(hurtRect(b.box, lay), PEARL, `${target.title} 몸${hurt.fallback ? ' · 기본값' : ''}`, true, true)
    const g = groundAt(skill, frame)
    const gx = Math.round((lay.ax + g.x) * s) + 0.5, gy = Math.round((lay.floor + g.y) * s) + 0.5
    ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(gx - 5, gy); ctx.lineTo(gx + 5, gy); ctx.moveTo(gx, gy - 5); ctx.lineTo(gx, gy + 5); ctx.stroke()
    ctx.font = FONT; ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'top'; ctx.fillText(g.set ? '바닥점' : '발밑', gx + 6, gy + 3)
  })

  if (!attacker) return <p className="sk-meta" role="status">공격자 동작 읽는 중…</p>
  const count = attacker.sheet.frameCount
  const toWorld = (event: PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const r = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - r.left) / scale, y: (event.clientY - r.top) / scale }
  }
  const patchBoxes = (next: AttackBox[]): void => set({ hitboxes: next, hitbox: next[0]?.box ?? skill.hitbox })
  const setHurt = (next: FrameBox[]): void => setState(withHurtEdit(state, target, hurt.fallback && tGround !== undefined
    ? next.map((b) => ({ ...b, box: { ...b.box, groundY: tGround } })) : next))
  const locked = legacy ? '옛 형식 · 공격 방식 고르기 전' : null

  const onDown = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (!lay) return
    const p = toWorld(event), tol = 6 / scale
    event.currentTarget.setPointerCapture(event.pointerId)
    if (tool === 'ground') {
      if (locked) { setState({ ...state, note: locked }); return }
      set({ anchors: setGround(skill, { frame, x: Math.round(p.x - lay.ax), y: Math.round(p.y - lay.floor) }) })
      return
    }
    if (tool === 'hurt') {
      for (const b of hurtNow) {
        const r = hurtRect(b.box, lay)
        const corner = Math.abs(p.x - (r.x + r.width)) < tol && Math.abs(p.y - (r.y + r.height)) < tol
        const inside = p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
        if (corner || inside) {
          if (!hurtEdit(target, state)) setHurt(hurt.boxes)
          const start = hurt.fallback && tGround !== undefined ? { ...b.box, groundY: tGround } : { ...b.box }
          drag.current = { kind: 'hurt', id: b.id, mode: corner ? 'resize' : 'move', x: p.x, y: p.y, start }
          return
        }
      }
      return
    }
    if (locked || boxless) { setState({ ...state, note: locked ?? '공격 물체의 원으로 맞힘 · 그릴 범위 없음' }); return }
    if (!isActive(skill, frame)) { setState({ ...state, note: `${frame + 1}번 판정 꺼짐 · 아래에서 켜기` }); return }
    for (const b of [...boxesAt(skill, frame, boxes)].reverse()) {
      const r = attackRect(b.box, lay)
      const corner = Math.abs(p.x - (r.x + r.width)) < tol && Math.abs(p.y - (r.y + r.height)) < tol
      if (corner || (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height)) {
        drag.current = { kind: 'box', id: b.id, mode: corner ? 'resize' : 'move', x: p.x, y: p.y, start: { ...b.box } }
        setState({ ...state, selected: b.id, note: '' })
        return
      }
    }
    const group = boxes.find((b) => b.id === state.selected)?.group ?? 1
    const box: AttackBox = { id: nextBoxId(boxes), group, from: frame, to: frame, box: { x: Math.round(p.x - lay.ax),
      y: Math.round(p.y - lay.floor), width: 1, height: 1, ...(aGround === undefined ? {} : { groundY: aGround }) } }
    drag.current = { kind: 'box', id: box.id, mode: 'new', x: p.x, y: p.y, start: { ...box.box } }
    patchBoxes([...boxes, box])
    setState({ ...state, selected: box.id, note: '' })
  }
  const onMove = (event: PointerEvent<HTMLCanvasElement>): void => {
    const d = drag.current
    if (!d) return
    const p = toWorld(event), dx = Math.round(p.x - d.x), dy = Math.round(p.y - d.y)
    if (d.kind === 'hurt') {
      // The target faces back: dragging right moves its box toward its back (smaller local x).
      // Move or resize the box as seen on screen, then turn it back into the target's own terms.
      const seen = turned(d.start)
      const box = turned(d.mode === 'move' ? { ...seen, x: seen.x + dx, y: seen.y + dy }
        : { ...seen, width: Math.max(1, seen.width + dx), height: Math.max(1, seen.height + dy) })
      setHurt(hurt.boxes.map((b) => b.id === d.id ? { ...b, box } : b))
      return
    }
    const box = d.mode === 'move' ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy } : { ...d.start, width: Math.max(1, d.start.width + dx), height: Math.max(1, d.start.height + dy) }
    patchBoxes(editableBoxes(skill).map((b) => b.id === d.id ? { ...b, box } : b))
  }
  const onUp = (): void => {
    const d = drag.current
    drag.current = null
    if (d?.kind === 'box' && d.mode === 'new') {
      const made = editableBoxes(skill).find((b) => b.id === d.id)
      if (made && made.box.width < 3 && made.box.height < 3) patchBoxes(editableBoxes(skill).filter((b) => b.id !== d.id))
    }
  }
  const onKey = (event: KeyboardEvent<HTMLCanvasElement>): void => {
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[event.key]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    const n = event.shiftKey ? 4 : 1
    if (tool === 'hurt') {
      const id = hurtNow[0]?.id
      if (id) setHurt(hurt.boxes.map((b) => { const seen = turned(b.box); return b.id === id ? { ...b, box: turned({ ...seen, x: seen.x + step[0] * n, y: seen.y + step[1] * n }) } : b }))
      return
    }
    if (locked || !state.selected) return
    patchBoxes(boxes.map((b) => b.id === state.selected ? { ...b, box: { ...b.box, x: b.box.x + step[0] * n, y: b.box.y + step[1] * n } } : b))
  }
  const toggle = (on: boolean): void => {
    const next = toggleActive(skill, frame, on)
    if (!next) { setState({ ...state, note: '판정 구간은 양 끝에서만 늘리고 줄임' }); return }
    set(next)
  }
  // The first hit as the combat judgement finds it: the target's boxes frame by frame and a dash included.
  // A skill with no way of attacking cannot run it and keeps the still picture's count.
  // A skill with a way of attacking runs the combat judgement, v1 too (close check P2-2); without one the still picture counts.
  const shownBoxes = top ? boxes : boxes.map((b) => ({ ...b, box: { ...b.box, y: attackY(b.box) } }))
  const previewSkill = top ? skill : { ...skill, hitbox: { ...skill.hitbox, y: attackY(skill.hitbox) },
    hitboxes: skill.hitboxes ? shownBoxes : undefined }
  const contact = radius ? null : durations && deliveryOf(skill)
    ? firstHitFrame(previewSkill, durations, distance, view, target.motion, hurtboxes)
    : firstContact(skill, distance, hurtNow.map((b) => ({ ...b.box, y: hurtY(b.box) })), shownBoxes, view)
  const targetAtDistance = `${target.title}(${distance}px)`
  const diff = radius ? `${radiusJudgement(radius.radius, radius.hit)} · 피격자 거리 ${distance}px`
    : contact === null ? `${targetAtDistance}에 안 닿음 · 공격 범위나 피격 범위 확인`
      : contact < skill.hitFrame ? `${contact + 1}번에도 ${targetAtDistance}에 닿음 · 맞는 컷은 ${skill.hitFrame + 1}번`
        : contact > skill.hitFrame ? `${targetAtDistance}에 처음 닿는 그림 ${contact + 1}번 · 맞는 컷 ${skill.hitFrame + 1}번보다 늦음`
          : `${targetAtDistance}에 처음 닿는 그림 ${contact + 1}번 · 맞는 컷과 같음`
  const phase = (f: number): string => f < skill.activeStart ? '준비' : f <= skill.activeEnd ? '판정' : '회복'

  return <div className="sk-view sk-range">
    <div className="fx-stage-card">
      <div className="fx-stage-bar">
        {tool === 'hurt' ? <span><b>{target.title} {target.motion?.name ?? ''}의 피격 범위</b></span>
          : <span><b>{attacker.name} {frame + 1}번</b> · {attacker.durations?.[frame] ?? Math.round(1000 / attacker.fps)}ms · 판정 {isActive(skill, frame) ? '켜짐' : '꺼짐'}</span>}
        <span className="fx-grow" />
        {top && <span>위보기 · 발밑 바닥 자리</span>}
        <span>화면 {formatGameScale(scale)}</span>
        <label className="fx-check"><input type="checkbox" checked={state.onion} onChange={(event) => setState({ ...state, onion: event.target.checked })} />앞 컷 겹쳐 보기</label>
      </div>
      <div className="fx-stage" ref={wrapRef}>
        <canvas ref={canvasRef} tabIndex={0} role="img" aria-label={`공격 범위 편집 무대 · ${frame + 1}번 그림`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey} />
        {lay && <AgentBoxOverlay skill={skill} frame={frame} layout={lay} scale={scale} view={view} />}
      </div>
    </div>
    <div className="sk-range-tools">
      <span className="sk-meta">도구</span>
      <div className="sk-seg" role="group" aria-label="도구">
        {([['attack', '공격 범위 그리기'], ['hurt', '피격 범위'], ['ground', '바닥점 찍기']] as const).map(([id, label]) =>
          <button key={id} type="button" aria-pressed={tool === id} disabled={id === 'hurt' && target.only !== undefined} title={id === 'hurt' && target.only ? headNote(target) : undefined} onClick={() => setState({ ...state, tool: id, note: '' })}>{label}</button>)}
      </div>
      <span className="sk-meta">← → 1px · Shift 4px</span>
      <AgentBoxButton outsideAttackSpan={outsideBoxes(skill, boxes).length > 0} />
    </div>
    <div className="sk-range-frames" role="group" aria-label="컷">
      {Array.from({ length: count }, (_, f) => <button key={f} type="button" className="sk-range-frame" aria-current={f === frame} aria-label={`${f + 1}번 ${phase(f)}${f === skill.hitFrame ? ' 맞는 컷' : ''}`}
        onClick={() => setState({ ...state, frame: f, note: '' })}><b>{f + 1}</b><span>{phase(f)}{f === skill.hitFrame ? ' · 맞는 컷' : ''}</span></button>)}
    </div>
    <div className="sk-row">
      <span className="sk-meta">{frame + 1}번 판정</span>
      <button type="button" className="sk-mini" disabled={Boolean(locked) || isActive(skill, frame)} onClick={() => toggle(true)}>켜기</button>
      <button type="button" className="sk-mini" disabled={Boolean(locked) || !isActive(skill, frame) || skill.activeStart === skill.activeEnd} onClick={() => toggle(false)}>끄기</button>
      <button type="button" className="sk-mini" disabled={Boolean(locked) || !isActive(skill, frame) || frame === skill.hitFrame} onClick={() => set({ hitFrame: frame })}>맞는 컷으로</button>
    </div>
    <p className="sk-range-line" role="status">{state.note || diff}</p>
  </div>
}

/** 공격 범위 카드 (오른쪽 열): 공격 번호별 상자, 맞는 범위와 그 저장 확인, 바닥점. 투사체·장판도 맞는 범위는 고치고 저장한다. */
export function RangeCard({ gameId, skill, set, target, state, setState, onTool, view = 'side', onHurtSaved }: {
  gameId: string; skill: SkillFile; set: Patch; target: RangeTarget; state: RangeState; setState: (next: RangeState) => void; onTool: (tool: RangeTool) => void
  view?: CombatView
  /** A saved hurt box: the sheet keeps it so the table, the replays and this card all judge with it. */
  onHurtSaved?: (character: string, motion: string, boxes: FrameBox[]) => void
}) {
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const way = wayOf(skill)
  const top = view === 'top'
  const hurt = hurtList(target, state, view)
  const edit = hurtEdit(target, state)
  const own = target.motion?.hurtboxes
  const changed = edit !== null && JSON.stringify(edit) !== JSON.stringify(own ?? null)
  const first = hurt.boxes[0]?.box
  // A top view judges on the floor at the feet; a box wholly above the feet line was likely drawn on the body.
  const bodyHurt = top && !hurt.fallback && hurt.boxes.some((b) => drawnAtBodyHeight(b.box))
  const save = async (): Promise<void> => {
    const motion = target.motion
    if (!edit || !motion) return
    setSaving(true)
    const result = await window.wb.saveHurtboxes(gameId, target.character, motion.name, edit).catch((e: unknown) => ({ ok: false as const, message: String(e) }))
    setSaving(false)
    if (result.ok) {
      setState(withHurtEdit(state, target, null))
      onHurtSaved?.(target.character, motion.name, edit)
    }
    setNote(result.ok
      ? { ok: true, text: `${target.title} ${motion.name} 피격 범위 저장함` }
      : { ok: false, text: `저장 못 함 · ${result.message}` })
  }
  const hurtPart = target.only ? <div className="sk-range-feet">
    <div className="sk-value"><span>피격 범위 · {target.title} {target.only.part}</span><span className="sk-meta">{first ? `${first.width}×${first.height}` : '없음'}</span></div>
    <p className="sk-meta">{headNote(target)}</p>
    {target.onHead ? <button type="button" className="sk-link" onClick={target.onHead}>이동 미리보기에서 고치기 ›</button> : <p className="sk-meta">{target.only.part} 범위는 캐릭터 화면의 「이동 미리보기」에서 고칩니다</p>}
  </div> : <>
    <div className="sk-value"><span>피격 범위 · {target.title} {target.motion?.name ?? ''}</span>
      <span className="sk-meta">{first ? `${first.width}×${first.height}` : '없음'}{changed ? ' · 저장 전' : hurt.fallback ? ' · 기본값' : ''}</span></div>
    {bodyHurt && <div className="sk-range-feet">
      {/* On the stage the target faces back, turned round, so a box above its own feet line is drawn below it (close check P2). */}
      <p className="sk-problem">{target.title}의 피격 범위가 몸 높이에 있음 · 이 게임은 발밑으로 판정</p>
      <button type="button" className="sk-mini" onClick={() => setState(withHurtEdit(state, target, hurt.boxes.map((b) => drawnAtBodyHeight(b.box) ? { ...b, box: hurtBoxToFeet(b.box) } : b)))}>발밑으로 옮기기</button>
    </div>}
    <button type="button" className="sk-link" disabled={!target.motion} onClick={() => { setState({ ...state, tool: 'hurt' }); onTool('hurt') }}>{target.title} 동작에서 고치기 ›</button>
    <div className="sk-range-confirm">
      {changed ? <>
        <span><b>등록 캐릭터 파일을 고침</b> · {target.title}을 맞히는 모든 스킬에 쓰임</span>
        <span className="sk-row"><Button disabled={saving} icon={saving ? <Spinner /> : undefined} onClick={() => void save()}>저장</Button>
          <Button variant="text" disabled={saving} onClick={() => setState(withHurtEdit(state, target, null))}>되돌리기</Button></span>
      </> : null}
      {note && (!changed || !note.ok) && <span className="sk-meta" role="status">{note.text}</span>}
    </div>
  </>
  if (way === 'projectile' || way === 'area') {
    return <section className="sk-card" aria-label="공격 물체"><h2 className="sk-card-title">공격 물체</h2>
      <p className="sk-meta">공격 물체의 원으로 맞힘 · 반경과 수명은 「모든 값」에서</p>
      {hurtPart}</section>
  }
  const boxes = editableBoxes(skill)
  const outside = outsideBoxes(skill, boxes)
  const groups = [...new Set(boxes.map((b) => b.group))].sort((a, b) => a - b)
  const frame = state.frame
  const locked = skill.version === 1
  const patchBoxes = (next: AttackBox[]): void => set({ hitboxes: next, hitbox: next[0]?.box ?? skill.hitbox })
  const addGroup = boxes.find((b) => b.id === state.selected)?.group ?? 1
  const add = (group: number): void => {
    const box: AttackBox = { id: nextBoxId(boxes), group, from: frame, to: frame, box: { x: 8, y: top ? -8 : -24, width: 16, height: 16 } }
    patchBoxes([...boxes, box])
    setState({ ...state, selected: box.id, tool: 'attack' })
    onTool('attack')
  }
  const bodyBoxes = top && !locked ? boxes.filter((b) => drawnAtBodyHeight(b.box)) : []
  const keys = skill.anchors?.ground ?? []
  return <section className="sk-card sk-range-card" aria-label="범위 값">
    <div className="sk-card-head"><h2 className="sk-card-title">범위 값</h2><span className="sk-meta">{locked ? '옛 형식 · 공격 방식 고르기 전' : outside.length ? '저장 못 함 · 판정 구간 밖 상자' : ''}</span></div>
    {groups.map((group) => <div key={group} className="sk-range-group">
      <p className="sk-meta">공격 {group} · 같은 적에게 한 번</p>
      {boxes.filter((b) => b.group === group).map((b) => {
        const n = boxes.indexOf(b) + 1
        const out = outside.includes(b)
        return <div key={b.id} className="sk-range-box" aria-current={state.selected === b.id}>
          <button type="button" className="sk-range-pick" onClick={() => { setState({ ...state, selected: b.id, tool: 'attack', frame: frame >= b.from && frame <= b.to ? frame : b.from }); onTool('attack') }}>
            상자 {n}{state.selected === b.id ? ' · 고름' : ''}</button>
          <span>{b.from === b.to ? `${b.from + 1}번` : `${b.from + 1}~${b.to + 1}번`}</span>
          <span className="sk-range-vals">{`x\u00a0${b.box.x} y\u00a0${b.box.y} 폭\u00a0${b.box.width} 높이\u00a0${b.box.height}`}</span>
          <span className="sk-row">
            {b.from !== b.to && frame >= b.from && frame <= b.to && <button type="button" className="sk-mini" disabled={locked} onClick={() => patchBoxes(splitBox(boxes, b.id, frame))}>{frame + 1}번만 따로</button>}
            <button type="button" className="sk-mini" disabled={locked || boxes.length < 2} onClick={() => patchBoxes(boxes.filter((x) => x.id !== b.id))}>지우기</button>
          </span>
          {out && <p className="sk-problem sk-range-out">{b.to > skill.activeEnd ? b.to + 1 : b.from + 1}번 판정 꺼짐 · 상자 구간 줄이기</p>}
        </div>
      })}
    </div>)}
    {bodyBoxes.length > 0 && <div className="sk-range-feet">
      <p className="sk-problem">상자 {bodyBoxes.map((b) => boxes.indexOf(b) + 1).join(', ')}이 몸 높이에 있음 · 이 게임은 발밑으로 판정</p>
      <button type="button" className="sk-mini" onClick={() => patchBoxes(boxes.map((b) => drawnAtBodyHeight(b.box) ? { ...b, box: attackBoxToFeet(b.box) } : b))}>발밑으로 옮기기</button>
    </div>}
    <div className="sk-row">
      <button type="button" className="sk-mini" disabled={locked || !isActive(skill, frame)} onClick={() => add(addGroup)}>+ 공격 {addGroup}에 상자 더하기</button>
      <button type="button" className="sk-mini" disabled={locked || !isActive(skill, frame)} onClick={() => add(Math.max(0, ...boxes.map((b) => b.group)) + 1)}>+ 새 공격 (따로 피해)</button>
    </div>
    {hurtPart}
    <div className="sk-value"><span>바닥점</span><span className="sk-meta">{keys.length ? keys.map((k) => `${k.frame + 1}번부터 x ${k.x} y ${k.y}`).join(' · ') + (keys[0].frame > 0 ? ` (${keys[0].frame}번까지는 발밑)` : '') : '없음 · 발밑 가운데'}</span></div>
    {keys.length > 0 && <button type="button" className="sk-link" disabled={locked} onClick={() => set({ anchors: { ...skill.anchors, ground: keys.filter((k) => k.frame !== frame) } })}>{frame + 1}번 바닥점 지우기</button>}
  </section>
}
