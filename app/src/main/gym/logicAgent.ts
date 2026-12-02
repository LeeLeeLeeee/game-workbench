import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { RUN_ERROR_CAPTURE_REASON } from '../../shared/gymStatus'
import type { GymFrameCapture, LogicAgentReport, LogicAgentRun } from '../../shared/gymAgent'
import { writeJsonAtomic } from '../workbench'
import { sha256 } from './arenaRuntime'
import { getInput, validItemName } from './inputs'
import { loadItem, readAddonInfo } from './item'
import { drawGymFrames } from './runner'
import { gymCodeHash } from './codeHash'
import { failedRunFacts, listRunMetas, paths, readJson, readRunResult, safeRunId, snapshotFile, writableRunResult } from './store'
import type { GymGame } from './service'

const agentPath = (game: string, item: string, runId: string) => join(paths.runs(game, item), `${runId}.agent.json`)

export function writeLogicAgentRun(game: string, item: string, run: LogicAgentRun): void {
  writeJsonAtomic(agentPath(game, item, run.runId), run)
}

export async function readLogicAgentReport(game: string, item: string): Promise<LogicAgentReport | null> {
  if (!validItemName(item)) return null
  const metas = (await listRunMetas(game, item)).filter((meta) => safeRunId(meta.runId))
  const reports = await Promise.all(metas.map(async ({ runId }) => {
    const report = await readJson(agentPath(game, item, runId)) as LogicAgentRun | null
    return report?.runId === runId ? report : null
  }))
  const runs = reports.filter((row): row is LogicAgentRun => row !== null)
  return runs.length ? { runs } : null
}

type Capture = GymFrameCapture & { next?: 'check' | 'addon' }

export async function captureLogicRun(game: GymGame, item: string, runId: string, requested: number[] | null): Promise<Capture> {
  let frames = [...new Set(requested ?? [])].sort((a, b) => a - b)
  const snapshot = requested === null
  const missing = (reason: string, next?: Capture['next']): Capture => ({
    runId, frames: [], missing: (frames.length ? frames : [-1]).map((frame) => ({ frame, reason })), ...(next ? { next } : {})
  })
  if (!validItemName(item) || !safeRunId(runId)) return missing('장면 이름과 실행 ID를 확인하세요.')
  const meta = (await listRunMetas(game.path, item)).find((row) => row.runId === runId)
  const original = meta && await readRunResult(game.path, item, runId)
  if (!meta || meta.item !== item || original?.item !== item) return missing('다시 돌릴 수 있는 실행 결과가 없습니다.')
  if (meta.outcome === 'error') return missing(RUN_ERROR_CAPTURE_REASON)
  if (snapshot) {
    if (meta.outcome !== 'fail' || original.verdict !== 'fail') return missing('실패한 실행의 그림을 만들 수 있습니다.')
    const frame = original.failedFrame ?? original.judgeFrame ?? meta.judgeFrame
    if (frame === null || frame === 0) return missing(frame === 0 ? '실패 프레임이 0이어서 직전 프레임이 없습니다.' : '실패 프레임을 찾을 수 없습니다.', frame === 0 ? undefined : 'check')
    if (original.snapshotPath && await snapshotFile(game.path, item, runId, original.snapshotPath)) return { runId, frames: [], missing: [] }
    frames = [frame - 1]
  }
  const { fingerprint, input: inputName, inputSha256, codeSha256 } = meta
  const { seed } = original
  const capture = async (): Promise<Capture> => {
    if (!game.godot) return missing('설정에서 Godot 실행 파일을 지정하세요.')
    const addon = await readFile(join(game.path, 'addons/gym/gym.gd'), 'utf8').catch(() => '')
    const version = snapshot ? (await readAddonInfo(game.path)).version : null
    if (!addon.includes('"gym-capture"') || (snapshot && (!version || /^0\.[01]\./.test(version)))) {
      return missing('앱 저장소의 godot/addons/gym이 새 검사 애드온입니다. 게임의 addons/gym을 교체한 뒤 다시 검사하세요.', 'addon')
    }
    if (snapshot && !codeSha256) return missing('이 실행에는 코드 기록이 없습니다. 다시 검사하세요.', 'check')
    const readInput = () => inputName ? getInput(game.path, item, inputName) : Promise.resolve(null)
    function inputChanged(input: Awaited<ReturnType<typeof readInput>>): boolean {
      return input !== null && (!input.ok || input.sourceHash !== inputSha256 || input.input.seed !== seed)
    }
    async function changes(input: Awaited<ReturnType<typeof readInput>>, after: boolean): Promise<string | null> {
      const when = after ? '그림을 만드는 동안' : '검사한 뒤'
      if ((await loadItem(game.path, item))?.fingerprint !== fingerprint) return `${when} 검사 장면의 맵이나 배치가 바뀌었습니다.`
      if (inputChanged(input)) return `${when} 저장한 입력이 없어졌거나 내용이 바뀌었습니다.`
      if (codeSha256 && await gymCodeHash(game.path) !== codeSha256) return `${when} 게임 코드가 바뀌었습니다.`
      return null
    }
    const input = await readInput()
    const before = await changes(input, false)
    if (before) return missing(before, 'check')
    const result: Capture = { runId, frames: [], missing: [] }
    const valid = frames.filter((frame) => Number.isSafeInteger(frame) && frame >= 0 && frame < original.frames)
    for (const frame of frames) if (!valid.includes(frame)) result.missing.push({ frame, reason: '기록된 실행 범위 밖입니다.' })
    if (!valid.length) return result
    const temp = await mkdtemp(join(tmpdir(), 'wb-gym-capture-'))
    try {
      const inputPath = input ? join(temp, 'input.json') : null
      if (inputPath && input?.ok) await writeFile(inputPath, JSON.stringify(input.input))
      const failure = await drawGymFrames(game.godot, { gamePath: game.path, item, input: inputPath, out: temp }, seed, valid)
      if (snapshot && failure) return missing(failure)
      const after = await changes(await readInput(), true)
      if (after) return missing(after, 'check')
      for (const frame of valid) {
        const sample = await readJson(join(temp, `${frame}.json`))
        const bytes = await readFile(join(temp, `${frame}.png`)).catch(() => null)
        if (!bytes || !sample || typeof sample !== 'object') {
          result.missing.push({ frame, reason: failure ?? 'Godot에서 해당 프레임을 그리지 못했습니다.' })
          continue
        }
        if (Object.entries(original.series.values).some(([name, values]) => (Reflect.get(sample, name) ?? null) !== (values[frame] ?? null))) {
          result.missing.push({ frame, reason: '재생한 프레임의 확인 값이 원래 실행과 다릅니다.' })
          continue
        }
        const hash = sha256(bytes)
        const path = posix.join('.workbench', 'runs', item, `${runId}.frames`, `${frame}-${hash.slice(0, 12)}.png`)
        const file = await snapshotFile(game.path, item, runId, path, true)
        if (!file) return missing('실행 그림 폴더나 파일이 올바르지 않습니다.')
        try {
          await writeFile(file, bytes, { flag: 'wx' })
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          const existing = await snapshotFile(game.path, item, runId, path)
          if (!existing || sha256(await readFile(existing)) !== hash) return missing('기존 그림 파일이 바뀌었습니다.')
        }
        if (snapshot) {
          const resultFile = await writableRunResult(game.path, item, runId, path)
          const current = resultFile && await readRunResult(game.path, item, runId)
          if (!resultFile || !current || JSON.stringify(current) !== JSON.stringify(original)) return missing('그림을 만드는 동안 결과 파일이 바뀌었습니다.', 'check')
          writeJsonAtomic(resultFile, { ...current, snapshotPath: path })
        }
        result.frames.push({ frame, path, sha256: hash })
      }
      return result
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  const result = await capture()
  if (!snapshot) {
    const agent = await readJson(agentPath(game.path, item, runId)) as LogicAgentRun | null
    if (agent?.runId === runId) {
      const { frames, missing } = result
      writeLogicAgentRun(game.path, item, { ...agent, capture: { runId, frames, missing } })
    }
  }
  return result
}

export async function readFailedRun(game: GymGame, item: string, runId: string) {
  if (!validItemName(item) || !safeRunId(runId)) return null
  const meta = (await listRunMetas(game.path, item)).find((row) => row.runId === runId && row.item === item)
  if (!meta || (meta.input !== null && (typeof meta.input !== 'string' || !meta.input.startsWith(`${item}-`) || !/^\d+$/.test(meta.input.slice(item.length + 1))))) return null
  const result = await readRunResult(game.path, item, runId)
  return result?.item === item ? failedRunFacts(game.path, game.name, meta, result) : null
}
