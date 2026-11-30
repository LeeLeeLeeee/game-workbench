import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { MakerRegistrationResult } from '../../shared/types'
import { toolEnv } from '../agents/executable'
import { registerMake } from '../assets/transfer'
import { getGame } from '../config'
import { requireMapOutputMaterials } from './mapAssetSources'
import { createMakeStore, makeDir } from './store'

/**
 * 확정하고 게임에 넣기: the last confirm needs no agent session. The repository's own `status.py prepare` records it
 * (as an agent would), then the asset is registered like 게임에 넣기.
 */
export async function finishMake(gameId: string, char: string): Promise<MakerRegistrationResult> {
  const game = getGame(gameId).path
  const repo = dirname(app.getAppPath())
  const env = await toolEnv()
  const prepared = await new Promise<{ failed: Error | null; stdout: string; stderr: string }>((resolve) => {
    execFile('python3', [join(repo, 'tools', 'make', 'status.py'), 'prepare', join(makeDir(game), char)], { cwd: repo, env, timeout: 60_000 },
      (error, stdout, stderr) => resolve({ failed: error, stdout: String(stdout), stderr: String(stderr) }))
  })
  // A prepare that did not finish has not recorded the confirm: what is on disk may be an older result.
  if (prepared.failed) {
    const detail = prepared.stderr.trim().split('\n').at(-1) || prepared.failed.message
    return { ok: false, message: `제작 기록을 정리하지 못해 게임에 넣지 않았습니다: ${detail}` }
  }
  const store = createMakeStore(game)
  const registered = registerMake(game, char, { beforeWrite: () => requireMapOutputMaterials(store, char) })
  if (registered.ok) return registered
  let stop = ''
  try { stop = String((JSON.parse(prepared.stdout) as { stop?: unknown }).stop ?? '') } catch { stop = prepared.stderr.trim().split('\n').at(-1) ?? '' }
  return { ...registered, message: stop && !stop.includes('모두') ? `${registered.message} (${stop})` : registered.message }
}
