import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { deliveryOf } from '../../shared/arena'
import { arenaRules } from '../../shared/arenaCombat'
import { withHead } from '../../shared/characterStage'
import { DEFAULT_COMBAT, DEFAULT_SCENE, combatSceneProblems, type CaseActual, type CombatCheck, type CombatPrepareResult, type CombatProgressEvent, type CombatRunInput, type CombatRunResult, type SkillChecksFile } from '../../shared/combat'
import { parseBundle } from '../../shared/experiments'
import type { SkillCheckMutation } from '../../shared/gymAgent'
import { findSkillMotion, canonical, newSkill, parseSkill, skillIssues, type SkillFile } from '../../shared/playAssets'
import { targetReactions } from '../../shared/play/types'
import { STATUSES_FILE } from '../../shared/status/status'
import type { ActionResult, CharacterView } from '../../shared/types'
import { getCharacter } from '../assets/scan'
import { statusRule } from '../assets/statuses'
import { snakeHead } from '../characterSettings'
import { installArenaRuntime, runHeadless, runtimeSkill, sha256, snapshotFiles } from './arenaRuntime'
import { appActual, checkExpectation, compareActual, defaultSkillCases, readSkillCases } from './combatCases'
import { skillChecksDir } from './checks'
import { gameResource, playConnectionConfig, playRuntimeFiles, readPlayConnection, runPlayScene } from './playConnection'
import type { GymGame } from './service'

const running = new Map<string, { requestId: string | undefined; controller: AbortController }>()
const project = 'config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n'
const json = (file: string, value: unknown): void => writeFileSync(file, JSON.stringify(value, null, 2))

interface CheckSelection {
  scope?: 'skill' | 'common' | 'both'
  checks?: SkillChecksFile
  caseIds?: string[]
  defaultOnly?: boolean
  intent?: string
  mutations?: boolean
}

function sceneForTarget(scene: CombatRunInput['scene'], target: ReturnType<typeof getCharacter> | undefined): CombatRunInput['scene'] {
  if (Object.values(scene.reactions).some((motion) => motion !== null)) return scene
  return { ...scene, reactions: targetReactions(target) }
}

// Checks and their fingerprint use the skill’s base damage independently of the loaded equipment.
function combatInput(game: GymGame, input: CombatRunInput, selection: CheckSelection = {}) {
  const parsed = parseBundle(input.bundle)
  if ('problem' in parsed) throw new Error(parsed.problem)
  const problems = combatSceneProblems(input.scene)
  if (problems.length) throw new Error(problems.join(' · '))
  const { bundle } = parsed, { skill } = bundle, view = game.view ?? 'side'
  const checksPath = `assets/skills/${skill.id}/checks.json`
  const skillPath = `assets/skills/${skill.id}/skill.json`
  const canInspect = !!deliveryOf(skill)
  const attacker = getCharacter(game.path, skill.character)
  const motion = findSkillMotion(attacker?.motions, skill.motion)
  if (canInspect && (!attacker || !motion)) throw new Error('공격 동작을 찾을 수 없습니다.')
  const issues = motion && canInspect ? skillIssues(skill, motion.sheet.frameCount, new Map(bundle.effects.map((effect) => [effect.id, effect]))) : []
  if (issues.length) throw new Error(issues.join(' · '))
  const durations = motion ? motion.durations ?? Array.from({ length: motion.sheet.frameCount }, () => Math.round(1000 / (motion.fps || 10))) : []
  const targetOf = (name: string) => {
    const target = getCharacter(game.path, name)
    if (!target || (target.kind ?? 'character') !== 'character') throw new Error(`피격자 에셋 ${name}을 찾을 수 없습니다.`)
    const bad = target.motions.find((m) => m.hurtboxProblem)
    if (bad) throw new Error(`${name} · ${bad.name} · ${bad.hurtboxProblem}`)
    return target
  }
  // The game's own battle scene gives its targets their boxes itself, so there they stay as asset.json has them.
  const headOf = (target: CharacterView) => input.venue === 'game' ? null : snakeHead(game.path, target)
  const checkDir = canInspect ? skillChecksDir(game.path, skill.id) : null
  const skillCases = selection.scope !== 'common'
  const saved = skillCases && checkDir && !selection.defaultOnly && !selection.checks ? readSkillCases(join(checkDir, 'checks.json')) : null
  const fallback = skillCases && canInspect && !saved && !selection.checks ? (() => {
    const target = targetOf(input.target), head = view === 'top' ? headOf(target) : null
    return defaultSkillCases(skill, input.target, durations, { ...arenaRules(view, sceneForTarget(input.scene, target), head ? withHead(target, head) : target), ...statusRule(game.path, skill) }, selection.intent)
  })() : null
  const source = selection.checks ?? saved ?? fallback
  const cases = (source?.cases ?? []).filter((row) => !selection.caseIds || selection.caseIds.includes(row.id))
  const unavailable = (source?.unavailable ?? []).filter((row) => !selection.caseIds || selection.caseIds.includes(row.id))
  const targetAssets = new Map([...new Set(cases.map((entry) => entry.targetAsset))].map((name) => [name, targetOf(name)]))
  const heads = new Map([...targetAssets].flatMap(([name, target]) => { const head = headOf(target); return head ? [[name, head] as const] : [] }))
  const assets = attacker ? [attacker, ...targetAssets.values()] : [...targetAssets.values()]
  const gameRun = (() => {
    if (input.venue !== 'game') return null
    if (skill.version !== 2 || !attacker || !motion || cases.length === 0) throw new Error('v2 스킬과 실행할 검사 상황이 필요합니다.')
    const connection = readPlayConnection(game)
    if (!connection.ready || !connection.scene) throw new Error(connection.problem ?? '로직 검사의 게임 연결을 마치세요.')
    const file = join(game.path, skillPath)
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    const savedSkill = parseSkill(raw)
    if (!savedSkill.ok || canonical(savedSkill.value) !== canonical(skill)) throw new Error('스킬을 저장한 뒤 내 게임에서 검사하세요.')
    const resource = (path: string) => `res://${gameResource(game.path, join(game.path, path))}`
    return { scene: connection.scene, skillPath: resource(skillPath), attackerAsset: resource(join(attacker.dir, 'asset.json')),
      attackerFps: motion.fps,
      targets: new Map([...targetAssets].map(([name, target]) => [name, {
        path: resource(join(target.dir, 'asset.json')),
        fps: Object.fromEntries(target.motions.map((entry) => [entry.name, entry.fps]))
      }])), skillFile: raw }
  })()
  const files = snapshotFiles(game.path, [
    '.workbench/settings.json', checksPath, skillPath, ...(typeof skill.combat?.status === 'string' ? [STATUSES_FILE] : []),
    ...(gameRun ? [playConnectionConfig, 'project.godot', gameRun.scene, ...playRuntimeFiles] : []),
    ...assets.flatMap((asset) => readdirSync(join(game.path, asset.dir)).filter((file) => /\.(png|json)$/.test(file)).map((file) => join(asset.dir, file)))
  ])
  const skillSha256 = sha256(canonical(skill))
  const fingerprint = sha256(canonical({ bundle, view, target: input.target, scene: input.scene,
    files: files.filter((file) => file.path !== checksPath), cases, unavailable, venue: gameRun ? 'game' : 'workbench', ...(heads.size && { heads: Object.fromEntries(heads) }) }))
  return { bundle, durations, files, targets: targetAssets, heads, cases, unavailable, skillSha256, fingerprint, saved, gameRun }
}

export function proposeCombatCases(game: GymGame, input: CombatRunInput, intent?: string): SkillChecksFile {
  if (!deliveryOf(input.bundle.skill)) throw new Error('스킬의 공격 방식을 먼저 정하세요.')
  const { cases, unavailable, skillSha256 } = combatInput(game, input, { defaultOnly: true, intent })
  return { version: 1, cases, unavailable, skillSha256, createdAt: new Date().toISOString() }
}

export function prepareCombat(game: GymGame, input: CombatRunInput): CombatPrepareResult {
  try {
    const { cases, unavailable, saved, fingerprint, skillSha256 } = combatInput(game, input)
    return { ok: true, cases, unavailable, fingerprint, skillSha256, saved: !!saved, createdAt: saved?.createdAt,
      placementOutdated: !!saved?.skillSha256 && saved.skillSha256 !== skillSha256 }
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}

export function cancelCombat(gameId: string, requestId: string): ActionResult {
  const run = running.get(gameId)
  if (!run || !requestId || run.requestId !== requestId) return { ok: false, message: '취소할 Godot 검사가 없습니다.' }
  run.controller.abort()
  return { ok: true }
}

type SelectedCombatResult = Extract<CombatRunResult, { ok: false }> |
  (Extract<CombatRunResult, { ok: true }> & { runId: string; mutations: SkillCheckMutation[] })

/** The fixed native probes always run in their own isolated project. */
export async function runCombat(game: GymGame, repo: string, input: CombatRunInput, onProgress?: (progress: CombatProgressEvent) => void, selection: CheckSelection = {}): Promise<SelectedCombatResult> {
  const godot = game.godot
  if (!godot) return { ok: false, message: '설정에서 Godot 실행 파일을 지정하세요.' }
  if (running.has(game.id)) return { ok: false, message: '이 게임의 Godot 판정 검사가 이미 실행 중입니다.' }
  const controller = new AbortController(), { signal } = controller
  const { requestId } = input
  running.set(game.id, { requestId, controller })
  let commonRun: ReturnType<typeof runHeadless> | undefined
  try {
    const { bundle, cases: entries, unavailable, durations, files, targets, heads, fingerprint, gameRun } = combatInput(game, input, selection)
    const commonEnabled = selection.scope !== 'skill'
    if (selection.caseIds?.length) {
      const known = new Set([...entries, ...unavailable].map((row) => row.id))
      const commonIds = ['inside', 'outside', 'wall', 'stun', 'death', 'prop']
      const unknown = selection.caseIds.filter((id) => !known.has(id) && !(commonEnabled && commonIds.includes(id)))
      if (unknown.length) throw new Error(`caseIds · 검사 상황이 없습니다: ${unknown.join(', ')}`)
    }
    const { skill } = bundle
    const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
    const dir = join(game.path, '.workbench/combat-runs', runId), own = join(dir, 'skill'), common = join(dir, 'common')
    const reportDir = relative(game.path, dir)
    mkdirSync(own, { recursive: true }); mkdirSync(common, { recursive: true })
    const runtimeFiles = gameRun ? files.filter((file) => playRuntimeFiles.includes(file.path)) : installArenaRuntime(repo, own)
    const cases = entries.map((entry) => {
      const asset = targets.get(entry.targetAsset), head = entry.view === 'top' ? heads.get(entry.targetAsset) : undefined
      const scene = sceneForTarget(input.scene, asset)
      const target = gameRun?.targets.get(entry.targetAsset)
      return { ...entry, caseId: entry.id, durations,
        rules: { ...arenaRules(entry.view, scene, asset && head ? withHead(asset, head) : asset), ...statusRule(game.path, skill) },
        ...(gameRun && target ? { targetAssetPath: target.path, targetFps: target.fps, attackerFps: gameRun.attackerFps,
          skillFile: gameRun.skillFile, reactions: scene.reactions } : {}) }
    })
    if (!gameRun) {
      writeFileSync(join(own, 'project.godot'), project)
      writeFileSync(join(own, 'launch.gd'), 'extends SceneTree\nfunc _initialize():\n\troot.add_child.call_deferred(load("res://runtime.gd").new())\n')
    }
    const venue = gameRun ? 'game' : 'workbench'
    const payload = { version: 2, bundle, files, runtimeFiles, venue, scenePath: gameRun?.scene,
      skillPath: gameRun?.skillPath, attackerAsset: gameRun?.attackerAsset }
    if (commonEnabled) {
      const baseline = { ...newSkill('probe-dash', '검사 돌진', 'knight', 'attack', 8, 2), activeStart: 1, activeEnd: 3,
        hitbox: { x: 4, y: -30, width: 28, height: 28 }, damage: 10, cooldownMs: 1200,
        combat: { ...DEFAULT_COMBAT, dashDistance: 60 } }
      baseline.staging = { ...baseline.staging, hitstop: 70, knockback: 40 }
      const fixed = [
        { caseId: 'inside', name: '거리 안 · 1회 피해', scene: DEFAULT_SCENE, obstacle: null, expected: { hp: DEFAULT_SCENE.targetHp - 10, x: DEFAULT_SCENE.targetX + 40, state: 'idle', hits: 1, wall: false } },
        { caseId: 'outside', name: '거리 밖 · 피해와 밀림 없음', scene: { ...DEFAULT_SCENE, targetX: 240 }, obstacle: null, expected: { hp: DEFAULT_SCENE.targetHp, x: 240, state: 'idle', hits: 0, wall: false } },
        { caseId: 'wall', name: '벽 앞 · 밀림 정지', scene: { ...DEFAULT_SCENE, wallX: 170 }, obstacle: null, expected: { hp: DEFAULT_SCENE.targetHp - 10, x: 158, state: 'idle', hits: 1, wall: true } },
        { caseId: 'stun', name: '경직 · 행동 불가 후 회복', scene: DEFAULT_SCENE, obstacle: null, expected: { hp: DEFAULT_SCENE.targetHp - 10, x: DEFAULT_SCENE.targetX + 40, state: 'idle', hits: 1, wall: false, blockedAction: true } },
        { caseId: 'death', name: 'HP 0 · 사망 유지', scene: { ...DEFAULT_SCENE, targetHp: 5 }, obstacle: null, expected: { hp: 0, x: DEFAULT_SCENE.targetX + 40, state: 'dead', hits: 1, wall: false } },
        { caseId: 'prop', name: '소품 · 밀림 정지', scene: DEFAULT_SCENE, obstacle: { x: 175, y: 143, width: 10, height: 5 }, expected: { hp: DEFAULT_SCENE.targetHp - 10, x: 163, state: 'idle', hits: 1, wall: true } }
      ].map((row) => ({ ...row, skill: baseline, durations: Array<number>(8).fill(100), total: 1200 }))
      const probes = selection.caseIds ? fixed.filter((row) => selection.caseIds!.includes(row.caseId)) : fixed
      const probe = readFileSync(join(repo, 'tools/gym/combat_probe.gd'))
      writeFileSync(join(common, 'project.godot'), project)
      writeFileSync(join(common, 'probe.gd'), probe)
      if (probes.length) {
        json(join(common, 'input.json'), { version: 1, probeSha256: sha256(probe), cases: probes })
        commonRun = runHeadless(godot, common, ['--path', common, '--script', 'probe.gd'], signal)
      }
    }
    const ownPaths = { inputPath: `${reportDir}/skill/input.json`, logPath: `${reportDir}/skill/godot.log` }
    const checks: CombatCheck[] = []
    const total = cases.length + unavailable.length
    const update = (check: CombatCheck): void => {
      checks.push(check)
      if (requestId) onProgress?.({ gameId: game.id, requestId, done: checks.length, total, check })
    }
    const execute = async (tested: SkillFile, folder: string, onCheck: (check: CombatCheck) => void): Promise<void> => {
      const outputs: { caseId: string; actual: CaseActual }[] = []
      const outputPath = join(folder, 'case-result.json'), casePath = join(folder, 'case-input.json')
      const runInput = { ...payload, bundle: { ...bundle, skill: tested }, resultPath: join(folder, 'result.json') }
      const testedCases = cases.map((entry) => ({ ...entry, skill: runtimeSkill(tested, true) }))
      mkdirSync(folder, { recursive: true })
      json(join(folder, 'input.json'), { ...runInput, cases: testedCases })
      const casePaths = { inputPath: relative(game.path, join(folder, 'input.json')), logPath: relative(game.path, join(folder, 'godot.log')) }
      let log = ''
      for (const entry of testedCases) {
        signal.throwIfAborted()
        json(casePath, { ...runInput, cases: [entry], resultPath: outputPath })
        rmSync(outputPath, { force: true })
        const native = gameRun ? await runPlayScene(game, gameRun.scene, [`--input=${casePath}`], signal) :
          await runHeadless(godot, own, ['--path', own, '--script', 'launch.gd', '--', '--arena-check', `--arena-input=${casePath}`], signal)
        log += `[${entry.caseId}]\n${native.log}\n`
        writeFileSync(join(folder, 'godot.log'), log)
        signal.throwIfAborted()
        if (native.code !== 0 || (gameRun && native.log.includes('SCRIPT ERROR:'))) {
          throw new Error(`Godot 검사 실패 · ${reportDir} · ${native.log.slice(-700)}`)
        }
        const { caseId, name, view, expect } = entry
        const output = (JSON.parse(readFileSync(outputPath, 'utf8')) as { checks: typeof outputs }).checks.find((row) => row.caseId === caseId)
        if (!output) throw new Error(`Godot 결과에서 ${caseId}를 찾을 수 없습니다. ${ownPaths.logPath}`)
        outputs.push(output)
        const { actual } = output
        const issues = checkExpectation(expect, entry.scene, actual)
        const app = appActual(tested, entry.scene, durations, entry.rules)
        const parity = compareActual(app, actual)
        const differenceIndex = parity ? undefined : Array.from({ length: Math.max(app.events.length, actual.events.length) }, (_, i) => i)
          .find((i) => !compareActual(app.events[i], actual.events[i]))
        onCheck({ name, caseId, scope: 'skill', skillId: tested.id, view, expected: expect, actual,
          appActual: app, godotActual: actual, differenceIndex, expectedPassed: issues.length === 0, parity, passed: !issues.length && parity,
          detail: issues.join(' · ') || (parity ? '기대값 충족 · 앱과 Godot 일치' : '기대값 충족 · 앱과 Godot의 사건·위치가 다름'), ...casePaths })
      }
      json(runInput.resultPath, { checks: outputs })
    }
    if (selection.scope !== 'common') await execute(skill, own, update)
    for (const row of unavailable) update({ name: row.name, caseId: row.id, view: row.view, scope: 'skill', skillId: skill.id,
      passed: false, status: 'not-applicable', detail: row.reason, ...ownPaths })
    if (commonRun) {
      const probeRun = await commonRun
      writeFileSync(join(common, 'godot.log'), probeRun.log)
      signal.throwIfAborted()
      if (probeRun.code !== 0) throw new Error(`Godot 공통 규칙 검사 실패 · ${reportDir} · ${probeRun.log.slice(-700)}`)
      const commonChecks = (JSON.parse(readFileSync(join(common, 'result.json'), 'utf8')) as { checks: CombatCheck[] }).checks
      for (const check of commonChecks) checks.push({ ...check, inputPath: `${reportDir}/common/input.json`, logPath: `${reportDir}/common/godot.log` })
    }
    const mutations: SkillCheckMutation[] = []
    if (selection.mutations && selection.scope !== 'common') {
      const eligible = new Set(checks.filter((row) => row.scope === 'skill' && row.passed).map((row) => row.caseId))
      for (const kind of ['projectile', 'double-damage'] as const) {
        const copy = mutatedSkill(skill, kind)
        const detectedBy: string[] = []
        const reason = !eligible.size ? '원본에서 통과한 상황이 없습니다.' : !copy ? '이 스킬에 적용할 수 없는 변형입니다.' : undefined
        if (copy && !reason) await execute(copy, join(dir, 'mutations', kind), (check) => {
          if (check.caseId && eligible.has(check.caseId) && check.expectedPassed === false) detectedBy.push(check.caseId)
        })
        mutations.push({ kind, detectedBy, reason })
      }
    }
    const after = snapshotFiles(game.path, files.map((f) => f.path))
    const changed = files.filter((file, i) => file.sha256 !== after[i].sha256)
    const outdated = changed.length > 0
    const report = { ok: true as const, runId, dir: reportDir, passed: !outdated && checks.every((row) => row.passed || row.status === 'not-applicable'),
      checks, mutations, fingerprint, outdated, changed: changed.map((row) => row.path) }
    json(join(dir, 'report.json'), { ...report, venue, scenePath: gameRun?.scene, finishedAt: new Date().toISOString() })
    return report
  } catch (e) {
    return signal.aborted ? { ok: false, message: 'Godot 검사를 취소했습니다.', cancelled: true } :
      { ok: false, message: e instanceof Error ? e.message : String(e) }
  } finally {
    controller.abort()
    await commonRun
    running.delete(game.id)
  }
}

function mutatedSkill(skill: SkillFile, kind: SkillCheckMutation['kind']): SkillFile | null {
  const delivery = deliveryOf(skill)
  if (!delivery) return null
  if (kind === 'double-damage') {
    if (!skill.damage && (skill.version !== 2 || !skill.hits?.some((hit) => hit.damage))) return null
    if (skill.version === 1) return { ...skill, damage: skill.damage * 2 }
    return { ...skill, damage: skill.damage * 2, hits: skill.hits?.map((hit) => ({ ...hit, damage: hit.damage === undefined ? undefined : hit.damage * 2 })) }
  }
  if (delivery.kind === 'projectile') return null
  const combat = { ...DEFAULT_COMBAT, ...skill.combat, delivery: { kind: 'projectile' as const, speed: 320, radius: 8, lifetimeMs: 500, pierce: false } }
  return { ...skill, version: 2, combat, hitboxes: [], hits: undefined }
}
