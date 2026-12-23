import { join } from 'node:path'
import { DEFAULT_SCENE } from '../../shared/combat'
import type { WiringCheck, WiringRequest } from '../../shared/contracts/gym'
import { validWiringScene } from '../../shared/experiments'
import { skillNamesAddonProblem } from '../../shared/gymPlayConnection'
import { bundleOf, skillEffectIds, type EffectFile } from '../../shared/playAssets'
import type { PlaySaveResult } from '../../shared/types'
import { listPlayAssets } from '../assets/playAssets'
import { listCharacters } from '../assets/scan'
import { readSkillNames } from '../assets/skillNames'
import { writeJsonAtomic } from '../workbench'
import { playAddonDir } from './addonFiles'
import { runCombat } from './combat'
import { attemptDir, createExperiment, getExperiment, openWiringExperiment, saveRequest, updateExperiment } from './experiments'
import { readPlayAddon } from './playAddon'
import { checkScene, gameResource, recordPlayVerified, savePlayScene } from './playConnection'
import type { GymGame } from './service'

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export function requestWiring(game: GymGame, repo: string, request: WiringRequest): PlaySaveResult & { experiment?: string } {
  try {
    const { skill: id, scene, want } = request
    if (typeof want !== 'string' || want.length > 2000) throw new Error('한 줄 요청을 2000자 안으로 적으세요.')
    const skill = listPlayAssets(game.path).skills.find((entry) => entry.id === id)?.skill
    if (skill?.version !== 2) throw new Error('저장된 판정 스킬을 고르세요.')
    const cast = listCharacters(game.path).characters.filter((entry) => entry.kind === 'character')
    const target = request.target ?? cast.find((entry) => entry.name !== skill.character)?.name ?? cast[0]?.name
    if (!target || !cast.some((entry) => entry.name === target)) throw new Error('등록된 피격자를 고르세요.')
    if (scene !== null && (!validWiringScene(scene) || scene !== gameResource(game.path, join(game.path, scene)))) {
      throw new Error('게임 폴더 안의 전투 장면(.tscn)을 고르세요.')
    }
    if (Object.keys(readSkillNames(game.path).table.skills).length) {
      const problem = skillNamesAddonProblem(readPlayAddon(game.path, playAddonDir(repo)))
      if (problem) throw new Error(problem)
    }
    const open = openWiringExperiment(game.path)
    const draft = open ? { ok: true as const, id: open.id } : createExperiment(game.path, {
      name: '내 게임 전투 잇기', kind: 'wiring', targetLabel: skill.name, scene: null,
      staging: null, importedFrom: null, wiring: { skill: id, scene }
    })
    if (!draft.ok) return draft
    const result = saveRequest(game.path, repo, draft.id, { want, problem: '', keep: '' }, open?.attempts.at(-1)?.id ?? null,
      undefined, { skill: id, scene, target })
    if (result.ok && open?.archived) updateExperiment(game.path, open.id, { archived: false })
    return { ...result, experiment: draft.id }
  } catch (error) { return { ok: false, message: message(error) } }
}

const running = new Set<string>()

export async function checkWiring(game: GymGame, repo: string, experiment: string, attempt: string): Promise<WiringCheck> {
  const check: WiringCheck = { version: 1, at: new Date().toISOString(), scene: null, sceneProblem: null, runId: null, passed: false, detail: '' }
  const view = getExperiment(game.path, repo, experiment)
  const item = view.attempts.find((row) => row.record.id === attempt)
  const wiring = item?.input?.wiring
  const result = item?.result
  if (view.experiment.kind !== 'wiring' || !wiring || !result?.scene || item.resultProblem) {
    return { ...check, detail: item?.resultProblem ?? '검사할 전투 장면 결과가 없습니다.' }
  }
  const dir = attemptDir(game.path, experiment, attempt)
  if (running.has(dir)) return { ...check, detail: '이 시도의 자동 검사를 실행 중입니다.' }
  running.add(dir)
  const scene = result.scene
  check.scene = scene
  try {
    check.sceneProblem = (await checkScene(game, scene)) ?? null
    if (check.sceneProblem) throw new Error(check.sceneProblem)
    savePlayScene(game.path, scene)
    const assets = listPlayAssets(game.path)
    const skill = assets.skills.find((entry) => entry.id === wiring.skill)?.skill
    if (skill?.version !== 2) throw new Error('이 시도에 저장한 판정 스킬을 찾을 수 없습니다.')
    const effects = new Map<string, EffectFile>()
    for (const entry of assets.effects) if (entry.effect) effects.set(entry.id, entry.effect)
    const missing = skillEffectIds(skill).filter((id) => !effects.has(id))
    if (missing.length) throw new Error(`스킬이 쓰는 이펙트를 읽을 수 없습니다: ${missing.join(', ')}`)
    const report = await runCombat(game, repo, { venue: 'game', bundle: bundleOf(skill, effects), scene: DEFAULT_SCENE, target: wiring.target },
      undefined, { scope: 'skill', defaultOnly: true })
    if (!report.ok) throw new Error(report.message.includes('이미 실행 중') ? '다른 전투 검사가 돌고 있어 검사하지 못했습니다.' : report.message)
    check.runId = report.runId
    check.passed = recordPlayVerified(game.path, scene, report)
    check.detail = check.passed ? '내 게임에서 스킬 검사를 통과했습니다.' : '선택한 장면에서 통과한 스킬 검사를 찾을 수 없습니다.'
  } catch (error) {
    check.detail = message(error)
  } finally {
    running.delete(dir)
  }
  const current = getExperiment(game.path, repo, experiment).attempts.find((row) => row.record.id === attempt)?.result
  if (current?.savedAt !== result.savedAt || current?.scene !== scene) {
    return { ...check, passed: false, detail: '검사 중 시도 결과가 바뀌었습니다. 다시 검사하세요.' }
  }
  check.at = new Date().toISOString()
  writeJsonAtomic(join(dir, 'wiring-check.json'), check)
  return check
}
