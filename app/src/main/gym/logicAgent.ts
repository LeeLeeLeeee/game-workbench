import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { GymFrameCapture, LogicAgentReport, LogicAgentRun } from '../../shared/gymAgent'
import { writeJsonAtomic } from '../workbench'
import { sha256 } from './arenaRuntime'
import { getInput, validItemName } from './inputs'
import { loadItem } from './item'
import { drawGymFrames } from './runner'
import { listRunMetas, paths, readJson, readRunResult } from './store'
import type { GymGame } from './service'

const agentPath = (game: string, item: string, runId: string) => join(paths.runs(game, item), `${runId}.agent.json`)
const safeRunId = (runId: string) => /^\d{8}-\d{6}-\d{3}-[^/\\\0]+$/.test(runId)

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

export async function captureLogicRun(game: GymGame, item: string, runId: string, requested: number[]): Promise<GymFrameCapture> {
  const frames = [...new Set(requested)].sort((a, b) => a - b)
  const missing = (reason: string): GymFrameCapture => ({ runId, frames: [], missing: frames.map((frame) => ({ frame, reason })) })
  if (!validItemName(item) || !safeRunId(runId)) return missing('장면 이름과 실행 ID를 확인하세요.')
  const meta = (await listRunMetas(game.path, item)).find((row) => row.runId === runId)
  const original = meta && await readRunResult(game.path, item, runId)
  if (!meta || !original || meta.outcome === 'error') return missing('다시 돌릴 수 있는 실행 결과가 없습니다.')
  const capture = async (): Promise<GymFrameCapture> => {
    if (!game.godot) return missing('설정에서 Godot 실행 파일을 지정하세요.')
    const addon = await readFile(join(game.path, 'addons/gym/gym.gd'), 'utf8').catch(() => '')
    if (!addon.includes('"gym-capture"')) return missing('프레임 캡처를 지원하는 검사 애드온을 넣으세요.')
    if ((await loadItem(game.path, item))?.fingerprint !== meta.fingerprint) return missing('실행 이후 검사 장면의 맵이나 배치가 바뀌었습니다.')
    const input = meta.input ? await getInput(game.path, item, meta.input) : null
    if (input && (!input.ok || input.sourceHash !== meta.inputSha256 || input.input.seed !== original.seed)) {
      return missing('실행에 쓴 입력이 없거나 내용이 바뀌었습니다.')
    }
    const result: GymFrameCapture = { runId, frames: [], missing: [] }
    const valid = frames.filter((frame) => Number.isSafeInteger(frame) && frame >= 0 && frame < original.frames)
    for (const frame of frames) if (!valid.includes(frame)) result.missing.push({ frame, reason: '기록된 실행 범위 밖입니다.' })
    if (!valid.length) return result
    const temp = await mkdtemp(join(tmpdir(), 'wb-gym-capture-'))
    try {
      const inputPath = input ? join(temp, 'input.json') : null
      if (inputPath && input?.ok) await writeFile(inputPath, JSON.stringify(input.input))
      const failure = await drawGymFrames(game.godot, { gamePath: game.path, item, input: inputPath, out: temp }, original.seed, valid)
      if ((await loadItem(game.path, item))?.fingerprint !== meta.fingerprint) return missing('캡처하는 동안 검사 장면의 맵이나 배치가 바뀌었습니다.')
      const folder = join(paths.runs(game.path, item), `${runId}.frames`)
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
        const file = join(folder, `${frame}-${hash.slice(0, 12)}.png`)
        await mkdir(folder, { recursive: true })
        await writeFile(file, bytes)
        result.frames.push({ frame, path: relative(game.path, file), sha256: hash })
      }
      return result
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  const result = await capture()
  const agent = await readJson(agentPath(game.path, item, runId)) as LogicAgentRun | null
  if (agent?.runId === runId) writeLogicAgentRun(game.path, item, { ...agent, capture: result })
  return result
}
