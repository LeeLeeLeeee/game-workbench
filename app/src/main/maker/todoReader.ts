import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { TodoItem, TodoView } from '../../shared/todo'
import type { AgentOrchestrator } from '../agents/orchestrator'
import { agentSettings, getGame } from '../config'
import { createMakeStore } from './store'
import type { MakerQuery } from './todoWorker'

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

function collect(query: MakerQuery): Promise<TodoItem[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'todo-worker.js'), { workerData: query })
    const timeout = setTimeout(() => {
      reject(new Error('할 일 읽기 시간 초과'))
      void worker.terminate()
    }, 10_000)
    worker.once('exit', () => clearTimeout(timeout))
    worker.once('message', (items: TodoItem[]) => {
      clearTimeout(timeout)
      resolve(items)
    })
    worker.once('error', reject)
    worker.once('exit', (code) => reject(new Error(`할 일 읽기 종료 (${code})`)))
  })
}

/** Only UI reads use the worker. A queued agent still rechecks its decision synchronously. */
export function createTodoReader(agents: AgentOrchestrator, read = collect) {
  const cache = new Map<string, { key: string; items: Promise<TodoItem[]> }>()

  async function readMaker(query: MakerQuery): Promise<TodoItem[]> {
    try {
      return await read(query)
    } catch (error) {
      console.error('할 일 작업 스레드가 실패해 메인에서 다시 읽습니다.', query.gameId, error)
      return agents.todoOf(query.gameId).items.filter((item) => item.target.kind === 'make')
    }
  }

  async function snapshot(gameId: string) {
    const game = getGame(gameId)
    const library = game.aixelLibrary
    const [files, assets] = await Promise.all([stamp(game.path), library ? stamp(library) : ''])
    const jobs: MakerQuery['jobs'] = new Map()
    for (const char of createMakeStore(game.path).listChars()) {
      const target = { kind: 'make', gameId, char } as const
      jobs.set(char, { run: agents.runOf(target), queued: agents.queuedOf(target) })
    }
    const query = { gameId, path: game.path, auto: agentSettings().autoContinue, jobs }
    const key = files === null || assets === null ? null :
      JSON.stringify([game.path, library, query.auto, [...jobs]]) + '\n' + files + '\n' + assets
    return { query, key }
  }

  async function makerItems(gameId: string, retry = true): Promise<TodoItem[]> {
    const { query, key } = await snapshot(gameId)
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
        if (retry) return makerItems(gameId, false)
        throw new Error('할 일을 읽는 동안 게임이 변경되었습니다.')
      }
      // A running step may time out without writing another file.
      if (make.some((item) => item.group === 'running')) forget()
      return make
    }).catch((error: unknown) => {
      forget()
      throw error
    })
    cache.set(gameId, { key, items })
    return items
  }

  return async (gameId: string): Promise<TodoView> =>
    agents.todoOf(gameId, { make: await makerItems(gameId) })
}
