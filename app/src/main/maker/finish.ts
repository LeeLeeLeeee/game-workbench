import { execFile } from 'node:child_process'
import { dirname, join, relative } from 'node:path'
import { app } from 'electron'
import type { AssetRegistrationMetadata } from '../../shared/contracts/assets'
import type { MakerRegistrationResult } from '../../shared/types'
import { pythonToolProblem, toolEnv } from '../agents/executable'
import { registeredDirectory, registerMake } from '../assets/transfer'
import { readMapRegistrationVersions } from '../assets/staticRegistration'
import { getGame } from '../config'
import { makeDir, readSpec } from '../productionFiles'
import { playAddonDir } from '../gym/addonFiles'
import { writeRegisteredRoomScene } from './roomEditor'

export function mapFinishCheck(game: string, char: string): { reason?: string; warning?: string } {
  const spec = readSpec(game, char)
  if (spec?.kind !== 'map') return {}
  try {
    return readMapRegistrationVersions(game, relative(game, join(makeDir(game), char)),
      relative(game, registeredDirectory(game, char)), spec.map)
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) }
  }
}

export function registerFinishedMake(game: string, char: string, approval?: string, metadata?: AssetRegistrationMetadata): MakerRegistrationResult {
  let recordOnly = false
  const registered = registerMake(game, char, { approval, metadata, beforeWrite: state => { recordOnly = state === 'migrate' } })
  if (!registered.ok || recordOnly || readSpec(game, char)?.kind !== 'map') return registered
  const problem = writeRegisteredRoomScene(game, char, playAddonDir(dirname(app.getAppPath())))
  if (!problem) return registered
  const notice = `게임에 넣었지만 출입구로 들어갈 장면을 만들지 못했습니다. 방 편집에서 다시 넣으세요. ${problem}`
  return { ...registered, notice: [registered.notice, notice].filter(Boolean).join(' ') }
}

/**
 * 확정하고 게임에 넣기: the last confirm needs no agent session. The repository's own `status.py prepare` records it
 * (as an agent would), then the asset is registered like 게임에 넣기.
 */
export async function finishMake(gameId: string, char: string, metadata?: AssetRegistrationMetadata): Promise<MakerRegistrationResult> {
  const game = getGame(gameId).path
  const repo = dirname(app.getAppPath())
  const env = await toolEnv()
  const { reason: problem } = mapFinishCheck(game, char)
  if (problem) return { ok: false, message: problem }
  const prepared = await new Promise<{ failed: Error | null; stdout: string; stderr: string }>((resolve) => {
    execFile('python3', [join(repo, 'tools', 'map', 'status.py'), 'prepare', join(makeDir(game), char)], { cwd: repo, env, timeout: 60_000 },
      (error, stdout, stderr) => resolve({ failed: error, stdout: String(stdout), stderr: String(stderr) }))
  })
  // A prepare that did not finish has not recorded the confirm: what is on disk may be an older result.
  if (prepared.failed) {
    const detail = pythonToolProblem(prepared.stderr.trim().split('\n').at(-1) ?? '', prepared.failed.message)
    return { ok: false, message: `제작 기록을 정리하지 못해 게임에 넣지 않았습니다: ${detail}` }
  }
  const registered = registerFinishedMake(game, char, undefined, metadata)
  if (registered.ok || registered.nextAction || registered.addonOutdated) return registered
  let stop = ''
  try { stop = String((JSON.parse(prepared.stdout) as { stop?: unknown }).stop ?? '') } catch { stop = prepared.stderr.trim().split('\n').at(-1) ?? '' }
  return { ...registered, message: stop && !stop.includes('모두') ? `${registered.message} (${stop})` : registered.message }
}
