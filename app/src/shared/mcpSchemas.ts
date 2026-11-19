/**
 * Input schemas of the Workbench MCP tools (zod v4). The stdio server registers them; the app's bridge parses every
 * call with the same shapes before touching files. Ranges come from playAssets.ts, so the tool schema, the app's
 * editors and the file validation (parseEffect/parseSkill, still run by the app) stay one set of numbers.
 */
import { z } from 'zod'
import { HEX, PARAM_SPECS, PLAY_ID, STAGING_SPECS, STYLE_LABEL, TEMPLATES, type NumSpec, type ProceduralStyle, type SkillStaging } from './playAssets'
import type { McpToolName } from './mcpCatalog'

z.config(z.locales.ko())

const gameId = z.string().min(1).max(200).describe('앱에 등록된 게임 ID. workbench_status의 games[].id 값')
const experimentId = z.string().regex(PLAY_ID).describe('실험 ID (list_experiments의 id)')
const attemptId = z.string().regex(/^a[1-9][0-9]{0,3}$/).describe('시도 ID, 예: a1')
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
const frame0 = (what: string): z.ZodNumber => z.number().int().min(0).max(63).describe(`${what} (파일 형식: 0부터 센 프레임. 앱 화면의 '애니 n'은 n-1)`)

export const PARAM_SCHEMAS = {
  ring: z.object({ color: hex, lifeMs: p('ring', 'lifeMs'), startRadius: p('ring', 'startRadius'), endRadius: p('ring', 'endRadius'), thickness: p('ring', 'thickness'), squash: p('ring', 'squash') }),
  dust: z.object({ color: hex, lifeMs: p('dust', 'lifeMs'), count: p('dust', 'count'), spread: p('dust', 'spread'), rise: p('dust', 'rise'), size: p('dust', 'size') }),
  sparks: z.object({
    colorSource: z.enum(['fixed', 'target']).describe('target=맞는 캐릭터의 선명한 색(없으면 colors), fixed=colors만'),
    colors: z.array(hex).min(1).max(4),
    shape: z.enum(['star', 'square']).describe('star=작아지며 반짝이는 별, square=날아가는 파편'),
    lifeMs: p('sparks', 'lifeMs'), count: p('sparks', 'count'), speed: p('sparks', 'speed'), gravity: p('sparks', 'gravity'), spreadDeg: p('sparks', 'spreadDeg'), size: p('sparks', 'size')
  }),
  trail: z.object({ tint: hex, lifeMs: p('trail', 'lifeMs'), count: p('trail', 'count'), gapMs: p('trail', 'gapMs'), alpha: p('trail', 'alpha'), tintAmount: p('trail', 'tintAmount') })
}
const params = PARAM_SCHEMAS

const sheet = z.object({
  file: z.literal('sheet.png'),
  frameWidth: z.number().int().min(1).max(1024),
  frameHeight: z.number().int().min(1).max(1024),
  frameCount: z.number().int().min(1).max(64),
  durations: z.array(z.number().int().min(20).max(60000)).min(1).max(64).describe('프레임마다 ms, 길이 = frameCount'),
  loop: z.boolean(),
  anchor: z.object({ x: z.number().int().min(0), y: z.number().int().min(0) }).describe('붙는 위치에 놓일 프레임 안 픽셀')
})

const name = (max: number): z.ZodString => z.string().trim().min(1).max(max)
const head = { name: name(40).describe('표시 이름. 바꿔도 ID는 그대로'), description: z.string().max(300).default('') }

/** save_effect: procedural styles only (a PNG sheet is imported in the app's effect editor). */
const effectInput = z.discriminatedUnion('style', [
  z.object({ id: assetId('저장할 기존 이펙트').optional(), ...head, style: z.literal('ring'), params: params.ring }),
  z.object({ id: assetId('저장할 기존 이펙트').optional(), ...head, style: z.literal('dust'), params: params.dust }),
  z.object({ id: assetId('저장할 기존 이펙트').optional(), ...head, style: z.literal('sparks'), params: params.sparks }),
  z.object({ id: assetId('저장할 기존 이펙트').optional(), ...head, style: z.literal('trail'), params: params.trail })
])

/** An effect inside a bundle: exactly the effect.json shape, sheet style included. */
const effectDef = z.discriminatedUnion('style', [
  z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal('ring'), params: params.ring }),
  z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal('dust'), params: params.dust }),
  z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal('sparks'), params: params.sparks }),
  z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal('trail'), params: params.trail }),
  z.object({ version: z.literal(1).optional(), id: assetId('이펙트'), ...head, style: z.literal('sheet'), sheet })
])

const effectRef = z.object({
  effect: assetId('참조할 이펙트'),
  at: z.enum(['start', 'frame', 'hit']).describe('start=동작 시작, frame=frame 프레임 시작, hit=맞는 순간'),
  frame: frame0('at=frame일 때의 프레임').default(0),
  when: z.enum(['always', 'hit']).describe('always=빗나가도 재생, hit=맞았을 때만(맞는 순간 이후에만 둘 수 있음)'),
  attach: z.enum(['attacker', 'target', 'contact', 'ground']).describe('attacker=공격자 발밑, target=피격자 발밑, contact=접촉점, ground=접촉점 아래 바닥. 잔상은 attacker만, 먼지는 contact 불가'),
  offsetX: z.number().int().min(-128).max(128).default(0).describe('px, +는 공격자가 보는 방향'),
  offsetY: z.number().int().min(-128).max(128).default(0).describe('px, +는 아래'),
  scale: z.number().min(0.25).max(4).default(1),
  flip: z.boolean().default(false)
})

const skillBody = {
  ...head,
  sounds: z.array(z.object({ sound: assetId('소리'), at: z.enum(['start', 'frame', 'hit']), frame: frame0('소리 프레임'),
    when: z.enum(['always', 'hit']), volume: z.number().int().min(0).max(100) })).max(16).optional().describe('소리 연결. 생략하면 기존 연결 유지, []이면 제거'),
  character: z.string().min(1).max(120).describe('등록 캐릭터 이름 (list_characters의 name)'),
  motion: z.string().min(1).max(120).describe('그 캐릭터의 동작 이름'),
  activeStart: frame0('발동 시작'),
  hitFrame: frame0('맞는 프레임'),
  activeEnd: frame0('발동 끝'),
  hitbox: z.object({ x: z.number().int().min(-256).max(256), y: z.number().int().min(-256).max(256), width: z.number().int().min(1).max(256), height: z.number().int().min(1).max(256) })
    .describe('공격자 발밑 가운데 기준 px: +x 앞, +y 아래(몸 쪽은 음수). 앱 미리보기 정의이며 Godot 충돌이 아님'),
  damage: z.number().int().min(0).max(9999).describe('저장된 정의(앱은 피해를 계산하지 않음)'),
  cooldownMs: z.number().int().min(0).max(60000),
  staging: z.object({ hitstop: st('hitstop'), flash: st('flash'), knockback: st('knockback'), shake: st('shake'), shakeMs: st('shakeMs'), screenFlash: st('screenFlash'), soundOffset: st('soundOffset'), volume: st('volume') }).describe('타격 정지·피격 번쩍임·밀림은 피격자, 흔들림·화면 번쩍임은 화면, 타격음은 합성 임시음'),
  effects: z.array(effectRef).max(16).describe('이펙트는 정의를 복사하지 않고 ID로 참조')
}
const skillInput = z.object({ id: assetId('저장할 기존 스킬').optional(), ...skillBody })
const bundle = z.object({
  skill: z.object({ version: z.literal(1).optional(), id: assetId('스킬'), ...skillBody }),
  effects: z.array(effectDef).max(32)
}).describe('get_attempt의 input.bundle(또는 이전 결과)을 복사해 고친 스킬+이펙트 묶음. 스킬이 참조하는 이펙트 정의가 모두 들어 있어야 함')

const request = z.object({
  want: z.string().max(2000).default('').describe('원하는 결과'),
  problem: z.string().max(2000).default('').describe('현재 문제'),
  keep: z.string().max(2000).default('').describe('유지할 부분')
})
const show = z.enum(['result', 'input', 'attempt']).default('result').describe('result=이 시도의 결과, input=이 시도의 시작 입력, attempt=compareAttempt 시도의 결과')
const target = { gameId, experimentId, attemptId, show, compareAttempt: attemptId.optional().describe('show=attempt일 때 결과를 볼 다른 시도') }

const example = (style: ProceduralStyle): string => JSON.stringify({ name: STYLE_LABEL[style], style, params: TEMPLATES[style].params })

/** Arguments of every tool; unknown keys are refused. */
export const TOOL_ARGS = {
  workbench_status: z.strictObject({}),
  list_characters: z.strictObject({ gameId }),
  list_effects_skills: z.strictObject({ gameId }),
  save_effect: z.strictObject({ gameId, effect: effectInput }),
  save_skill: z.strictObject({ gameId, skill: skillInput }),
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
  workbench_status: { description: '실행 중인 Workbench 앱과의 연결을 확인합니다. 등록 게임 ID·이름, 지금 앱 화면, 저장하지 않은 사용자 편집이 있는지를 돌려줍니다. 다른 도구의 gameId는 여기서 얻습니다.', destructive: false },
  list_characters: { description: '등록 캐릭터(name·displayName)와 동작별 프레임 크기·수·프레임 시간(ms)·프레임 의도(애니 1부터)를 돌려줍니다. 그림 데이터는 넣지 않습니다.', destructive: false },
  list_effects_skills: { description: '이펙트·스킬의 전체 정의(파일 형식), 읽기 문제, 없는 참조, 캐릭터 기준 검사 결과, 이펙트를 쓰는 스킬을 돌려줍니다.', destructive: false },
  save_effect: { description: `이펙트를 저장합니다. id가 없으면 새 ID로 만들고, id가 있으면 그 이펙트 파일을 고칩니다(그 이펙트를 참조한 모든 스킬에 반영). 앱에서 사용자가 같은 이펙트를 고치는 중이면 거절합니다. 범위를 벗어난 값은 고치지 않고 거절합니다. 스타일: ring(충격파 고리), dust(바닥 먼지), sparks(반짝임·파편), trail(이동 잔상). PNG 프레임 시트 이펙트는 앱의 이펙트 편집에서 만듭니다.\n예시 ${example('ring')}\n예시 ${example('dust')}\n예시 ${example('sparks')}\n예시 ${example('trail')}`, destructive: true },
  save_skill: { description: '스킬을 저장합니다. id가 없으면 새로 만들고, 있으면 그 스킬 파일을 고칩니다. 캐릭터·동작이 있어야 하고 프레임은 그 동작의 프레임 수 안이어야 하며, 참조한 이펙트가 있어야 합니다. 프레임 번호는 파일 형식(0부터)입니다. 예시: {"name":"내려찍기","character":"slime_lava","motion":"attack","activeStart":3,"hitFrame":4,"activeEnd":5,"hitbox":{"x":8,"y":-40,"width":24,"height":28},"damage":1,"cooldownMs":600,"staging":{"hitstop":90,"flash":90,"knockback":10,"shake":3,"shakeMs":160,"screenFlash":0,"soundOffset":0,"volume":60},"effects":[{"effect":"ring-1","at":"hit","when":"hit","attach":"contact"},{"effect":"dust-1","at":"frame","frame":5,"when":"always","attach":"ground"}]}', destructive: true },
  list_experiments: { description: 'Gym 실험 목록(ID·이름·종류·대상·상태·시도 수·채택한 시도 번호·최근 변경)을 돌려줍니다.', destructive: false },
  get_experiment: { description: '실험의 시도별 요청 요약·상태(실행 대기/작업 중/실패/검토 대기/결과 오류/쓰지 않음/채택)·피드백·결과 요약·채택이 막힌 이유를 돌려줍니다. 묶음 전체는 get_attempt로 봅니다.', destructive: false },
  create_experiment: { description: '저장된 스킬(공격자·동작·이펙트)과 피격자로 연출 실험을 만듭니다. 시작 묶음은 지금 스킬·이펙트 파일의 사본으로 고정됩니다. request를 주면 첫 시도(a1)도 저장합니다. 저장만으로는 아무 작업도 실행되지 않습니다.', destructive: false },
  request_attempt: { description: '원하는 결과·현재 문제·유지할 부분으로 새 시도를 만듭니다. fromAttempt를 주면 그 시도의 결과(없으면 입력)와 피드백을 이어받습니다. 이전 시도의 요청·결과·판정은 바뀌지 않습니다.', destructive: false },
  get_attempt: { description: '한 시도의 요청, 이어받은 피드백, 시작 묶음(input.bundle, 파일 형식)과 조건(피격자·맞음/빗나감·시드), 결과 묶음, 상태, 채택이 막힌 이유, 시도 폴더를 돌려줍니다.', destructive: false },
  mark_attempt: { description: '시도를 작업 중(working) 또는 실패(failed, reason 필수)로 기록합니다. tools/gym/gym.py start·fail을 그대로 실행하며 결과가 저장된 시도는 바꾸지 않습니다.', destructive: false },
  save_attempt_result: { description: '고친 묶음을 그 시도의 결과로 저장합니다. 먼저 앱의 검사(값 범위·참조·캐릭터 프레임·캐릭터와 동작이 시작 입력과 같은지)를 통과해야 하고, 통과하면 tools/gym/gym.py result로 한 번만 씁니다. 이미 결과가 있는 시도는 덮어쓰지 않습니다(고치려면 request_attempt로 새 시도). 저장 뒤 상태는 검토 대기이며 채택은 사용자가 앱에서 합니다.', destructive: false },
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

/** Inferred argument types, for the bridge handlers. */
export type EffectInput = z.infer<typeof effectInput>
export type SkillInput = z.infer<typeof skillInput>
export type BundleInput = z.infer<typeof bundle>
export type RequestInput = z.infer<typeof request>
