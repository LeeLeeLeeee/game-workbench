import { activeHurtboxes, stepCombatArena } from './arenaCombat'
import { createArena, type ArenaRules, type ArenaState } from './arena'
import { attackAt, attacksAt, type CharacterSettings, type FighterStats, type FighterTag } from './characterSettings'
import { motionMs, plainAttacks, skillReach, type StageMotion } from './characterStage'
import { castLength, deliveryOf } from './play/combatPrimitives'
import { COMBAT_FLOOR, DEFAULT_COMBAT, type ArenaInput, type ArenaScene, type CombatView, type SkillFile } from './play/types'
import { attackBoxToFeet, drawnAtBodyHeight } from './playAssets'
import { JUMP_DEFAULTS, askJump, fallStep, jumpRule, leapOf, letGo, type JumpNews, type JumpState } from './jump'
import { isLost, moveAcross, moveDown, standsOn, type SideGround } from './sideGround'
import { STRIDE_SECONDS, spedUp } from './stride'

// The character screen's stage: one hero and one enemy on a flat floor or in a room's passage, stepped a millisecond at a time. Hits, dashes and
// shots are stepCombatArena, as in the skill screen; walking and choosing an attack follow side_fight.gd, side_body.gd and
// player_life.gd, whose numbers are named here.

const PATROL_TILES = 2
const SAME_HEIGHT_TILES = 1.5
const REST_MS = 600
const SAFE_MS = 1000
const DOWN_MS = 2500
const FALL_CELLS = JUMP_DEFAULTS.fallCells
export const EDGE = 12
const OPEN_TOP = -100000

export interface StageFighter {
  tag: FighterTag
  settings: CharacterSettings
  stats: FighterStats
  skills: SkillFile[]
  motions: StageMotion[]
  /** How this body is hit (arenaRules of its view). */
  rules: ArenaRules
  /** Its walk goes by how far it walks (stride.ts), so a hero takes a moment to reach its speed. */
  strides: boolean
  /** How long its own pictures of landing, being hit and falling take; 0 without one. `settle`: the last cut of a jump that stands, `fell`: that of the picture it falls off a ledge with. */
  lengths: { land: number; settle: number; fell: number; hit: number; defeat: number }
}

/** `auto` goes by itself, beside whatever the keys do. */
export interface StageCast { auto: boolean; skill: SkillFile; durations: number[]; scene: ArenaScene; state: ArenaState; fired: boolean }
export interface StageBody extends JumpState {
  fighter: StageFighter
  x: number
  /** 0 on the floor it started on, less above it. */
  y: number
  /** It stands: on the floor, or on a ledge of the room. */
  floored: boolean
  /** Where its last jump left the floor. */
  leftY: number
  /** What became of the jump key in this millisecond. */
  news: JumpNews | null
  vy: number
  vx: number
  /** The speed a jump leaves the floor with. */
  leap: number
  /** How far this walk went since its first cut, in px, and how long it has been getting nowhere. */
  walked: number
  stillMs: number
  /** How many times a walk began, and how many times it left the floor. */
  walks: number
  leaps: number
  facing: 1 | -1
  hp: number
  casts: StageCast[]
  queued?: { skill: string; left: number }
  event: { kind: keyof StageFighter['lengths']; ms: number } | null
  moving: boolean
  flashMs: number
  tremor?: { amount: 1 | 2; age: number; duration: number }
  safeMs: number
  restMs: number
  home: number
  /** Where a flying enemy was put, and goes back to. */
  homeY: number
  dir: 1 | -1
  /** An enemy that sees the hero. */
  sees: boolean
}
/** `jump`: Space went down. `held`: it is still down; missing means it is, as for a full jump. */
export interface StageInput { dx: number; jump: boolean; held?: boolean; skill: string | null }
export interface StageWorld {
  view: CombatView; tile: number; width: number; hero: StageBody; enemy: StageBody
  /** False: the enemy only stands, so the hero's keys can be set in peace. */
  awake: boolean
  /** The enemy does not walk its round, so its handles hold still under the pointer. */
  still: boolean
  /** Set: the enemy only walks this way at its full speed, or stands. */
  pace?: -1 | 0 | 1
  /** The room the hero runs in, in a side view; `tile` is then the room's. Missing: a flat floor. The enemy keeps to the flat floor. */
  ground?: SideGround
}

export function stageBody(fighter: StageFighter, x: number, facing: 1 | -1): StageBody {
  return { fighter, x, y: 0, floored: true, leftY: 0, news: null, jumped: false, airMs: 0, askedMs: Infinity, vy: 0, vx: 0, leap: 0, walked: 0, stillMs: 0, walks: 0, leaps: 0, facing, hp: fighter.stats.hp, casts: [], event: null, moving: false, flashMs: 0,
    safeMs: 0, restMs: 0, home: x, homeY: 0, dir: facing, sees: false }
}

const total = (durations: number[]): number => durations.reduce((sum, ms) => sum + ms, 0)
const settingsOf = (skill: SkillFile): NonNullable<SkillFile['combat']> => skill.combat ?? DEFAULT_COMBAT
const current = (cast: StageCast) => cast.state.casts?.at(-1)
const swinging = (cast: StageCast): boolean => {
  const at = current(cast)
  return !cast.fired || at !== undefined && at.clock < castLength(cast.skill, cast.durations) + settingsOf(cast.skill).recoveryMs
}
const ready = (cast: StageCast): boolean => cast.fired && current(cast)?.ready !== false

/** The cast whose motion is on show, and its frame. */
export function swingOf(body: StageBody): { skill: SkillFile; frame: number } | null {
  const shown = body.casts.filter((entry) => { const at = current(entry); return at !== undefined && at.clock < total(entry.durations) })
  const cast = shown.findLast((entry) => !entry.auto) ?? shown.at(-1)
  return cast ? { skill: cast.skill, frame: current(cast)?.animFrame ?? 0 } : null
}

/** Inside the skill's 안 맞음 time. */
export function isSafe(body: StageBody): boolean {
  return body.casts.some((cast) => {
    const safe = settingsOf(cast.skill).safe, clock = current(cast)?.clock
    return safe !== undefined && clock !== undefined && clock < total(cast.durations) && clock >= safe.fromMs && clock < safe.toMs
  })
}

/** Skills drawn at body height are put on the floor in a view from above (top_fight.gd _facing_boxes). */
const forView = ({ combat, ...rest }: SkillFile, view: CombatView): SkillFile => {
  const skill: SkillFile = { ...rest, combat: combat && { ...combat, aim: undefined } } // The stage has keys only, so shots go where the body looks.
  return view === 'side' ? skill : { ...skill, hitboxes: skill.hitboxes?.map((entry) => drawnAtBodyHeight(entry.box) ? { ...entry, box: attackBoxToFeet(entry.box) } : entry) }
}

/** Starts a skill unless a swing or its own cooldown is still going. */
export function castSkill(world: StageWorld, body: StageBody, id: string, auto = false): boolean {
  const skill = body.fighter.skills.find((entry) => entry.id === id)
  const motion = skill && body.fighter.motions.find(({ name }) => name === skill.motion)
  if (!skill || !motion || body.event?.kind === 'defeat') return false
  if (body.casts.some((cast) => cast.auto === auto && swinging(cast) || cast.skill.id === id && !ready(cast))) return false
  const other = body === world.hero ? world.enemy : world.hero
  const at = { x: body.x, y: COMBAT_FLOOR + body.y }
  const scene: ArenaScene = { attacker: at, aim: { x: body.x + body.facing * 1000, y: at.y }, area: { width: world.width, top: OPEN_TOP }, durationMs: 0, obstacles: [], inputs: [],
    targets: [{ id: 'A', x: other.x, y: COMBAT_FLOOR + other.y, hp: Math.max(1, other.hp), resistance: 0, defense: 'normal', blockPercent: 0, invincibleMs: 0, facing: { x: other.facing, y: 0 } }] }
  body.casts.push({ auto, skill: forView(skill, world.view), durations: motionMs(motion), scene, state: createArena(scene), fired: false })
  return true
}

function hurt(target: StageBody, damage: number, hpAfter: number, tremor?: StageBody['tremor']): void {
  if (target.fighter.tag === 'player') {
    if (target.safeMs > 0 || damage <= 0) return
    target.hp = Math.max(0, target.hp - damage)
    target.safeMs = SAFE_MS
  } else target.hp = hpAfter
  const kind = target.hp > 0 ? 'hit' : 'defeat'
  target.event = { kind, ms: 0 }
  target.tremor = target.fighter.lengths[kind] ? undefined : tremor
  if (target.fighter.lengths[kind] === 0) target.flashMs = 300
  if (kind === 'defeat') target.casts = []
}

/** A dash or a blow stops at the room's walls. */
function push(world: StageWorld, body: StageBody, x: number): void {
  if (world.ground && body === world.hero) moveAcross(world.ground, world.tile, body, x - body.x)
  else body.x = x
}

function stepCasts(world: StageWorld, body: StageBody, target: StageBody): void {
  for (const cast of [...body.casts]) {
    const { state, scene } = cast
    const victim = state.targets[0]
    state.x = body.x
    state.y = COMBAT_FLOOR + body.y
    victim.x = target.x
    victim.y = COMBAT_FLOOR + target.y
    victim.facing = { x: target.facing, y: 0 }
    victim.hp = target.event?.kind === 'defeat' ? 0 : target.fighter.tag === 'player' ? Number.MAX_SAFE_INTEGER : target.hp
    victim.defense = isSafe(target) ? 'invincible' : 'normal'
    victim.invincibleMs = Number.MAX_SAFE_INTEGER
    const seen = state.eventsV2?.length ?? 0
    const input: ArenaInput = { time: state.time, dx: 0, dy: 0, fire: !cast.fired, aimX: body.x + body.facing * 1000, aimY: state.y }
    stepCombatArena(state, scene, cast.skill, settingsOf(cast.skill), cast.durations, input, target.fighter.rules)
    cast.fired = true
    push(world, body, state.x)
    push(world, target, victim.x)
    for (const event of state.eventsV2?.slice(seen) ?? []) {
      if (event.kind !== 'hit') continue
      const amount = cast.skill.combat?.tremor
      hurt(target, event.damage ?? 0, event.hpAfter ?? target.hp, amount && { amount, age: 0, duration: victim.stopUntil - event.time })
    }
    if (ready(cast) && !state.shots.length) body.casts = body.casts.filter((entry) => entry !== cast)
  }
}

/** Held by the other's hit. */
const held = (by: StageBody): boolean => by.casts.some(({ state }) => state.time < Math.max(state.targets[0].stunUntil, state.targets[0].stopUntil))

export const getsNowhere = (body: StageBody): boolean => body.stillMs > STRIDE_SECONDS.stuck * 1000
/** It walks but gets nowhere: a wall is in the way. */
export const isStuck = (body: StageBody): boolean => body.fighter.strides && getsNowhere(body)

function startWalk(body: StageBody): void {
  body.walked = 0
  body.stillMs = 0
  body.walks++
}

/** Its own steps of this millisecond. A walk that starts or turns starts from its first cut. */
function walk(body: StageBody, turned: boolean, distance: number): void {
  if (turned || !body.moving) startWalk(body)
  body.moving = true
  if (distance === 0) { body.stillMs++; return }
  if (isStuck(body)) startWalk(body)
  body.walked += distance
  body.stillMs = 0
}

/** Up and down: the jump key, gravity and what is under the feet. */
function stepJump(world: StageWorld, input: StageInput): void {
  const { hero, tile, ground } = world, rule = jumpRule(hero.fighter.settings.jump)
  hero.leap = leapOf(rule, tile)
  hero.news = askJump(hero, rule, hero.floored, input.jump, 1)
  const stood = hero.floored && !hero.jumped
  if (hero.news?.kind === 'jump') {
    hero.vy = -hero.leap
    hero.leaps++
    hero.leftY = hero.y
  }
  if (stood && (ground ? standsOn(ground, tile, hero) : true)) return
  if (hero.jumped && input.held === false) hero.vy = letGo(rule, tile, hero.vy, hero.leftY - hero.y)
  const { vy, dy } = fallStep(rule, tile, hero.vy, 1)
  hero.vy = vy
  const met = ground ? moveDown(ground, tile, hero, dy) : dropFlat(hero, dy)
  if (met) hero.vy = 0
  hero.floored = met === 'floor'
  if (ground && isLost(ground, tile, hero)) Object.assign(hero, { x: hero.home, y: 0, vx: 0, vy: 0, floored: true, askedMs: Infinity })
  if (!hero.floored) {
    if (hero.event && ['land', 'settle', 'fell'].includes(hero.event.kind)) hero.event = null
    return
  }
  startWalk(hero)
  const { lengths } = hero.fighter, stands = hero.jumped ? 'settle' : 'fell'
  if (!hero.event && lengths.land > 0) hero.event = { kind: 'land', ms: 0 }
  else if (!hero.event && lengths[stands] > 0 && !hero.moving) hero.event = { kind: stands, ms: 0 }
}

function dropFlat(hero: StageBody, distance: number): 'floor' | null {
  hero.y = Math.min(0, hero.y + distance)
  return hero.y === 0 ? 'floor' : null
}

function stepHero(world: StageWorld, input: StageInput): void {
  const { hero, width, ground, tile } = world
  hero.news = null
  if (hero.event?.kind === 'defeat') {
    hero.queued = undefined
    hero.askedMs = Infinity
    if (hero.event.ms >= DOWN_MS) Object.assign(hero, { hp: hero.fighter.stats.hp, event: null, safeMs: SAFE_MS })
    return
  }
  const { speed } = hero.fighter.stats, floored = hero.floored, before = hero.facing, from = hero.x
  if (input.dx) hero.facing = input.dx > 0 ? 1 : -1
  const wanted = Math.sign(input.dx) * speed
  const stand = hero.casts.some((cast) => cast.skill.combat?.stand && swinging(cast))
  hero.vx = stand ? 0 : hero.fighter.strides && floored ? spedUp(hero.vx, wanted, speed, 1) : wanted
  if (ground) moveAcross(ground, tile, hero, hero.vx / 1000)
  else if (hero.vx) hero.x = Math.max(EDGE, Math.min(width - EDGE, from + hero.vx / 1000))
  if (hero.x === from) hero.vx = 0
  // In the air nothing is walked, nor while it still stops after it turned.
  if (!input.dx && !hero.vx) hero.moving = false
  else if (floored) walk(hero, hero.facing !== before, Math.max(0, (hero.x - from) * hero.facing))
  else hero.moving = true
  if ((hero.event?.kind === 'settle' || hero.event?.kind === 'fell') && hero.moving) hero.event = null
  if (world.view === 'side') stepJump(world, input)
  const free = !held(world.enemy)
  const skill = input.skill ?? hero.queued?.skill
  // A cast becomes ready in stepCasts, just after this check. Try it on the following step.
  if (input.skill) hero.queued = hero.fighter.settings.earlyAttack ? { skill: input.skill, left: 100 } : undefined
  if (skill && free && castSkill(world, hero, skill)) hero.queued = undefined
  if (!input.skill && hero.queued && hero.queued.left-- === 0) hero.queued = undefined
  if (hero.fighter.settings.auto && world.awake && free) castSkill(world, hero, hero.fighter.settings.auto, true)
}

export type EnemyPlan = { act: 'strike'; skill: string } | { act: 'come' } | { act: 'patrol' }

/** What an enemy does at this distance (side_fight.gd _think, with the distances of storage.md). */
export function enemyPlan(fighter: StageFighter, hp: number, distance: number, tile: number): EnemyPlan {
  const { settings, stats, skills } = fighter
  const set = attacksAt(settings, hp, stats.hp)
  if (set) {
    if (!set.length || distance > stats.sight * tile) return { act: 'patrol' }
    const attack = attackAt(set, distance / tile)
    return attack ? { act: 'strike', skill: attack.skill } : { act: 'come' }
  }
  const plain = plainAttacks(skills, fighter.tag)
  const thrown = plain.findLast((skill) => deliveryOf(skill)?.kind === 'projectile')
  const near = plain[0]
  if (near && near !== thrown && distance <= stats.sight * tile) {
    return distance > skillReach(near, tile, fighter.motions) ? { act: 'come' } : { act: 'strike', skill: near.id }
  }
  return thrown && distance <= stats.thrownSight * tile ? { act: 'strike', skill: thrown.id } : { act: 'patrol' }
}

function stepEnemy(world: StageWorld): void {
  const { enemy, hero, tile, width } = world
  // Seen from above a flying enemy walks like the others.
  const flies = world.view === 'side' && enemy.fighter.settings.fly === true
  const walking = enemy.moving, before = enemy.facing
  enemy.moving = false
  if (enemy.event?.kind === 'defeat') {
    enemy.y = Math.min(0, enemy.y + FALL_CELLS * tile / 2000)
    if (enemy.event.ms >= Math.max(1200, enemy.fighter.lengths.defeat + 600)) {
      Object.assign(enemy, { hp: enemy.fighter.stats.hp, event: null, x: enemy.home, y: flies ? enemy.homeY : 0 })
    }
    return
  }
  if (!flies) enemy.y = 0
  const go = (dx: number, dy: number, speed: number): void => {
    const length = Math.hypot(dx, dy)
    if (length === 0) return
    const step = Math.min(length, speed / 1000), from = { x: enemy.x, y: enemy.y }
    if (dx) enemy.facing = dx > 0 ? 1 : -1
    enemy.x = Math.max(EDGE, Math.min(width - EDGE, enemy.x + dx / length * step))
    enemy.y = Math.min(0, enemy.y + dy / length * step)
    enemy.moving = walking
    walk(enemy, enemy.facing !== before, Math.hypot(enemy.x - from.x, enemy.y - from.y))
  }
  if (world.pace !== undefined) { go(world.pace * tile, 0, enemy.fighter.stats.speed); return }
  enemy.restMs = Math.max(0, enemy.restMs - 1)
  const to = hero.x - enemy.x, rise = flies ? hero.y - enemy.y : 0
  const level = flies || world.view === 'top' || Math.abs(hero.y) <= SAME_HEIGHT_TILES * tile
  const plan: EnemyPlan = level && world.awake && hero.event?.kind !== 'defeat'
    ? enemyPlan(enemy.fighter, enemy.hp, Math.hypot(to, rise), tile) : { act: 'patrol' }
  enemy.sees = plan.act !== 'patrol'
  if (held(hero) || enemy.restMs > 0 || enemy.casts.some((cast) => !ready(cast))) return
  if (plan.act === 'patrol') {
    if (!world.awake || world.still) return
    const { patrolSpeed, speed } = enemy.fighter.stats
    const range = PATROL_TILES * tile
    if (flies && (enemy.y !== enemy.homeY || Math.abs(enemy.x - enemy.home) > range)) { go(enemy.home - enemy.x, enemy.homeY - enemy.y, speed); return }
    if (enemy.x <= Math.max(EDGE, enemy.home - range)) enemy.dir = 1
    if (enemy.x >= Math.min(width - EDGE, enemy.home + range)) enemy.dir = -1
    go(enemy.dir * tile, 0, patrolSpeed)
    return
  }
  enemy.facing = to < 0 ? -1 : 1
  if (plan.act === 'come') go(to, rise, enemy.fighter.stats.speed)
  else if (castSkill(world, enemy, plan.skill)) enemy.restMs = REST_MS
}

/** Where this body is hit while it stands. */
const standingBoxes = ({ fighter, x, y, facing }: StageBody) => activeHurtboxes({}, fighter.rules)
  .map(({ box }) => ({ left: x + Math.min(box.x * facing, (box.x + box.width) * facing), top: y + box.y, width: box.width, height: box.height }))

/** An enemy set to hurt by touch (side_fight.gd _touch_hero). */
function touchHero({ view, awake, hero, enemy }: StageWorld): void {
  if (view !== 'side' || !awake || !enemy.fighter.settings.touch) return
  if (enemy.event?.kind === 'defeat' || hero.event?.kind === 'defeat' || isSafe(hero)) return
  const mine = standingBoxes(hero)
  const touches = standingBoxes(enemy).some((a) => mine.some((b) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height))
  if (touches) hurt(hero, 1, hero.hp - 1)
}

function stepClock(body: StageBody): void {
  if (body.tremor && ++body.tremor.age >= body.tremor.duration) body.tremor = undefined
  body.flashMs = Math.max(0, body.flashMs - 1)
  body.safeMs = Math.max(0, body.safeMs - 1)
  if (!body.event) return
  body.event.ms++
  if (body.event.kind !== 'defeat' && body.event.ms >= Math.max(1, body.fighter.lengths[body.event.kind])) body.event = null
}

/** One millisecond. `input.jump` and `input.skill` are asked for once, `input.held` as long as Space is down. */
export function stepStage(world: StageWorld, input: StageInput): void {
  const { hero, enemy } = world
  stepClock(hero)
  stepClock(enemy)
  stepHero(world, input)
  stepEnemy(world)
  touchHero(world)
  stepCasts(world, hero, enemy)
  stepCasts(world, enemy, hero)
}

