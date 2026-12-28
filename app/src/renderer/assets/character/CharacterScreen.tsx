import { STANDIN_HERO } from '../../../shared/maker/standin'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { arenaRules, hurtMiddle } from '../../../shared/arenaCombat'
import { targetReactions, DEFAULT_SCENE, type CombatView, type SkillFile } from '../../../shared/play/types'
import { CHARACTER_MOTION_DEFAULTS } from '../../../shared/characterMotions'
import { FIGHTER_DEFAULTS, MAX_DROPS, SKILL_KEYS, fighterStats, phaseHp, type CharacterPart, type CharacterSettings, type CharacterState, type FighterTag, type SkillKey } from '../../../shared/characterSettings'
import * as rules from '../../../shared/characterStage'
import { startShot } from '../../../shared/skillStage'
import { towards } from '../../../shared/particle'
import { castSkill, EDGE, stageBody, stepStage, type StageFighter, type StageWorld } from '../../../shared/stageFight'
import { DEFAULT_TILE_SIZE, isCharacter, type CameraView } from '../../../shared/maker/kinds'
import type { CharacterRow, CharacterView } from '../../../shared/types'
import { WEAPON_POSES, editHand, handFrames, placeHand, type HandFrame, type MotionHand, type WeaponPoint, type WeaponPose } from '../../../shared/weapon'
import { errorText, isEditableTarget } from '../../input'
import { LiveGameLine } from '../../wb/LiveGameLine'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { controlTarget } from '../../ui/decisionKeys'
import { Button, Icon, ScreenHeader, useScreenHelp, type MoreItem, type ScreenHelp } from '../../ui'
import { useCombatView } from '../../gym/combatPlayback'
import { AixelNewVersionLink, AixelOpenButton, useAixelNotices } from '../aixel/entry'
import { GameCodeHandoff } from '../GameCodeHandoff'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { RenameDialog } from '../maker/MakerActions'
import { FrameCanvas, fitScale, useSheetBitmap } from '../sprite'
import { CutSounds } from './CutSounds'
import { useCutSounds } from './useCutSounds'
import { drawTreads, noTreads, tread } from './footprints'
import { drawFootpath, FootpathPanel, usePathStamp, type Step } from './Footpath'
import { JumpTry } from './JumpTry'
import { SideTry } from './SideTry'
import { TrailTry } from './TrailTry'
import { WalkTry } from './WalkTry'
import type { Cell } from './walkGait'
import type { Land } from './sideRun'
import type { Road } from './trailPath'
import { runningWay, type Running } from './running'
import { fittingSpeed } from '../../../shared/stride'
import { EffectThumb } from '../play/EffectThumb'
import { useLandingEffect } from './landingEffect'
import { NearMissTry } from './NearMissTry'
import { MotionThumb, attackBoxOf, basePicture, shotStartOf, useCharacterArt, useHandArts, type Art, type CharacterArt } from './characterArt'
import { Pop, StageNumber, arrowKeys, drag, type PopState } from './pointer'
import { drawAttacks, drawBody, drawGround, drawHands, pictureOf, type PictureClock, type StageLayout, type StatePictures } from './stagePicture'
import { useCharacterGame, useOpponent, useRoom, useSkills } from './useCharacterGame'
import { HandCut, WeaponThumb, handsOf, useWeapons, weaponName, type Weapon } from './weapon'
import { useAssetRemoval } from '../removal/AssetRemoval'
import './character.css'

const STATE_LABEL = rules.STATE_LABEL
const INSTEAD: Record<CharacterState, string> = { idle: '기준 그림', move: '미끄러짐', jump: '없음', land: '없음', hit: '번쩍임', defeat: '흐려짐' }
const ROLES: [FighterTag, string][] = [['player', '주인공'], ['enemy', '적'], ['boss', '보스']]
const KEY_ROWS: SkillKey[][] = [['Q', 'W', 'E'], ['A', 'S', 'D'], ['Shift', 'Z', 'X', 'C']]
const MOUSE_KEYS: Partial<Record<SkillKey, string>> = { MouseLeft: '왼쪽', MouseRight: '오른쪽' }
const KEY_CODES: Record<string, SkillKey> = { ShiftLeft: 'Shift', ShiftRight: 'Shift', ...Object.fromEntries(SKILL_KEYS.filter((key) => key !== 'Shift').map((key) => [`Key${key}`, key])) }
const BAND_COLORS = ['#e08a3c', '#8fa8ff', '#58c4a8', '#d58ad5']
const POSE_LABEL: Record<WeaponPose, string> = { held: '들기', raised: '치켜들기', swing_a: '휘두르기 1', swing_b: '휘두르기 2' }
const WAY_WORD = { roll: '피하기', dash: '돌진', projectile: '쏘기', melee: '휘두르기', area: '장판' } as const
const WIDE_WORLD = 20000
const FIT_ROW = 24
/** How far an enemy runs from where it stands, in cells. */
const RUN_CELLS = 4
const NO_PARTS: readonly CharacterPart[] = []
const PARTS_SAID = { snake: '머리·몸통·꼬리', walk: '몸통·윗다리·아랫다리' } as const
/** The part that hands and a weapon go with, with its particle. */
const CARRIES = { snake: '머리를', walk: '몸통을' } as const
/** Of hands put on it: they are held from the middle of that part and turn with it, but strike upright (side_fight.gd `_part_home`, `_turn_part`).
 * Seen from above only a walker's body is turned over to look left, so on a snake's head what was above is then below. */
const handsTurn = (kind: keyof typeof CARRIES, view: CameraView | null): string => `붙인 손은 발밑 대신 ${kind === 'walk' ? '몸통' : '머리'} 가운데에 맞춰 붙고, ${CARRIES[kind]} 따라 ${view === 'side' ? '기울고 좌우가 뒤집힙니다' : '돕니다'}.${kind === 'snake' && view === 'top-down' ? ' 뱀이 왼쪽을 보면 위에 붙인 손이 아래로 갑니다.' : ''} 공격하러 나갈 때는 바로 섭니다.`
const HELP: ScreenHelp = { topic: 'motion', items: [
  '← → 로 걷고 Space로 뜁니다. 키에 놓은 스킬은 그 키를 누르면 나갑니다.',
  '위쪽 동작을 상태 칸, 키, 거리 띠에 끌어 놓습니다. 끌지 않고 누르면 할 수 있는 일이 옆에 뜹니다.',
  '「달려 보기」를 누르면 저절로 오갑니다. 달리는 동안에도 속도 화살표를 끌 수 있습니다. 바닥의 초록 띠는 발이 제자리에 붙은 곳이고, 빨간 띠는 밀린 거리입니다.',
  '걸음 거리가 있는 동작은 「걸음에 맞는 속도」를 눌러 컷 시간에 맞출 수 있습니다. 주인공이 빨라지면 점프할 때 더 멀리 가고, 적이 빨라지면 추격과 순찰이 빨라집니다.',
  '「뛰어 보기」를 누르면 방의 발판을 밟으며 점프를 맞춥니다. 곡선의 꼭대기를 위아래로 끌면 높이가, 옆으로 끌면 오르는 시간이 바뀝니다.',
  '손잡이는 화살표 키로도 움직이고, Shift를 함께 누르면 크게 움직입니다. 숫자는 눌러서 칩니다.',
  '왼쪽 무기를 몸에 끌어 놓으면 손에 듭니다. 손의 초록 점을 끌면 쥐는 자리를 컷마다 맞춥니다.',
  '적과 보스는 왼쪽 아이템을 발밑에 끌어 놓으면 쓰러질 때 떨어뜨립니다. 아이템 밑의 막대를 끌면 나올 확률이 바뀝니다.',
  '적과 보스는 오른쪽 목록의 캐릭터를 몸 옆에 끌어 놓아 손으로 붙입니다. 붙은 손은 따로 공격하고 체력은 몸과 함께 씁니다.',
  '옆에서 보는 게임에서는 적의 몸을 눌러 「닿으면 다치게 하기」를 켤 수 있습니다. 주인공이 닿으면 체력이 1 줄고, 1초 동안은 다시 다치지 않습니다.',
  '적과 보스가 뱀이나 다리로 움직이면 「이동 미리보기」에서 꼬리를 끌어 몸통 수를, 다음에 디딜 자리를 끌어 보폭을, 주황색 모서리를 끌어 맞는 범위를 바꿉니다.',
  '탑뷰와 쿼터뷰의 「이동 미리보기」에서는 빈 바닥에 길을 그립니다. 다리로 걷는 적은 빈 바닥을 누르면 장애물이 놓이고 다시 누르면 치워집니다.',
  '옆뷰의 「이동 미리보기」에서는 칸을 눌러 바닥을 바꾸고, 몸을 끌어 올렸다 놓아 착지를 봅니다. 그린 길, 장애물, 바꾼 바닥은 게임에 저장하지 않습니다.',
  '흐린 값은 정하지 않은 값이며, 게임이 지금 쓰는 값입니다.'] }

type Carried = { kind: 'skill' | 'motion' | 'weapon' | 'item' | 'part'; id: string }
type Hands = { motion: string; frames: (HandFrame | null)[] }
type SavedHand = MotionHand | undefined
type Vars = CSSProperties & Record<`--${string}`, string | number>

function ItemThumb({ row }: { row: CharacterRow }) {
  const bitmap = useSheetBitmap(row.thumb?.image ?? null)
  return row.thumb && <FrameCanvas bitmap={bitmap} sheet={row.thumb} frame={0} scale={fitScale(row.thumb, 38)} />
}

export function Face({ row, current, onPick, onDrag }: { row: CharacterRow; current: boolean; onPick: () => void; onDrag?: (event: ReactPointerEvent) => void }) {
  const bitmap = useSheetBitmap(row.thumb?.image ?? null)
  const name = row.displayName ?? row.name
  return <button type="button" className="cs-face" aria-pressed={current} aria-label={name} title={onDrag ? `${name} · 끌어서 몸에 붙이기` : name} data-drag={onDrag && true} onPointerDown={onDrag} onClick={onPick}>
    {row.thumb && <FrameCanvas bitmap={bitmap} sheet={row.thumb} frame={0} scale={fitScale(row.thumb, 38)} />}
  </button>
}

/** A character on its way to a body, as large as it will be there. */
function CarriedHand({ row, scale }: { row: CharacterRow | undefined; scale: number }) {
  const bitmap = useSheetBitmap(row?.thumb?.image ?? null)
  return row?.thumb ? <FrameCanvas bitmap={bitmap} sheet={row.thumb} frame={0} scale={scale} /> : null
}

function picturesOf(art: CharacterArt, settings: CharacterSettings, names: Parameters<typeof rules.statePick>[3], tag: FighterTag, side: boolean): StatePictures {
  const artOf = (motion: { name: string } | null): Art | null => motion ? art.all.get(motion.name) ?? null : null
  const of = (state: CharacterState): Art | null => artOf(rules.statePick(state, art.view.motions, settings, names, tag, side).motion)
  return { idle: of('idle'), move: of('move'), jump: of('jump'), fall: artOf(rules.fallMotion(art.view.motions, settings, names)), land: of('land'), hit: of('hit'), defeat: of('defeat') }
}

/** The speed its walk was drawn for, in px a second; null when the walk does not say how far it goes. */
const fitOf = (art: CharacterArt, move: Art | null): number | null => {
  if (!move?.motion.strides) return null
  const speed = fittingSpeed(move.motion.strides, move.ms) * art.scale
  return speed < 1 ? speed : Math.round(speed)
}
/** The legs still look right this many times as fast as drawn. */
const LEGS = { slow: 0.75, fast: 1.2 }

const msOf = (art: Art | null): number => art ? art.ms.reduce((sum, ms) => sum + ms, 0) : 0
/** How long the last cut stays after landing, when it is one that stands. */
const standsOf = (art: Art | null): number => art?.motion.grounded?.at(-1) ? art.ms.at(-1) ?? 0 : 0

function fighterOf(art: CharacterArt, tag: FighterTag, settings: CharacterSettings, skills: SkillFile[], pictures: StatePictures, view: CombatView): StageFighter {
  return { tag, settings, stats: fighterStats(tag, settings), skills, motions: art.view.motions,
    rules: arenaRules(view, { ...DEFAULT_SCENE, reactions: targetReactions(art.view) }, art.view),
    strides: pictures.move?.motion.strides !== undefined,
    lengths: { land: msOf(pictures.land), settle: standsOf(pictures.jump), fell: standsOf(pictures.fall), hit: msOf(pictures.hit), defeat: msOf(pictures.defeat) } }
}

/**
 * A character of the game on its stage: it stands, walks and fights there by the game's own rules, and what the game does
 * with it is set by dragging on that picture. Its frames, checks and colours are in 「그림 살피기」 (AssetSheet).
 */
export function CharacterScreen({ newSkill, gameId, character, characters, backLabel, onBack, onCharacter, onReload, onInspect, onShow, onOpenSkill, onRequestMotion, onAixelImport, onMigration, onGym }: {
  newSkill?: { current: boolean; unused?: true }
  gameId: string; character: CharacterView; characters: readonly CharacterRow[]; backLabel: string; onBack: () => void
  onCharacter: (update: (view: CharacterView | null) => CharacterView | null) => void
  onReload: () => void
  /** 「그림 살피기」, on this motion. */
  onInspect: (motion: string | null) => void
  onShow: (character: string) => void
  onOpenSkill?: (id: string) => void
  onRequestMotion?: (character: string, motion: string) => void
  onAixelImport?: (assetId: string | null) => void
  onMigration?: () => void
  onGym: (motion: string) => void
}) {
  const save = useCharacterGame(gameId, character.name)
  const removal = useAssetRemoval()
  const { plays, problem: skillsProblem, reload: reloadSkills } = useSkills(gameId)
  const { data: arms } = useWorkbenchQuery((wb) => wb.weaponArms(gameId), [gameId], { gameId, scopes: ['characterSettings'] })
  const combatView = useCombatView(gameId)
  const side = combatView === 'side'
  const [tag, setTag] = useState<FighterTag>(character.role === 'enemy' || character.role === 'boss' ? character.role : 'player')
  const hero = tag === 'player'
  const opponent = useOpponent(gameId, characters, character, hero)
  const art = useCharacterArt(character)
  const otherArt = useCharacterArt(opponent?.view ?? null)
  const room = useRoom(gameId, character.name)
  const weapons = useWeapons(gameId, character.name)
  const { data: keyItems } = useWorkbenchQuery((wb) => wb.roomKeyItems(gameId), [gameId], { gameId, scopes: ['assets', 'maker'] })
  const [cell, setCell] = useState(DEFAULT_TILE_SIZE)
  const [draft, setDraft] = useState<CharacterSettings | null>(null)
  const [phase, setPhase] = useState(0)
  /** The cut whose hand is being put in place; the body holds still on it. */
  const [fitting, setFitting] = useState<{ motion: string; cut: number } | null>(null)
  /** Hands changed here. They go before the asset's own, which may still come from a read older than the last save. */
  const [handEdits, setHandEdits] = useState<Record<string, SavedHand>>({})
  const putHand = (motion: string, hand: SavedHand): void => setHandEdits((edits) => ({ ...edits, [motion]: hand }))
  const [picked, setPicked] = useState<string | null>(null)
  const [pop, setPop] = useState<PopState | null>(null)
  const [carried, setCarried] = useState<Carried | null>(null)
  const [said, setSaid] = useState<string | { id: string; name: string }>('')
  const [notice, setNotice] = useState('')
  const [renaming, setRenaming] = useState(false)
  const cuts = useCutSounds(gameId, character, save.note, setNotice)
  /** The motion whose cuts take sounds, and how much of the stage its panel covers. */
  const cutting = cuts.motion !== null && art?.all.get(cuts.motion)
  const [cutsHeight, setCutsHeight] = useState(0)
  const [opening, setOpening] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const world = useRef<StageWorld | null>(null)
  const frozen = useRef(false)
  const running = useRef<Running | null>(null)
  const [runs, setRuns] = useState(false)
  const [nearOpen, setNearOpen] = useState(false)
  const [pathOpen, setPathOpen] = useState(false)
  const steps = useRef<Step[]>([])
  useEffect(() => { setNearOpen(false); setPathOpen(false); steps.current = [] }, [character.name, hero])
  const standin = character.name === STANDIN_HERO
  const [jumps, setJumps] = useState(standin)
  const [trails, setTrails] = useState(false)
  /** Drawn and closed in 「이동 미리보기」, only to try the snake or the walker on. */
  const [road, setRoad] = useState<Road | null>(null)
  const [blocks, setBlocks] = useState<readonly Cell[]>([])
  const [land, setLand] = useState<Land>(new Map())
  /** How the game's rooms are seen, which says how an enemy moves by its parts. */
  const [roomView, setRoomView] = useState<CameraView | null>(null)
  const treads = useRef(noTreads())
  /** How the speed arrow is drawn now: which way, and how many screen px a px of speed is. */
  const arrow = useRef({ way: 1, scale: 1 })
  /** What was drawn last, and where its feet were on the stage. */
  const drawn = useRef<{ motion: string; cut: number; facing: number; x: number; y: number; scale: number } | null>(null)
  const held = useRef(new Set<string>())
  const asked = useRef<{ jump: boolean; skill: string | null }>({ jump: false, skill: null })
  /** Space is up again, so a jump may be cut short. */
  const letGo = useRef(false)
  const awakeUntil = useRef(0)
  /** A motion shown because its cell was pressed; the fight waits meanwhile. */
  const preview = useRef<{ art: Art | null; state: CharacterState | null; ms: number; length: number } | null>(null)

  const settings = draft ?? save.settings
  const landEffects = plays?.effects.filter(row => row.effect && row.baked) ?? []
  const landing = landEffects.find(row => row.id === settings.landEffect)
  const [flash, setFlash] = useState<{ id: string; start: number } | null>(null)
  const drawLanding = useLandingEffect(landEffects.find(row => row.id === flash?.id))
  const stamp = usePathStamp(plays?.effects, settings.footpath?.effect)
  const parts = (!hero && settings.parts) || NO_PARTS
  const handArts = useHandArts(gameId, parts.map((part) => part.character))
  const weaponOf = (name: string | undefined): Weapon | undefined => weapons.all.find(({ item }) => item.name === name)
  const previewWeapon = settings.weapon === undefined ? weaponOf(weapons.previewOnly) : undefined
  const weapon = weaponOf(settings.weapon) ?? previewWeapon
  const handOf = (motion: string): SavedHand => Object.hasOwn(handEdits, motion) ? handEdits[motion] : character.motions.find(({ name }) => name === motion)?.hand
  const hands = (motion: string): Hands['frames'] =>
    handFrames(handOf(motion), character.motions.find(({ name }) => name === motion)?.sheet.frameCount ?? 0, weapon?.item.hold)
  const names = save.game?.motionNames ?? CHARACTER_MOTION_DEFAULTS
  const stats = fighterStats(tag, settings)
  const skills = useMemo(() => rules.ownSkills(plays?.skills ?? [], character.name), [plays, character.name])
  const skillOf = (id: string): SkillFile | undefined => skills.find((skill) => skill.id === id)
  const available = useMemo(() => rules.availableSkills(plays?.skills ?? [], character.name), [plays, character.name])
  const plainKeys = rules.plainKeys(available)
  const keys = settings.keys ?? plainKeys
  /** The skill the weapon in the hand puts on Z in the game, over the character's own (weapons.gd). */
  const armedSkill = (holder: CharacterSettings, own: readonly SkillFile[]): string | undefined => {
    const id = holder.weapon !== undefined && arms && Object.hasOwn(arms.weapons, holder.weapon) ? arms.weapons[holder.weapon].skill : undefined
    return own.some((skill) => skill.id === id) ? id : undefined
  }
  const armed = hero ? armedSkill(settings, available) : undefined
  const plainAttacks = rules.plainDistances(available, tag, cell, character.motions)
  const phases = tag === 'boss' ? settings.phases ?? [] : []
  const shownPhase = Math.min(phase, phases.length)
  const attacks = rules.distancesOf(settings, shownPhase, plainAttacks)
  const plainBands = shownPhase === 0 && !settings.attacks
  const motions = character.motions.filter((motion) => !motion.unregistered && !motion.dir)
  const states = rules.statesFor(tag, side)
  const picks = states.map((state) => ({ state, ...rules.statePick(state, character.motions, settings, names, tag, side) }))
  const farthest = Math.max(0, ...[settings.attacks ?? plainAttacks, ...phases.map((entry) => entry.attacks)].flat().map(({ to }) => to))
  const sight = settings.sight === undefined && !settings.attacks && plainAttacks.some(({ to }) => to === FIGHTER_DEFAULTS.thrownSight) ? stats.thrownSight : stats.sight

  useEffect(() => { void window.wb.makerGameSettings(gameId).then(({ tileSize, view }) => { if (tileSize) setCell(tileSize); setRoomView(view ?? null) }, () => undefined) }, [gameId])
  useScreenHelp(HELP)
  useEffect(() => {
    if (!said) return
    const timer = window.setTimeout(() => setSaid(''), 2600)
    return () => window.clearTimeout(timer)
  }, [said])
  useLayoutEffect(() => {
    const node = stage.current
    if (!node) return
    const observer = new ResizeObserver(() => setSize({ width: node.clientWidth, height: node.clientHeight }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // The feet stand where the film above and the keys (or the distances) below leave room for the whole body.
  const compact = size.width <= 1180
  const pictures = useMemo(() => art && picturesOf(art, settings, names, tag, side), [art, settings, names, tag, side])
  const fit = art && pictures && fitOf(art, pictures.move)
  const fitLimit = fit !== null && (fit < 1 || fit > 600)
  // The mark of the speed that fits takes a row of its own.
  const pathExtra = pathOpen && settings.footpath?.enabled && settings.footpath.blocks ? 42 : 0
  const floor = size.height - pathExtra - (cutting ? cutsHeight + 52 : hero ? compact ? 226 : 252 : compact ? 206 : 216) - (fit === null ? 0 : FIT_ROW)
  const zoom = useMemo(() => {
    if (!art || size.width === 0) return 1
    const across = hero ? Infinity : (size.width - 220) / ((tag === 'boss' ? 14 : 8) * cell)
    const standing = Math.min((floor - (pathExtra ? 194 : compact ? 132 : 146)) / art.tall, across)
    return standing >= 1 ? Math.min(5, Math.floor(standing)) : Math.max(0.2, standing)
  }, [art, size.width, floor, compact, hero, tag, cell])
  /** Half as wide as it stands, on the screen. */
  const standHalf = art ? Math.max(art.base.box.x1 - art.base.motion.sheet.frameWidth / 2, art.base.motion.sheet.frameWidth / 2 - art.base.box.x0) * art.scale * zoom : 0

  const otherPictures = useMemo(() => otherArt && opponent && picturesOf(otherArt, opponent.settings, names, opponent.tag, side), [otherArt, opponent, names, side])
  const own = useMemo(() => art && pictures && fighterOf(art, tag, settings, skills, pictures, combatView), [art, pictures, tag, settings, skills, combatView])
  const other = useMemo(() => otherArt && opponent && otherPictures && fighterOf(otherArt, opponent.tag, opponent.settings,
    rules.ownSkills(plays?.skills ?? [], opponent.view.name), otherPictures, combatView), [otherArt, opponent, otherPictures, plays, combatView])

  const startKey = `${character.name}:${tag}:${cell}:${combatView}`
  const started = useRef('')
  if (own && other && art && size.width > 0) {
    if (!world.current || started.current !== startKey) {
      started.current = startKey
      treads.current = noTreads()
      const width = hero ? size.width / zoom : WIDE_WORLD
      const mine = stageBody(own, hero ? width * 0.36 : WIDE_WORLD / 2, 1)
      const theirs = stageBody(other, hero ? width * 0.74 : mine.x + Math.min(Math.max((sight + 1.5) * cell, art.half + 40), (size.width * 0.72) / zoom), -1)
      if (!hero && settings.fly && side) mine.y = mine.homeY = -2 * cell
      world.current = { view: combatView, tile: cell, width, hero: hero ? mine : theirs, enemy: hero ? theirs : mine, awake: !hero, still: false }
    }
    const now = world.current
    const me = hero ? now.hero : now.enemy, you = hero ? now.enemy : now.hero
    if (me.fighter !== own) {
      if (me.fighter.stats.hp !== own.stats.hp || me.hp > own.stats.hp) me.hp = own.stats.hp
      if (!hero && own.settings.fly !== me.fighter.settings.fly) me.y = me.homeY = own.settings.fly && side ? Math.min(me.homeY, -2 * cell) : 0
      me.fighter = own
    }
    you.fighter = other
    now.width = hero ? size.width / zoom : WIDE_WORLD
  }
  const placed = world.current !== null
  const near = nearOpen && hero
  const trying = jumps && hero && side
  const trailing = trails && !hero && roomView && character.trail

  // One loop for the life of the screen; it reads this render's values through the ref.
  const tick = useRef<(dt: number) => void>(() => undefined)
  const time = useRef({ now: 0, rest: 0, camera: null as number | null, mine: { name: '', since: 0 } as PictureClock, theirs: { name: '', since: 0 } as PictureClock, state: '' })
  tick.current = (dt) => {
    if (trying || near || trailing) return
    const at = world.current, ctx = canvas.current?.getContext('2d'), node = stage.current
    if (!at || !art || !otherArt || !pictures || !otherPictures || !ctx || !node) return
    const clock = time.current
    const mine = hero ? at.hero : at.enemy, theirs = hero ? at.enemy : at.hero
    const showing = preview.current
    if (showing) {
      showing.ms += dt
      clock.now += dt
      if (showing.ms >= showing.length) preview.current = null
    } else if (!frozen.current && !fitting) {
      const dx = Number(held.current.has('ArrowRight')) - Number(held.current.has('ArrowLeft'))
      const run = running.current, reach = Math.max(cell / 2, Math.min(RUN_CELLS * cell, Math.abs(theirs.x - mine.home) - cell))
      const turn = Math.max(standHalf / zoom, EDGE), [low, high] = hero ? [turn, at.width - turn] : [mine.home - reach, mine.home + reach]
      if (hero && (dx || asked.current.jump || asked.current.skill)) awakeUntil.current = clock.now + 6000
      if (hero) at.awake = !pathOpen && clock.now < awakeUntil.current
      at.still = node.querySelector('.cs-handle:hover, .cs-handle:focus-visible, .cs-band:hover') !== null
      clock.rest += dt
      while (clock.rest >= 1) {
        const went = run ? runningWay(run, mine.x, low, high) : 0
        at.pace = run && !hero ? went : undefined
        stepStage(at, { dx: hero && run ? went : dx, held: !letGo.current, ...asked.current })
        asked.current = { jump: false, skill: null }
        clock.rest--
        clock.now++
        const picture = pictureOf(mine, art, pictures, clock.now, clock.mine, side)
        tread(treads.current, mine, picture, art.scale, clock.now)
        cuts.hear(picture, clock.now)
      }
    }
    const way = hero || theirs.x >= mine.x ? 1 : -1
    if (hero) clock.camera = 0
    else {
      const anchor = Math.max(150, art.half * zoom + 40, standHalf + 26 + (settings.drops?.length ?? 0) * 48)
      const wanted = mine.x * zoom - (way > 0 ? anchor : size.width - anchor)
      clock.camera = clock.camera === null || Math.abs(wanted - clock.camera) > size.width * 3 ? wanted : clock.camera + (wanted - clock.camera) * Math.min(1, dt / 90)
    }
    const camera = clock.camera
    const dpr = window.devicePixelRatio || 1
    if (ctx.canvas.width !== Math.round(size.width * dpr) || ctx.canvas.height !== Math.round(size.height * dpr)) {
      ctx.canvas.width = Math.round(size.width * dpr)
      ctx.canvas.height = Math.round(size.height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // The view goes up with a high jump, so the hero and its health stay in sight.
    const rise = hero ? Math.max(0, Math.min(-mine.y * zoom, (compact ? 144 : 158) - (floor + (mine.y - art.tall) * zoom))) : 0
    const layout: StageLayout = { flatShadows: room?.flatShadows, width: size.width, height: size.height, floor: Math.round(floor + rise), zoom }
    drawGround(ctx, layout, cell, camera, room, mine.home)
    if (hero) drawFootpath(ctx, steps.current, settings.footpath, layout, mine.x, side && mine.y < 0, clock.now, cell, stamp)
    if (!settings.footpath?.enabled && !showing && !fitting) drawTreads(ctx, treads.current, layout, camera, clock.now)
    const facing = pictureOf(theirs, otherArt, otherPictures, clock.now, clock.theirs, side), theirWeapon = weaponOf(opponent?.settings.weapon)
    const theirHand = theirWeapon && handsOf(otherArt.view, facing.art.motion.name, theirWeapon)[facing.frame]
    if (!pathOpen) drawBody(ctx, theirs, otherArt, facing, layout, camera, theirWeapon && { weapon: theirWeapon, hand: theirHand, alpha: 1 })
    let shown = pictureOf(mine, art, pictures, clock.now, clock.mine, side)
    if (showing) {
      const { art: motion, state, ms } = showing
      const length = msOf(motion)
      shown = motion ? { state, art: motion, alpha: 1, frame: frameOf(motion, motion.motion.loop === false || state === 'defeat' ? Math.min(ms, length - 1) : ms % length) }
        : { state, art: shown.art, frame: 0, alpha: state === 'defeat' ? Math.max(0, 1 - ms / 900) : 1 }
      if (motion) cuts.hearShown(motion, showing, ms, shown.frame, clock.now)
      if (!motion && state === 'hit') mine.flashMs = Math.max(0, 300 - ms)
    }
    const still = fitting && art.all.get(fitting.motion)
    if (fitting && still) shown = { state: null, art: still, frame: fitting.cut, alpha: 1 }
    const motionName = shown.art.motion.name
    const hand = weapon && hands(motionName)[shown.frame], scale = zoom * art.scale
    drawBody(ctx, mine, art, shown, layout, camera, weapon && { weapon, hand, alpha: previewWeapon ? 0.45 : 1 })
    drawn.current = { motion: motionName, cut: shown.frame, facing: mine.facing, scale, x: Math.round(mine.x * zoom - camera), y: Math.round(layout.floor + mine.y * zoom) }
    drawAttacks(ctx, at, layout, camera)
    drawHands(ctx, mine, art.scale, parts, handArts, shown.alpha, layout, camera)
    const px = (value: number): string => `${Math.round(value * 10) / 10}px`
    node.toggleAttribute('data-hand', !!hand)
    node.toggleAttribute('data-model', shown.art.motion.pictureSource === 'model')
    if (hand) {
      const { motion: { sheet }, feet } = shown.art
      node.style.setProperty('--hx', px(drawn.current.x + mine.facing * (hand.at[0] + 0.5 - Math.floor(sheet.frameWidth / 2)) * scale))
      node.style.setProperty('--hy', px(drawn.current.y + (hand.at[1] + 0.5 - feet) * scale))
    }
    if (flash) drawLanding(ctx, performance.now() - flash.start, drawn.current.x, drawn.current.y, zoom)
    // The arrow starts at the feet and gets shorter where the stage ends.
    const goes = hero || running.current ? mine.facing : way, feetAt = mine.x * zoom - camera
    const space = Math.max(24, (goes > 0 ? size.width - feetAt : feetAt) - 24)
    arrow.current = { way: goes, scale: Math.min(zoom, space / Math.max(stats.speed, fit ?? 0, 1)) }
    node.style.setProperty('--goes', String(goes))
    node.style.setProperty('--long', px(stats.speed * arrow.current.scale))
    node.style.setProperty('--fit', px((fit ?? 0) * arrow.current.scale))
    node.style.setProperty('--floor', px(layout.floor))
    node.style.setProperty('--x', px(mine.x * zoom - camera))
    node.style.setProperty('--lift', px(mine.y * zoom))
    node.style.setProperty('--ox', px(theirs.x * zoom - camera))
    node.style.setProperty('--olift', px(theirs.y * zoom))
    node.style.setProperty('--way', String(way))
    node.style.setProperty('--face', String(mine.facing))
    node.style.setProperty('--left', String(mine.hp / Math.max(1, stats.hp)))
    const state = shown.state ?? ''
    if (clock.state !== state) {
      clock.state = state
      for (const item of node.querySelectorAll<HTMLElement>('[data-state]')) item.toggleAttribute('data-now', item.dataset.state === state)
    }
  }
  // The handles are first painted where they belong, not at the top left until the loop comes round.
  useLayoutEffect(() => tick.current(0), [placed])
  useEffect(() => {
    let id = 0, last = performance.now()
    const frame = (now: number): void => {
      tick.current(Math.min(50, now - last))
      last = now
      id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [])

  const closePop = useCallback(() => { setPop(null); setPicked(null) }, [])
  const openPop = (node: Element, label: string, content: ReactNode, above = false): void => {
    const box = node.getBoundingClientRect()
    const landing = node.matches('[data-state="land"]')
    setPop({ landing, x: landing ? box.left : box.left + box.width / 2, y: above ? box.top - 8 : box.bottom + 8, above, label, content })
  }
  const act = (text: ReactNode, run: () => void, pressed?: boolean): ReactNode =>
    <button type="button" aria-pressed={pressed} onClick={() => { closePop(); run() }}>{text}</button>
  const self = (): StageWorld['hero'] | null => world.current && (hero ? world.current.hero : world.current.enemy)

  /** A handle being dragged: the picture follows, and the change is saved when it is let go. */
  const pull = (event: ReactPointerEvent, change: (current: CharacterSettings, dx: number, dy: number) => CharacterSettings, click?: () => void, live = false): void => {
    const from = save.settings
    let next = from
    setPop(null)
    drag(event, {
      move: (dx, dy) => { frozen.current = !live; next = change(from, dx, dy); setDraft(next) },
      end: (_event, cancelled) => { frozen.current = false; setDraft(null); if (!cancelled) save.commit(() => next) },
      click,
    })
  }

  const setRunning = (on: boolean): void => {
    preview.current = null
    running.current = on ? { dir: self()?.facing ?? 1, restMs: 0 } : null
    setRuns(on)
  }
  /** Follows the pointer from move to move: the arrow turns and changes its scale while the character runs. */
  const pullSpeed = (event: ReactPointerEvent): void => {
    let speed = stats.speed, last = 0
    pull(event, (current, dx) => {
      speed = Math.max(1, Math.min(600, speed + arrow.current.way * (dx - last) / arrow.current.scale))
      last = dx
      return withSpeed(current, speed)
    }, undefined, hero || runs)
  }

  // ── The weapon and the hand it is held in ──
  const isMissing = settings.weapon !== undefined && weapons.items !== null && !weapons.items.some(({ name }) => name === settings.weapon)
  const writeHand = async (motion: string, hand: SavedHand, before: SavedHand): Promise<void> => {
    putHand(motion, hand)
    const result = await window.wb.saveHand(gameId, character.name, motion, hand ?? null).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
    if (result.ok) return
    putHand(motion, before)
    setNotice(`손 자리를 저장하지 못했습니다 · ${result.message}`)
  }
  const edited = ({ motion, frames }: Hands): SavedHand => editHand(handOf(motion), frames, weapon?.item.hold) ?? undefined
  const saveHands = ({ motion, frames }: Hands): void => {
    const before = handOf(motion), hand = edited({ motion, frames })
    if (JSON.stringify(hands(motion)) === JSON.stringify(frames)) return
    const go = (): void => void writeHand(motion, hand, before)
    go()
    save.note({ back: () => void writeHand(motion, before, hand), forth: go })
  }
  /** Keeps a point on the frame of the cut being fitted. */
  const onFrame = (motion: string, x: number, y: number): WeaponPoint => {
    const { frameWidth = 1, frameHeight = 1 } = character.motions.find(({ name }) => name === motion)?.sheet ?? {}
    return [Math.max(0, Math.min(frameWidth - 1, Math.round(x))), Math.max(0, Math.min(frameHeight - 1, Math.round(y)))]
  }
  /** The cut on show: the one picked to fit, even before it is drawn. */
  const cutOnShow = () => drawn.current && { ...drawn.current, ...fitting }
  const spotAt = (clientX: number, clientY: number): WeaponPoint | null => {
    const box = stage.current?.getBoundingClientRect(), on = cutOnShow(), shown = on && art?.all.get(on.motion)
    if (!box || !on || !shown) return null
    return onFrame(on.motion, (clientX - box.left - on.x) * on.facing / on.scale + Math.floor(shown.motion.sheet.frameWidth / 2) - 0.5, (clientY - box.top - on.y) / on.scale + shown.feet - 0.5)
  }
  const openFitting = (motion: string, cut: number): void => {
    closePop()
    preview.current = null
    const body = self()
    if (body) { body.casts = []; body.event = null }
    setFitting({ motion, cut })
  }
  /** Takes the hand of the cut on show: that cut stops, and its hand follows the pointer. */
  const pullHand = (event: ReactPointerEvent, here: boolean): void => {
    const on = cutOnShow()
    if (!on) return
    const { motion, cut } = on, frames = hands(motion)
    const start = here ? spotAt(event.clientX, event.clientY) : frames[cut]?.at ?? null
    if (!start) return
    openFitting(motion, cut)
    let next = here ? placeHand(frames, cut, start) : frames
    if (here) putHand(motion, edited({ motion, frames: next }))
    drag(event, {
      move: (dx, dy) => { next = placeHand(frames, cut, onFrame(motion, start[0] + dx * on.facing / on.scale, start[1] + dy / on.scale)); putHand(motion, edited({ motion, frames: next })) },
      end: (_event, cancelled) => { if (cancelled) putHand(motion, handOf(motion)); else saveHands({ motion, frames: next }) },
      click: () => saveHands({ motion, frames: next }),
    })
  }
  const nudgeHand = (dx: number, dy: number): void => {
    const on = cutOnShow(), hand = on && hands(on.motion)[on.cut]
    if (!hand) return
    openFitting(on.motion, on.cut)
    saveHands({ motion: on.motion, frames: placeHand(hands(on.motion), on.cut, onFrame(on.motion, hand.at[0] + dx * on.facing, hand.at[1] + dy)) })
  }
  const changeCut = (change: Partial<HandFrame> | null): void => {
    if (!fitting) return
    saveHands({ motion: fitting.motion, frames: hands(fitting.motion).map((hand, index) => index !== fitting.cut || !hand ? hand : change && { ...hand, ...change }) })
  }
  const equip = (name: string, at?: WeaponPoint | null): void => {
    save.commit((current) => rules.setWeapon(current, name))
    const on = cutOnShow(), body = on && art?.all.get(on.motion)
    if (!on || !body) return
    if (character.motions.some(({ name }) => hands(name).some(Boolean))) {
      if (!hands(on.motion)[on.cut]) setSaid('이 그림에는 손 자리가 없어 무기가 안 보입니다 · 무기를 눌러 맞추세요')
      return
    }
    // Nobody marked a hand yet: it goes where the weapon was let go, else on the middle of the body.
    openFitting(on.motion, on.cut)
    const middle = onFrame(on.motion, (body.box.x0 + body.box.x1) / 2, (body.box.y0 + body.box.y1) / 2)
    saveHands({ motion: on.motion, frames: placeHand(hands(on.motion), on.cut, at ?? middle) })
    setSaid('손 자리를 찍은 동작에서만 무기가 보입니다')
  }
  const unequip = async (): Promise<void> => {
    if (weapons.previewOnly !== undefined) {
      const result = await window.wb.saveEquipment(gameId, character.name, null).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
      if (!result.ok) { setNotice(result.message); return }
      weapons.reload()
    }
    setFitting(null)
    save.commit((current) => rules.setWeapon(current, null))
  }
  const pressWeapon = (name: string, node: Element): void => {
    const found = weaponOf(name)
    if (!found) return
    const missing = character.motions.some(m => m.hasOriginalWeapon)
      ? character.motions.filter(m => !m.weaponless).map(m => m.name) : []
    openPop(node, weaponName(found), <>
      {missing.length > 0 && <span className="cs-pop-text cs-pop-long">원래 무기가 함께 보임 · {missing.join(', ')}</span>}
      {settings.weapon !== name && act(previewWeapon === found ? '게임에서도 들기' : '손에 들기', () => equip(name))}
      {weapon === found && drawn.current && act('손 자리 맞추기', () => { if (drawn.current) openFitting(drawn.current.motion, drawn.current.cut) })}
      {weapon === found && act('손에서 놓기', () => void unequip())}
      {!hero && !isKey(name) && act('쓰러지면 떨어뜨리기', () => leave(name))}
    </>)
  }

  // ── An enemy that moves by its parts: a snake that follows its head, or a body on its feet ──
  const openTrail = (): void => { closePop(); cuts.open(null); setRunning(false); setTrails(!trails) }
  const turnTrail = (on: boolean, node: Element): void => {
    const { trail } = character
    if (!trail) return
    const turn = (): void => save.commit((current) => rules.setTrail(current, trail, { enabled: on }))
    const loses = on ? [
      character.motions.some(({ hurtboxes }) => hurtboxes?.length) && `동작마다 정한 맞는 범위 대신 ${rules.hitPartName(trail)}의 주황색 범위로 맞습니다.`,
      motions.length > 1 && `걷거나 공격할 때도 동작 그림 대신 ${PARTS_SAID[trail.kind]} 그림이 보입니다. 공격이 맞는 범위와 이펙트, 소리는 그대로입니다.`,
      settings.weapon !== undefined && `손에 든 무기는 앞쪽에 물고 ${CARRIES[trail.kind]} 따라 돕니다. 「이동 미리보기」에는 무기가 보이지 않습니다.`,
      parts.length > 0 && `${handsTurn(trail.kind, roomView)} 「이동 미리보기」에는 손이 보이지 않습니다.`
    ].filter((text) => text !== false) : []
    if (!loses.length) { turn(); return }
    openPop(node, rules.trailWay(trail), <>{loses.map((text) => <span key={text} className="cs-pop-text cs-pop-long">{text}</span>)}<span className="cs-pop-text cs-pop-long">「기본 동작」을 누르면 모두 전처럼 돌아옵니다.</span>{act('이대로 켜기', turn)}</>, true)
  }

  // ── What it leaves when it falls ──
  const items = characters.filter(({ name, kind }) => kind === 'item' && !weaponOf(name))
  const nameOf = (item: string): string => characters.find(({ name }) => name === item)?.displayName ?? item
  const thumbOf = (item: string): ReactNode => {
    const found = weaponOf(item), row = items.find(({ name }) => name === item)
    return found ? <WeaponThumb weapon={found} size={40} /> : row ? <ItemThumb row={row} /> : '?'
  }
  const drops = hero ? [] : settings.drops ?? []
  const goneDrop = drops.findIndex(({ item }) => !characters.some(({ name, kind }) => name === item && kind === 'item'))
  const isKey = (item: string): boolean => keyItems?.includes(item) ?? false
  const leave = (item: string): void => {
    if (drops.length >= MAX_DROPS) setSaid(`${MAX_DROPS}개까지 떨어뜨립니다`)
    else save.commit((current) => rules.addDrop(current, item))
  }
  const pressItem = (name: string, node: Element): void => openPop(node, nameOf(name), act('쓰러지면 떨어뜨리기', () => leave(name)))
  const pressDrop = (index: number, node: Element): void => openPop(node, nameOf(drops[index].item), <>
    {act('하나 더', () => leave(drops[index].item))}
    {act('빼기', () => save.commit((current) => rules.removeDrop(current, index)))}
  </>, true)
  // ── Hands on a body ──
  const rowOf = (name: string): CharacterRow | undefined => characters.find((row) => row.name === name)
  const attach = (name: string, clientX: number, clientY: number): void => {
    const body = self(), box = stage.current?.getBoundingClientRect(), sheet = rowOf(name)?.thumb
    if (!body || !box || !art) return
    if (parts.length >= rules.MAX_HANDS) { setSaid(`손은 ${rules.MAX_HANDS}개까지 붙일 수 있습니다`); return }
    const long = zoom * art.scale
    // The pointer holds the middle of the picture; the place is kept from feet to feet.
    save.commit((current) => rules.addHand(current, name, (clientX - box.left + (time.current.camera ?? 0) - body.x * zoom) / long * body.facing,
      (clientY - box.top - floor - body.y * zoom) / long + (sheet?.frameHeight ?? 0) / 2))
    setSaid('손을 붙였습니다 · 체력은 몸과 함께 씁니다')
  }
  const pressHand = (index: number, node: Element): void => {
    const row = rowOf(parts[index].character)
    openPop(node, `손 ${row?.displayName ?? parts[index].character}`, <>
      {act('뒤집기', () => save.commit((current) => rules.flipHand(current, index)), parts[index].facing === 'left')}
      {act('떼기', () => save.commit((current) => rules.removeHands(current, (_part, i) => i === index)))}
      {row && act('이 손의 공격 정하기', () => onShow(row.name))}
    </>)
  }
  const goneHands = parts.filter(({ character: name }) => !rowOf(name)).map(({ character: name }) => name)

  // ── Skills ──
  const spotOf = (id: string): string => {
    if (settings.auto === id && hero) return '저절로'
    return SKILL_KEYS.find((key) => keys[key] === id) ?? ''
  }
  const newSkillOf = (motion: CharacterView['motions'][number]): SkillFile => {
    const made = rules.skillFromMotion(character.name, motion, combatView, attackBoxOf(art, motion.name, combatView))
    const at = shotStartOf(art, motion.name, made.activeStart, weapon?.item.hold, side && other ? hurtMiddle(other.rules) : undefined)
    return at ? startShot(made, at, combatView) : made
  }
  /** Saves a new skill; undoing takes it away again unless something in it has changed since. */
  const makeSkill = async (draft: SkillFile): Promise<string | null> => {
    const result = await window.wb.createSkill(gameId, draft)
    if (!result.ok) { setNotice(result.message); return null }
    const { id } = result
    const read = async (): Promise<string | undefined> => {
      const entry = (await window.wb.listPlayAssets(gameId)).skills.find((skill) => skill.id === id)
      return entry && JSON.stringify(entry.skill)
    }
    const made = await read()
    const run = (step: () => Promise<void>) => (): void => void step().then(reloadSkills).catch((error: unknown) => setNotice(errorText(error)))
    save.note({
      back: run(async () => {
        if (await read() !== made) { setNotice(`「${draft.name}」은 만든 뒤에 고쳐서 지우지 않았습니다`); return }
        const gone = await window.wb.deleteSkill(gameId, id)
        if (!gone.ok) { setNotice(gone.message); return }
        closePop()
        setSaid(`「${draft.name}」 스킬을 만들기 전으로 되돌렸습니다`)
      }),
      forth: run(async () => {
        if (await read() !== undefined) return
        const again = await window.wb.createSkill(gameId, draft)
        if (!again.ok) setNotice(again.message)
      })
    })
    await reloadSkills()
    return id
  }
  /** The skill of this motion, made now when there is none. */
  const skillFor = async (name: string): Promise<string | null> => {
    const had = skills.find((skill) => skill.motion === name)
    if (had) return had.id
    const motion = character.motions.find((entry) => entry.name === name)
    if (!motion) return null
    try {
      const id = await makeSkill(newSkillOf(motion))
      if (id) setSaid(`「${name}」 스킬이 생겼습니다 · ${WAY_WORD[rules.motionWay(name)]}`)
      return id
    } catch (error) { setNotice(errorText(error)); return null }
  }
  const skillIdOf = (piece: Carried): Promise<string | null> => piece.kind === 'skill' ? Promise.resolve(piece.id) : skillFor(piece.id)
  const drop = async (piece: Carried, target: string, clientX: number, clientY = 0): Promise<void> => {
    const [place, at] = target.split(':')
    setNotice('')
    if (place === 'part') { attach(piece.id, clientX, clientY); return }
    if (place === 'hand') { equip(piece.id, spotAt(clientX, clientY)); return }
    if (place === 'feet') { leave(piece.id); return }
    if (place === 'state') { save.commit((current) => rules.setMotion(current, at as CharacterState, piece.id)); return }
    const plain = plainKeys, bands = plainAttacks
    const reach = place === 'band' && stage.current && world.current
      ? Math.abs(clientX - stage.current.getBoundingClientRect().left + (time.current.camera ?? 0) - world.current.enemy.x * zoom) / zoom / cell : 0
    const id = await skillIdOf(piece)
    if (!id) return
    if (place === 'key') save.commit((current) => rules.putOnKey(current, plain, at as SkillKey, id))
    if (place === 'key' && at === 'Z' && armed && weapon) setSaid(`「${weaponName(weapon)}」을 든 동안에는 무기의 스킬이 Z로 나갑니다`)
    if (place === 'body') { save.commit((current) => rules.setAuto(current, plain, id)); awakeUntil.current = time.current.now + 6000 }
    if (place !== 'band') return
    const index = Number(at)
    const skill = skillOf(id) ?? (await window.wb.listPlayAssets(gameId).catch(() => null))?.skills.find((entry) => entry.id === id)?.skill
    const near = skill ? rules.closeReach(skill, cell, character.motions) : undefined
    save.commit((current) => {
      const before = rules.distancesOf(current, shownPhase, bands), next = rules.putAtDistance(before, index, id, reach, near)
      const wanted = before[index]?.to ?? reach
      if (next[index] && next[index].to < Math.floor(wanted * 2) / 2) setSaid(`${skill?.name ?? '공격'}이 닿는 ${next[index].to}칸까지로 줄였습니다`)
      return rules.setDistances(current, shownPhase, next)
    })
  }
  const accepts = (piece: Carried, target: string): boolean => {
    const place = target.split(':')[0]
    if (piece.kind === 'part' || place === 'part') return piece.kind === 'part' && place === 'part'
    if (place === 'feet') return (piece.kind === 'weapon' || piece.kind === 'item') && !isKey(piece.id)
    if (piece.kind === 'item') return false
    if (piece.kind === 'weapon' || place === 'hand') return piece.kind === 'weapon' && place === 'hand'
    if (place === 'state') return piece.kind === 'motion'
    const base = basePicture(character.motions)
    if (piece.kind === 'motion' && piece.id === base?.name) return false
    return place === 'band' ? !hero : hero
  }
  const carry = (event: ReactPointerEvent, piece: Carried, { click, miss }: { click: () => void; miss?: () => void }): void => {
    let hot: Element | null = null
    const targetAt = (at: PointerEvent): Element | null => document.elementsFromPoint(at.clientX, at.clientY)
      .map((node) => node.closest('[data-drop]')).find((node) => node instanceof HTMLElement && accepts(piece, node.dataset.drop ?? '')) ?? null
    drag(event, {
      click,
      move: (_dx, _dy, at) => {
        setPop(null)
        setCarried(piece)
        if (piece.kind === 'part') frozen.current = true
        if (ghost.current) { ghost.current.style.left = `${at.clientX}px`; ghost.current.style.top = `${at.clientY}px` }
        const next = targetAt(at)
        if (next === hot) return
        hot?.removeAttribute('data-hot')
        next?.setAttribute('data-hot', '')
        hot = next
      },
      end: (at, cancelled) => {
        const target = targetAt(at)
        hot?.removeAttribute('data-hot')
        setCarried(null)
        if (piece.kind === 'part') frozen.current = false
        if (cancelled) return
        if (target instanceof HTMLElement) void drop(piece, target.dataset.drop ?? '', at.clientX, at.clientY)
        else miss?.()
      },
    })
  }
  const useSkill = (id: string): void => {
    const body = self()
    if (!body || !world.current) return
    preview.current = null
    setFitting(null)
    if (hero) asked.current.skill = id
    else { body.restMs = 0; castSkill(world.current, body, id) }
  }
  const pressSkill = (id: string, node: Element): void => {
    const skill = skillOf(id)
    if (!skill) return
    useSkill(id)
    const on = hero ? spotOf(id) !== '' : attacks.some((attack) => attack.skill === id)
    openPop(node, skill.name, <>
      {hero && <span className="cs-pop-text">쓸 키를 누르세요</span>}
      {hero && settings.auto !== id && act('저절로 나가게', () => void drop({ kind: 'skill', id }, 'body', 0))}
      {!hero && !on && attacks.length < rules.MAX_DISTANCES && act('이 거리 다음에 쓰기', () => void drop({ kind: 'skill', id }, `band:${attacks.length}`, 0))}
      {onOpenSkill && act('스킬 열기', () => onOpenSkill(id))}
      {onOpenSkill && act('스킬에서 소리 놓기', () => onOpenSkill(id))}
      {on && act('빼기', () => save.commit((current) => hero ? rules.takeOff(current, plainKeys, id)
        : rules.setDistances(current, shownPhase, rules.distancesOf(current, shownPhase, plainAttacks).filter((attack) => attack.skill !== id))))}
    </>, true)
    setPicked(id)
  }
  const pressArmed = (id: string, node: Element): void => {
    useSkill(id)
    openPop(node, skillOf(id)?.name ?? '', <>
      <span className="cs-pop-text">{weapon && weaponName(weapon)}의 스킬</span>
      {act('무기에서 바꾸기', () => onShow(settings.weapon ?? ''))}
      {onOpenSkill && act('스킬 열기', () => onOpenSkill(id))}
    </>, true)
  }
  const pickKey = (key: SkillKey): void => {
    if (!picked) return
    void drop({ kind: 'skill', id: picked }, `key:${key}`, 0)
    closePop()
  }

  // ── Motions ──
  const show = (state: CharacterState | null, motion: Art | null): void => {
    const body = self()
    setFitting(null)
    if (state === 'jump' && hero && side) { preview.current = null; letGo.current = false; asked.current.jump = true; return }
    if (body) { body.event = null; body.casts = [] }
    preview.current = { art: motion, state, ms: 0, length: Math.max(1200, msOf(motion)) }
  }
  const openSounds = (state: CharacterState | null, name: string): void => {
    cuts.open(name)
    setNearOpen(false)
    setJumps(false)
    if (state === 'move') setRunning(true)
    else show(state, art?.all.get(name) ?? null)
  }
  const choice = (name: string, run: () => void, pressed = false): ReactNode => <button key={name} type="button" className="cs-pop-motion" aria-pressed={pressed} onClick={() => { closePop(); run() }}>
    <MotionThumb art={art?.all.get(name)} width={40} height={40} />{name}</button>
  const pickLanding = (node: Element) => {
    const choose = (id?: string) => save.commit(current => ({ ...current, landEffect: id }))
    openPop(node, '착지 이펙트', <>
      <span className="cs-pop-text cs-pop-long">1.5칸 이상 내려오면 발밑에 한 번</span>
      {act('없음', () => choose(), !settings.landEffect)}
      {landEffects.map(({ id, effect, sheetImage, layerImages }) => effect && <button key={id} type="button" className="cs-pop-motion"
        aria-pressed={settings.landEffect === id} onMouseEnter={() => setFlash({ id, start: performance.now() })}
        onClick={() => { closePop(); choose(id) }}>
        <EffectThumb effect={effect} sheet={sheetImage} layerImages={layerImages} size={58} animate loop transparent />{effect.name}
      </button>)}
      {!landEffects.length && <span className="cs-pop-text cs-pop-long">이펙트를 먼저 구워 주세요.</span>}
    </>)
  }
  const pressState = (pick: typeof picks[number], node: Element): void => {
    const { state, motion, own: chosen } = pick
    show(state, motion ? art?.all.get(motion.name) ?? null : null)
    openPop(node, STATE_LABEL[state], <>
      {hero && side && state === 'land' && act(`착지 이펙트 · ${landing?.effect?.name ?? settings.landEffect ?? '없음'}`, () => pickLanding(node))}
      {motions.map(({ name }) => choice(name, () => save.commit((current) => rules.setMotion(current, state, name)), name === motion?.name))}
      {chosen && act('떼기', () => save.commit((current) => rules.setMotion(current, state, null)))}
      {onRequestMotion && act('aixel에서 만들기', () => onRequestMotion(character.name, STATE_LABEL[state]))}
      {motion && act('소리 놓기', () => openSounds(state, motion.name))}
      {motion && act('그림 살피기', () => onInspect(motion.name))}
    </>)
  }
  const pressMotion = (name: string, node: Element): void => {
    show(null, art?.all.get(name) ?? null)
    openPop(node, name, <>
      {states.map((state) => <span key={state}>{act(STATE_LABEL[state], () => save.commit((current) => rules.setMotion(current, state, name)))}</span>)}
      {name !== basePicture(character.motions)?.name && act('스킬로', () => void skillFor(name).then((id) => { if (id) setPicked(id) }))}
      {act('소리 놓기', () => openSounds(null, name))}
      {act('그림 살피기', () => onInspect(name))}
    </>)
  }
  const skillMotions = motions.filter(({ name }) => name !== basePicture(character.motions)?.name)
  const pressNew = (node: Element, from = skillMotions): void => openPop(node, '새 스킬로 쓸 동작', from.length === 0
    ? <span className="cs-pop-text cs-pop-long">{skillMotions.length ? '남은 동작이 없습니다. 이미 만든 스킬을 쓰거나, 「새 스킬」을 눌러 같은 동작으로 하나 더 만드세요.' : '스킬로 쓸 동작이 없습니다. aixel에서 기준 그림 외에 동작을 추가한 뒤 다시 가져오세요.'}</span>
    : from
    .map(({ name }) => choice(name, () => void (async () => {
      const motion = character.motions.find((entry) => entry.name === name)
      if (!motion) return
      try {
        const draft = newSkillOf(motion)
        const id = await makeSkill({ ...draft, name: rules.freeSkillName(draft.name, skills) })
        if (!id) return
        setPicked(id)
        setSaid({ id, name: draft.name })
      } catch (error) { setNotice(errorText(error)) }
    })())), true)

  const saveRole = async (next: FighterTag): Promise<void> => {
    const before = tag
    setTag(next)
    setPhase(0)
    closePop()
    try {
      const result = await window.wb.assetSetRole(gameId, character.name, next)
      if (result.ok) onCharacter((view) => view?.name === character.name ? { ...view, role: next } : view)
      else { setTag(before); setNotice(result.message) }
    } catch (error) { setTag(before); setNotice(errorText(error)) }
  }

  // ── Keyboard on the stage ──
  const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined)
  onKey.current = (event) => {
    if (event.isComposing || isEditableTarget(event.target) || document.querySelector('section.help, dialog[open]:not(.standin-jump)') !== null) return
    if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') { event.preventDefault(); if (event.shiftKey) save.redo(); else save.undo(); return }
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const key = KEY_CODES[event.code]
    if (picked && key && hero) { event.preventDefault(); if (!event.repeat) pickKey(key); return }
    if (event.code === 'Escape') {
      closePop()
      if (pathOpen) { setPathOpen(false); return }
      if (fitting) { setFitting(null); return }
      if (cutting) { cuts.open(null); return }
      // Let go of a value, so the arrow keys walk again.
      if (document.activeElement instanceof HTMLElement && document.activeElement.matches('.cs-handle')) document.activeElement.blur()
      return
    }
    if (fitting) {
      const count = hands(fitting.motion).length, step = event.code === 'ArrowLeft' ? -1 : event.code === 'ArrowRight' ? 1 : 0
      if (step) { event.preventDefault(); setFitting({ ...fitting, cut: (fitting.cut + step + count) % count }) }
      return
    }
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') { event.preventDefault(); if (running.current) setRunning(false); preview.current = null; held.current.add(event.code); return }
    if (event.code === 'Space') {
      if (controlTarget(event.target)) return
      event.preventDefault()
      if (!event.repeat && side) { preview.current = null; letGo.current = false; asked.current.jump = true }
      return
    }
    if (trying || near || trailing) return
    const theirs = opponent ? rules.availableSkills(plays?.skills ?? [], opponent.view.name) : []
    const heroKeys = hero ? keys : opponent ? opponent.settings.keys ?? rules.plainKeys(theirs) : {}
    const skill = key && ((key === 'Z' && (hero ? armed : opponent && armedSkill(opponent.settings, theirs))) || heroKeys[key])
    if (skill && !event.repeat) { event.preventDefault(); preview.current = null; asked.current.skill = skill }
  }
  useEffect(() => {
    const down = (event: KeyboardEvent): void => onKey.current(event)
    const up = (event: KeyboardEvent): void => { held.current.delete(event.code); if (event.code === 'Space') letGo.current = true }
    const clear = (): void => { held.current.clear(); letGo.current = true }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', clear) }
  }, [])

  const tryInGodot = async (): Promise<void> => {
    const scene = save.game?.startScene
    if (!scene || opening) return
    setOpening(true)
    setNotice('')
    try {
      const result = await window.wb.playGodotScene(gameId, scene)
      if (!result.ok) setNotice(result.message ?? 'Godot을 열지 못했습니다.')
    } catch (error) { setNotice(errorText(error)) } finally { setOpening(false) }
  }

  // ── Values over the picture ──
  const plainOf = (key: 'hp' | 'speed' | 'sight'): number => fighterStats(tag, { ...settings, [key]: undefined })[key]
  const withHp = (current: CharacterSettings, value: number): CharacterSettings => rules.setValue(current, 'hp', Math.max(1, Math.min(9999, Math.round(value))), plainOf('hp'))
  const withSpeed = (current: CharacterSettings, value: number): CharacterSettings => rules.setValue(current, 'speed', Math.max(1, Math.min(600, Math.round(value))), plainOf('speed'))
  const withSight = (current: CharacterSettings, value: number): CharacterSettings =>
    rules.setValue(current, 'sight', Math.max(farthest, 0.5, Math.min(99, Math.round(value * 2) / 2)), plainOf('sight'))
  const withBand = (current: CharacterSettings, index: number, to: number): CharacterSettings => {
    const far = current.sight ?? 99
    return rules.setDistances(current, shownPhase, rules.moveDistance(rules.distancesOf(current, shownPhase, plainAttacks), index, Math.min(far, to)))
  }
  const withPhase = (current: CharacterSettings, index: number, hp: number): CharacterSettings => rules.setPhase(current, index, stats.hp, hp, plainAttacks)
  const point = Math.min(20, (tag === 'boss' ? 300 : 220) / stats.hp)
  const barWidth = Math.round(point * stats.hp)
  const splitAt = phases.map((entry) => phaseHp(stats.hp, entry.belowPercent))
  const addPhase = (hp: number): void => { save.commit((current) => withPhase(current, phases.length, hp)); setPhase(phases.length + 1) }
  const choosePhase = (index: number): void => {
    setPhase(index)
    const body = self()
    if (body) { body.hp = index === 0 ? stats.hp : splitAt[index - 1]; body.event = null }
  }
  const way = (): number => Number(stage.current?.style.getPropertyValue('--way') || 1)

  const used = new Set([...picks.map(({ motion }) => motion?.name), ...skills.map((skill) => skill.motion), basePicture(character.motions)?.name])
  const spare = motions.filter(({ name }) => !used.has(name))
  const free = skills.filter(({ id }) => hero ? spotOf(id) === '' : !attacks.some((attack) => attack.skill === id))
  const skillPiece = (id: string, className: string, extra: { miss?: () => void } = {}): ReactNode => {
    const skill = skillOf(id)
    const press = (node: Element): void => pressSkill(id, node)
    return <button key={id} type="button" className={`cs-piece ${className}`} data-picked={picked === id || undefined} aria-label={skill ? `스킬 ${skill.name}` : `없는 스킬 ${id}`}
      onPointerDown={(event) => { const node = event.currentTarget; carry(event, { kind: 'skill', id }, { click: () => press(node), ...extra }) }}
      onClick={(event) => { if (event.detail === 0) press(event.currentTarget) }}>
      <MotionThumb art={skill && art?.all.get(skill.motion)} width={56} height={40} /><b>{skill?.name ?? '없는 스킬'}</b></button>
  }
  const newButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!newSkill?.current || !newButton.current || !save.game || !plays || !art) return
    newSkill.current = false
    pressNew(newButton.current, newSkill.unused ? spare : undefined)
  })
  const skillHint = (id: string): string => {
    if (!hero) return attacks.some(attack => attack.skill === id) ? '거리 띠에 놓였습니다' : '거리 띠에 끌어 놓으세요'
    const key = SKILL_KEYS.find(k => (k === 'Z' && armed ? armed : keys[k]) === id)
    if (!key) return '쓸 키를 누르세요'
    return MOUSE_KEYS[key] ? `마우스 ${MOUSE_KEYS[key]} 단추` : `${key} 키`
  }
  const message = typeof said === 'string' ? said : `「${said.name}」 스킬이 생겼습니다 · ${skillHint(said.id)}`
  const newPiece = <button ref={newButton} type="button" className="cs-piece cs-none" onClick={(event) => pressNew(event.currentTarget)}><i aria-hidden="true">＋</i><b>새 스킬</b></button>

  const title = character.displayName ?? character.name
  const aixelNew = useAixelNotices(gameId).notices?.newVersions.find((entry) => entry.asset === character.name)
  const aixelId = character.aixelAssetId
  /** Drawn pictures waiting in aixel for motions the game plays with a 모형. */
  const arrived = aixelNew?.pictures
  const more: MoreItem[] = [
    { label: '그림 살피기', onSelect: () => onInspect(null) },
    { label: '정한 값 모두 처음대로', onSelect: () => save.commit(() => ({})), disabled: Object.keys(save.settings).length === 0 },
    { label: '이름 변경', onSelect: () => setRenaming(true) },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, character.dir) },
    ...(aixelId ? [{ label: 'aixel ID 복사', onSelect: () => void navigator.clipboard.writeText(aixelId) }] : []),
    { label: '검사 장면에서 시험', onSelect: () => onGym((picks[0].motion ?? character.motions[0]).name) },
    ...(removal ? [{ label: '게임에서 빼기', onSelect: () => removal({ type: 'asset', id: character.name }, onBack) }] : []),
  ]
  const skillOfMotion = cutting ? skills.find((skill) => skill.motion === cutting.motion.name) : undefined
  const problem = save.problem || notice || skillsProblem
  const vars: Vars = { '--tall': `${art ? art.tall * zoom : 0}px`, '--otall': `${otherArt ? otherArt.tall * zoom : 0}px`, '--cell': `${cell * zoom}px`, '--w': `${size.width}px`,
    '--half': `${standHalf}px`, '--fit-row': `${fit === null ? 0 : FIT_ROW}px` }
  const stitch = hero && settings.footpath?.stitch?.enabled
  const leavesPath = hero && settings.footpath?.enabled
  const threadSound = leavesPath && settings.footpath?.blocks && (settings.footpath.blockSound || settings.footpath.rewindSound)
  const dodges = hero && settings.nearMiss?.enabled === true
  const touches = !hero && side && settings.touch === true
  const follows = !hero && roomView !== null && settings.trail?.enabled === true
  const bodyPress = (node: Element): void => openPop(node, title, <>
    {hero && act('미리 누른 공격 키 받기 · 0.1초', () => save.commit((current) => rules.setFlag(current, 'earlyAttack', !current.earlyAttack)), settings.earlyAttack === true)}
    {act('발밑 그림자', () => save.commit((current) => rules.setFlag(current, 'shadow', !current.shadow)), settings.shadow === true)}
    {!hero && side && act('날기', () => save.commit((current) => rules.setFlag(current, 'fly', !current.fly)), settings.fly === true)}
    {!hero && side && act('닿으면 다치게 하기', () => save.commit((current) => rules.setFlag(current, 'touch', !current.touch)), settings.touch === true)}
    {onRequestMotion && act('aixel에서 고치기', () => onRequestMotion(character.name, (picks[0].motion ?? character.motions[0]).name))}
    {act('그림 살피기', () => onInspect(null))}
  </>)

  const jumpTry = trying && art && own && other && pictures && <JumpTry landingEffect={landing} stage={stage} size={size} cell={cell} room={room} art={art} pictures={pictures} fighter={own} other={other} fit={fit} fitRow={fit === null ? 0 : FIT_ROW}
          running={running} onRun={setRunning} held={held} asked={asked} letGo={letGo} frozen={frozen} arrow={arrow} commit={save.commit} pull={pull} say={setSaid} hear={cuts.hear}
          inHand={(motion, cut) => { const hand = weapon && hands(motion)[cut]; return weapon ? { weapon, hand, alpha: previewWeapon ? 0.45 : 1 } : null }} />
  const speedControls = <>
        <button type="button" className="cs-speed cs-handle" data-plain={settings.speed === undefined || undefined} aria-label={`빠르기, 1초에 ${stats.speed}px`}
          onPointerDown={pullSpeed}
          onKeyDown={arrowKeys((dx, dy) => save.commit((current) => withSpeed(current, stats.speed + (dx || -dy) * 5)))} />
        <div className="cs-speed-text"><StageNumber text={`1초에 ${stats.speed}px`} value={stats.speed} label="빠르기" plain={settings.speed === undefined} onValue={(value) => save.commit((current) => withSpeed(current, value))} />
          {fit !== null && <span className="cs-legs" data-off={stats.speed / fit < LEGS.slow || stats.speed / fit > LEGS.fast || undefined}>다리 <b>{(stats.speed / fit).toFixed(2)}배</b></span>}</div>
  </>
  if (standin) return <div className="review-screen cs-screen" style={{ height: '100%' }}>
    <ScreenHeader back={{ label: backLabel, onClick: onBack }} title="임시 주인공 · 뛰어 보기"
      notice={<span role="status">{save.problem || message || '← → 걷기 · 스페이스로 점프 · 곡선을 끌어 점프 조절'}</span>} />
    <div ref={stage} className="cs-stage" data-hero data-compact={compact || undefined} data-running={runs || undefined} data-jumping style={vars}>
      {jumpTry}{speedControls}
    </div>
  </div>

  return <div className="review-screen cs-screen" role="region" aria-label="캐릭터">
    <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title}
      notice={onAixelImport && aixelNew ? <AixelNewVersionLink notice={aixelNew} onOpen={onAixelImport} /> : undefined}
      more={more} primary={<Button variant="primary" icon={<Icon name="play" />} disabled={!save.game?.startScene || opening}
        title={save.game && !save.game.startScene ? '게임 시작 방이 없습니다. 방 화면에서 시작 방을 정하세요.' : undefined} onClick={() => void tryInGodot()}>Godot에서 해 보기</Button>}
      actions={<>
        {renaming && <RenameDialog asset={{ gameId, name: character.name, source: 'registered' }} name={title} dir={character.dir} onClose={() => setRenaming(false)} save={async (name) => {
          const result = await window.wb.assetRename(gameId, character.name, name)
          if (result.ok) { onCharacter((view) => view?.name === character.name ? { ...view, displayName: name.trim() } : view); onReload() }
          return result
        }} />}
        <div className="cs-roles" role="group" aria-label="게임 역할">{ROLES.map(([role, label]) =>
          <button key={role} type="button" aria-pressed={character.role === undefined ? false : tag === role} onClick={() => void saveRole(role)}>{label}</button>)}</div>
        {character.aixelManaged ? <>
          {aixelId && <AixelOpenButton gameId={gameId} target={{ screen: 'asset', assetId: aixelId }} />}
          {onAixelImport && aixelId && <Button onClick={() => onAixelImport(aixelId)} title={arrived ? `${arrived.join(', ')} 그림이 왔습니다. 가져오면 모형 자리에 들어갑니다.` : undefined}>
            aixel에서 가져오기{arrived && <span className="cs-arrived" role="img" aria-label={`새로 온 그림 ${arrived.length}개`}>{arrived.length}</span>}</Button>}
        </> : onMigration && <Button onClick={onMigration}>aixel로 옮기기</Button>}
      </>} />
    <LiveGameLine gameId={gameId} of={{ character: character.name }} />
    {save.game?.codeStart && <div className="cs-notice"><span role="status">이 게임은 코드가 정합니다. 여기서 정한 값은 게임에 나오지 않을 수 있습니다.</span><GameCodeHandoff gameId={gameId} /></div>}
    {problem && <div className="cs-notice" role="alert">{problem}</div>}
    {isMissing && <div className="cs-notice" role="alert"><span>「{settings.weapon}」 무기가 이 게임에 없습니다. 게임에서는 빈손으로 나옵니다.</span><Button onClick={() => void unequip()}>빈손으로 두기</Button></div>}
    {goneDrop >= 0 && <div className="cs-notice" role="alert"><span>「{drops[goneDrop].item}」 아이템이 이 게임에 없습니다. 쓰러져도 나오지 않습니다.</span><Button onClick={() => save.commit((current) => rules.removeDrop(current, goneDrop))}>빼기</Button></div>}
    {goneHands.length > 0 && <div className="cs-notice" role="alert"><span>손으로 붙인 「{[...new Set(goneHands)].join('」, 「')}」 캐릭터가 이 게임에 없습니다. 게임에서는 그 손이 빠집니다.</span>
      <Button onClick={() => save.commit((current) => rules.removeHands(current, ({ character: name }) => goneHands.includes(name)))}>없는 손 떼기</Button></div>}
    {!hero && roomView && (character.trailIssue || settings.trail?.enabled && !character.trail) && <div className="cs-notice" role="alert">
      <span>{character.trailIssue ?? '이동에 쓰는 부위 그림이 없습니다.'} 게임에서는 기본 동작으로 움직입니다.</span>
      {onAixelImport && aixelId && <Button onClick={() => onAixelImport(aixelId)}>aixel에서 다시 가져오기</Button>}</div>}
    {follows && character.trail && (!trailing || parts.length > 0) && <div className="cs-notice" role="status">
      <span>{[!trailing && `이 무대는 기본 동작을 보여 줍니다. 게임에서는 ${PARTS_SAID[character.trail.kind]} 그림으로 ${character.trail.kind === 'walk' ? '발을 디디며 걷고, 몸통만' : '지나온 길을 따라가고, 머리만'} 맞습니다.`, parts.length > 0 && handsTurn(character.trail.kind, roomView)].filter(Boolean).join(' ')}</span>
      {!trailing && <Button onClick={openTrail}>이동 미리보기 열기</Button>}</div>}
    {(parts.length > 0 || cuts.any || touches || dodges || leavesPath || stitch || follows || settings.landEffect) && <PlayAddonUpdate gameId={gameId} features={[...settings.landEffect ? ['actionEffect' as const] : [], ...follows ? [roomView !== 'top-down' ? 'trailViews' as const : character.trail?.kind === 'walk' ? 'walk' as const : 'trail' as const] : [], ...parts.length > 0 ? ['bossHands' as const] : [], ...threadSound ? ['threadSound' as const] : stitch ? ['stitch' as const] : leavesPath ? ['footpath' as const] : [], ...dodges ? ['nearMiss' as const] : [], ...touches ? ['touch' as const] : [], ...cuts.any ? ['sounds' as const] : []]} renderNotice={(_summary, details, action) => details ? <div className="cs-notice" role="status">{details}{action}</div> : null} />}
    <div ref={stage} className="cs-stage" data-hero={hero || undefined} data-compact={compact || undefined} data-carry={carried?.kind} data-fitting={fitting !== null || undefined} data-cutting={!!cutting || undefined} data-running={runs || undefined} data-near={near || undefined} data-jumping={trying || undefined} data-trailing={!!trailing || undefined} style={vars}>
      <canvas ref={canvas} className="cs-canvas" role="img" aria-label={`${title} 무대`} onContextMenu={(event) => { if (hero && keys.MouseRight) event.preventDefault() }}
        onPointerDown={({ button }) => {
          const skill = hero && !pop ? button === 0 ? keys.MouseLeft : button === 2 ? keys.MouseRight : undefined : undefined
          if (skill) { preview.current = null; asked.current.skill = skill }
        }} />
      <div className="cs-film" role="group" aria-label="동작">
        {picks.map((pick) => {
          const { state, motion, instead } = pick
          const press = (node: Element): void => pressState(pick, node)
          const word = !motion ? INSTEAD[state] : instead ? `${towards(motion.of ?? motion.name)} 대신` : motion.of ?? motion.name
          return <button key={state} type="button" className={`cs-cell ${motion && !instead ? '' : 'cs-none'}`} data-state={state} data-drop={`state:${state}`} data-plain={!pick.own || undefined}
            aria-label={`${STATE_LABEL[state]} · ${word}`}
            onPointerDown={(event) => { const node = event.currentTarget; if (motion) carry(event, { kind: 'motion', id: motion.name }, { click: () => press(node) }); else drag(event, { click: () => press(node) }) }}
            onClick={(event) => { if (event.detail === 0) press(event.currentTarget) }}>
            <MotionThumb art={motion ? art?.all.get(motion.name) : pictures?.idle ?? art?.base} width={compact ? 60 : 74} height={compact ? 44 : 58} />
            <b>{STATE_LABEL[state]}</b><small>{word}</small></button>
        })}
        {spare.length > 0 && <span className="cs-gap">안 쓰는 동작</span>}
        {spare.map(({ name }) => <button key={name} type="button" className="cs-cell" aria-label={`안 쓰는 동작 ${name}`}
          onPointerDown={(event) => { const node = event.currentTarget; carry(event, { kind: 'motion', id: name }, { click: () => pressMotion(name, node) }) }}
          onClick={(event) => { if (event.detail === 0) pressMotion(name, event.currentTarget) }}>
          <MotionThumb art={art?.all.get(name)} width={compact ? 60 : 74} height={compact ? 44 : 58} /><b>{name}</b><small>&nbsp;</small></button>)}
      </div>
      {characters.filter(row => isCharacter(row) && row.role !== 'portrait').length > 1 && <nav className="cs-faces" aria-label="캐릭터 바꾸기">
        {characters.filter(row => isCharacter(row) && row.role !== 'portrait').map((row) => <Face key={row.name} row={row} current={row.name === character.name} onPick={() => { if (row.name !== character.name) onShow(row.name) }}
          onDrag={hero || row.name === character.name ? undefined : (event) => carry(event, { kind: 'part', id: row.name }, { click: () => undefined })} />)}</nav>}
      {(weapons.all.length > 0 || (!hero && items.length > 0)) && <div className="cs-weapons" role="group" aria-label={hero ? '무기' : '무기와 아이템'}>
        {weapons.all.map((one) => {
          const { name } = one.item, on = one === weapon
          return <div key={name}><button type="button" className="cs-face" aria-pressed={on} data-plain={on && previewWeapon !== undefined || undefined} aria-label={`무기 ${weaponName(one)}`} title={weaponName(one)}
            onPointerDown={(event) => { const node = event.currentTarget; carry(event, { kind: 'weapon', id: name }, { click: () => pressWeapon(name, node) }) }}
            onClick={(event) => { if (event.detail === 0) pressWeapon(name, event.currentTarget) }}><WeaponThumb weapon={one} size={40} /></button>
            {on && previewWeapon && <button type="button" className="cs-num" onClick={(event) => pressWeapon(name, event.currentTarget)}>게임에서는 아직 빈손</button>}</div>
        })}
        {!hero && items.map((row) => {
          const { name } = row, title = nameOf(name)
          if (isKey(name)) return <div key={name}><span className="cs-face" data-key-item role="img" aria-label={`아이템 ${title}`} title={title}><ItemThumb row={row} /></span><small>열쇠라서 떨어뜨릴 수 없음</small></div>
          return <div key={name}><button type="button" className="cs-face" aria-label={`아이템 ${title}`} title={title}
            onPointerDown={(event) => { const node = event.currentTarget; carry(event, { kind: 'item', id: name }, { click: () => pressItem(name, node) }) }}
            onClick={(event) => { if (event.detail === 0) pressItem(name, event.currentTarget) }}><ItemThumb row={row} /></button></div>
        })}</div>}
      {placed && art && save.game && <>
        {!fitting && !trailing && <Button className="cs-run" icon={<Icon name={runs ? 'pause' : 'play'} />} onClick={() => { setNearOpen(false); setRunning(!runs) }}>{runs ? '멈추기' : '달려 보기'}</Button>}
        {!fitting && hero && side && <Button className="cs-run cs-try" pressed={trying} onClick={() => { closePop(); cuts.open(null); preview.current = null; asked.current = { jump: false, skill: null }; setPathOpen(false); setNearOpen(false); setJumps(!jumps) }}>뛰어 보기</Button>}
        {!fitting && !trying && hero && <Button className="cs-run cs-near-button" pressed={near} onClick={() => {
          closePop(); cuts.open(null); setRunning(false); preview.current = null; setPathOpen(false); setNearOpen(!nearOpen)
        }}>아슬아슬하게 피하기</Button>}
        {!fitting && !trying && !near && hero && <Button className="cs-run cs-path-button" pressed={pathOpen} onClick={() => {
          closePop(); cuts.open(null); preview.current = null; setPathOpen(!pathOpen)
        }}>지나온 길</Button>}
        {near && <NearMissTry gameId={gameId} size={size} cell={cell} art={art} other={otherArt} effects={plays?.effects ?? []}
          sounds={cuts.sounds} value={settings.nearMiss} change={(nearMiss) => save.commit((current) => ({ ...current, nearMiss }))} />}
        {!fitting && !hero && roomView && character.trail && <Button className="cs-run cs-try" pressed={!!trailing} onClick={openTrail}>이동 미리보기</Button>}
        {trailing && roomView === 'side' && <SideTry size={size} cell={cell} trail={trailing} scale={art.scale} speed={stats.speed} tall={art.tall} settings={settings} land={land} onLand={setLand} onTurn={turnTrail} commit={save.commit} pull={pull} say={setSaid} />}
        {trailing && roomView !== 'side' && trailing.kind === 'walk' && <WalkTry size={size} cell={cell} quarter={roomView === 'quarter'} trail={trailing} scale={art.scale} speed={stats.speed} settings={settings} road={road} onRoad={setRoad} blocks={blocks} onBlocks={setBlocks} onTurn={turnTrail} commit={save.commit} pull={pull} say={setSaid} />}
        {trailing && roomView !== 'side' && trailing.kind === 'snake' && <TrailTry size={size} cell={cell} quarter={roomView === 'quarter'} trail={trailing} scale={art.scale} speed={stats.speed} settings={settings} road={road} onRoad={setRoad} onTurn={turnTrail} commit={save.commit} pull={pull} say={setSaid} />}
        {jumpTry}
        {(cutting || cuts.any) && <Button className="cs-sound-on" aria-pressed={cuts.on} onClick={() => cuts.setOn(!cuts.on)}>{cuts.on ? '소리 켜짐' : '소리 꺼짐'}</Button>}
        <button type="button" className="cs-other" hidden={pathOpen} aria-label={`상대 ${opponent?.view.displayName ?? opponent?.view.name ?? ''}, 끌어서 옮기기`}
          onPointerDown={(event) => {
            const body = world.current && (hero ? world.current.enemy : world.current.hero)
            if (!body) return
            const from = body.x
            const low = hero || !world.current ? 14 : world.current.enemy.x + 14
            drag(event, { move: (dx) => { frozen.current = true; body.x = body.home = Math.max(low, from + dx / zoom) }, end: () => { frozen.current = false } })
          }}
          onKeyDown={arrowKeys((dx) => {
            const body = world.current && (hero ? world.current.enemy : world.current.hero)
            if (body) body.x = body.home = Math.max(14, body.x + dx * cell / 2)
          })} />
        <button type="button" className="cs-body cs-handle" aria-label={`${title}${settings.shadow ? ', 그림자 있음' : ''}${settings.fly && !hero ? ', 날기' : ''}${settings.touch && !hero ? ', 닿으면 다침' : ''}`}
          onPointerDown={(event) => {
            const node = event.currentTarget, body = self()
            const from = body?.homeY ?? 0
            let lifted = from
            drag(event, {
              click: () => bodyPress(node),
              move: (_dx, dy) => {
                if (hero || !side || !body) return
                frozen.current = true
                lifted = Math.min(0, Math.max(-(floor - 120) / zoom, from + dy / zoom))
                body.y = lifted
              },
              end: () => {
                frozen.current = false
                if (hero || !side || !body) return
                const fly = lifted < -cell / 4
                body.homeY = fly ? lifted : 0
                body.y = body.homeY
                save.commit((current) => rules.setFlag(current, 'fly', fly))
              },
            })
          }}
          onClick={(event) => { if (event.detail === 0) bodyPress(event.currentTarget) }}
          onKeyDown={arrowKeys((_dx, dy) => { if (!hero && side && dy) save.commit((current) => rules.setFlag(current, 'fly', dy < 0)) })} />
        {carried && hero && accepts(carried, 'body:') && <div className="cs-auto" data-drop="body:"><span>누르지 않아도 저절로</span></div>}
        {parts.map((part, index) => {
          const hand = handArts.get(part.character), long = art.scale * zoom
          return hand && <button key={index} type="button" className="cs-fist cs-handle" aria-label={`붙은 손 ${rowOf(part.character)?.displayName ?? part.character}, 끌어서 옮기기`}
            style={{ '--hx': `${part.at[0] * long}px`, '--hy': `${part.at[1] * long}px`, width: hand.half * 2 / hand.scale * long, height: hand.tall / hand.scale * long } as Vars}
            onPointerDown={(event) => {
              const node = event.currentTarget, turn = self()?.facing ?? 1
              pull(event, (current, dx, dy) => rules.moveHand(current, index, part.at[0] + turn * dx / long, part.at[1] + dy / long), () => pressHand(index, node))
            }}
            onClick={(event) => { if (event.detail === 0) pressHand(index, event.currentTarget) }}
            onKeyDown={arrowKeys((dx, dy) => save.commit((current) => { const at = current.parts?.[index]?.at; return at ? rules.moveHand(current, index, at[0] + dx * (self()?.facing ?? 1), at[1] + dy) : current }))} />
        })}
        {carried?.kind === 'part' && <div className="cs-place" data-drop="part:" />}
        {carried?.kind === 'weapon' && <div className="cs-auto" data-drop="hand:"><span>손에 들기</span></div>}
        {!hero && (carried?.kind === 'weapon' || carried?.kind === 'item') && !isKey(carried.id) && <div className="cs-auto cs-feet" data-drop="feet:"><span>쓰러지면 떨어뜨리기</span></div>}
        {(drops.length > 0 || (!hero && (items.length > 0 || weapons.all.length > 0))) && <div className="cs-drops" role="group" aria-label="쓰러지면 떨어뜨리는 것">
          {drops.map(({ item, chance = 100 }, index) => <div key={index} style={{ '--i': index } as Vars}>
            <button type="button" className="cs-drop" aria-label={`${nameOf(item)}, 떨어뜨리는 것 ${index + 1}`} title={`${nameOf(item)} · 쓰러지면 떨어뜨립니다`} onClick={(event) => pressDrop(index, event.currentTarget)}>{thumbOf(item)}</button>
            <button type="button" className="cs-chance cs-handle" style={{ '--chance': `${chance}%` } as Vars} aria-label={`${nameOf(item)} 나올 확률 ${chance}%, 끌어서 바꾸기`}
              onPointerDown={(event) => pull(event, (current, dx) => rules.setChance(current, index, Math.max(5, Math.round((chance + dx / 2) / 5) * 5)))}
              onKeyDown={arrowKeys((dx, dy) => save.commit((current) => rules.setChance(current, index, chance + (dx || -dy) * 5)))} />
            <StageNumber text={`${chance}%`} value={chance} label={`${nameOf(item)} 나올 확률`} plain={chance === 100} onValue={(value) => save.commit((current) => rules.setChance(current, index, value))} /></div>)}
          {!drops.length && <span>아이템을 발밑에 놓으면 쓰러질 때 떨어뜨립니다</span>}</div>}
        {fitting && <div className="cs-place" onPointerDown={(event) => pullHand(event, true)} />}
        {weapon && <button type="button" className="cs-grip cs-handle" aria-label={`${weaponName(weapon)} 쥐는 자리`} onPointerDown={(event) => pullHand(event, false)}
          onClick={(event) => { if (event.detail === 0 && drawn.current) openFitting(drawn.current.motion, drawn.current.cut) }} onKeyDown={arrowKeys(nudgeHand)} />}
        <span className="cs-model-tag">모형</span>
        <div className="cs-hp">
          <div className="cs-bar" data-hearts={hero && point >= 11 || undefined} style={{ width: barWidth, '--point': `${point}px`, '--ticks': point >= 5 ? 1 : 0 } as Vars}>
            <div className="cs-lost" aria-hidden="true" />
            {[stats.hp, ...splitAt].map((from, index, all) => {
              const to = all[index + 1] ?? 0
              return <button key={index} type="button" className="cs-part" data-off={phases.length > 0 && index !== shownPhase || undefined} data-part={index} tabIndex={phases.length ? 0 : -1}
                style={{ left: `${to / stats.hp * 100}%`, width: `${(from - to) / stats.hp * 100}%` }} aria-label={index === 0 ? '처음 단계' : `체력 ${from}부터의 단계`}
                aria-pressed={phases.length ? index === shownPhase : undefined} onClick={() => { if (!hero) choosePhase(index) }} />
            })}
            {splitAt.map((hp, index) => <button key={`cut-${index}`} type="button" className="cs-cut cs-handle" style={{ left: `${hp / stats.hp * 100}%` }} aria-label={`단계 나눔, 남은 체력 ${hp}`}
              onPointerDown={(event) => {
                const node = event.currentTarget
                pull(event, (current, dx) => withPhase(current, index, Math.round(hp + dx / point)), () => openPop(node, '단계 나눔', act('다시 붙이기', () => { setPhase(0); save.commit((current) => rules.removePhase(current, index)) })))
              }}
              onClick={(event) => { if (event.detail === 0) openPop(event.currentTarget, '단계 나눔', act('다시 붙이기', () => { setPhase(0); save.commit((current) => rules.removePhase(current, index)) })) }}
              onKeyDown={arrowKeys((dx) => save.commit((current) => withPhase(current, index, hp + dx)))} />)}
          </div>
          <button type="button" className="cs-end cs-handle" aria-label={`체력 ${stats.hp}, 끌어서 바꾸기`}
            onPointerDown={(event) => pull(event, (current, dx) => withHp(current, stats.hp + dx / point))}
            onKeyDown={arrowKeys((dx, dy) => save.commit((current) => withHp(current, stats.hp + (dx || -dy))))} />
          <StageNumber text={String(stats.hp)} value={stats.hp} label="체력" plain={settings.hp === undefined} onValue={(value) => save.commit((current) => withHp(current, value))} />
          {tag === 'boss' && phases.length < 2 && (splitAt.at(-1) ?? stats.hp) > 1 && <button type="button" className="cs-scissors cs-handle" aria-label="단계 나누기" title="끌어서 단계 나누기"
            onPointerDown={(event) => {
              const top = splitAt.at(-1) ?? stats.hp, at = phases.length
              const middle = Math.max(1, Math.round(top / 2))
              const bar = event.currentTarget.parentElement?.querySelector('.cs-bar')?.getBoundingClientRect()
              const from = event.clientX
              pull(event, (current, dx) => withPhase(current, at, bar ? Math.max(1, Math.min(top - 1, Math.round((from + dx - bar.left) / point))) : middle), () => addPhase(middle))
              const chosen = (): void => { window.removeEventListener('pointerup', chosen); setPhase(at + 1) }
              window.addEventListener('pointerup', chosen)
            }}
            onClick={(event) => { if (event.detail === 0) addPhase(Math.max(1, Math.round((splitAt.at(-1) ?? stats.hp) / 2))) }}>✂</button>}
        </div>
        {fit !== null && <>
          <i className="cs-fit" aria-hidden="true" />
          <button type="button" className="cs-fit-text" disabled={fitLimit || fit === stats.speed}
            title={fitLimit ? '빠르기는 1~600px/초로 정할 수 있습니다.' : '걷기 한 바퀴의 거리와 컷 시간에 맞춰 빠르기를 바꿉니다.'}
            onClick={() => save.commit((current) => withSpeed(current, fit))}>
            걸음에 맞는 속도 {fit < 1 ? '1px/초 미만' : `${fit}px/초`} · {fitLimit ? '범위 밖' : fit === stats.speed ? '적용 중' : '적용'}
          </button>
        </>}
        {speedControls}
        {!hero && <>
          {attacks.map((attack, index) => <div key={index} className="cs-band" data-drop={`band:${index}`} data-plain={plainBands || undefined}
            style={{ '--a': attacks[index - 1]?.to ?? 0, '--b': attack.to, '--c': BAND_COLORS[index % 4] } as Vars}>{skillPiece(attack.skill, 'cs-mini')}</div>)}
          {attacks.length < rules.MAX_DISTANCES && <div className="cs-band cs-walk" data-drop={`band:${attacks.length}`}
            style={{ '--a': attacks.at(-1)?.to ?? 0, '--b': Math.max(sight, (attacks.at(-1)?.to ?? 0) + 1.5), '--c': '#525252' } as Vars}><span>{settings.fly && side ? '날아서' : '걸어서'} 다가감</span></div>}
          {attacks.map((attack, index) => <span key={`edge-${index}`} style={{ '--at': attack.to, '--c': BAND_COLORS[index % 4] } as Vars}>
            <button type="button" className="cs-edge cs-handle" data-plain={plainBands || undefined} aria-label={`${skillOf(attack.skill)?.name ?? '공격'} 거리 ${attack.to}칸`}
              onPointerDown={(event) => { const turn = way(); pull(event, (current, dx) => withBand(current, index, attack.to + turn * dx / zoom / cell)) }}
              onKeyDown={arrowKeys((dx, dy) => save.commit((current) => withBand(current, index, attack.to + (dx || -dy) * 0.5)))} />
            <StageNumber className="cs-edge-text" text={`${attack.to}칸`} value={attack.to} label={`${skillOf(attack.skill)?.name ?? '공격'} 거리`} plain={plainBands} onValue={(value) => save.commit((current) => withBand(current, index, value))} /></span>)}
          <span style={{ '--at': sight, '--c': '#f2c94c' } as Vars}>
            <button type="button" className="cs-edge cs-sight cs-handle" data-plain={settings.sight === undefined || undefined} aria-label={`알아채는 거리 ${sight}칸`}
              onPointerDown={(event) => { const turn = way(); pull(event, (current, dx) => withSight(current, sight + turn * dx / zoom / cell)) }}
              onKeyDown={arrowKeys((dx, dy) => save.commit((current) => withSight(current, sight + (dx || -dy) * 0.5)))} />
            <StageNumber className="cs-edge-text cs-sight-text" text={`알아챔 ${sight}칸`} value={sight} label="알아채는 거리" plain={settings.sight === undefined} onValue={(value) => save.commit((current) => withSight(current, value))} /></span>
        </>}
      </>}
      {cutting && !fitting ? <CutSounds key={cutting.motion.name} gameId={gameId} cuts={cuts} art={cutting} note={save.note} onSay={setSaid} onProblem={setNotice} onHeight={setCutsHeight}
        skill={skillOfMotion && onOpenSkill && (() => onOpenSkill(skillOfMotion.id))}
        onReplay={pictures?.move === cutting ? undefined : () => show(picks.find(({ motion }) => motion?.name === cutting.motion.name)?.state ?? null, cutting)} />
      : fitting && weapon && art ? <div className="cs-keys cs-hand" role="group" aria-label="손 자리 맞추기">
        <div>{character.motions.filter(({ unregistered }) => !unregistered).map(({ name }) => {
          const frames = hands(name), count = frames.filter(Boolean).length
          return <button key={name} type="button" className={`cs-piece ${count ? '' : 'cs-none'}`} data-picked={name === fitting.motion || undefined} aria-label={`동작 ${name}, 손 ${count}/${frames.length}컷`}
            onClick={() => setFitting({ motion: name, cut: 0 })}><MotionThumb art={art.all.get(name)} width={48} height={36} /><b>{name}</b></button>
        })}</div>
        <div>{hands(fitting.motion).map((hand, cut) => {
          const shown = art.all.get(fitting.motion)
          return <button key={cut} type="button" className={`cs-piece ${hand ? '' : 'cs-none'}`} data-picked={cut === fitting.cut || undefined} aria-label={`컷 ${cut + 1}${hand ? '' : ', 빈손'}`}
            onClick={() => setFitting({ ...fitting, cut })}>{shown && <HandCut art={shown} cut={cut} hand={hand} weapon={weapon} size={56} />}</button>
        })}
          <i aria-hidden="true" />
          {hands(fitting.motion)[fitting.cut] ? <>
            {WEAPON_POSES.map((pose) => <button key={pose} type="button" className="cs-piece" data-picked={hands(fitting.motion)[fitting.cut]?.pose === pose || undefined} aria-label={POSE_LABEL[pose]} title={POSE_LABEL[pose]}
              onClick={() => changeCut({ pose })}><WeaponThumb weapon={weapon} pose={pose} size={56} /></button>)}
            <div className="cs-hand-acts">
              <button type="button" onClick={() => changeCut({ layer: hands(fitting.motion)[fitting.cut]?.layer === 'front' ? 'back' : 'front' })}>{hands(fitting.motion)[fitting.cut]?.layer === 'front' ? '몸 뒤로' : '몸 앞으로'}</button>
              <button type="button" onClick={() => changeCut(null)}>이 컷은 빈손</button></div>
          </> : <span>손이 있는 곳을 누르세요</span>}
          <Button onClick={() => setFitting(null)}>맞춤 끝</Button></div>
      </div> : trying || near || trailing ? null : hero && pathOpen ? <FootpathPanel gameId={gameId} sounds={cuts.sounds} value={settings.footpath} effects={plays?.effects ?? []} close={() => setPathOpen(false)}
        change={footpath => save.commit(current => ({ ...current, footpath }))} /> : hero ? <div className="cs-keys">
        <div className="cs-skills"><span>{settings.auto ? `저절로 · ${skillOf(settings.auto)?.name ?? '없는 스킬'}` : '스킬'}</span>
          <div>{settings.auto && skillPiece(settings.auto, 'cs-mini', { miss: () => save.commit((current) => rules.takeOff(current, plainKeys, settings.auto ?? '')) })}{free.map(({ id }) => skillPiece(id, 'cs-mini'))}{newPiece}</div></div>
        {[KEY_ROWS, [Object.keys(MOUSE_KEYS) as SkillKey[]]].map((rows, board) => <div key={board} className={board ? 'cs-board cs-mouse' : 'cs-board'} role="group" aria-label={board ? '마우스' : '키보드'}>{board > 0 && <small>마우스</small>}{rows.map((row, index) => <div key={index}>{row.map((key) => {
          const label = MOUSE_KEYS[key] ? `마우스 ${MOUSE_KEYS[key]} 단추` : `${key} 키`
          const mine = key !== 'Z' || !armed
          const id = mine ? keys[key] : armed, skill = id === undefined ? undefined : skillOf(id)
          const model = art?.all.get(skill?.motion ?? '')?.motion.pictureSource === 'model'
          const press = (node: Element): void => {
            if (picked && (!mine || picked !== id)) return pickKey(key)
            if (!id) return
            if (!mine) return pressArmed(id, node)
            if (skill) return pressSkill(id, node)
            openPop(node, `${label} · 없는 스킬`, act('키에서 빼기', () => save.commit(current => {
              if (current.keys?.[key] !== id) return current
              const keys = { ...current.keys }
              delete keys[key]
              return { ...current, keys }
            })), true)
          }
          return <button key={key} type="button" className="cs-key" data-key={key} data-drop={`key:${key}`} data-full={id !== undefined || undefined} data-plain={mine && id !== undefined && !settings.keys || undefined}
            data-picked={mine && id !== undefined && picked === id || undefined} aria-label={`${label}, ${id === undefined ? '비어 있음' : skill?.name ?? '없는 스킬'}${mine || !weapon ? '' : `, ${weaponName(weapon)}의 스킬`}${model ? ', 모형' : ''}`} title={skill?.name}
            onPointerDown={(event) => {
              const node = event.currentTarget
              if (!skill || !mine || !id) drag(event, { click: () => press(node) })
              else carry(event, { kind: 'skill', id }, { click: () => press(node), miss: () => save.commit((current) => rules.takeOff(current, plainKeys, id)) })
            }}
            onClick={(event) => { if (event.detail === 0) press(event.currentTarget) }}>
            <span>{MOUSE_KEYS[key] ?? key}</span>
            {id && !skill && <small className="cs-missing-key">없음</small>}
            {skill && <MotionThumb art={art?.all.get(skill.motion)} width={compact ? 32 : 40} height={compact ? 28 : 36} />}{!mine && weapon && <em><WeaponThumb weapon={weapon} size={20} /></em>}{model && <small className="cs-model">모형</small>}</button>
        })}</div>)}</div>)}
        <div className="cs-board cs-moves" aria-hidden="true">
          <div><span className="cs-key cs-space"><span>Space</span><MotionThumb art={side ? pictures?.jump : null} width={compact ? 32 : 40} height={compact ? 28 : 36} /></span></div>
          <div>{['←', '→'].map((key) => <span key={key} className="cs-key"><span>{key}</span><MotionThumb art={pictures?.move ?? art?.base} width={compact ? 32 : 40} height={compact ? 28 : 36} /></span>)}</div></div>
      </div> : <div className="cs-keys cs-low" role="group" aria-label="스킬">{free.map(({ id }) => skillPiece(id, 'cs-mini'))}{newPiece}</div>}
      <div className="cs-steps">
        <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!save.canUndo} onClick={save.undo} />
        <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!save.canRedo} onClick={save.redo} />
      </div>
      {pop && <Pop key={`${pop.label}:${pop.x}:${pop.y}`} pop={pop} onClose={closePop} />}
      <p className="cs-said" role="status" data-on={said !== '' || undefined}>{message}</p>
      <div ref={ghost} className="cs-ghost" hidden={!carried}>{carried?.kind === 'part' ? <CarriedHand row={rowOf(carried.id)} scale={zoom * (art?.scale ?? 1)} /> : carried?.kind === 'weapon' ? weaponOf(carried.id) && <WeaponThumb weapon={weaponOf(carried.id)!} size={64} /> : carried?.kind === 'item' ? thumbOf(carried.id) : carried && <MotionThumb art={art?.all.get(carried.kind === 'motion' ? carried.id : skillOf(carried.id)?.motion ?? '')} width={58} height={58} />}</div>
    </div>
  </div>
}

const frameOf = (art: Art, ms: number): number => {
  let left = ms
  const at = art.ms.findIndex((duration) => (left -= duration) < 0)
  return at < 0 ? art.ms.length - 1 : at
}
