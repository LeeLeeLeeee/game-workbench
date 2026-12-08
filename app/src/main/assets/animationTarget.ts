// A new animation request as an agent target: how its run starts and its lines on 할 일.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentTarget } from '../../shared/agents'
import { queuePositionLabel } from '../../shared/agents'
import { animationMotionTitle } from '../../shared/animation'
import type { TodoItem } from '../../shared/todo'
import type { AgentTargetAdapter } from '../agents/targetRegistry'
import { getGame } from '../config'
import { makeDir } from '../productionFiles'
import { item, runReason, stopped, type QueuedOf, type RunOf } from '../todoItems'
import { isRecord } from '../workbench'
import { animationAssetHash, animationRunLaunch, animationSealedAt, animationTodoRows } from './animation'
import { readAssetInfo } from './layout'
import { registeredDirectory } from './transfer'

/** Registered assets that have animation requests (art/make/.animations/<hash>/<id>/request.json names the asset). */
function animationAssets(game: string): string[] {
  const root = join(makeDir(game), '.animations')
  if (!existsSync(root)) return []
  const names = new Set<string>()
  for (const hash of readdirSync(root, { withFileTypes: true })) {
    if (!hash.isDirectory()) continue
    for (const id of readdirSync(join(root, hash.name), { withFileTypes: true })) {
      if (!id.isDirectory()) continue
      try {
        const request: unknown = JSON.parse(readFileSync(join(root, hash.name, id.name, 'request.json'), 'utf8'))
        if (!isRecord(request) || typeof request.asset !== 'string' || animationAssetHash(request.asset) !== hash.name) continue
        registeredDirectory(game, request.asset)
        names.add(request.asset)
        break
      } catch { /* the next request folder names the asset */ }
    }
  }
  return [...names]
}

export function animationTodoItems(gameId: string, game: string, runOf: RunOf, queued: QueuedOf): TodoItem[] {
  return animationAssets(game).flatMap((asset) => {
    let rows
    try {
      rows = animationTodoRows(game, asset, (id) => runOf({ kind: 'animation', gameId, asset, id }))
    } catch {
      return [] // the asset name itself is not a registered asset folder: nothing here can be approved
    }
    // The name the user gave the asset (G-064), its folder name when it has none.
    let name = asset
    try { name = readAssetInfo(registeredDirectory(game, asset)).displayName ?? asset } catch { /* the folder name */ }
    return rows.flatMap((row): TodoItem[] => {
      if (row.state === 'published' || row.superseded) return []
      const target: AgentTarget = { kind: 'animation', gameId, asset, id: row.id }
      const motionTitle = row.motion === null ? row.id.slice(0, 8) : animationMotionTitle(row.motion, row.of)
      const scope = row.targetFrames ? ` · ${row.targetFrames.join(', ')}번만 고침` : ''
      const title = `${name} · ${motionTitle}${scope}`
      const run = runOf(target)
      const at = row.createdAt
      const toItem = (): TodoItem => {
        if (row.motion === null) return stopped(target, title, row.message, '에셋 화면에서 새 동작을 다시 요청하세요', run, at)
        if (run?.state === 'running') return item(target, 'running', title, `새 동작 · ${run.activity}`, run, at)
        const waiting = queued(target)
        if (waiting !== null) return { ...item(target, 'running', title, `새 동작 · 대기 · ${queuePositionLabel(waiting)}`, run, at), queued: waiting, short: '대기' }
        if (row.stale) return item(target, 'stopped', title, row.message, run, at)
        if (row.state === 'edited') return item(target, 'review', title, row.message, run, row.reviewedAt ?? at)
        if (row.state === 'review') return item(target, 'review', title, '새 동작을 재생해 보고 확정하세요', run, row.reviewedAt ?? at)
        if (row.state === 'failed' && row.scopeFailure) return item(target, 'stopped', title, '수정 범위 확인', run, at)
        if (row.state === 'failed' && row.toolFailure) return stopped(target, title, row.message, 'Aseprite를 확인한 뒤 다시 요청하세요', run, at)
        if (row.state === 'failed') return stopped(target, title, row.message || '에이전트가 이 단계를 마치지 못했습니다', '아래 이유를 보고 다시 요청하세요', run, at)
        if (row.state === 'requested' && run === null) return { ...item(target, 'idle', title, '실행 전입니다 · 실행하세요', run, at), enqueueable: true }
        if (row.state === 'requested') return stopped(target, title, runReason(run) ?? '작업이 멈췄습니다', '실행하세요', run, at)
        if (row.messageHasNextAction) return item(target, 'stopped', title, row.message, run, at)
        const cut = run !== null || row.message.startsWith('20분')
        return cut ? stopped(target, title, row.message || '작업이 멈췄습니다', '작업 기록을 확인하고 다시 실행하세요', run, at)
          : item(target, 'running', title, row.message || '에이전트가 작업 중입니다', run, at)
      }
      return [{ ...toItem(), animation: { assetName: name, motionTitle, targetFrames: row.targetFrames } }]
    })
  })
}

export const animationTarget: AgentTargetAdapter<'animation'> = {
  kind: 'animation',
  buildLaunch: (target, gamePath, repoDir) => animationRunLaunch(gamePath, target.asset, target.id, repoDir),
  progress: (target) => {
    try {
      const at = animationSealedAt(getGame(target.gameId).path, target.asset, target.id)
      return at === null ? undefined : { step: 'review', at }
    } catch {
      return undefined
    }
  },
  wantsAgent: () => true,
  // A decision on an animation makes a new request (a new target), so a run never continues after one.
  isStillAgentTurn: () => false,
  collectTodoItems: (gameId, gamePath, q) => animationTodoItems(gameId, gamePath, q.runOf, q.queued)
}
