import { libraryPaths } from '../aixel/links'
import { existsSync } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { MakeEntry } from './agentTarget'
import type { AgentOrchestrator } from '../agents/orchestrator'
import { registrationClaimed } from '../assets/registrationTransaction'
import { registrationInMemory } from '../assets/transfer'
import { agentSettings, getGame } from '../config'
import { createMakeStore } from './store'
import type { MakerQuery, MakerResult } from './todoWorker'

async function stamp(root: string): Promise<string | null> {
  try {
    const entries = await readdir(root, { withFileTypes: true, recursive: true })
    if (entries.some((entry) => entry.isSymbolicLink())) return null
    // Bound each batch so simultaneous reads cannot queue thousands of callbacks at once.
    const records: string[] = []
    for (let i = 0; i < entries.length; i += 128) {
      await Promise.all(entries.slice(i, i + 128).map(async (entry) => {
        const path = join(entry.parentPath, entry.name)
        const stat = await lstat(path, { bigint: true })
        records.push(JSON.stringify([path, String(stat.ino), String(stat.ctimeNs), String(stat.mtimeNs), String(stat.size)]))
      }))
    }
    return records.sort().join('\n')
  } catch {
    return null
  }
}

// Each scan starts a new worker. Carry over only the bounded dimensions keyed by verified file hashes.
let sizes: MakerResult['sizes'] = new Map()

function collect(query: MakerQuery): Promise<MakeEntry[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'todo-worker.js'), { workerData: { ...query, sizes } })
    const timeout = setTimeout(() => {
      reject(new Error('할 일 읽기 시간 초과'))
      void worker.terminate()
    }, 10_000)
    worker.once('exit', () => clearTimeout(timeout))
    worker.once('message', (result: MakerResult) => {
      clearTimeout(timeout)
      sizes = result.sizes
      resolve(result.entries)
    })
    worker.once('error', reject)
    worker.once('exit', (code) => reject(new Error(`할 일 읽기 종료 (${code})`)))
  })
}

/** Only UI reads use the worker. A queued agent still rechecks its decision synchronously. */
export function createTodoReader(agents: AgentOrchestrator, read = collect) {
  const cache = new Map<string, { key: string; items: Promise<MakeEntry[] | undefined> }>()

  async function readMaker(query: MakerQuery) {
    try {
      return await read(query)
    } catch (error) {
      console.error('할 일 작업 스레드가 실패해 메인에서 다시 읽습니다.', query.gameId, error)
      return undefined
    }
  }

  async function snapshot(gameId: string) {
    const game = getGame(gameId)
    const library = libraryPaths(game)
    const [files, assets] = await Promise.all([stamp(game.path), Promise.all(library.map(path => existsSync(path) ? stamp(path) : ''))])
    const jobs: MakerQuery['jobs'] = new Map()
    for (const char of createMakeStore(game.path).listChars()) {
      const target = { kind: 'make', gameId, char } as const
      jobs.set(char, { run: agents.runOf(target), queued: agents.queuedOf(target) })
    }
    const query = { gameId, path: game.path, auto: agentSettings().autoContinue, jobs }
    const key = files === null || assets.includes(null) ? null :
      JSON.stringify([game.path, library, query.auto, [...jobs]]) + '\n' + files + '\n' + JSON.stringify(assets)
    return { query, key }
  }

  async function makerEntries(gameId: string, retry = true): Promise<MakeEntry[] | undefined> {
    const { query, key } = await snapshot(gameId)
    if (registrationInMemory(query.path)) return undefined
    if (key === null) return readMaker(query)
    const previous = cache.get(gameId)
    if (previous?.key === key) return previous.items

    // Share the verification too. A second caller must not receive an unverified result.
    const forget = (): void => {
      if (cache.get(gameId)?.items === items) cache.delete(gameId)
    }
    const items = readMaker(query).then(async (make) => {
      const after = await snapshot(gameId)
      if (after.key !== key) {
        forget()
        if (retry) return makerEntries(gameId, false)
        throw new Error('할 일을 읽는 동안 게임이 변경되었습니다.')
      }
      // A running step may time out, and another app's registration may end with it, without writing another file.
      if (!make || make.some(({ item }) => item?.group === 'running') || registrationClaimed(query.path)) forget()
      return make
    }).catch((error: unknown) => {
      forget()
      throw error
    })
    cache.set(gameId, { key, items })
    return items
  }

  async function readTodo(gameId: string) {
    const entries = await makerEntries(gameId)
    return agents.todoOf(gameId, entries && { make: entries.flatMap(({ item }) => item ?? []) })
  }

  // The startup overview and 할 일 can arrive in either order. Share their verified work with the map.
  async function readOverview(gameId: string) {
    const entries = await makerEntries(gameId).catch(() => undefined)
    return agents.assetOverviewOf(gameId, entries)
  }

  return { readTodo, readOverview }
}
