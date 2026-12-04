import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { directionInfo } from '../../shared/maker/directions'
import type { MakerActionResult, MakerView } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import { toolEnv } from '../agents/executable'
import { assetFile } from '../assets/transfer'
import { getGame } from '../config'
import { sha256File } from '../infra/jsonStore'
import { openMakerMarkup, TOUCH_SOURCE } from './makerMarkup'
import type { MakeAssetRepo } from './ports'
import { createMakeStore, makeDir } from './store'
import { getMake } from './usecases'

function changedDirectionEditors(game: string, make: Pick<MakeAssetRepo, 'readStatus'>, char: string, view: Pick<MakerView, 'spec' | 'dir'>): string[] {
  if (!('skeleton' in view.spec)) return []
  const inputs = make.readStatus(char)?.steps['07-directions']?.inputs
  if (!inputs) return []
  return (directionInfo(view.spec)?.draw ?? []).map((dir) => `07-directions/${dir}.aseprite`).filter((file) => {
    const expected = inputs[file]
    return expected ? editorChanged(game, view.dir, file, expected) : false
  })
}

function editorChanged(game: string, dir: string, file: string, expected: string): boolean {
  try {
    const path = assetFile(game, join(dir, file))
    return path === null || sha256File(path) !== expected
  } catch {
    return true
  }
}

export function unexportedEditors(game: string, make: Pick<MakeAssetRepo, 'readStatus'>, char: string, view: Pick<MakerView, 'job' | 'spec' | 'dir'>): MakerView['asepriteUnexported'] {
  const step = view.job.steps.at(-1)
  if (step?.state !== 'needs_review') return
  if (step.id === '07-directions') {
    const files = changedDirectionEditors(game, make, char, view)
    return files.length ? { step: step.id, files } : undefined
  }
  if (step.id !== '06-poses') return
  const file = `06-poses/${char}-poses.aseprite`
  try {
    const path = assetFile(game, join(view.dir, '06-poses/export.json'))
    if (path === null) return
    const snapshot: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (isRecord(snapshot) && typeof snapshot.asepriteSha256 === 'string'
        && !editorChanged(game, view.dir, file, snapshot.asepriteSha256)) return
  } catch { /* An unreadable export record cannot verify the editor. */ }
  return { step: step.id, files: [file] }
}

interface ReflectionDeps {
  pixelSaves: Map<string, string>
  pixelBusy: (gameId: string, char: string) => MakerActionResult | null
  makerAgentBusy: (gameId: string, char: string) => boolean
  now: () => string
  onChanged: (gameId: string) => void
}

export function createEditorReflector({ pixelSaves, pixelBusy, makerAgentBusy, now, onChanged }: ReflectionDeps) {
  return async (gameId: string, char: string, step: '04-touch' | '06-poses' | '07-directions', attempt: number): Promise<MakerActionResult> => {
    const refuse = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: step, message }] })
    const busy = pixelBusy(gameId, char)
    if (busy !== null) return busy
    if (makerAgentBusy(gameId, char)) return refuse('에이전트 작업이 끝난 뒤 Aseprite 저장을 반영하세요.')
    const game = getGame(gameId).path
    const path = join(makeDir(game), char)
    const repo = dirname(app.getAppPath())
    const script = { '04-touch': 'touch.py', '06-poses': 'poses.py', '07-directions': 'directions.py' }[step]
    try {
      if (step === '04-touch') {
        const review = openMakerMarkup(game, char, TOUCH_SOURCE, now(), step)
        if (!review.ok) return review
        if (!Number.isSafeInteger(attempt) || review.value.reflectAttempt !== attempt) {
          return refuse('손질 그림이 바뀌었습니다. 원본을 다시 여세요.')
        }
      } else {
        const make = createMakeStore(game)
        const view = getMake(make, char, now())
        const review = view?.job.steps.find(record => record.id === step)
        if (!view || view.stale || view.fileProblem || review?.state !== 'needs_review'
          || !Number.isSafeInteger(attempt) || review.attempt !== attempt) {
          return refuse(step === '06-poses'
            ? '현재 무기 자세 확인에서만 Aseprite 저장을 반영할 수 있습니다.'
            : '현재 방향 그림 확인에서만 Aseprite 저장을 반영할 수 있습니다.')
        }
        if (unexportedEditors(game, make, char, view)?.step !== step) {
          return refuse(step === '06-poses' ? '반영할 무기 자세가 없습니다.' : '반영할 방향 그림이 없습니다.')
        }
      }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    }
    pixelSaves.set(path, 'Aseprite 저장을 반영하고 있습니다. 잠시 뒤 다시 시도하세요.')
    try {
      const env = await toolEnv()
      await new Promise<void>((resolve, reject) =>
        execFile('python3', [join(repo, 'tools', 'make', script), path, '--reflect-aseprite', String(attempt)],
          { cwd: repo, env, timeout: 180_000 },
          (error, stdout, stderr) => error ? reject(new Error(stderr.trim() || stdout.trim() || error.message)) : resolve()))
      return { ok: true }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
      onChanged(gameId)
    }
  }
}
