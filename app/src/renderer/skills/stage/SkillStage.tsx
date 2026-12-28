import { PictureProposal } from '../PictureProposal'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { arenaRules, hurtMiddle, itemDamage } from '../../../shared/arenaCombat'
import type { ArenaRules } from '../../../shared/arena'
import { attackBoxes, boxEnd, castLead, castLength, deliveryOf, shotAngle, shotsOf } from '../../../shared/play/combatPrimitives'
import { COMBAT_WIDTH, MIN_HIT_MS, DEFAULT_COMBAT, DEFAULT_SCENE, targetReactions, type AttackBox, type CombatBox, type CombatScene, type CombatView, type FrameBox } from '../../../shared/play/types'
import type { EffectFile, MotionTiming, SkillEffect, SkillFile } from '../../../shared/playAssets'
import { attackBoxToFeet, drawnAtBodyHeight, findSkillMotion, hurtBoxToFeet } from '../../../shared/playAssets'
import { idleMotion } from '../../../shared/motionUse'
import { DEFAULT_TILE_SIZE } from '../../../shared/maker/kinds'
import type { SkillPathLink } from '../../../shared/paths'
import { PREVIEW_RESULTS, RESULT_LABEL, type PreviewResult } from '../../../shared/skillFeedback'
import * as edit from '../../../shared/skillStage'
import { dropStatus, editStatus, setCover, setEffect, nameStatus, putEffect, putNamed, putSample, unshareStatus, type NamedStatuses, type StatusChange } from '../../../shared/skillStatus'
import { resolveStatus, statusRamp, type SkillStatus } from '../../../shared/status/status'
import type { CharacterRow, CharacterView, PlayAssetList, WeaponItem } from '../../../shared/types'
import { availableSkills, plainKeys, putOnKey, takeOff } from '../../../shared/characterStage'
import { errorText, isEditableTarget } from '../../input'
import { ignoreKey } from '../../gym/keys'
import { controlTarget } from '../../ui/decisionKeys'
import { Button, Icon, Spinner } from '../../ui'
import { MotionThumb, attackBoxOf, shotStartOf, useCharacterArt, type Art } from '../../assets/character/characterArt'
import { Face } from '../../assets/character/CharacterScreen'
import { arrowKeys, drag, Pop, StageNumber, type PopState } from '../../assets/character/pointer'
import { WeightCompare } from './WeightCompare'
import { drawGround } from '../../assets/character/stagePicture'
import { useCharacterGame, useRoom } from '../../assets/character/useCharacterGame'
import type { SoundAudio } from '../../assets/sound/useSoundAudio'
import { combatEffectEvents } from '../../gym/combatPlayback'
import { useHeldWeapon } from '../../gym/heldWeapon'
import type { Playhead } from '../../gym/playback'
import { useOwnedBitmaps } from '../../gym/stageAssets'
import { AgentBoxOverlay, useBoxProposal } from '../AgentBoxProposal'
import { headNote, hurtEdit, hurtList, withHurtEdit, type RangeState, type RangeTarget } from '../RangeEditor'
import { groundAt, setGround, splitBox } from '../skillRange'
import { drawGuide } from './guideLine'
import { GuideBar, GuideHandles, GuidePick, type GuideTool } from './GuideTools'
import { PicturePop } from './PicturePop'
import { EffectPop, TimelinePop, type PopContext, type TimelinePick } from './skillPops'
import { weaponCuts } from './weaponCuts'
import { drawFight, effectsEnd, effectSpots, statusArt, type Camera, type Cast } from './skillPicture'
import { GifPanel } from './GifPanel'
import { drawGif, endClock, gifCamera, onStops, rangeStops, spanTimes, type Extent, type Span } from './skillGif'
import { LaneHandles, drawLane, lanePictures, onLane, type LaneChoice, type LaneSpot, type StageLane } from './Lane'
import { propCollider } from '../../gym/propCollider'
import { useSheetBitmap } from '../../assets/sprite'
import { alignPeaks } from './weight'
import { clockOf, clockPast, farthest, HOME, mouseOf, runFight, runLane, standing, stateAt, timeOfClock, type Turn } from './skillFight'
import { NewEvent } from './NewEvent'
import { SkillTimeline, type UnderTab } from './SkillTimeline'
import { statusTop } from './drawStatus'
import { StatusLayers } from './StatusLayers'
import { StatusTray } from './StatusTray'
import { Words } from './Words'
import '../../assets/character/character.css'
import './skill-stage.css'

/** What was pressed: its few choices are shown next to it, as they are now. */
export type Pressed = TimelinePick
  | { kind: 'motion' } | { kind: 'aim' } | { kind: 'shot' } | { kind: 'knock' } | { kind: 'target' } | { kind: 'sound' } | { kind: 'status-effect' } | { kind: 'lane'; what: LaneChoice }
interface Open { x: number; y: number; above: boolean; label: string; what: Pressed }
/** A change that would lose something, held until the person says which way. */
interface Asking { next: SkillFile; body: SkillFile; hit: SkillFile }

export type Change = (from: SkillFile, dx: number, dy: number, event: PointerEvent) => SkillFile
export interface PullOptions { click?: () => void; /** The moment of the cast to show meanwhile. */ look?: (now: SkillFile) => number | null; done?: () => void }
export type Pull = (event: ReactPointerEvent, change: Change, options?: PullOptions) => void

const WAYS = [['melee', '때리기'], ['projectile', '쏘기'], ['dash', '돌진'], ['dodge', '피하기'], ['area', '바닥']] as const
const MOUSE = [['MouseLeft', '왼쪽'], ['MouseRight', '오른쪽']] as const
const round = Math.round
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
type Vars = CSSProperties & Record<`--${string}`, string | number>

export interface SkillStageProps {
  findBox?: { close: () => void; agent: () => void }
  onWeight?: (next: SkillFile, timing: MotionTiming) => void
  gameId: string; skill: SkillFile
  /** Null while the values may be changed, else why not. */
  locked: string | null
  /** A skill that cannot be changed as it is: what to do first. `undecided` waits for a way of attacking. */
  old?: { text: string; undecided: boolean; move: (() => void) | null } | null
  onChange: (next: SkillFile) => void
  undo: { can: boolean; run: () => void; canRedo: boolean; redo: () => void }
  onWay: (kind: typeof WAYS[number][0], box?: CombatBox, shotAt?: { x: number; y: number }) => void
  onMotion: (character: string, motion: string) => void
  onRequestMotion?: () => void
  attacker: CharacterView | null; target: CharacterView | null; item: WeaponItem | null
  rows: readonly CharacterRow[]
  view: CombatView
  plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>; sheets: ReadonlyMap<string, string>
  result: PreviewResult; onResult: (result: PreviewResult) => void
  gap: number | null; onGap: (gap: number | null) => void
  onTarget: (name: string) => void
  /** The target's own picture looks left. */
  facesLeft: boolean; onFacesLeft: (left: boolean) => void
  range: { target: RangeTarget; state: RangeState; set: (next: RangeState) => void; onSaved: (character: string, motion: string, boxes: FrameBox[]) => void }
  guide?: SkillPathLink; guideTool?: GuideTool
  /** The scene of 한 번 맞히기, instead of the open floor and its four results. */
  lane?: StageLane
  playhead: Playhead
  sound: { synth: boolean; play: (volume: number) => void; volume: number; attached: SoundAudio; attachedOn: boolean; controls: ReactNode }
  tabs: readonly UnderTab[]
  tag?: string; onWrap?: () => void
  onOpenEffect: (id: string) => void; onOpenSound?: (id: string) => void
  waiting: string | null
  removedMotion?: (onPick: (at: Element) => void) => ReactNode
  /** The game's named statuses, which skills hold each, and why they could not be read. */
  statuses: { named: NamedStatuses; uses: Readonly<Record<string, readonly { id: string; name: string }[]>>; problem: string | null; loaded: boolean }
  onStatus: (change: StatusChange) => void
}

/** Shooting where the mouse points from a key is awkward, so a free mouse button is offered beside it. */
function AimButton({ gameId, character, skill, plays }: { gameId: string; character: string; skill: string; plays: PlayAssetList }) {
  const save = useCharacterGame(gameId, character)
  if (!save.game || save.game.problem) return null
  const plain = plainKeys(availableSkills(plays.skills, character)), keys = save.settings.keys ?? plain
  const on = MOUSE.find(([key]) => keys[key] === skill), free = on ?? MOUSE.find(([key]) => !keys[key])
  if (!free) return null
  return <button type="button" aria-pressed={on !== undefined} onClick={() => save.commit((current) => on ? takeOff(current, plain, skill) : putOnKey(current, plain, free[0], skill))}>
    {on ? `마우스 ${on[1]} 단추로 쏩니다` : `마우스 ${free[1]} 단추로 쏘기`}</button>
}

export function SkillStage(props: SkillStageProps) {
  const { gameId, skill, locked, onChange, undo, attacker, target, item, view, plays, effects, result, gap, playhead, range, sound, lane } = props
  const art = useCharacterArt(attacker), otherArt = useCharacterArt(target)
  const weapon = useHeldWeapon(gameId, item)
  const images = useOwnedBitmaps(props.sheets)
  const room = useRoom(gameId, skill.character)
  const [draft, setDraft] = useState<SkillFile | null>(null)
  const [statusDraft, setStatusDraft] = useState<SkillStatus | null>(null)
  const [overTarget, setOverTarget] = useState(false)
  const [open, setOpen] = useState<Open | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [box, setBox] = useState<string | null>(null)
  const [mode, setMode] = useState<{ kind: 'hurt' } | { kind: 'ground'; frame: number } | { kind: 'layers' } | { kind: 'guide' } | { kind: 'gif'; span: Span; room: boolean } | null>(null)
  const [newEvent, setNewEvent] = useState<number | null>(null)
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const [testAt, setTestAt] = useState<number | null>(null)
  const [playing, setPlaying] = useState(true)
  const [slow, setSlow] = useState(false)
  const [cell, setCell] = useState(DEFAULT_TILE_SIZE)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hurtSave, setHurtSave] = useState<{ busy: boolean; note: string }>({ busy: false, note: '' })
  const root = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), gifCanvas = useRef<HTMLCanvasElement | null>(null)
  /** While something is dragged the cast waits at the moment that shows it. */
  const held = useRef<number | null>(null)
  const [sceneDraft, setSceneDraft] = useState<CombatScene | null>(null), scene = lane ? sceneDraft ?? lane.scene : null
  const lanePicture = lane ? lanePictures(lane) : null, mapBitmap = useSheetBitmap(lanePicture?.map ?? null), propBitmap = useSheetBitmap(lanePicture?.prop ?? null)
  const now = draft ?? skill, side = view === 'side'
  const combat = now.combat ?? DEFAULT_COMBAT, delivery = deliveryOf(now), way = delivery?.kind ?? 'melee'
  const [previewTurn, setPreviewTurn] = useState<Turn>(0)
  const canTurn = !lane && !side && !mode && !!attacker?.directions
  const turn = canTurn ? previewTurn : 0
  const enemy = attacker?.role === 'enemy' || attacker?.role === 'boss'

  useEffect(() => { void window.wb.makerGameSettings(gameId).then(({ tileSize }) => { if (tileSize) setCell(tileSize) }, () => undefined) }, [gameId])
  useLayoutEffect(() => {
    const node = stage.current
    if (!node) return
    const observer = new ResizeObserver(() => setSize({ width: node.clientWidth, height: node.clientHeight }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // ── The cast ──
  const attack = art && (art.all.get(findSkillMotion(attacker?.motions, skill.motion)?.name ?? skill.motion) ?? null)
  const pick = (of: typeof art): Art | null => of && (of.all.get(idleMotion(of.view.motions)?.name ?? '') ?? of.base)
  const idle = pick(art), targetIdle = pick(otherArt)
  const durations = useMemo(() => attack?.ms ?? [100], [attack])
  const usual = useMemo(() => targetReactions(target), [target]), reactions = scene?.reactions ?? usual
  const hurtNow = hurtEdit(range.target, range.state)
  const rules: ArenaRules = useMemo(() => {
    const made = arenaRules(view, scene ?? { ...DEFAULT_SCENE, reactions }, target, item?.combat?.damage)
    return hurtNow && made.idle ? { ...made, idle: { ...made.idle, hurtboxes: hurtNow } } : made
  }, [view, scene, reactions, target, item, hurtNow])
  // Where the target stands and how large all is follow the saved values, so nothing slides under the pointer meanwhile.
  const stood = useMemo(() => gap ?? standing(skill, result, rules, enemy, durations), [gap, skill, result, rules, enemy, durations]), stands = scene ? scene.targetX - scene.attackerX : stood
  const { named } = props.statuses, holds = now.combat?.status
  const status = useMemo(() => statusDraft ?? resolveStatus(now, named) ?? null, [statusDraft, now, named])
  const layerEffects = props.plays.effects.filter(({ effect, layerImages, baked }) => effect && baked && layerImages)
  const lostStatus = props.statuses.loaded && typeof holds === 'string' && !named[holds] ? '이 스킬이 쓰던 상태가 게임에 없습니다. 왼쪽에서 다시 골라 주세요' : null
  const simulate = useCallback((skill: SkillFile) => scene ? runLane(skill, durations, status ? { ...rules, status } : rules, { scene, obstacle: propCollider(scene, lane?.prop ?? null) }) : runFight({ skill, durations, view, rules, gap: stands, result, enemy, pointer, status, stopLimited: target?.role === 'boss' || target?.role === 'player' }), [durations, view, rules, stands, result, enemy, pointer, status, target, scene, lane?.prop])
  const fight = useMemo(() => simulate(now), [simulate, now])
  const starts = useMemo(() => edit.cutStarts(durations), [durations])
  const lead = castLead(now)
  const palettes = useMemo(() => ({ game: attacker?.gamePalette?.swatches, attacker: attacker?.paletteSwatches, target: target?.paletteSwatches }), [attacker, target])
  const cast: Cast | null = useMemo(() => art && otherArt && attack && idle && targetIdle ? { skill: now, durations, view, fight, attack, idle, attacker: art, target: otherArt, targetIdle, reactions,
    weapon, effects, sheets: images, palettes } : null, [now, durations, view, fight, attack, idle, art, otherArt, targetIdle, reactions, weapon, effects, images, palettes])
  // The way looked at is played by the rules too: a body's box does not turn with it. Editing stays on the right.
  const shown = useMemo(() => cast && turn ? { ...cast, fight: runFight({ skill: now, durations, view, rules, gap: stands, result, enemy, pointer, status, stopLimited: target?.role === 'boss' || target?.role === 'player', turn }) } : cast,
    [cast, turn, now, durations, view, rules, stands, result, enemy, pointer, status, target])
  const [comparing, setComparing] = useState(false)
  const tips = useMemo(() => cast && !lane ? weaponCuts(cast) : null, [cast, lane])
  const spots = useMemo(() => cast ? effectSpots(cast) : [], [cast])

  // Undone while its layers are spread: back to the stage.
  useEffect(() => { if (!status) setMode((was) => was?.kind === 'layers' ? null : was) }, [status])

  // ── The picture's size ──
  const far = farthest(skill, enemy)
  const extent: Extent = useMemo(() => {
    const boxes = attackBoxes(skill).map((entry) => entry.box)
    const up = Math.max(24, art?.tall ?? 0, otherArt?.tall ?? 0, ...boxes.map(({ y }) => -y), -edit.muzzleOf(skill).y) + 6
    const down = side ? 0 : Math.max(16, ...boxes.map(({ y, height: deep }) => y + deep), delivery?.kind === 'area' ? delivery.radius : 0)
    const across = Math.max(150, Math.min(far, 280) + 70, Math.min(stands, 420) + (otherArt?.half ?? 20) + 20)
    return { up, down, across, half: art?.half ?? 0 }
  }, [skill, art, otherArt, side, far, stands])
  const from = scene?.attackerX, origin = from ?? HOME
  const camera: Camera = useMemo(() => {
    const { width, height } = size, { up, down, across, half } = extent
    if (from !== undefined) {
      const whole = Math.min((height - 128) / (up + down), width / (COMBAT_WIDTH + 24)), zoom = whole >= 1 ? Math.min(6, Math.floor(whole)) : Math.max(0.2, Math.floor(whole * 20) / 20)
      return { width, height, zoom, floor: round(height - 66 - down * zoom), home: round((width - COMBAT_WIDTH * zoom) / 2 + from * zoom), origin: from }
    }
    if (turn % 2) {
      const zoom = Math.max(0.2, Math.min(6, (height - 134) / (up + across + down), width * 0.4 / Math.max(half, down)))
      return { width, height, zoom, floor: round(turn === 1 ? 68 + up * zoom : height - 66 - down * zoom), home: round(width / 2), origin: HOME }
    }
    const fit = Math.min((height - 128) / (up + down), width * 0.66 / across)
    const zoom = fit >= 1 ? Math.min(6, Math.floor(fit)) : Math.max(0.2, Math.floor(fit * 20) / 20)
    return { width, height, zoom, floor: round(height - 66 - down * zoom), home: round(turn ? width * 0.7 : Math.max(width * 0.3, half * zoom + 20)), origin: HOME }
  }, [size, extent, from, turn])
  const { zoom, floor, home } = camera
  const X = (x: number): number => home + x * zoom, Y = (y: number): number => floor + y * zoom
  const cells = (px: number): number => round(px / cell * 10) / 10

  // ── A part of the cast as a GIF ──
  const gifStops = useMemo(() => {
    const starts = edit.cutStarts(durations)
    return rangeStops(lead, starts, castLength(now, durations) + (now.combat ?? DEFAULT_COMBAT).recoveryMs, endClock(fight, lead))
  }, [now, durations, fight, lead])
  const gif = useMemo(() => {
    if (mode?.kind !== 'gif') return null
    const span = onStops(gifStops, mode.span)
    return { span, times: spanTimes(fight, lead, span), camera: gifCamera(extent, spots, view), room: mode.room ? room : null }
  }, [mode, gifStops, fight, lead, extent, spots, view, room])
  const openGif = (): void => {
    if (mode?.kind === 'gif') { setMode(null); return }
    const recovered = castLength(now, durations) + (now.combat ?? DEFAULT_COMBAT).recoveryMs
    close()
    // A shot lands after the recovery: its hit belongs in the picture.
    setMode({ kind: 'gif', room: true, span: { from: -lead, to: (fight.hitAt ?? 0) >= recovered ? endClock(fight, lead) : recovered } })
    setPlaying(true)
  }

  // ── Time ──
  const cues = useMemo(() => {
    const list: { time: number; run: () => void }[] = []
    if (sound.synth) for (const event of fight.events) if ((event.kind === 'hit' || event.kind === 'block') && !event.replaces?.includes('sound')) list.push({ time: Math.max(0, event.time + now.staging.soundOffset), run: () => sound.play(sound.volume) })
    if (sound.attachedOn) {
      for (const ref of now.sounds ?? []) for (const { event } of combatEffectEvents(now, { ...ref, effect: '', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: false }, fight.events, fight.frames)) list.push({ time: event.time, run: () => sound.attached.play(ref.sound, ref.volume) })
      for (const { feedback, time } of fight.events) if (feedback?.kind === 'sound') list.push({ time, run: () => sound.attached.play(feedback.sound, feedback.volume) })
    }
    return list
  }, [fight, now, sound])
  /** The GIF's own picture, as large as it fits left of its choices. */
  const paintGif = (ctx: CanvasRenderingContext2D, { width, height }: Camera, draw: (ctx: CanvasRenderingContext2D) => void): void => {
    const own = (gifCanvas.current ??= document.createElement('canvas'))
    if (own.width !== width || own.height !== height) { own.width = width; own.height = height }
    const to = own.getContext('2d')
    if (!to) return
    draw(to)
    const wide = size.width - GIF_PANEL, fit = Math.min((wide - 32) / width, (size.height - 32) / height), times = fit >= 1 ? Math.floor(fit) : fit
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, size.width, size.height)
    ctx.imageSmoothingEnabled = times < 1
    ctx.drawImage(own, round((wide - width * times) / 2), round((size.height - height * times) / 2), width * times, height * times)
  }
  /** How far the attacker has gone when the guide line starts. */
  const guideShift = ({ startFrame }: SkillPathLink): number => stateAt(fight.states, timeOfClock(fight, edit.cutStarts(durations)[startFrame] ?? 0)).x - origin
  const end = useMemo(() => cast ? effectsEnd(cast) : fight.length, [cast, fight])
  const paint = useRef<(dt: number) => void>(() => undefined)
  paint.current = (dt) => {
    const ctx = canvas.current?.getContext('2d'), node = root.current
    if ((comparing && !locked) || !ctx || !node || size.width === 0) return
    const dpr = window.devicePixelRatio || 1
    if (ctx.canvas.width !== round(size.width * dpr) || ctx.canvas.height !== round(size.height * dpr)) {
      ctx.canvas.width = round(size.width * dpr)
      ctx.canvas.height = round(size.height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (!cast) {
      if (!props.removedMotion || !idle || !art) return
      drawGround(ctx, camera, cell, 0, scene ? null : room, home / zoom)
      const { frameWidth: w, frameHeight: h } = idle.motion.sheet, scale = zoom * art.scale
      ctx.save()
      ctx.globalAlpha = 0.45
      ctx.imageSmoothingEnabled = scale < 1
      ctx.drawImage(idle.bitmap, 0, 0, w, h, round(home - w * scale / 2), round(floor - idle.feet * scale), w * scale, h * scale)
      ctx.restore()
      return
    }
    let time = playhead.t
    if (held.current !== null) time = timeOfClock(fight, held.current)
    else if (playing && node.querySelector('.ss-still:hover, .ss-still:focus-visible, .cs-pop') === null) {
      const before = time
      time += dt * (slow ? 0.25 : 1)
      for (const cue of cues) if (cue.time > before && cue.time <= time) cue.run()
      const { from, to } = gif?.times ?? { from: 0, to: end }
      if (time >= to || time < from) { time = from; sound.attached.stop(); props.onWrap?.() }
    }
    playhead.t = Math.min(time, end)
    const state = stateAt(fight.states, playhead.t)
    if (gif) paintGif(ctx, gif.camera, (to) => drawGif(to, cast, playhead.t, gif.camera, gif.room, props.facesLeft, room?.flatShadows))
    else {
      drawGround(ctx, camera, cell, 0, scene ? null : room, home / zoom)
      if (lane && scene) drawLane(ctx, scene, lane, { map: mapBitmap, prop: propBitmap }, camera)
      drawFight(ctx, shown ?? cast, playhead.t, camera, { flatShadows: room?.flatShadows, gap: !turn && !mode && !open ? tips?.warn : null, testAt: !turn && (now.combat?.safe || now.combat?.guard) ? test : null, targetLeft: props.facesLeft, hide: lane && { ranges: !lane.show.ranges, effects: !lane.show.effects } })
    }
    if (props.guide && !gif) drawGuide(ctx, props.guide, durations, clockOf(state, lead), camera, guideShift(props.guide))
    playhead.publish()
    node.style.setProperty('--go', `${round((state.x - origin) * zoom)}px`)
    node.style.setProperty('--at', String(status ? clockPast(fight, state, lead) : clockOf(state, lead)))
    const clock = clockOf(state, lead), frame = String(edit.cutAt(durations, clock))
    if (node.dataset.frame !== frame) {
      node.dataset.frame = frame
      showsCut.current(Number(frame))
    }
    for (const entry of node.querySelectorAll<HTMLElement>('[data-box-end]')) {
      entry.toggleAttribute('data-live', clock >= Number(entry.dataset.boxStart) && clock < Number(entry.dataset.boxEnd))
    }
  }
  useEffect(() => {
    let id = 0, last = performance.now()
    const tick = (at: number): void => {
      paint.current(Math.min(50, at - last))
      last = at
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
  useEffect(() => { delete root.current?.dataset.frame }, [now])
  useEffect(() => {
    playhead.describe = (time) => String(Math.floor(time / 33))
    return () => { playhead.describe = () => '' }
  }, [playhead])
  // The proposal of the cut on the stage is the one shown and resized.
  const proposing = useBoxProposal(), showsCut = useRef<(frame: number) => void>(() => undefined)
  showsCut.current = (frame) => { if (proposing && range.state.frame !== frame) range.set({ ...range.state, frame }) }
  useEffect(() => { if (proposing) showsCut.current(Number(root.current?.dataset.frame ?? 0)) }, [proposing])
  useEffect(() => { if (!playing) sound.attached.stop() }, [playing, sound.attached])
  const go = (time: number): void => { setPlaying(false); playhead.t = time }
  const seek = (clock: number): void => go(timeOfClock(fight, clock))

  // ── Changing ──
  const put = (next: SkillFile): void => {
    if (skill.hitFrame !== next.hitFrame && next.effects.some(ref => ref.peak)) {
      next = alignPeaks(next, effects, simulate(next), durations.length).skill
    }
    const lost = lostTouch(skill, next)
    if (lost) { setOpen(null); setAsking(lost); return }
    onChange(next)
  }
  const change = (next: (now: SkillFile) => SkillFile): void => { if (!locked) put(next(skill)) }
  /** Something being dragged: the picture follows, and it is saved once, when it is let go. */
  const pull: Pull = (event, make, { click, look, done } = {}) => {
    if (locked) return
    const from = skill
    let next = from
    drag(event, {
      click,
      move: (dx, dy, at) => {
        setOpen(null)
        next = make(from, dx, dy, at)
        held.current = look?.(next) ?? held.current ?? clockOf(stateAt(fight.states, playhead.t), lead)
        setDraft(next)
      },
      end: (_at, cancelled) => { held.current = null; setDraft(null); done?.(); if (!cancelled && next !== from) put(next) }
    })
  }
  const putStatus = (make: (now: SkillFile) => StatusChange): void => {
    if (locked) return
    close()
    props.onStatus(make(skill))
    // Straight to the hit, so what was put on is seen at once.
    if (result !== 'hit') { props.onGap(null); props.onResult('hit') }
    playhead.t = Math.max(0, timeOfClock(fight, fight.hitAt ?? edit.cutStarts(durations)[Math.min(skill.hitFrame, durations.length - 1)]) - 250)
    setPlaying(true)
  }
  const changeStatus = (make: (now: SkillStatus) => SkillStatus): void => { if (!locked) props.onStatus(editStatus(skill, named, make)) }
  const pullStatus = (event: ReactPointerEvent, make: (from: SkillStatus, dx: number, dy: number) => SkillStatus, click?: () => void, look?: number): void => {
    const from = resolveStatus(skill, named)
    if (locked || !from) return
    let next = from
    drag(event, { click, move: (dx, dy) => { setOpen(null); next = make(from, dx, dy); held.current = look ?? null; setStatusDraft(next) },
      end: (_at, cancelled) => { held.current = null; setStatusDraft(null); if (!cancelled && next !== from) changeStatus(() => next) } })
  }
  /** Something of the scene being pulled: the fight follows, and it is one step back when it is let go. */
  const pullScene = (event: ReactPointerEvent, make: (from: CombatScene, dx: number, dy: number) => Partial<CombatScene>, click?: () => void): void => {
    if (!lane) return
    const was = lane.scene
    let next: Partial<CombatScene> | null = null
    drag(event, { click, move: (dx, dy) => { setOpen(null); next = make(was, dx / zoom, dy / zoom); setSceneDraft({ ...was, ...next }) },
      end: (_at, cancelled) => { setSceneDraft(null); if (!cancelled && next) lane.change(next) } })
  }
  const editGuide = (startFrame: number): void => { seek(edit.cutStarts(durations)[Math.min(startFrame, durations.length - 1)]); setMode({ kind: 'guide' }) }
  const press = (what: Pressed, label: string, at: Element | { x: number; y: number }, above = true): void => {
    if (locked && !['sound', 'guide', 'lane', 'target'].includes(what.kind)) return
    if (what.kind === 'guide') {
      if (!props.guideTool) return
      props.guideTool.look()
      if (props.guideTool.link && mode?.kind !== 'guide') { close(); editGuide(props.guideTool.link.startFrame); return }
    }
    const spot = at instanceof Element ? at.getBoundingClientRect() : null
    const area = stage.current?.getBoundingClientRect()
    if ((what.kind === 'box' || what.kind === 'knock') && area && area.width >= 1160) {
      setOpen({ what, label, above: false, x: area.right - 294, y: area.top + area.height / 3 })
      return
    }
    if (what.kind === 'knock' && area) {
      setOpen({ what, label, above: false, x: area.right, y: area.top + floor + 60 })
      return
    }
    setOpen({ what, label, above, x: spot ? spot.left + spot.width / 2 : (at as { x: number }).x, y: spot ? above ? spot.top - 8 : spot.bottom + 8 : (at as { y: number }).y })
  }
  const close = useCallback(() => { setOpen(null); setAsking(null) }, [])
  const act = (text: ReactNode, run: () => void, pressed?: boolean): ReactNode => <button type="button" aria-pressed={pressed} onClick={() => { close(); run() }}>{text}</button>
  const keep = (text: ReactNode, run: () => void, pressed?: boolean): ReactNode => <button type="button" aria-pressed={pressed} onClick={run}>{text}</button>

  const knob = (key: string, x: number, y: number, label: string, make: Change, step: (now: SkillFile, dx: number, dy: number) => SkillFile, more: PullOptions & { className?: string; cursor?: string } = {}): ReactNode =>
    <button key={key} type="button" className={`ss-knob ${more.className ?? ''}`} data-knob={key} aria-label={label} style={{ left: x, top: y, cursor: more.cursor }}
      onPointerDown={(event) => pull(event, make, more)} onClick={(event) => { if (event.detail === 0) more.click?.() }} onKeyDown={arrowKeys((dx, dy) => change((from) => step(from, dx, dy)))} />
  const number = (key: string, x: number, y: number, text: string, value: number, label: string, set: (value: number) => void): ReactNode =>
    <span key={key} className="ss-num" style={{ left: x, top: y }}><StageNumber text={text} value={value} label={label} onValue={(next) => { if (!locked) set(next) }} /></span>

  // ── Boxes ──
  const boxes = attackBoxes(now), many = boxes.length > 1
  const movementOnly = way === 'dash' && !boxes.length
  const selectedWay = movementOnly && now.combat?.safe ? 'dodge' : way
  const byBox = way === 'melee' || way === 'dash'
  const selected = many ? box : boxes[0]?.id
  const boxLook = (entry: AttackBox) => (next: SkillFile): number => {
    const live = attackBoxes(next).find(({ id }) => id === entry.id) ?? entry
    return edit.cutStarts(durations)[live.from] + (way === 'dash' ? 0 : 1)
  }
  const reshape = (entry: AttackBox, cx: number, cy: number) => (from: SkillFile, dx: number, dy: number): SkillFile => {
    const { x, y, width, height } = attackBoxes(from).find(({ id }) => id === entry.id)!.box
    const w = cx ? Math.max(4, width + dx) : Math.max(4, width - dx), h = cy ? Math.max(4, height + dy) : Math.max(4, height - dy)
    return edit.setBox(from, entry.id, { ...entry.box, x: cx ? x : x + width - w, y: cy ? y : y + height - h, width: w, height: h })
  }
  const shift = (entry: AttackBox) => (from: SkillFile, dx: number, dy: number): SkillFile => {
    const kept = attackBoxes(from).find(({ id }) => id === entry.id)!.box
    return edit.setBox(from, entry.id, { ...kept, x: kept.x + dx, y: kept.y + dy })
  }
  const pressBox = (entry: AttackBox, at: Element, index: number): void => { setBox(entry.id); press({ kind: 'box', id: entry.id }, `때리는 상자 ${index + 1}`, at) }
  const cutBox = (id: string): void => change((from) => edit.removeBox(from, id))
  const boxLayer = byBox && <><div className="ss-moving">
    {boxes.map((entry, index) => {
      const { x, y, width, height } = entry.box, on = entry.id === selected, name = many ? `때리는 상자 ${index + 1}` : '때리는 상자'
      return <div key={entry.id}>
        <button type="button" className="ss-box ss-still" data-on={on || undefined} data-box={entry.id} data-from={entry.from} data-to={entry.to} data-box-start={starts[entry.from]} data-box-end={boxEnd(entry, starts)} aria-label={name}
          style={{ left: X(x), top: Y(y), width: width * zoom, height: height * zoom, zIndex: on ? 3 : 2 }}
          onPointerDown={(event) => { const node = event.currentTarget; pull(event, (from, dx, dy) => shift(entry)(from, round(dx / zoom), round(dy / zoom)), { look: boxLook(entry), click: () => pressBox(entry, node, index) }) }}
          onClick={(event) => { if (event.detail === 0) pressBox(entry, event.currentTarget, index) }}
          onKeyDown={(event) => {
            if (event.key === 'Delete' || event.key === 'Backspace') { cutBox(entry.id); return }
            arrowKeys((dx, dy) => change((from) => shift(entry)(from, dx, dy)))(event)
          }}>{many && <i>{index + 1}</i>}</button>
        {on && way === 'melee' && <span className="ss-text" style={{ left: X(x + width / 2), top: Y(y) - 24 }}>{cells(x + width)}칸까지</span>}
      </div>
    })}
  </div>
  {/* Over the target's hit points: where the two meet, a covered corner could not be pulled. */}
  <div className="ss-moving ss-corners">{boxes.filter(({ id }) => id === selected).map((entry) => {
    const { x, y, width, height } = entry.box, name = many ? `때리는 상자 ${boxes.indexOf(entry) + 1}` : '때리는 상자'
    return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([cx, cy]) => knob(`corner-${cx}${cy}`, X(x + cx * width), Y(y + cy * height), `${name} ${cy ? '아래' : '위'} ${cx ? '오른쪽' : '왼쪽'} 모서리`,
      (from, dx, dy) => reshape(entry, cx, cy)(from, round(dx / zoom), round(dy / zoom)), reshape(entry, cx, cy), { cursor: cx === cy ? 'nwse-resize' : 'nesw-resize', look: boxLook(entry), className: 'ss-still ss-corner' }))
  })}</div></>

  // ── Shots, ground, dash ──
  const muzzle = edit.muzzleOf(now), mx = X(muzzle.x), my = Y(muzzle.y), shots = shotsOf(now)
  const moveMuzzle = (from: SkillFile, dx: number, dy: number): SkillFile => { const at = edit.muzzleOf(from); return edit.setMuzzle(from, at.x + dx, side ? Math.min(0, at.y + dy) : at.y + dy) }
  const startClock = edit.cutStarts(durations)[now.activeStart] ?? 0
  const atStart = (next: SkillFile): number => (edit.cutStarts(durations)[next.activeStart] ?? 0) + 1
  /** Where a shot of the lane is aimed: a set way ahead, whatever it would aim at in the game. */
  const laneAim = scene && now.combat?.aim === 'mouse' ? { x: fight.scene.aim.x - scene.attackerX, y: 0 } : null
  const shotLayer = (): ReactNode => {
    if (delivery?.kind !== 'projectile') return null
    const mouse = scene ? laneAim : mouseOf(now, view, stands, enemy, pointer), height = side ? 0 : now.combat?.shotHeight ?? 0
    const base = mouse ? Math.atan2(mouse.y - muzzle.y, mouse.x - muzzle.x) : 0
    const reach = delivery.speed * delivery.lifetimeMs / 1000, line = Math.max(60, Math.min(reach * zoom, size.width - mx - 130))
    const at = (angle: number, long: number): [number, number] => [mx + Math.cos(angle) * long, my + Math.sin(angle) * long]
    const angles = Array.from({ length: shots.count }, (_, index) => base + shotAngle(index, shots) * Math.PI / 180)
    const half = shots.spreadDeg * Math.PI / 360, near = Math.min(line * 0.7, 170)
    const fan = at(base - half, near), plus = at(base, near * 0.55), ball = at(base, near), end = at(base, line)
    const perPx = reach / line, arrow = Math.max(26, delivery.speed * 0.45)
    const more = (from: SkillFile, by: number): SkillFile => edit.setShots(from, { count: shotsOf(from).count + by })
    const turn = (from: SkillFile, by: number): SkillFile => edit.setShots(from, { spreadDeg: shotsOf(from).spreadDeg + by })
    return <>
      <svg className="ss-rays" aria-hidden="true">
        {shots.count > 1 && shots.spreadDeg > 0 && <path className="ss-wedge" d={`M${mx},${my}L${at(base - half, line)}A${line},${line} 0 ${shots.spreadDeg > 180 ? 1 : 0} 1 ${at(base + half, line)}Z`} />}
        {angles.map((angle, index) => <path key={index} d={`M${mx},${my}L${at(angle, line)}`} />)}
        {height > 0 && <path className="ss-lift" d={`M${mx},${my}V${my - height * zoom}`} />}
      </svg>
      {knob('muzzle', mx, my, '탄이 나오는 자리', (from, dx, dy) => moveMuzzle(from, dx / zoom, dy / zoom), moveMuzzle, { look: atStart, click: () => press({ kind: 'aim' }, '겨누는 곳', { x: stageLeft() + mx, y: stageTop() + my - 16 }) })}
      {!side && knob('lift', mx, my - height * zoom - 26, `탄 높이 ${height}px`, (from, _dx, dy) => edit.setShotHeight(from, (from.combat?.shotHeight ?? 0) - dy / zoom), (from, dx, dy) => edit.setShotHeight(from, (from.combat?.shotHeight ?? 0) + (dx || -dy)), { className: 'ss-up', cursor: 'ns-resize' })}
      {!side && height > 0 && number('lift-n', mx + 14, my - height * zoom - 38, `높이 ${height}px`, height, '탄 높이', (value) => change((from) => edit.setShotHeight(from, value)))}
      <button type="button" className="ss-ball" aria-label="탄 크기와 그림" style={{ left: ball[0], top: ball[1], width: delivery.radius * 2 * zoom, height: delivery.radius * 2 * zoom }}
        onPointerDown={(event) => { const node = event.currentTarget; pull(event, (from, dx, dy) => edit.setDelivery(from, { radius: clamp(round((deliveryOf(from)?.radius ?? 4) + (dx - dy) / 2 / zoom), 1, 120) }), { click: () => press({ kind: 'shot' }, '탄', node) }) }}
        onClick={(event) => { if (event.detail === 0) press({ kind: 'shot' }, '탄', event.currentTarget) }}
        onKeyDown={arrowKeys((dx, dy) => change((from) => edit.setDelivery(from, { radius: clamp((deliveryOf(from)?.radius ?? 4) + (dx || -dy), 1, 120) })))} />
      <button type="button" className="ss-plus" aria-label={`${shots.count}발, 끌어서 늘리기`} title="누르거나 위로 끌면 늘어납니다" style={{ left: plus[0], top: plus[1] }}
        onPointerDown={(event) => pull(event, (from, dx, dy) => more(from, round((dx - dy) / 24)), { click: () => change((from) => more(from, 1)) })}
        onClick={(event) => { if (event.detail === 0) change((from) => more(from, 1)) }} onKeyDown={arrowKeys((dx, dy) => change((from) => more(from, dx || -dy)))}>＋</button>
      {number('count-n', plus[0] + 16, plus[1] - 32, `${shots.count}발`, shots.count, '발 수', (count) => change((from) => edit.setShots(from, { count })))}
      {shots.count > 1 && knob('fan', fan[0], fan[1] - (shots.spreadDeg ? 0 : 22), '부채꼴 각도', (from, _dx, _dy, event) => {
        const angle = Math.atan2(event.clientY - stageTop() - my, event.clientX - stageLeft() - mx) - base
        return edit.setShots(from, { spreadDeg: round(Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 360 / Math.PI / 5) * 5 })
      }, (from, dx, dy) => turn(from, (dx || -dy) * 5))}
      {shots.count > 1 && number('fan-n', fan[0] + 14, fan[1] - (shots.spreadDeg ? 26 : 48), `${shots.spreadDeg}°`, shots.spreadDeg, '부채꼴 각도', (spreadDeg) => change((from) => edit.setShots(from, { spreadDeg })))}
      {knob('range', end[0], end[1], '닿는 거리', (from, dx) => edit.setShotRange(from, (line + dx) * perPx), (from, dx, dy) => edit.setShotRange(from, reach + (dx || -dy) * cell / 2), { cursor: 'ew-resize' })}
      {number('range-n', end[0] - 34, end[1] + 14, `${cells(reach)}칸 날아감`, cells(reach), '날아가는 칸 수', (value) => change((from) => edit.setShotRange(from, value * cell)))}
      {strip('speed', mx, floor + 8, arrow, '탄 빠르기', '#ffb35c', (from, dx) => edit.setShotSpeed(from, (deliveryOf(from)?.speed ?? 160) + dx / 0.45), (from, by) => edit.setShotSpeed(from, (deliveryOf(from)?.speed ?? 160) + by * 10))}
      {number('speed-n', mx + arrow + 8, floor + 8, `1초에 ${cells(delivery.speed)}칸`, cells(delivery.speed), '1초에 날아가는 칸 수', (value) => change((from) => edit.setShotSpeed(from, value * cell)))}
    </>
  }
  const strip = (key: string, left: number, top: number, width: number, label: string, color: string, make: (from: SkillFile, dx: number) => SkillFile, step: (from: SkillFile, by: number) => SkillFile, more: PullOptions = {}): ReactNode =>
    <button type="button" className="ss-arrow" data-knob={key} aria-label={label} style={{ left, top, width, color }}
      onPointerDown={(event) => pull(event, (from, dx) => make(from, dx), more)} onClick={(event) => { if (event.detail === 0) more.click?.() }} onKeyDown={arrowKeys((dx, dy) => change((from) => step(from, dx || -dy)))} />
  const dashTo = (from: SkillFile, px: number): SkillFile => edit.setCombat(from, { dashDistance: clamp(round(px), 1, 256) })
  const dashLayer = way === 'dash' && <>
    {strip('dash', X(0), floor + 8, Math.max(26, combat.dashDistance * zoom), '돌진 거리', '#8fd0ff', (from, dx) => dashTo(from, (from.combat?.dashDistance ?? 48) + dx / zoom), (from, by) => dashTo(from, (from.combat?.dashDistance ?? 48) + by),
      { look: (next) => startClock + (next.combat?.dashMs ?? 180) })}
    {number('dash-n', X(combat.dashDistance) + 10, floor + 8, `${cells(combat.dashDistance)}칸 돌진`, cells(combat.dashDistance), '돌진하는 칸 수', (value) => change((from) => dashTo(from, value * cell)))}
  </>
  const areaAt = delivery?.origin ? muzzle : { x: scene ? fight.scene.aim.x - scene.attackerX : enemy ? stands : 16, y: 0 }
  const moveArea = (from: SkillFile, dx: number, dy: number): SkillFile => {
    const at = deliveryOf(from)?.origin ? edit.muzzleOf(from) : areaAt
    return edit.setMuzzle(from, at.x + dx, side ? at.y : at.y + dy)
  }
  const widen = (from: SkillFile, by: number): SkillFile => edit.setDelivery(from, { radius: clamp(round((deliveryOf(from)?.radius ?? 20) + by), 1, 120) })
  const areaLayer = delivery?.kind === 'area' && <>
    <button type="button" className="ss-area" aria-label="바닥 범위" style={{ left: X(areaAt.x), top: Y(areaAt.y), width: delivery.radius * 2 * zoom, height: delivery.radius * 2 * zoom }}
      onPointerDown={(event) => { const node = event.currentTarget; pull(event, (from, dx, dy) => moveArea(from, round(dx / zoom), round(dy / zoom)), { look: atStart, click: () => press({ kind: 'shot' }, '바닥 범위', node) }) }}
      onClick={(event) => { if (event.detail === 0) press({ kind: 'shot' }, '바닥 범위', event.currentTarget) }} onKeyDown={arrowKeys((dx, dy) => change((from) => moveArea(from, dx, dy)))} />
    {knob('radius', X(areaAt.x + delivery.radius), Y(areaAt.y), '바닥 범위 넓이', (from, dx) => widen(from, dx / zoom), (from, dx, dy) => widen(from, dx || -dy), { cursor: 'ew-resize', look: atStart })}
    {number('radius-n', X(areaAt.x + delivery.radius) + 14, Y(areaAt.y) - 10, `반지름 ${cells(delivery.radius)}칸`, cells(delivery.radius), '바닥 범위 반지름 칸 수', (value) => change((from) => edit.setDelivery(from, { radius: clamp(round(value * cell), 1, 120) })))}
  </>

  // ── Effects on the picture ──
  const moveEffect = (key: string) => (from: SkillFile, dx: number, dy: number): SkillFile => onEffect(from, key, (ref) => ({ offsetX: clamp(ref.offsetX + dx, -edit.EFFECT_OFFSET, edit.EFFECT_OFFSET), offsetY: clamp(ref.offsetY + dy, -edit.EFFECT_OFFSET, edit.EFFECT_OFFSET) }))
  const growEffect = (key: string, by: number) => (from: SkillFile): SkillFile => onEffect(from, key, (ref) => ({ scale: clamp(round((ref.scale + by) * 20) / 20, 0.25, 4) }))
  const pickOf = (key: string): Pressed => key.startsWith('piece:') ? { kind: 'piece', index: Number(key.slice(6)) } : { kind: 'effect', index: Number(key.slice(7)) }
  const effectLayer = spots.map(({ key, name, x, y, box: rect, time }) => {
    const left = X(x - origin + rect.x), top = floor + (y - FLOOR + rect.y) * zoom, width = rect.width * zoom, height = rect.height * zoom
    const chosen = open !== null && 'index' in open.what && key === `${open.what.kind}:${open.what.index}`
    const look = (): number => (stateAt(fight.states, time).clock ?? 0) + 40
    return <div key={key}>
      <button type="button" className="ss-effect" data-on={chosen || undefined} data-spot={key} aria-label={`${name} 자리`} style={{ left, top, width, height }}
        onPointerDown={(event) => { const node = event.currentTarget; pull(event, (from, dx, dy) => moveEffect(key)(from, round(dx / zoom), round(dy / zoom)), { look, click: () => press(pickOf(key), name, node) }) }}
        onClick={(event) => { if (event.detail === 0) press(pickOf(key), name, event.currentTarget) }}
        onKeyDown={arrowKeys((dx, dy) => change((from) => moveEffect(key)(from, dx, dy)))} />
      {knob(`grow-${key}`, left + width, top + height, `${name} 크기`, (from, dx, dy) => growEffect(key, (dx + dy) / Math.max(40, width + height) * 2)(from), (from, dx, dy) => growEffect(key, (dx || -dy) * 0.05)(from), { className: 'ss-grow', cursor: 'nwse-resize', look })}
    </div>
  })

  // ── The one who is hit ──
  const maxHp = fight.maxHp, bar = Math.max(74, Math.min(150, maxHp <= 20 ? maxHp * 14 : 150)), dealt = Math.min(maxHp, now.damage), tx = X(stands)
  const perDamage = bar / maxHp, armed = itemDamage(now.damage, item?.combat?.damage), add = item?.combat?.damage?.add ?? 0
  const launch = combat.launch
  const knock = now.staging.knockback, wide = Math.max(zoom, 2)
  const setKnock = (from: SkillFile, px: number): SkillFile => ({ ...from, staging: { ...from.staging, knockback: clamp(round(px), 0, 40) } })
  const hits = byBox ? boxes.length > 0 : true
  const tall = otherArt?.tall ?? 40, targetTop = Y(-tall)
  // The smaller of the target and the attack's box is on top, so both can be pressed where they meet.
  const small = byBox && boxes.some(({ box: { width, height } }) => width * height > tall * tall * 0.6)
  const targetLayer = <>
    <button type="button" className="ss-target" data-hot={overTarget || undefined} aria-label={`맞는 쪽 ${range.target.title}`} style={{ left: tx, top: floor, width: tall * 0.6 * zoom, height: tall * zoom, zIndex: small ? 4 : undefined }}
      onPointerDown={(event) => {
        const node = event.currentTarget
        if (lane) { pullScene(event, (from, dx) => onLane('targetX', from.targetX + dx), () => press({ kind: 'target' }, '맞는 쪽', node)); return }
        drag(event, { move: (dx) => props.onGap(clamp(round(stands + dx / zoom), -40, round((size.width - home - 20) / zoom))), click: () => press({ kind: 'target' }, '맞는 쪽', node) })
      }}
      onClick={(event) => { if (event.detail === 0) press({ kind: 'target' }, '맞는 쪽', event.currentTarget) }} onKeyDown={arrowKeys((dx) => lane ? lane.change(onLane('targetX', lane.scene.targetX + dx)) : props.onGap(stands + dx))} />
    {hits && <div className="ss-hp" style={{ left: tx, top: targetTop - 8 }}>
      <span className="ss-bar" style={{ width: bar, '--lost': `${dealt * perDamage}px` } as Vars} />
      <button type="button" className="ss-knob ss-damage" aria-label={`피해 ${now.damage}`} style={{ left: bar - dealt * perDamage, cursor: 'ew-resize' }}
        onPointerDown={(event) => pull(event, (from, dx) => edit.setDamage(from, null, from.damage - dx / Math.min(14, perDamage) * Math.max(1, from.damage / 20)))}
        onKeyDown={arrowKeys((dx, dy) => change((from) => edit.setDamage(from, null, from.damage - (dx || dy))))} />
      <StageNumber text={`피해 ${now.damage}`} value={now.damage} label="피해" onValue={(damage) => change((from) => edit.setDamage(from, null, damage))} />
      {lane && scene && <span className="ss-lane-hp"><button type="button" className="ss-hp-pull" data-knob="hp" aria-label={`체력 ${scene.targetHp}`} title="옆으로 끌면 바뀝니다"
        onPointerDown={(event) => pullScene(event, (from, dx) => ({ targetHp: clamp(round(from.targetHp + dx * zoom * Math.max(1, from.targetHp / 60) / 3), 1, 9999) }))}
        onKeyDown={arrowKeys((dx, dy) => lane.change({ targetHp: clamp(lane.scene.targetHp + (dx || -dy), 1, 9999) }))}>↔</button>
        <StageNumber text={`체력 ${scene.targetHp}`} value={scene.targetHp} label="맞는 쪽 체력" onValue={(value) => lane.change({ targetHp: clamp(round(value), 1, 9999) })} /></span>}
      {item && armed !== now.damage && <span className="ss-armed" title={`${now.damage} × ${item.combat?.damage?.multiply ?? 1} ${add < 0 ? '−' : '+'} ${Math.abs(add)}`}>{item.displayName ?? item.name}로 {armed}</span>}
    </div>}
    {hits && launch && <button className="ss-num" style={{ left: tx, top: floor + 32 }} type="button"
      onClick={() => press({ kind: 'knock' }, '맞은 적 날리기', { x: stageLeft() + tx, y: stageTop() + floor + 26 })}>
      날리기 · {launch.speed}px/초
    </button>}
    {hits && !launch && <>
      {strip('knock', tx, floor + 32, Math.max(24, knock * wide), '밀리는 거리', '#ffffff', (from, dx) => setKnock(from, from.staging.knockback + dx / wide), (from, by) => setKnock(from, from.staging.knockback + by),
        { click: () => press({ kind: 'knock' }, '밀림과 날리기', { x: stageLeft() + tx + 20, y: stageTop() + floor + 26 }) })}
      {number('knock-n', tx + Math.max(24, knock * wide) + 8, floor + 32, scene?.resistance ? `${knock}px 중 ${round(knock * (1 - scene.resistance / 100))}px 밀림` : `${knock}px 밀림`, knock, '밀리는 거리 px', (value) => change((from) => setKnock(from, value)))}
    </>}
  </>

  // How far up the status covers: only the grip beside the picture is held, so the body still slides.
  const coverLayer = (): ReactNode => {
    const art = targetIdle && statusArt(targetIdle)
    if (!status || !art || !targetIdle || !otherArt || fight.outcome !== 'hit') return null
    const middleOf = art.frameWidth / 2, { x0, x1 } = targetIdle.box, half = Math.max(12, props.facesLeft ? x1 - middleOf : middleOf - x0) * otherArt.scale * zoom, back = tall * 0.35 * zoom
    const top = floor - statusTop(art, 0, status.cover) * otherArt.scale * zoom, whole = Math.max(1, statusTop(art, 0, 100) * otherArt.scale * zoom)
    const left = Math.min(tx + half + 6, size.width - 96), shown = (fight.hitAt ?? 0) + Math.min(700, status.ms / 2)
    return <div style={{ color: statusRamp(status)[3] }}>
      <i className="ss-cover" style={{ left: tx - back, top: top - 1, width: Math.max(0, left - tx + back) }} />
      <span className="ss-cover-grip" style={{ left, top }}>
        <button type="button" data-knob="cover" aria-label={`상태가 덮는 높이 ${status.cover}%`} onPointerDown={(event) => pullStatus(event, (from, _dx, dy) => setCover(from, from.cover - dy / whole * 100), undefined, shown)}
          onKeyDown={arrowKeys((dx, dy) => changeStatus((from) => setCover(from, from.cover + (dx || -dy))))} />
        <StageNumber text={`${status.cover}%`} value={status.cover} label="상태가 덮는 높이 %" onValue={(value) => changeStatus((from) => setCover(from, value))} />
      </span></div>
  }

  // ── Hurt boxes and the ground point ──
  /** The box of the scene, which only counts for a target without boxes of its own. */
  const sceneHurt = scene && side && !rules.idle?.hurtboxes ? scene.hurtbox : null
  const hurtBoxes = mode?.kind === 'hurt' && !lane && !range.target.only ? hurtList(range.target, range.state, view).boxes : []
  const sceneBox = ({ x, y, width, height }: CombatBox): Partial<CombatScene> => ({ hurtbox: { x: clamp(x, -256, 256), y: clamp(y, -256, 256), width: clamp(width, 1, 256), height: clamp(height, 1, 256) } })
  const setHurt = (id: string, next: FrameBox['box']): void => range.set(withHurtEdit(range.state, range.target, hurtList(range.target, range.state, view).boxes.map((entry) => entry.id === id ? { ...entry, box: next } : entry)))
  const saveHurt = async (): Promise<void> => {
    const { target: whom, state } = range, boxesNow = hurtEdit(whom, state)
    if (!boxesNow || !whom.motion) return
    setHurtSave({ busy: true, note: '' })
    const saved = await window.wb.saveHurtboxes(gameId, whom.character, whom.motion.name, boxesNow).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
    setHurtSave({ busy: false, note: saved.ok ? '' : `저장 못 함 · ${saved.message}` })
    if (!saved.ok) return
    range.set(withHurtEdit(state, whom, null))
    range.onSaved(whom.character, whom.motion.name, boxesNow)
    setMode(null)
  }
  const sceneHurtLayer = lane && sceneHurt && <div>
    <button type="button" className="ss-hurt" aria-label="맞는 범위" style={{ left: X(stands - sceneHurt.x - sceneHurt.width), top: Y(sceneHurt.y), width: sceneHurt.width * zoom, height: sceneHurt.height * zoom }}
      onPointerDown={(event) => pullScene(event, ({ hurtbox }, dx, dy) => sceneBox({ ...hurtbox, x: round(hurtbox.x - dx), y: round(hurtbox.y + dy) }))} onKeyDown={arrowKeys((dx, dy) => lane.change(sceneBox({ ...sceneHurt, x: sceneHurt.x - dx, y: sceneHurt.y + dy })))} />
    <button type="button" className="ss-knob ss-corner" aria-label="맞는 범위 모서리" style={{ left: X(stands - sceneHurt.x), top: Y(sceneHurt.y + sceneHurt.height), cursor: 'nwse-resize' }}
      onPointerDown={(event) => pullScene(event, ({ hurtbox }, dx, dy) => { const width = Math.max(4, round(hurtbox.width + dx)); return sceneBox({ x: hurtbox.x - (width - hurtbox.width), y: hurtbox.y, width, height: Math.max(4, round(hurtbox.height + dy)) }) })}
      onKeyDown={arrowKeys((dx, dy) => lane.change(sceneBox({ x: sceneHurt.x - dx, y: sceneHurt.y, width: sceneHurt.width + dx, height: sceneHurt.height + dy })))} />
  </div>
  const hurtLayer = sceneHurtLayer || hurtBoxes.map(({ id, box: own }) => {
    // The target looks back at the attacker, so its own forward is to the left here (and from above its right is up).
    // One that does not turn lies as it is saved.
    const stays = !side && own.turn === false
    const left = stays ? stands + own.x : stands - own.x - own.width, top = side || stays ? own.y : -own.y - own.height
    const move = (dx: number, dy: number): void => setHurt(id, { ...own, x: own.x + (stays ? dx : -dx), y: own.y + (side || stays ? dy : -dy) })
    const grow = (dx: number, dy: number): void => { const width = Math.max(4, own.width + dx), height = Math.max(4, own.height + dy); setHurt(id, { ...own, x: stays ? own.x : own.x - (width - own.width), y: side || stays ? own.y : own.y - (height - own.height), width, height }) }
    return <div key={id}>
      <button type="button" className="ss-hurt" aria-label="맞는 범위" style={{ left: X(left), top: Y(top), width: own.width * zoom, height: own.height * zoom }}
        onPointerDown={(event) => drag(event, { move: (dx, dy) => move(round(dx / zoom), round(dy / zoom)) })} onKeyDown={arrowKeys(move)} />
      <button type="button" className="ss-knob ss-corner" aria-label="맞는 범위 모서리" style={{ left: X(left + own.width), top: Y(top + own.height), cursor: 'nwse-resize' }}
        onPointerDown={(event) => drag(event, { move: (dx, dy) => grow(round(dx / zoom), round(dy / zoom)) })} onKeyDown={arrowKeys(grow)} />
    </div>
  })
  const ground = mode?.kind === 'ground' ? groundAt(now, mode.frame) : null
  const moveGround = (frame: number) => (from: SkillFile, dx: number, dy: number): SkillFile => { const at = groundAt(from, frame); return { ...from, anchors: setGround(from, { frame, x: clamp(at.x + dx, -256, 256), y: clamp(at.y + dy, -256, 256) }) } }

  const stageLeft = (): number => stage.current?.getBoundingClientRect().left ?? 0
  const stageTop = (): number => stage.current?.getBoundingClientRect().top ?? 0
  const firstHit = Math.min(...boxes.map(({ from }) => from))
  const bodyBoxes = !side && byBox && !locked ? boxes.filter((entry) => drawnAtBodyHeight(entry.box)) : []
  const canSuggest = !props.removedMotion && byBox && boxes.length > 0 && !locked && !mode && !open && !props.old && !bodyBoxes.length
  const fitted = canSuggest && !enemy && !draft && attack?.motion.frameIntents?.some(note => note.intent.includes('타격'))
    ? edit.fitAttackTiming(skill, durations) : null
  const bodyHurt = !side && hurtBoxes.some((entry) => drawnAtBodyHeight(entry.box))

  // ── What was pressed ──
  const motions = (attacker?.motions ?? []).filter((motion) => !motion.unregistered && !motion.dir)
  /** Following the pointer everywhere would turn the handles away from it, so the stage aims only when pressed. */
  const aimAt = ({ clientX, clientY }: { clientX: number; clientY: number }): void =>
    setPointer({ x: round((clientX - stageLeft() - home) / zoom), y: round((clientY - stageTop() - floor) / zoom + (side ? 0 : now.combat?.shotHeight ?? 0)) })
  const popContext: PopContext = { skill: now, change, close, fight, sheets: images, seek, result: gap === null ? result : fight.outcome, notes: attack?.motion.frameIntents, durations, hitAt: fight.hitAt, plays, effects, item, motion: attack?.motion ?? null, gameId,
    onPick: (what) => { if (what) setOpen((was) => was && { ...was, what }); else close() }, onNewEvent: setNewEvent,
    onGround: (frame) => { seek(edit.cutStarts(durations)[frame]); setMode({ kind: 'ground', frame }) },
    onOpenEffect: props.onOpenEffect, onOpenSound: props.onOpenSound }
  const laneSpot = (spot: LaneSpot, name: string): ReactNode => lane && scene && <span><StageNumber text={`${name} ${scene[spot]}px`} value={scene[spot]} label={name} onValue={(x) => lane.change(onLane(spot, x))} /></span>
  const resisting = lane && scene && <StageNumber text={`밀림 저항 ${scene.resistance}%`} value={scene.resistance} label="밀림 저항 %" onValue={(value) => lane.change({ resistance: clamp(round(value), 0, 100) })} />
  const popBody = (what: Pressed): ReactNode => {
    switch (what.kind) {
      case 'box': {
        const entry = boxes.find(({ id }) => id === what.id), index = boxes.findIndex(({ id }) => id === what.id), before = boxes[index - 1]
        if (!entry || !attack || entry.to >= durations.length) return null
        const start = starts[entry.from], end = boxEnd(entry, starts)
        const full = starts[entry.to + 1] - start, value = entry.hitMs ?? full
        const setTime = (ms: number | null) => change(from => edit.setHitMs(from, entry.id, ms))
        const own = now.hits?.find(({ group }) => group === entry.group)?.damage ?? now.damage
        const joined = before?.group === entry.group, cut = edit.cutAt(durations, clockOf(stateAt(fight.states, playhead.t), lead))
        const beside = { ...entry.box, x: entry.box.x + round(entry.box.width / 2) }
        return <>
          <div className="ss-hit-time">
            <label>맞는 시간 <input key={`${entry.id}-${value}`} aria-label="맞는 시간 ms" type="number" min={MIN_HIT_MS} max={full}
              defaultValue={value} disabled={full <= MIN_HIT_MS} title={`최소 ${MIN_HIT_MS}ms · 비우면 컷 전체`}
              onKeyDown={event => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') event.currentTarget.value = String(value)
              }}
              onBlur={({ currentTarget: input }) => {
                if (input.valueAsNumber === value) return
                const next = input.value && input.valueAsNumber < full ? Math.max(MIN_HIT_MS, Math.round(input.valueAsNumber)) : null
                input.value = String(next ?? full)
                setTime(next)
              }} /> ms</label>
            <button type="button" aria-pressed={entry.hitMs === undefined} onClick={() => setTime(null)}>컷 전체 {full}ms</button>
            <span>{value > full ? `저장한 ${value}ms 중 컷 끝 ${full}ms까지만 적용` : `${start}~${end - 1}ms에 맞음 · 그림은 ${full}ms`}</span>
          </div>
          <StageNumber text={`피해 ${own}`} value={own} label="이 공격의 피해" onValue={(damage) => change((from) => boxes.some(({ group }) => group !== entry.group) ? edit.setDamage(from, entry.group, damage) : edit.setDamage(from, null, damage))} />
          {([['x', '앞으로', -256], ['y', '위아래', -256], ['width', '너비', 1], ['height', '높이', 1]] as const).map(([key, text, low]) => <StageNumber key={key} text={`${text} ${entry.box[key]}`} value={entry.box[key]} label={`상자 ${text} px`}
            onValue={(value) => change((from) => edit.setBox(from, entry.id, { ...attackBoxes(from).find(({ id }) => id === entry.id)!.box, [key]: clamp(round(value), low, 256) }))} />)}
          {before && keep('한 번 더 맞기', () => change((from) => ({ ...from, hitboxes: attackBoxes(from).map((one) => one.id !== entry.id ? one : { ...one, group: joined ? Math.max(...boxes.map(({ group }) => group)) + 1 : before.group }) })), !joined)}
          {act('상자 하나 더', () => change((from) => edit.addBox(from, beside, Math.min(entry.to + 1, durations.length - 1))))}
          {act('같은 공격에 하나 더', () => change((from) => edit.addBox(from, beside, entry.from, entry.group)))}
          {entry.from !== entry.to && entry.from <= cut && cut <= edit.cutAt(durations, end - 1) && act(`${cut + 1}번 컷만 따로`, () => change((from) => ({ ...from, hitboxes: splitBox(attackBoxes(from), entry.id, cut, durations) })))}
          {(many || way === 'dash') && act('빼기', () => cutBox(entry.id))}
        </>
      }
      case 'aim': return <>
        {(!enemy || now.combat?.aim) && <>{keep('보는 쪽으로', () => change((from) => edit.setAim(from, false)), now.combat?.aim !== 'mouse')}
          {keep('마우스로 겨누기', () => change((from) => edit.setAim(from, true)), now.combat?.aim === 'mouse')}</>}
        {keep('뚫고 지나감', () => change((from) => edit.setDelivery(from, { pierce: !deliveryOf(from)?.pierce })), delivery?.pierce === true)}
      </>
      case 'shot': return <>
        {delivery?.kind === 'projectile' && <>{keep('뚫고 지나감', () => change((from) => edit.setDelivery(from, { pierce: !deliveryOf(from)?.pierce })), delivery.pierce)}
          <PicturePop title="날아가는 그림" plays={plays} value={delivery.bodyEffect} onPick={(bodyEffect) => change((from) => edit.setDelivery(from, { bodyEffect }))} /></>}
        <PicturePop title="사라지는 그림" plays={plays} value={delivery?.endEffect} onPick={(endEffect) => change((from) => edit.setDelivery(from, { endEffect }))} />
      </>
      case 'knock': {
        if (launch) {
          const set = (patch: Partial<typeof launch>): void => change((from) => edit.setCombat(from, { launch: { ...launch, ...patch } }))
          const miss = launch.again?.missHurts ?? 0
          const returning = launch.again?.returning
          const choose = (mode: 'all' | 'last'): void => set({ wall: 'return', again: { ...launch.again, returning: mode } })
          const hit = (key: keyof typeof launch.hit, label: string, unit: string, max: number): ReactNode =>
            <StageNumber text={`${label} ${launch.hit[key]}${unit}`} value={launch.hit[key]} label={label}
              onValue={(n) => set({ hit: { ...launch.hit, [key]: clamp(round(n), 0, max) } })} />
          return <>
            {keep('멀리', () => set({ to: 'away' }), launch.to === 'away')}
            {keep('누른 방향', () => set({ to: 'keys' }), launch.to === 'keys')}
            {side && keep('위로', () => set({ to: 'up' }), launch.to === 'up')}
            <StageNumber text={`속도 ${launch.speed}px/초`} value={launch.speed} label="날리는 속도 px/초" onValue={(n) => set({ speed: clamp(round(n), 1, 2000) })} />
            <StageNumber text={`최대 ${launch.ms / 1000}초`} value={launch.ms / 1000} label="나는 시간 초" onValue={(n) => set({ ms: clamp(round(n * 1000), 1, 10000) })} />
            {hit('damage', '충돌 피해', '', 9999)}{hit('most', '최대', '마리', 100)}{hit('pass', '넘길 힘', '%', 100)}
            {keep('벽에서 멈춤', () => set({ wall: 'stop' }), launch.wall === 'stop')}
            {keep('튕김', () => set({ wall: 'bounce' }), launch.wall === 'bounce')}
            {!side && keep('나에게 돌아옴', () => choose(returning ?? 'all'), launch.wall === 'return')}
            {launch.wall === 'return' && <div className="ss-pop-row ss-pop-line">
              돌아오는 적
              {keep('모두', () => choose('all'), returning !== 'last')}
              {keep('마지막으로 친 하나', () => choose('last'), returning === 'last')}
              <StageNumber text={miss ? `놓치면 하트 ${miss}개 잃음` : '놓쳐도 안전'} value={miss} label="놓치면 잃는 하트 수 (0은 안전)"
                onValue={(n) => set({ again: { returning, missHurts: clamp(round(n), 0, 99) } })} />
              <span>{returning ? '돌아올 때 동그라미 표시' : '지금은 표시 없음 · 다시 고르면 동그라미 표시'}</span>
            </div>}
            {act('밀림으로 바꾸기', () => change((from) => {
              const next = edit.setCombat(from, {})
              delete next.combat!.launch
              return next
            }))}
          </>
        }
        return <>
          {!enemy && delivery && act('맞은 적 날리기', () => change((from) => edit.setCombat(from, { launch: {
            to: 'away', speed: 420, ms: 900, hit: { damage: 1, most: 5, pass: 80 }, wall: 'stop'
          } })))}
          {keep('뒤로 밀림', () => change((from) => edit.setCombat(from, { knockDirection: 'away' })), combat.knockDirection === 'away')}
          {keep('앞으로 당김', () => change((from) => edit.setCombat(from, { knockDirection: 'toward' })), combat.knockDirection === 'toward')}
          {keep('점점 느리게', () => change((from) => edit.setCombat(from, { knockEase: (from.combat?.knockEase ?? 'out') === 'out' ? 'linear' : 'out' })), combat.knockEase === 'out')}
          <StageNumber text={`${combat.knockMs / 1000}초 동안`} value={combat.knockMs / 1000} label="밀리는 시간 초" onValue={(value) => change((from) => edit.setCombat(from, { knockMs: clamp(round(value * 1000), 1, 2000) }))} />
          {resisting}
        </>
      }
      case 'target': return <>
        {lane && <div className="ss-pop-row ss-pop-line">{laneSpot('targetX', '맞는 쪽 자리')}{resisting}{sceneHurt && act('맞는 범위', () => setMode({ kind: 'hurt' }))}</div>}
        {props.rows.map((row) => <Face key={row.name} row={row} current={row.name === range.target.character} onPick={() => { close(); props.onTarget(row.name) }} />)}
        {!lane && gap !== null && act('제자리로', () => props.onGap(null))}
        {!lane && keep('그림이 왼쪽을 보고 있음', () => props.onFacesLeft(!props.facesLeft), props.facesLeft)}
        {!lane && act('맞는 범위', () => setMode({ kind: 'hurt' }))}
        {lane?.reactions}
      </>
      case 'lane': return lane && <div className="ss-pop-column">
        {what.what === 'skill' ? laneSpot('attackerX', '공격하는 쪽 자리') : what.what === 'wall' ? laneSpot('wallX', '벽 자리') : what.what === 'prop' && scene?.prop ? laneSpot('propX', '소품 자리') : null}
        {what.what !== 'wall' && lane.choices[what.what](close)}
      </div>
      case 'motion': return <>
        {props.rows.length > 1 && <div className="ss-pop-row">{props.rows.map((row) => <Face key={row.name} row={row} current={row.name === now.character} onPick={() => { if (row.name !== now.character) props.onMotion(row.name, now.motion) }} />)}</div>}
        {motions.map(({ name }) => <button key={name} type="button" className="cs-pop-motion" aria-pressed={name === now.motion} onClick={() => { close(); props.onMotion(now.character, name) }}><MotionThumb art={art?.all.get(name)} width={40} height={40} />{name}</button>)}
      </>
      case 'status': {
        if (!status) return null
        const id = typeof holds === 'string' ? holds : null, users = id ? props.statuses.uses[id] ?? [] : []
        return <div className="ss-pop-column">
          <div className="ss-pop-row"><Words key={id ?? 'own'} value={id ? named[id]?.name ?? '' : ''} empty="이름 붙여 다른 스킬에도 쓰기" label="상태 이름" most={40} className="ss-desc" locked={locked !== null} onValue={(name) => { if (name) props.onStatus(nameStatus(skill, named, name)) }} />
            {id && act('이 스킬만 따로', () => props.onStatus(unshareStatus(skill, named)))}
            {act('빼기', () => props.onStatus(dropStatus(skill)))}</div>
          {status.effect && <div className="ss-pop-row">
            {keep('이펙트 바꾸기', () => setOpen((was) => was && { ...was, what: { kind: 'status-effect' } }))}
            <label>몸 색 <input type="color" className="tr-color" aria-label="몸 색" value={status.effect.colour} disabled={locked !== null} onChange={(event) => { const { value } = event.currentTarget; changeStatus((from) => setEffect(from, { colour: value })) }} /></label>
            {keep('몸 가운데', () => changeStatus((from) => setEffect(from, { at: 'middle' })), status.effect.at === 'middle')}
            {keep('발밑', () => changeStatus((from) => setEffect(from, { at: 'feet' })), status.effect.at === 'feet')}</div>}
          {id && <span className="cs-pop-text">{users.length > 1 ? `스킬 ${users.length}개가 함께 씀 · 고치면 모두 바뀝니다 · ${users.map(({ name }) => name).join(', ')}` : '이 스킬만 쓰고 있습니다'}</span>}
        </div>
      }
      case 'status-effect': return <PicturePop title="상태 이펙트" plays={{ ...plays, effects: layerEffects }} none={false} value={status?.effect?.id} onPick={(id) => {
        if (id) changeStatus((from) => setEffect(from, { id }))
        setOpen((was) => was && { ...was, what: { kind: 'status' } })
      }} />
      case 'sound': return <div className="ss-pop-column">{sound.controls}</div>
      case 'guide': { const tool = props.guideTool; return tool && <GuidePick tool={tool} onPick={(ref) => { tool.choose(ref); close(); editGuide(tool.link?.startFrame ?? 0) }} /> }
      case 'effect': return <EffectPop skill={now} index={what.index} plays={plays} effects={effects} motion={attack?.motion ?? null} item={item} change={change} close={close} onOpen={props.onOpenEffect} />
      default: return <TimelinePop what={what} context={popContext} />
    }
  }
  const pop: PopState | null = asking ? { ...popSpot(root.current), label: '이펙트가 보일 곳', content: <>
    <span className="cs-pop-text">이때는 닿은 곳이 없어 이 이펙트가 보이지 않습니다</span>
    {act('몸에 붙이기', () => onChange(asking.body))}{act('명중 순간으로 옮기기', () => onChange(asking.hit))}{act('그대로 두기', () => onChange(asking.next))}</> }
    : open && { x: open.x, y: open.y, above: open.above, label: open.label, content: popBody(open.what) }

  // ── Keys ──
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keys.current = (event) => {
    if (props.findBox) return
    if (comparing && event.key === 'Escape') setComparing(false)
    if (comparing && !locked) return
    if (isEditableTarget(event.target) || event.defaultPrevented) return
    if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') { event.preventDefault(); if (locked && !lane) return; if (event.shiftKey) undo.redo(); else undo.run(); return }
    // One stage takes a key: the one holding the focus, else the newest on screen (an effect panel over this one).
    const target = event.target instanceof Element ? event.target : null
    if (ignoreKey(event) || (!root.current?.contains(target) && document.querySelector('[data-stage]:not(.ss-root)'))) return
    if (event.key === ' ' && !controlTarget(target)) { event.preventDefault(); setPlaying(!playing) }
    if (event.key === 'Home') { event.preventDefault(); go(0) }
    if (event.key === 'End') { event.preventDefault(); go(end) }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const cuts = edit.cutStarts(durations), clock = clockOf(stateAt(fight.states, playhead.t), lead), by = event.key === 'ArrowRight' ? 1 : -1
      seek(cuts[clamp(clock < 0 ? Math.min(by, 0) : edit.cutAt(durations, clock) + by, 0, durations.length - 1)])
    }
    // The choices beside the pointer close first.
    if (event.key === 'Escape' && mode && !open && !asking) setMode(null)
  }
  useEffect(() => {
    const down = (event: KeyboardEvent): void => keys.current(event)
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  const test = testAt ?? middle(now)
  // A shot that flies over the target, and would hit from the height of its middle.
  const lowered = useMemo(() => {
    const at = edit.muzzleOf(now), y = -hurtMiddle(rules)
    if (scene || !side || deliveryOf(now)?.kind !== 'projectile' || fight.hitAt !== null || at.y >= y) return null
    const next = edit.setMuzzle(now, at.x, y)
    return runFight({ skill: next, durations, view, rules, gap: stands, result, enemy, pointer }).hitAt === null ? null : next
  }, [now, side, rules, fight, durations, view, stands, result, enemy, pointer, scene])
  const said = movementOnly ? '이동만 함' : fight.hitAt === null ? `${cells(stands)}칸 거리 · 안 닿음` : `${cells(stands)}칸 거리 · 표적이 이만큼 떨어져도 맞음 · ${edit.cutAt(durations, fight.hitAt) + 1}번 컷에 ${RESULT_LABEL[fight.outcome]}${scene && fight.events.some(({ kind }) => kind === 'wall') ? ' · 벽이나 소품에 막힘' : ''}`
  return <section ref={root} className="ss-root cs-screen" aria-label="무대" data-stage="skill">
    {props.findBox && <PictureProposal {...props.findBox} art={art} attack={attack} skill={skill} view={view} selected={selected}
      apply={(id, next) => change(from => edit.setBox(from, id, next))} />}
    <div className="ss-preview">
    <div ref={stage} className="ss-stage cs-stage" data-aim={lane ? undefined : now.combat?.aim}
      onPointerDown={(event) => {
        if (turn || event.target !== canvas.current) return
        setBox(null)
        close()
        if (!lane && !enemy && now.combat?.aim === 'mouse' && event.button === 0) { aimAt(event); drag(event, { move: (_dx, _dy, at) => aimAt(at) }) }
      }}>
      <canvas ref={canvas} className="cs-canvas" role="img" aria-label={`${now.name} 미리 보기`} />
      {props.removedMotion ? props.removedMotion(at => press({ kind: 'motion' }, '동작 고르기', at, false)) : props.waiting && <p className="ss-pill" role="status">{props.waiting}{props.onRequestMotion && attacker && !attack && <button type="button" onClick={props.onRequestMotion}>만드는 곳 보기</button>}</p>}
      <div className="ss-layer" data-turned={turn || undefined} inert={!!turn || locked !== null || !cast}
        style={turn ? { transformOrigin: `${home}px ${floor}px`, transform: `rotate(${turn * 90}deg)` } : undefined}>
        {turn ? boxLayer : mode?.kind === 'guide' ? props.guide && props.guideTool && <GuideHandles tool={props.guideTool} zoom={zoom} at={{ x: X(guideShift(props.guide)), y: floor }} /> : mode?.kind === 'hurt' ? hurtLayer : mode?.kind === 'ground' ? ground && knob('ground', X(ground.x), Y(ground.y), `${mode.frame + 1}번 컷 바닥점`,
          (from, dx, dy) => moveGround(mode.frame)(from, round(dx / zoom), round(dy / zoom)), moveGround(mode.frame), { className: 'ss-cross', look: () => edit.cutStarts(durations)[mode.frame] + 1 })
          : gif || mode?.kind === 'layers' && status ? null : <>{lane && scene && <LaneHandles lane={lane} scene={scene} at={(x) => X(x - scene.attackerX)} floor={floor} zoom={zoom} tall={art?.tall ?? 40} pull={pullScene}
            onAttacker={(node) => press({ kind: 'lane', what: 'skill' }, '스킬 고르기', node)} onProp={(node) => press({ kind: 'lane', what: 'prop' }, '소품 고르기', node)} onWall={(node) => press({ kind: 'lane', what: 'wall' }, '벽', node)} />}{targetLayer}{!lane && coverLayer()}{areaLayer}{boxLayer}{proposing && <div className="ss-moving"><AgentBoxOverlay skill={now} frame={range.state.frame} layout={{ width: size.width / zoom, height: size.height / zoom, ax: home / zoom, floor: floor / zoom }} scale={zoom} view={view} /></div>}{effectLayer}{shotLayer()}{dashLayer}</>}
      </div>
      {gif && cast ? <GifPanel cast={cast} camera={gif.camera} times={gif.times} room={gif.room} flatShadows={room?.flatShadows} targetLeft={props.facesLeft} hasRoom={room !== null}
        onRoom={(on) => setMode((was) => was?.kind === 'gif' ? { ...was, room: on } : was)} onClose={() => setMode(null)} /> : <>
      <div className="ss-name">
        <button type="button" className="ss-motion" aria-label={lane ? `스킬 ${now.name}` : `동작 ${now.motion}`} title={lane ? '스킬 고르기' : now.motion} disabled={locked !== null && !lane} onClick={(event) => press(lane ? { kind: 'lane', what: 'skill' } : { kind: 'motion' }, lane ? '스킬 고르기' : '동작 고르기', event.currentTarget, false)}><MotionThumb art={attack} width={40} height={40} /></button>
        <div>{lane ? <span className="ss-desc">{now.name}</span> : <Words key={`text:${now.description}`} value={now.description} empty="설명 적기" label="스킬 설명" most={300} className="ss-desc" locked={locked !== null} onValue={(description) => change((from) => ({ ...from, description }))} />}</div>
      </div>
      {canTurn && <div className="ss-ways ss-directions" role="group" aria-label="공격 방향 미리 보기">
        {(['→', '↓', '←', '↑'] as const).map((arrow, i) => {
          const label = ['오른쪽 · 상자 편집', '아래로 보기', '왼쪽으로 보기', '위로 보기'][i]
          return <button key={arrow} type="button" title={label} aria-label={label} aria-pressed={turn === i} onClick={() => { close(); setPreviewTurn(i as Turn) }}>{arrow}</button>
        })}
        {!!turn && <button type="button" onClick={() => setPreviewTurn(0)}>상자 편집</button>}
      </div>}
      <div className="ss-ways" role="group" aria-label="공격 방식">{WAYS.map(([kind, label]) => <button key={kind} type="button" aria-pressed={selectedWay === kind && !props.old?.undecided} disabled={locked !== null && !props.old?.undecided && !props.old?.move} onClick={() => { if (selectedWay !== kind || locked !== null) { setBox(null); props.onWay(kind, attackBoxOf(art, attack?.motion.name ?? '', view, skill.activeStart), shotStartOf(art, attack?.motion.name ?? '', skill.activeStart, item?.hold, side ? hurtMiddle(rules) : undefined)) } }}><WayIcon kind={kind} />{label}</button>)}</div>
      {lane ? <div className="ss-statuses" role="group" aria-label="장면에 놓는 것">{([['map', '맵'], ['prop', '소품']] as const).map(([what, label]) =>
        <button key={what} type="button" aria-label={`${label} 고르기`} onClick={(event) => press({ kind: 'lane', what }, `${label} 고르기`, event.currentTarget, false)}><LaneIcon what={what} /><span>{label}</span></button>)}</div>
        : <StatusTray named={named} holds={holds} blocked={locked ?? (hits ? null : '때리지 않는 스킬에는 걸 수 없습니다')} target={() => stage.current?.querySelector('.ss-target')?.getBoundingClientRect() ?? null} onOver={setOverTarget} onSpread={status && !locked ? () => { close(); setMode({ kind: 'layers' }) } : null}
        onSample={(kind) => putStatus((from) => putSample(from, kind))} onNamed={(id) => putStatus((from) => putNamed(from, id))}
        onEffect={layerEffects.length ? () => putStatus((from) => putEffect(from, layerEffects[0].id)) : null} />}</>}
      {(props.tag || (locked && !props.old)) && <span className="ss-tag">{[props.tag, props.old ? null : locked].filter(Boolean).join(' · ')}</span>}
      {!turn && !lane && !enemy && now.combat?.aim === 'mouse' && !locked && <div className="ss-tag">빈 곳을 누르면 그쪽을 겨눕니다
        {attacker && <AimButton gameId={gameId} character={attacker.name} skill={skill.id} plays={plays} />}</div>}
      {range.target.only && !mode && <p className="ss-head-only" role="status">그림은 기본 동작 · 게임에서는 {range.target.title}의 {range.target.only.part}(점선)만 맞습니다</p>}
      {mode?.kind === 'hurt' && !lane && range.target.only && <div className="ss-ask" role="group" aria-label="맞는 범위">
        <span>{headNote(range.target)}{!range.target.onHead && `. ${range.target.only.part} 범위는 캐릭터 화면의 「이동 미리보기」에서 고칩니다`}</span>
        {range.target.onHead && <Button onClick={range.target.onHead}>이동 미리보기에서 고치기</Button>}
        <Button variant="text" onClick={() => setMode(null)}>닫기</Button>
      </div>}
      {mode?.kind === 'hurt' && lane && <div className="ss-ask"><span>이 장면에서만 쓰는 맞는 범위입니다</span>{sceneHurt && ([['x', '가로 자리'], ['y', '세로 자리'], ['width', '너비'], ['height', '높이']] as const).map(([key, name]) => <StageNumber key={key} text={`${name} ${sceneHurt[key]}`} value={sceneHurt[key]} label={`맞는 범위 ${name}`} onValue={(value) => lane.change(sceneBox({ ...sceneHurt, [key]: round(value) }))} />)}<Button onClick={() => setMode(null)}>다 됐어요</Button></div>}
      {mode?.kind === 'hurt' && !lane && !range.target.only && <div className="ss-ask" role="group" aria-label="맞는 범위 저장">
        <span>{hurtNow ? <><b>등록 캐릭터 파일을 고침</b> · {range.target.title}을 맞히는 모든 스킬에 쓰임</> : `${range.target.title}의 맞는 범위를 끌어서 고칩니다`}</span>
        {bodyHurt && <Button onClick={() => range.set(withHurtEdit(range.state, range.target, hurtBoxes.map((entry) => drawnAtBodyHeight(entry.box) ? { ...entry, box: hurtBoxToFeet(entry.box) } : entry)))}>발밑으로 옮기기</Button>}
        {hurtNow && <Button disabled={hurtSave.busy} icon={hurtSave.busy ? <Spinner /> : undefined} onClick={() => void saveHurt()}>저장</Button>}
        <Button variant="text" onClick={() => { range.set(withHurtEdit(range.state, range.target, null)); setMode(null) }}>{hurtNow ? '되돌리기' : '그만두기'}</Button>
        {hurtSave.note && <span role="alert">{hurtSave.note}</span>}
      </div>}
      {mode?.kind === 'ground' && <div className="ss-ask"><span>{mode.frame + 1}번 컷의 바닥점을 끌어서 옮깁니다</span>
        {ground?.set && <Button variant="text" onClick={() => { change((from) => ({ ...from, anchors: { ...from.anchors, ground: (from.anchors?.ground ?? []).filter(({ frame }) => frame !== mode.frame) } })); setMode(null) }}>지우기</Button>}
        <Button onClick={() => setMode(null)}>다 됐어요</Button></div>}
      {mode?.kind === 'guide' && props.guideTool && <GuideBar tool={props.guideTool} onOther={(node) => press({ kind: 'guide' }, '참고 경로', node, false)} onClose={() => setMode(null)} />}
      {canSuggest && firstHit !== now.hitFrame
        ? <div className="ss-ask ss-tip-gap" role="status">
          <span>타격 {now.hitFrame + 1}번 컷 · 판정 시작 {firstHit + 1}번 컷{firstHit < now.hitFrame && ` · ${now.hitFrame - firstHit}컷 빨라요`}</span>
          {boxes.every(({ to }) => to >= now.hitFrame)
            ? <Button onClick={() => change(edit.alignHitStart)}>판정을 타격 컷에 맞추기</Button>
            : <Button onClick={() => change((from) => ({ ...from, ...edit.hitFramePatch(from, firstHit) }))}>타격을 첫 판정에 맞추기</Button>}
        </div>
        : !props.removedMotion && tips?.warn && !mode && !open ? <div className="ss-ask ss-tip-gap">
        <span>{now.hitFrame + 1}번 컷 · {side ? '무기 끝' : '바닥점'}이 상대와 {tips.warn.gap}px 떨어짐</span>
        {tips.suggest !== null && <Button onClick={() => seek(edit.cutStarts(durations)[tips.suggest!])}>{tips.suggest + 1}번 컷 보기</Button>}
      </div>
        : fitted && <div className="ss-ask ss-tip-gap" role="status">
          <span>다시 쓰기 {skill.cooldownMs / 1000}초 → {fitted.cooldownMs / 1000}초{skill.combat?.recoveryMs !== 0 && ' · 회복 0초'}</span>
          <Button title="동작 길이에 한 번 맞힐 때의 멈춤을 더합니다" onClick={() => change(() => fitted)}>동작에 맞추기</Button>
        </div>}
      {props.old && !mode && <div className="ss-ask ss-ask-top" role="status"><span>{props.old.text}</span>{props.old.move && <Button onClick={props.old.move}>새 형식으로 옮기기</Button>}</div>}
      {bodyBoxes.length > 0 && !mode && <div className="ss-ask"><span>때리는 상자가 몸 높이에 있음 · 이 게임은 발밑으로 판정</span>
        <Button onClick={() => change((from) => ({ ...from, hitboxes: attackBoxes(from).map((entry) => drawnAtBodyHeight(entry.box) ? { ...entry, box: attackBoxToFeet(entry.box) } : entry) }))}>발밑으로 옮기기</Button></div>}
      {byBox && !boxes.length && !mode && <p className="ss-pill">움직이기만 하고 때리지 않습니다. 때리게 하려면 「때리기」를 시간줄에 놓으세요</p>}
      {(props.statuses.problem ?? lostStatus) && !mode && <p className="ss-pill" role="status">{props.statuses.problem ?? lostStatus}</p>}
      {mode?.kind === 'layers' && status && otherArt && targetIdle && !locked && <StatusLayers look={status} target={otherArt} idle={targetIdle} flip={!props.facesLeft} playing={playing} change={changeStatus} pull={pullStatus} onClose={() => setMode(null)} />}
    </div>
    {pop && open?.what.kind === 'effect' && <aside className="ss-effect-settings"><Pop pop={pop} onClose={close} /></aside>}
    </div>
    <SkillTimeline tips={tips} sheets={images} skill={now} saved={skill} locked={locked !== null} durations={durations} attack={attack} fight={fight} lead={lead} enemy={enemy} plays={plays} effects={effects}
      guides={props.guideTool !== undefined} guide={props.guide} onGuideStart={mode?.kind === 'guide' ? (startFrame) => { const tool = props.guideTool; if (!tool?.link) return; tool.set({ ...tool.link, startFrame }); seek(edit.cutStarts(durations)[startFrame]) } : null} tabs={props.tabs} go={go}
      change={change} pull={pull} press={press} seek={seek} picked={open?.what ?? null} box={many ? box : null} onBox={setBox}
      test={now.combat?.safe || now.combat?.guard ? { at: test, set: setTestAt } : null} onNewEvent={setNewEvent}
      status={lane ? null : status && { look: status, name: typeof holds === 'string' ? named[holds]?.name ?? null : null, change: changeStatus, pull: pullStatus, drop: () => props.onStatus(dropStatus(skill)) }}
      newBox={() => attackBoxOf(art, attack?.motion.name ?? '', view) ?? { x: 2, y: side ? -28 : -12, width: 24, height: 24 }}
      bar={<>
        <button type="button" className="ss-play" aria-label={playing ? '멈추기' : '재생'} onClick={() => setPlaying(!playing)}>{playing ? '❚❚' : '▶'}</button>
        <button type="button" aria-pressed={slow} onClick={() => setSlow(!slow)}>느리게</button>
        {!lane && !locked && <button type="button" title="가볍게 · 보통 · 묵직하게 비교" disabled={!cast || !props.onWeight} onClick={() => { close(); setMode(null); sound.attached.stop(); setComparing(true) }}>무게 비교</button>}
        {!lane && <span className="ss-group" role="group" aria-label="장면">{PREVIEW_RESULTS.map((one) => <button key={one} type="button" aria-pressed={fight.outcome === one} onClick={() => { props.onGap(null); props.onResult(one); playhead.t = 0 }}>{RESULT_LABEL[one]}</button>)}</span>}
        <button type="button" aria-pressed={sound.synth || sound.attachedOn} onClick={(event) => press({ kind: 'sound' }, '소리', event.currentTarget)}>소리</button>
        <span className="ss-said" role="status" title={said}>{said}</span>
        {lowered && !locked && <Button onClick={() => put(lowered)}>상대 높이로 내리기</Button>}
      </>}
      range={gif && { stops: gifStops, span: gif.span, look: (clock) => { held.current = clock }, set: (span) => setMode((was) => was?.kind === 'gif' ? { ...was, span } : was) }}
      undo={<>
        {!lane && <button type="button" className="st-plain" aria-pressed={gif !== null} disabled={!cast} onClick={openGif}>GIF로 저장</button>}
        <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!undo.can || locked !== null} onClick={undo.run} />
        <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!undo.canRedo || locked !== null} onClick={undo.redo} />
      </>} />
    {comparing && cast && !locked && <WeightCompare gameId={gameId} cast={cast} tips={tips} plays={plays} room={room} cell={cell} targetLeft={props.facesLeft}
      options={{ view, rules, gap: stands, result, enemy, pointer, status, stopLimited: target?.role === 'boss' || target?.role === 'player' }}
      close={() => setComparing(false)} apply={(next, timing) => { setComparing(false); props.onGap(stands); props.onWeight?.(next, timing); playhead.t = 0 }} />}
    {newEvent !== null && <NewEvent skill={skill} frame={newEvent} anchor={root.current?.querySelector(`.st-cut[data-frame="${newEvent}"]`) ?? null}
      onClose={() => setNewEvent(null)} onAdd={(motionEvents) => { change((from) => ({ ...from, motionEvents })); setNewEvent(null) }} />}
    {pop && open?.what.kind !== 'effect' && <Pop pop={pop} onClose={close} />}
  </section>
}

const FLOOR = 146
/** Room for the GIF's choices, right of its picture. */
const GIF_PANEL = 250
const popSpot = (node: HTMLElement | null): { x: number; y: number } => { const area = node?.getBoundingClientRect(); return { x: (area?.left ?? 0) + (area?.width ?? 0) / 2, y: (area?.top ?? 0) + 120 } }
/** The test shot first reaches the body in the middle of the band. */
const middle = (skill: SkillFile): number => { const band = skill.combat?.safe ?? skill.combat?.guard; return band ? round((band.fromMs + band.toMs) / 20) * 10 : 0 }

function onEffect(skill: SkillFile, key: string, patch: (ref: Pick<SkillEffect, 'offsetX' | 'offsetY' | 'scale'>) => Partial<SkillEffect>): SkillFile {
  const at = Number(key.slice(key.indexOf(':') + 1))
  if (key.startsWith('piece:')) return { ...skill, feedbacks: skill.feedbacks?.map((piece, index) => index === at && piece.kind === 'effect' ? { ...piece, ...patch(piece) } : piece) }
  return { ...skill, effects: skill.effects.map((ref, index) => index === at ? { ...ref, ...patch(ref) } : ref) }
}

/** An effect newly put where nothing is touched yet would not show: the ways out, or null when none is. */
function lostTouch(before: SkillFile, next: SkillFile): Asking | null {
  const refs = (skill: SkillFile): number => skill.effects.filter((ref) => edit.lostContactRef(ref, skill.hitFrame)).length
  const pieces = (skill: SkillFile): number => (skill.feedbacks ?? []).filter(edit.lostContact).length
  if (refs(next) <= refs(before) && pieces(next) <= pieces(before)) return null
  const fix = (toBody: boolean): SkillFile => ({ ...next,
    effects: next.effects.map((ref) => !edit.lostContactRef(ref, next.hitFrame) ? ref : toBody ? { ...ref, attach: 'attacker' } : edit.atHit(ref)),
    ...(next.feedbacks && { feedbacks: next.feedbacks.map((piece) => !edit.lostContact(piece) || piece.kind !== 'effect' ? piece : toBody ? { ...piece, attach: 'attacker' as const } : { ...piece, trigger: { kind: 'hit' as const } }) }) })
  return { next, body: fix(true), hit: fix(false) }
}

const LANE_ICONS: Record<'map' | 'prop', string> = { map: 'M3 19h18M5 19V9l5-4 5 4v10M15 13h4v6', prop: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9' }
const LaneIcon = ({ what }: { what: 'map' | 'prop' }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={LANE_ICONS[what]} /></svg>

function WayIcon({ kind }: { kind: typeof WAYS[number][0] }) {
  const lines = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.5 }
  return <svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true">{kind === 'melee' ? <path d="M5 25C9 10 18 5 27 5c-3 9-8 17-22 20z" fill="#e8506a" />
    : kind === 'projectile' ? <g color="#ffb35c"><path d="M4 16h10M4 9l9 3M4 23l9-3" {...lines} /><circle cx="22" cy="16" r="5" fill="currentColor" /></g>
      : kind === 'dash' ? <g color="#8fd0ff"><path d="M3 11h9M3 16h13M3 21h9" {...lines} /><path d="m18 8 10 8-10 8z" fill="currentColor" /></g>
        : kind === 'dodge' ? <path d="M4 22Q15 2 27 17M19 18l9 1-2-9" stroke="#7ee0a8" strokeWidth="3" fill="none" />
          : <g fill="#b06be0"><ellipse cx="16" cy="24" rx="13" ry="4" /><path d="M10 22c0-7 5-7 6-17 2 9 7 10 6 17z" fill="#d9a5ff" /></g>}</svg>
}
