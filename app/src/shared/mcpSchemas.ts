/**
 * Input schemas of the Workbench MCP tools (zod v4). The stdio server registers them; the app's bridge parses every
 * call with the same shapes before touching files. Ranges come from playAssets.ts, so the tool schema, the app's
 * editors and the file validation (parseEffect/parseSkill, still run by the app) stay one set of numbers.
 */
import { z } from 'zod'
import { DEFAULT_COMBAT, MAX_WARN_LEAD_MS, MAX_WINDOW_MS } from './combat'
import { MAX_BOX, MIN_HIT_MS } from './play/types'
import { DISPLAY_EDGE, MAX_RESOLUTION } from './display'
import { EFFECT_EVENTS, EFFECT_PALETTES, HEX, PARAM_SPECS, PLAY_ID, STAGING_SPECS, type NumSpec, type ProceduralStyle, type SkillStaging } from './playAssets'
import type { McpToolName } from './mcpCatalog'
import { ATTACH_MODES, DELIVERY_KINDS, PLAY_LIMITS, PROCEDURAL_STYLES } from './rules/playRules'
import playRules from './rules/playRules.json'

z.config(z.locales.ko())

const gameId = z.string().min(1).max(200).describe('앱에 등록된 게임 ID. workbench_status의 games[].id 값')
const experimentId = z.string().regex(PLAY_ID).describe('실험 ID (list_experiments의 id)')
const attemptId = z.string().regex(new RegExp(playRules.attemptPattern)).describe('시도 ID, 예: a1')
const assetId = (what: string): z.ZodString => z.string().regex(PLAY_ID).describe(`${what} ID (영문 소문자·숫자·-)`)
const int = (spec: NumSpec): z.ZodNumber => z.number().int().min(spec.min).max(spec.max).describe(`${spec.label} (${spec.unit}, ${spec.min}–${spec.max})`)
const hex = z.string().regex(HEX).describe('#rrggbb (소문자 16진수)')
/** One parameter's range from PARAM_SPECS (a missing key fails at load, and a unit test compares the key sets). */
const p = (style: ProceduralStyle, key: string): z.ZodNumber => {
  const spec = PARAM_SPECS[style].find((item) => item.key === key)
  if (!spec) throw new Error(`PARAM_SPECS.${style}.${key}가 없습니다`)
  return int(spec)
}
const st = (key: keyof SkillStaging): z.ZodNumber => {
  const spec = STAGING_SPECS.find((item) => item.key === key)
  if (!spec) throw new Error(`STAGING_SPECS.${key}가 없습니다`)
  return int(spec)
}
const frame0 = (what: string, max = 63): z.ZodNumber => z.number().int().min(0).max(max).describe(`${what} (파일 형식: 0부터 센 프레임. 앱 화면의 '애니 n'은 n-1)`)

export const PARAM_SCHEMAS = {
  ring: z.object({ color: hex, lifeMs: p('ring', 'lifeMs'), startRadius: p('ring', 'startRadius'), endRadius: p('ring', 'endRadius'), thickness: p('ring', 'thickness'), squash: p('ring', 'squash') }),
  dust: z.object({ color: hex, lifeMs: p('dust', 'lifeMs'), count: p('dust', 'count'), spread: p('dust', 'spread'), rise: p('dust', 'rise'), size: p('dust', 'size') }),
  sparks: z.object({
    colorSource: z.enum(['fixed', 'target']).describe('target=맞는 캐릭터의 선명한 색(없으면 colors), fixed=colors만'),
    colors: z.array(hex).min(1).max(4),
    shape: z.enum(['star', 'square']).describe('star=작아지며 반짝이는 별, square=날아가는 파편'),
    lifeMs: p('sparks', 'lifeMs'), count: p('sparks', 'count'), speed: p('sparks', 'speed'), gravity: p('sparks', 'gravity'), spreadDeg: p('sparks', 'spreadDeg'), size: p('sparks', 'size')
  }),
  trail: z.object({ tint: hex, lifeMs: p('trail', 'lifeMs'), count: p('trail', 'count'), gapMs: p('trail', 'gapMs'), alpha: p('trail', 'alpha'), tintAmount: p('trail', 'tintAmount') }),
  // E5 새 재료. 각도는 0° = 바라보는 앞, +는 아래.
  slash: z.object({ color: hex, lifeMs: p('slash', 'lifeMs'), radius: p('slash', 'radius'), thickness: p('slash', 'thickness'), fromDeg: p('slash', 'fromDeg'), toDeg: p('slash', 'toDeg'), sweep: p('slash', 'sweep'), squash: p('slash', 'squash') }),
  lines: z.object({ color: hex, lifeMs: p('lines', 'lifeMs'), count: p('lines', 'count'), inner: p('lines', 'inner'), length: p('lines', 'length'), speed: p('lines', 'speed'), spreadDeg: p('lines', 'spreadDeg') }),
  orb: z.object({ color: hex, core: hex, lifeMs: p('orb', 'lifeMs'), radius: p('orb', 'radius'), pulse: p('orb', 'pulse'), pulseMs: p('orb', 'pulseMs') }),
  streak: z.object({ color: hex, lifeMs: p('streak', 'lifeMs'), length: p('streak', 'length'), thickness: p('streak', 'thickness'), fade: p('streak', 'fade') })
}
const params = PARAM_SCHEMAS
function proceduralSchemas<T>(make: (style: ProceduralStyle) => T): [T, ...T[]] {
  const [first, ...rest] = PROCEDURAL_STYLES
  if (first === undefined) throw new Error('playRules.proceduralStyles가 비어 있습니다')
  return [make(first), ...rest.map(make)]
}

const sheet = z.object({
  file: z.literal('sheet.png'),
  frameWidth: z.number().int().min(1).max(DISPLAY_EDGE),
  frameHeight: z.number().int().min(1).max(DISPLAY_EDGE),
  frameCount: z.number().int().min(1).max(64),
  durations: z.array(z.number().int().min(20).max(60000)).min(1).max(64).describe('프레임마다 ms, 길이 = frameCount'),
  loop: z.boolean(),
  anchor: z.object({ x: z.number().int().min(0), y: z.number().int().min(0) }).describe('붙는 위치에 놓일 프레임 안 픽셀'),
  display: z.enum(['pixel', 'smooth']).optional().describe('생략하면 pixel'),
  resolution: z.number().min(1).max(MAX_RESOLUTION).optional().describe('게임 1px당 시트 px. 생략하면 1. pixel은 1만 허용')
})

const name = (max: number): z.ZodString => z.string().trim().min(1).max(max)
const head = { name: name(40).describe('표시 이름. 바꿔도 ID는 그대로'), description: z.string().max(300).default('') }


const curve = (value: z.ZodNumber) => z.array(z.strictObject({ t: z.number().min(0).max(1), value })).length(3)
const layerFields = {
  id: assetId('층'),
  trigger: z.union([z.literal('inherit'), z.strictObject({ kind: z.enum(EFFECT_EVENTS) }), z.strictObject({ kind: z.literal('motion'), id: z.string().min(1).max(48) })]).optional(),
  delayMs: z.number().int().min(0), attach: z.enum(ATTACH_MODES).optional(),
  follow: z.enum(['world', 'anchor']), order: z.number().int(), offsetX: z.number(), offsetY: z.number(), scale: z.number().positive(),
  curves: z.strictObject({ size: curve(z.number().min(0)).optional(), opacity: curve(z.number().min(0).max(1)).optional() }).optional(),
  colorRamp: z.array(z.strictObject({ t: z.number().min(0).max(1), color: z.union([hex, z.strictObject({
    palette: z.enum(EFFECT_PALETTES), index: z.number().int().min(0)
  })]) })).min(2).optional()
}
const layers = z.array(z.discriminatedUnion('style', [
  ...proceduralSchemas((style) => z.strictObject({ ...layerFields, style: z.literal(style), params: params[style] })),
  z.strictObject({ ...layerFields, style: z.literal('sheet'), sheet })
])).min(1)
const layeredEffectFields = { version: z.literal(2), ...head, layers }

const singleEffectDef = z.discriminatedUnion('style', [
  ...proceduralSchemas((style) => z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal(style), params: params[style] })),
  z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal('sheet'), sheet })
])
// Bundle input also accepts the representative material included in result objects.
const effectDef = z.union([z.object({ ...layeredEffectFields, id: assetId('이펙트') }), singleEffectDef])

const effectRef = z.object({
  effect: assetId('참조할 이펙트'),
  delayMs: z.number().int().min(0).optional().describe('이펙트를 시작 조건에서 늦추는 시간(ms)'),
  peak: z.object({ layer: assetId('정점 레이어'), frame: frame0('정점 컷'), offsetMs: z.number().int().optional() }).optional(),
  at: z.enum(['start', 'frame', 'hit']).describe('start=동작 시작, frame=frame 프레임 시작, hit=맞는 순간'),
  frame: frame0('at=frame일 때의 프레임').default(0),
  when: z.enum(['always', 'hit']).describe('always=빗나가도 재생, hit=맞았을 때만(맞는 순간 이후에만 둘 수 있음)'),
  attach: z.enum(ATTACH_MODES).describe('attacker=공격자 발밑, target=피격자 발밑, contact=접촉점, ground=접촉점 아래 바닥, weapon=무기 끝. 잔상은 attacker만, 먼지는 contact 불가'),
  offsetX: z.number().int().min(-128).max(128).default(0).describe('px, +는 공격자가 보는 방향'),
  offsetY: z.number().int().min(-128).max(128).default(0).describe('px, +는 아래'),
  scale: z.number().min(0.25).max(4).default(1),
  flip: z.boolean().default(false)
})

const box = z.object({ x: z.number().int().min(-MAX_BOX).max(MAX_BOX), y: z.number().int().min(-MAX_BOX).max(MAX_BOX), width: z.number().int().min(1).max(MAX_BOX), height: z.number().int().min(1).max(MAX_BOX) })
const windowMs = (from: number) => z.object({ fromMs: z.number().int().min(from).max(MAX_WINDOW_MS), toMs: z.number().int().min(from).max(MAX_WINDOW_MS) })
const combat = z.object({
  delivery: z.object({
    kind: z.enum(DELIVERY_KINDS), speed: z.number().int().optional(), radius: z.number().int().optional(),
    lifetimeMs: z.number().int().optional(), pierce: z.boolean().optional(), origin: z.string().optional(),
    bodyEffect: assetId('공격 물체 이펙트').optional(), endEffect: assetId('공격 물체가 사라질 때 이펙트').optional(), intervalMs: z.number().int().optional(), maxHits: z.number().int().optional()
  }).nullable().optional(),
  stand: z.literal(true).optional(),
  tremor: z.union([z.literal(1), z.literal(2)]).optional(),
  dashDistance: z.number().int().min(0).max(256).optional(), dashMs: z.number().int().min(1).max(2000).optional(), hitstopTarget: z.enum(['both', 'attacker', 'target']),
  stunMs: z.number().int().min(0).max(3000), recoveryMs: z.number().int().min(0).max(3000), knockMs: z.number().int().min(1).max(2000), knockEase: z.enum(['linear', 'out']),
  launch: z.object({
    to: z.enum(['away', 'keys', 'up']), speed: z.number().int().min(1).max(2000), ms: z.number().int().min(1).max(10000),
    hit: z.object({ damage: z.number().int().min(0).max(9999), most: z.number().int().min(0).max(100), pass: z.number().int().min(0).max(100) }),
    wall: z.enum(['stop', 'bounce', 'return']),
    again: z.object({ returning: z.enum(['all', 'last']).optional(), missHurts: z.number().int().min(0).max(99).optional() }).optional()
  }).optional(),
  knockDirection: z.enum(['away', 'toward']), reaction: z.enum(['light', 'heavy', 'down']),
  flashColor: hex, flashStrength: z.number().int().min(0).max(100),
  safe: windowMs(0).optional().describe('v2. 공격자가 안 맞는 구간. 0은 동작의 첫 컷'),
  guard: windowMs(0).optional().describe('v2. 공격자가 막는 구간'),
  warn: windowMs(-MAX_WARN_LEAD_MS).optional().describe('v2. 때릴 자리를 미리 보이는 구간. 시작이 음수면 그만큼 첫 컷으로 기다린 뒤 동작을 시작'),
  trail: windowMs(0).optional().describe('v2. 잔상을 그리는 구간'),
  shots: z.object({ count: z.number().int().min(2).max(16), spreadDeg: z.number().int().min(0).max(360).optional(), gapMs: z.number().int().min(0).max(600).optional() }).optional()
    .describe('v2 투사체를 여러 발 쏨. spreadDeg는 부채꼴 전체 각도, gapMs는 발 사이 간격. 한 발이면 생략'),
  shotHeight: z.number().int().min(0).max(256).optional().describe('위보기·쿼터뷰에서 투사체 그림을 띄우는 높이 px. 판정은 바닥'),
  aim: z.literal('mouse').optional().describe('마우스로 겨눔. 생략하면 바라보는 쪽')
})

// S4 (물결 3): 동작 사건·공격 번호별 피해·연출 조각. 세부 검사(사건 이름 참조, 상자 그룹, 수명)는 parseSkill이 한다.
const eventId = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/).describe('동작 사건 이름 (예: foot_down)')
const pieceTrigger = z.union([z.object({ kind: z.literal('motion'), id: eventId }).strict(), z.object({ kind: z.enum(['cast', 'hit', 'block', 'kill', 'miss']) }).strict()])
  .describe('붙는 사건: motion(동작 사건 이름) 또는 cast·hit(맞음)·block(막힘)·kill(죽임)·miss(빗나감)')
const pieceHead = { id: assetId('연출 조각'), trigger: pieceTrigger, delayMs: z.number().int().min(0).max(10000).describe('사건 뒤 지연 ms') }
const feedback = z.discriminatedUnion('kind', [
  z.object({ ...pieceHead, kind: z.literal('effect'), effect: assetId('이펙트'), attach: z.enum(ATTACH_MODES),
    offsetX: z.number().int().min(-128).max(128).default(0), offsetY: z.number().int().min(-128).max(128).default(0), scale: z.number().min(0.25).max(4).default(1), flip: z.boolean().default(false) }).strict(),
  z.object({ ...pieceHead, kind: z.literal('sound'), sound: assetId('소리'), volume: z.number().int().min(0).max(100) }).strict(),
  z.object({ ...pieceHead, kind: z.literal('hitstop'), target: z.enum(['both', 'attacker', 'target']), ms: z.number().int().min(0).max(1000) }).strict(),
  z.object({ ...pieceHead, kind: z.literal('shake'), amount: z.number().int().min(0).max(32).describe('px'), ms: z.number().int().min(0).max(2000) }).strict(),
  z.object({ ...pieceHead, kind: z.literal('flash'), target: z.enum(['attacker', 'target']), color: hex, ms: z.number().int().min(0).max(2000) }).strict()
])
const skillBody = {
  ...head,
  motionEvents: z.array(z.object({ id: eventId, frame: frame0('사건 프레임'), anchor: z.string().max(48).optional().describe('anchors의 이름. 없으면 발밑'),
    name: z.string().trim().min(1).max(24).optional().describe('화면에 보이는 이름. 판정·Godot는 id만 씀') }).strict()).max(32).optional()
    .describe('v2 동작 사건. 시전당 그 프레임에 들어갈 때 한 번'),
  hits: z.array(z.object({ group: z.number().int().min(1).max(PLAY_LIMITS.maxGroup), damage: z.number().int().min(0).max(9999).optional(),
    fromAgeMs: z.number().int().min(0).max(PLAY_LIMITS.maxAgeMs).optional(), toAgeMs: z.number().int().min(0).max(PLAY_LIMITS.maxAgeMs).optional() }).strict()).max(32).optional()
    .describe('v2 공격 번호별 피해(없으면 damage). 투사체·장판은 물체 나이 [fromAgeMs,toAgeMs) 구간'),
  feedbacks: z.array(feedback).max(PLAY_LIMITS.maxFeedbacks).optional()
    .describe('v2 연출 조각. 같은 접촉 사건(맞음·막힘·죽임)에 같은 종류(hitstop·flash·shake·sound) 조각이 있으면 staging의 그 기본값을 대신함. HP는 명중에서 한 번만 줄어듦'),
  sounds: z.array(z.object({ sound: assetId('소리'), at: z.enum(['start', 'frame', 'hit']), frame: frame0('소리 프레임', PLAY_LIMITS.maxSoundFrame),
    when: z.enum(['always', 'hit']), volume: z.number().int().min(0).max(100) })).max(PLAY_LIMITS.maxSounds).optional().describe('소리 연결. 생략하면 기존 연결 유지, []이면 제거'),
  character: z.string().min(1).max(120).describe('등록 캐릭터 이름 (list_characters의 name)'),
  motion: z.string().min(1).max(120).describe('그 캐릭터의 동작 이름'),
  activeStart: frame0('발동 시작'),
  hitFrame: frame0('맞는 컷'),
  activeEnd: frame0('발동 끝'),
  hitbox: box.optional().describe('v1 재생 기록의 공격 상자'),
  hitboxes: z.array(z.object({ id: assetId('공격 상자'), from: frame0('켜지는 첫 프레임'), to: frame0('켜지는 마지막 프레임'),
    group: z.number().int().positive(), box,
    hitMs: z.number().int().min(MIN_HIT_MS).optional().describe('from 컷 시작부터 맞는 시간(ms). to 컷 끝을 넘지 않음. 없으면 to 컷 끝까지') })).max(256).optional().describe('v2 공격 상자. 돌진은 빈 목록이면 때리지 않음(구르기). 같은 그룹은 대상당 한 번만 피해를 줌. x는 발밑에서 앞으로. y는 옆보기 게임에서 몸 높이(위가 −), 위보기(쿼터뷰) 게임에서는 발밑 바닥에서 겨눈 쪽의 오른편 거리(오른쪽을 겨누면 화면 아래, 가운데에 두려면 y = −높이 ÷ 2)'),
  anchors: z.record(z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/),
    z.array(z.object({ frame: frame0('기준점 프레임'), x: z.number().min(-256).max(256), y: z.number().min(-256).max(256) }))).optional(),
  combat: combat.optional(),
  damage: z.number().int().min(0).max(9999).describe('그룹당 피해량'),
  cooldownMs: z.number().int().min(0).max(60000),
  staging: z.object({ hitstop: st('hitstop'), flash: st('flash'), knockback: st('knockback'), shake: st('shake'), shakeMs: st('shakeMs'), screenFlash: st('screenFlash'), soundOffset: st('soundOffset'), volume: st('volume') }).describe('타격 정지·피격 번쩍임·밀림은 피격자, 흔들림·화면 번쩍임은 화면, 타격음은 합성 임시음'),
  effects: z.array(effectRef).max(16).describe('이펙트는 정의를 복사하지 않고 ID로 참조')
}
const skillInput = z.object({ id: assetId('저장할 기존 스킬').optional(), version: z.literal(2).optional(), ...skillBody,
  hitboxes: skillBody.hitboxes.unwrap(), combat: combat.and(z.object({ delivery: combat.shape.delivery.unwrap().unwrap() })) }).strict()
const bundle = z.object({
  skill: z.object({ version: z.union([z.literal(1), z.literal(2)]).optional(), id: assetId('스킬'), ...skillBody }).strict(),
  effects: z.array(effectDef).max(32)
}).describe('get_attempt의 input.bundle(또는 이전 결과)을 복사해 고친 스킬+이펙트 묶음. 스킬이 참조하는 이펙트 정의가 모두 들어 있어야 함')

const request = z.object({
  want: z.string().max(2000).default('').describe('원하는 결과'),
  problem: z.string().max(2000).default('').describe('현재 문제'),
  keep: z.string().max(2000).default('').describe('유지할 부분')
})
const show = z.enum(['result', 'input', 'attempt']).default('result').describe('result=이 시도의 결과, input=이 시도의 시작 입력, attempt=compareAttempt 시도의 결과')
const target = { gameId, experimentId, attemptId, show, compareAttempt: attemptId.optional().describe('show=attempt일 때 결과를 볼 다른 시도') }
const skillId = assetId('검사할 스킬')
const targetAsset = z.string().min(1).max(120).regex(/^[\p{L}\p{N}_.-]+$/u)
const sha256 = z.string().regex(/^[0-9a-f]{64}$/)
const gymName = z.string().min(1).max(120).regex(/^(?!\.{1,2}$)[^/\\\x00]+$/)
const gymFrame = z.number().int().nonnegative()
const skillChecks = z.strictObject({
  version: z.literal(1), skillSha256: sha256.optional(), createdAt: z.string().max(100).optional(),
  cases: z.array(z.record(z.string(), z.unknown())).min(1).max(100),
  unavailable: z.array(z.record(z.string(), z.unknown())).max(100).optional()
})

const skillExample = JSON.stringify({
  version: 2, name: '내려찍기', character: 'slime_lava', motion: 'attack', activeStart: 3, hitFrame: 4, activeEnd: 5,
  // Touches a target straight ahead in a side view (from 14px above the feet) and a top view (centred on the aim line).
  hitboxes: [{ id: 'attack', from: 3, to: 5, group: 1, box: { x: 0, y: -14, width: 40, height: 28 } }],
  combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' } }, damage: 1, cooldownMs: 600,
  staging: { hitstop: 90, flash: 90, knockback: 10, shake: 3, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 }, effects: []
})

/** Arguments of every tool; unknown keys are refused. */
export const TOOL_ARGS = {
  workbench_status: z.strictObject({}),
  list_characters: z.strictObject({ gameId }),
  list_effects_skills: z.strictObject({ gameId }),
  bake_effect: z.strictObject({
    gameId, effectId: assetId('이펙트'), seed: z.number().int().min(0).max(0xffffffff),
    sampleMs: z.number().int().min(1).max(1000),
    paletteContext: z.strictObject({ attacker: z.array(hex).max(256).optional() }).optional()
  }),
  save_skill: z.strictObject({ gameId, skill: skillInput, baseSha256: sha256.optional() }),
  propose_skill_boxes: z.strictObject({ gameId, skillId, attackPart: z.string().max(64).optional(), hurtPart: z.string().max(64).optional() }),
  propose_skill_cases: z.strictObject({ gameId, skillId, targetAsset, view: z.enum(['side', 'top']).optional(), intent: z.string().max(2000).optional() }),
  save_skill_checks: z.strictObject({ gameId, skillId, checks: skillChecks, baseSha256: sha256.optional() }),
  run_skill_cases: z.strictObject({
    gameId, skillId, targetAsset: targetAsset.optional(), checks: skillChecks.optional(),
    caseIds: z.array(z.string().min(1).max(120)).min(1).max(100).optional(),
    scope: z.enum(['skill', 'common', 'both']).default('skill')
  }),
  save_input: z.strictObject({
    gameId, item: gymName, seed: z.number().int(),
    baseInput: z.strictObject({ name: gymName, sha256, frame: gymFrame.optional() }).optional(),
    presses: z.array(z.tuple([z.string().min(1).max(120), gymFrame, gymFrame])).max(10000),
    placement: z.array(z.strictObject({ name: z.string(), scene: z.string(), marker: z.string().nullable() })).optional()
  }),
  run_gym: z.strictObject({ gameId, item: gymName, input: gymName.optional() }),
  capture_gym_frames: z.strictObject({ gameId, item: gymName, runId: gymName, frames: z.array(gymFrame).min(1).max(60) }),
  list_experiments: z.strictObject({ gameId, includeArchived: z.boolean().default(false) }),
  get_experiment: z.strictObject({ gameId, experimentId }),
  create_experiment: z.strictObject({
    gameId, name: name(60).describe('실험 이름'), skillId: assetId('대상 스킬'),
    target: z.object({ name: z.string().min(1).max(120).describe('피격자 캐릭터 이름'), motion: z.string().min(1).max(120).optional().describe('없으면 idle → 기준그림 → 첫 동작'), facesLeft: z.boolean().default(false).describe('원본 그림이 왼쪽을 보면 true') }),
    attackerFacesLeft: z.boolean().default(false), scene: z.enum(['hit', 'miss']).default('hit'), seed: z.number().int().min(0).max(99999).default(4172),
    request: request.optional()
  }),
  request_attempt: z.strictObject({ gameId, experimentId, request, fromAttempt: attemptId.optional() }),
  get_attempt: z.strictObject({ gameId, experimentId, attemptId }),
  mark_attempt: z.strictObject({ gameId, experimentId, attemptId, status: z.enum(['working', 'failed']), reason: z.string().max(500).default('') }),
  save_attempt_result: z.strictObject({
    gameId, experimentId, attemptId, summary: name(200).describe('바꾼 점 한 줄'),
    changes: z.array(z.object({ animFrame: z.number().int().min(1).max(64).optional().describe('1부터 센 애니 프레임. 없으면 전체 변경'), text: name(300) })).max(20).default([]),
    bundle
  }),
  add_feedback: z.strictObject({
    gameId, experimentId, attemptId, text: name(500),
    animFrame: z.number().int().min(1).max(64).optional(), timeMs: z.number().min(0).max(600000).optional(), phase: z.string().max(20).optional().describe('준비/발동/회복 등')
  }),
  open_attempt: z.strictObject(target),
  control_playback: z.strictObject({
    action: z.enum(['play', 'pause']).optional(), loop: z.boolean().optional(), speed: z.union([z.literal(0.25), z.literal(0.5), z.literal(1)]).optional(),
    timeMs: z.number().min(0).max(600000).optional(), animFrame: z.number().int().min(1).max(64).optional()
  }),
  capture_attempt: z.strictObject({
    ...target,
    timeMs: z.number().min(0).max(600000).optional(), animFrame: z.number().int().min(1).max(64).optional(),
    moment: z.enum(['start', 'before-contact', 'contact', 'after-hitstop', 'end']).optional(),
    area: z.enum(['stage', 'window']).default('stage')
  })
} as const satisfies Record<McpToolName, z.ZodObject>

export type ToolArgs<T extends McpToolName> = z.infer<(typeof TOOL_ARGS)[T]>

/** `destructive`: may overwrite an existing file (a hint for clients). */
export const TOOL_TEXT: Record<McpToolName, { description: string; destructive: boolean }> = {
  bake_effect: { description: '저장한 이펙트를 고정 시드로 굽습니다. 게임 팔레트는 설정에서, 공격자 색은 paletteContext.attacker 배열에서 읽습니다. 층별 PNG와 SpriteFrames, 기준점, 프레임 시간, 건너뛴 층의 이유를 반환합니다. 같은 입력의 결과는 재사용합니다.', destructive: false },
  workbench_status: { description: '실행 중인 Workbench 앱과의 연결을 확인합니다. 등록 게임 ID·이름, 지금 앱 화면, 저장하지 않은 사용자 편집이 있는지를 돌려줍니다. 다른 도구의 gameId는 여기서 얻습니다.', destructive: false },
  list_characters: { description: '등록 캐릭터(name·displayName)와 동작별 프레임 크기·수·프레임 시간(ms)·프레임 의도(애니 1부터)를 돌려줍니다. 그림 데이터는 넣지 않습니다.', destructive: false },
  list_effects_skills: { description: '이펙트·스킬의 전체 정의(파일 형식), 읽기 문제, 없는 참조, 캐릭터 기준 검사 결과, 이펙트를 쓰는 스킬을 돌려줍니다.', destructive: false },
  save_skill: { description: `v2 스킬을 저장합니다. id가 없으면 새로 만들고, 있으면 그 스킬 파일을 고칩니다. 캐릭터·동작이 있어야 하고 프레임은 그 동작의 프레임 수 안이어야 하며, 참조한 이펙트가 있어야 합니다. 프레임 번호는 파일 형식(0부터)입니다. baseSha256에 읽은 스킬 파일의 sha256을 넣으면 그 뒤에 바뀐 스킬은 덮어쓰지 않습니다.\n예시 ${skillExample}`, destructive: true },
  propose_skill_boxes: { description: '등록 스킬의 프레임마다 공격 범위·맞는 범위·바닥점을 제안합니다. 부위를 생략하면 기본 부위를 씁니다. 부위 리그가 없으면 프레임 차이로 제안합니다. 파일은 쓰지 않습니다.', destructive: false },
  propose_skill_cases: { description: '등록 스킬과 피격자의 배치·기대값을 제안합니다. intent에 원하는 판정 조건을 적을 수 있습니다. 제안은 스킬 화면에 표시됩니다.', destructive: false },
  save_skill_checks: { description: '검증한 기대값을 checks.json에 저장합니다. 기존 파일을 고칠 때는 그 파일의 현재 baseSha256이 필요합니다.', destructive: true },
  run_skill_cases: { description: 'Godot에서 스킬 사례, 공통 규칙 또는 둘 다 실행합니다. 원본의 결과와 변형 두 개를 검사가 잡았는지 돌려줍니다.', destructive: false },
  save_input: { description: '로직 검사의 입력을 새 이름으로 저장합니다. baseInput을 주면 지정 프레임까지 갈라 기록합니다. 프레임 번호는 0부터 셉니다.', destructive: false },
  run_gym: { description: '로직 검사의 Godot 항목을 실행합니다. 입력 항목에는 저장된 기록 이름을 줍니다.', destructive: false },
  capture_gym_frames: { description: '같은 Godot 실행을 다시 재생해 지정한 0부터 센 프레임의 PNG와 값을 저장합니다.', destructive: false },
  list_experiments: { description: 'Gym 실험 목록(ID·이름·종류·대상·상태·시도 수·채택한 시도 번호·최근 변경)을 돌려줍니다.', destructive: false },
  get_experiment: { description: '실험의 시도별 요청 요약·상태(실행 대기/작업 중/실패/검토 대기/결과 오류/쓰지 않음/채택)·피드백·결과 요약·채택이 막힌 이유를 돌려줍니다. 묶음 전체는 get_attempt로 봅니다.', destructive: false },
  create_experiment: { description: '저장된 스킬(공격자·동작·이펙트)과 피격자로 연출 실험을 만듭니다. 시작 묶음은 지금 스킬·이펙트 파일의 사본으로 고정됩니다. request를 주면 첫 시도(a1)도 저장합니다. 저장만으로는 아무 작업도 실행되지 않습니다.', destructive: false },
  request_attempt: { description: '원하는 결과·현재 문제·유지할 부분으로 새 시도를 만듭니다. fromAttempt를 주면 그 시도의 결과(없으면 입력)와 피드백을 이어받습니다. 이전 시도의 요청·결과·판정은 바뀌지 않습니다.', destructive: false },
  get_attempt: { description: '한 시도의 요청, 이어받은 피드백, 시작 묶음(input.bundle, 파일 형식)과 조건(피격자·맞음/빗나감·시드), 결과 묶음, 상태, 채택이 막힌 이유, 시도 폴더를 돌려줍니다.', destructive: false },
  mark_attempt: { description: '시도를 작업 중(working) 또는 실패(failed, reason 필수)로 기록합니다. tools/gym/gym.py start·fail을 그대로 실행하며 결과가 저장된 시도는 바꾸지 않습니다.', destructive: false },
  save_attempt_result: { description: '고친 묶음을 그 시도의 결과로 저장합니다. 고칠 수 있는 것은 스킬 값뿐입니다. 먼저 앱의 검사(값 범위·참조·캐릭터 프레임·캐릭터와 동작, 이펙트 정의가 시작 입력과 같은지)를 통과해야 하고, 통과하면 tools/gym/gym.py result로 한 번만 씁니다. 이미 결과가 있는 시도는 덮어쓰지 않습니다(고치려면 request_attempt로 새 시도). 저장 뒤 상태는 검토 대기이며 채택은 사용자가 앱에서 합니다.', destructive: false },
  add_feedback: { description: '시도에 피드백을 남깁니다. animFrame(애니 1부터)·timeMs를 주면 그 시점에 연결됩니다. 앱에는 AI 피드백으로 표시되고 다음 시도(request_attempt의 fromAttempt)에 넘어갑니다.', destructive: false },
  open_attempt: { description: '실행 중인 앱에 그 게임의 Gym 실험 화면을 열고 시도를 보여줍니다(사용자가 저장하지 않은 편집 중이면 화면을 바꾸지 않고 거절). 표시된 시도·재생 상태·타임라인(프레임 시작 ms, 맞는 순간, 이펙트 시간)을 돌려줍니다.', destructive: false },
  control_playback: { description: '앱에 열린 시도 무대의 재생을 제어하고 실제 적용된 상태를 돌려줍니다. action(play/pause), loop, speed(0.25/0.5/1), timeMs 또는 animFrame(애니 1부터)으로 이동합니다. 이동하면 일시정지 상태가 됩니다(action=play를 같이 주면 그 위치부터 재생).', destructive: false },
  capture_attempt: { description: '앱에 그 시도를 띄우고(필요하면 화면 이동) 지정 시점으로 멈춘 뒤 실제로 다시 그린 무대 PNG를 돌려줍니다. area=window면 앱 창 전체입니다. 시점은 timeMs, animFrame(애니 1부터, 그 프레임 시작) 또는 moment(start, before-contact=맞기 직전 프레임 시작, contact=맞는 순간, after-hitstop=타격 정지 끝 80ms 뒤, end=마지막)로 고르며 없으면 지금 시점입니다. 응답에는 실험·시도·보이는 묶음·시간·프레임·단계·진행 중인 효과가 함께 옵니다. 앱 미리보기이며 Godot 판정이 아닙니다.', destructive: false }
}

/** Parses one call's arguments with that tool's schema (defaults applied, unknown keys refused). */
export function parseToolArgs<T extends McpToolName>(tool: T, args: unknown): { ok: true; value: ToolArgs<T> } | { ok: false; problems: string[] } {
  const parsed = TOOL_ARGS[tool].safeParse(args ?? {})
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((issue) => `${issue.path.length ? issue.path.join('.') : '입력'}: ${issue.message}`) }
  // safeParse of TOOL_ARGS[tool] returns that tool's own output type; TS only sees the union over all tools.
  return { ok: true, value: parsed.data as ToolArgs<T> }
}
