import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { watch, type FSWatcher } from 'chokidar'
import { PNG } from 'pngjs'
import type { GameEntry } from '../../shared/types'
import type { Reviewer } from '../agents/review'
import { parseReviewRequest, runReviewJob, type ReviewRequest } from '../infra/reviewBridge'
import { makeDir } from './store'

type BuildRequest = { operation: 'build'; canvas: [number, number]; palette: string[]; layers: string[] }
type AnimationRequest = { operation: 'animation'; canvas: [number, number]; palette: string[]; durations: number[] }
type RigBuildRequest = {
  operation: 'rig-build'
  canvas: [number, number]
  palette: string[]
  fx: string[]
  frames: { ms: number; fx: number[] }[]
  tags: { name: string; from: number; to: number }[]
}
type PatchFramesRequest = {
  operation: 'patch-frames'
  canvas: [number, number]
  count: number
  frames: { frame: number; duration?: number; pixels: boolean; expected: boolean }[]
}
type RestoreFramesRequest = { operation: 'restore-frames'; canvas: [number, number]; count: number; frame: number }
type AsepriteRequest = PatchFramesRequest | RestoreFramesRequest | BuildRequest | AnimationRequest | RigBuildRequest | { operation: 'export' } | { operation: 'animation-export' }
type Request = AsepriteRequest | ReviewRequest
type Result = { ok: boolean; error?: string; stdout?: string; stderr?: string; code?: string | number | null }
type Runner = (args: string[]) => Promise<void>

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function parse(value: unknown, session: string): Request {
  if (!record(value) || value.version !== 1 || value.session !== session) throw new Error('만료되거나 잘못된 Aseprite 요청')
  if (value.operation === 'export') return { operation: 'export' }
  if (value.operation === 'animation-export') return { operation: 'animation-export' }
  if (value.operation === 'review') return parseReviewRequest(value)
  if (value.operation !== 'build' && value.operation !== 'animation' && value.operation !== 'rig-build' && value.operation !== 'patch-frames' && value.operation !== 'restore-frames') throw new Error('지원하지 않는 Aseprite 작업')
  const { canvas, palette, layers } = value
  if (!Array.isArray(canvas) || canvas.length !== 2 || !canvas.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 4096)) throw new Error('잘못된 캔버스')
  if (value.operation === 'restore-frames') {
    const { count, frame } = value
    if (!integerInRange(count, 2, 16) || !integerInRange(frame, 1, count)) throw new Error('잘못된 되돌릴 프레임')
    return { operation: 'restore-frames', canvas: canvas as [number, number], count, frame }
  }
  if (value.operation === 'patch-frames') {
    const { count, frames } = value
    if (!integerInRange(count, 2, 16) || !Array.isArray(frames) || !frames.length || frames.length > count) throw new Error('잘못된 프레임 수')
    const parsed = frames.map((frame: unknown) => {
      if (!record(frame) || !integerInRange(frame.frame, 1, count) ||
          (frame.pixels !== undefined && typeof frame.pixels !== 'boolean') ||
          (frame.expected !== undefined && typeof frame.expected !== 'boolean') ||
          (frame.duration !== undefined && !integerInRange(frame.duration, 20, 60000)) ||
          (frame.pixels === false && (frame.duration === undefined || frame.expected === true))) throw new Error('잘못된 교체 프레임')
      return { frame: frame.frame, duration: frame.duration, pixels: frame.pixels !== false, expected: frame.expected === true }
    })
    if (new Set(parsed.map(({ frame }) => frame)).size !== parsed.length) throw new Error('교체 프레임 번호가 겹칩니다')
    return { operation: 'patch-frames', canvas: canvas as [number, number], count, frames: parsed }
  }
  if (!Array.isArray(palette) || palette.length < 1 || palette.length > 256 || !palette.every((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) throw new Error('잘못된 팔레트')
  if (value.operation === 'rig-build') {
    const { fx, frames, tags } = value
    if (!Array.isArray(fx) || fx.length > 128 || new Set(fx).size !== fx.length ||
        !fx.every((name: unknown) => typeof name === 'string' && name.length > 0 && name.length <= 128)) throw new Error('잘못된 효과 레이어')
    if (!Array.isArray(frames) || frames.length < 1 || frames.length > 65535) throw new Error('잘못된 리그 프레임 수')
    const parsedFrames = frames.map((frame: unknown) => {
      if (!record(frame) || !integerInRange(frame.ms, 1, 65535) || !Array.isArray(frame.fx) ||
          frame.fx.length > fx.length || new Set(frame.fx).size !== frame.fx.length ||
          !frame.fx.every((index: unknown) => integerInRange(index, 0, fx.length - 1))) throw new Error('잘못된 리그 프레임')
      return { ms: frame.ms, fx: frame.fx as number[] }
    })
    if (!Array.isArray(tags) || tags.length > frames.length) throw new Error('잘못된 리그 태그 수')
    const parsedTags = tags.map((tag: unknown) => {
      if (!record(tag) || typeof tag.name !== 'string' || tag.name.length === 0 || tag.name.length > 128 ||
          !integerInRange(tag.from, 1, frames.length) || !integerInRange(tag.to, tag.from, frames.length)) throw new Error('잘못된 리그 태그')
      return { name: tag.name, from: tag.from, to: tag.to }
    })
    return { operation: 'rig-build', canvas: canvas as [number, number], palette: palette as string[], fx: fx as string[], frames: parsedFrames, tags: parsedTags }
  }
  if (value.operation === 'animation') {
    if (!Array.isArray(value.durations) || value.durations.length < 2 || value.durations.length > 16 ||
        !value.durations.every((ms: unknown) => typeof ms === 'number' && Number.isInteger(ms) && ms >= 20 && ms <= 60000)) throw new Error('잘못된 프레임 시간')
    return { operation: 'animation', canvas: canvas as [number, number], palette: palette as string[], durations: value.durations as number[] }
  }
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > 128 || !layers.every((n: unknown) => typeof n === 'string' && n.length > 0 && n.length <= 128)) throw new Error('잘못된 레이어')
  return { operation: 'build', canvas: canvas as [number, number], palette: palette as string[], layers: layers as string[] }
}

function atomic(file: string, value: unknown): void {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n')
  renameSync(file + '.tmp', file)
}

function input(job: string, name: string): string {
  const file = join(job, name)
  if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw new Error('요청 폴더 안의 일반 파일만 읽습니다')
  return file
}

export function asepriteBinary(): string {
  const candidates = [
    ...((process.env.PATH ?? '').split(':').map((p) => join(p, 'aseprite'))),
    '/opt/homebrew/bin/aseprite', '/usr/local/bin/aseprite',
    join(homedir(), 'Applications/Aseprite.app/Contents/MacOS/aseprite'),
    '/Applications/Aseprite.app/Contents/MacOS/aseprite'
  ]
  const binary = candidates.find((p) => existsSync(p) && statSync(p).isFile())
  if (!binary) throw new Error('Aseprite 실행 파일이 없습니다. Aseprite를 설치하세요.')
  return binary
}

function execute(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((success, failure) => {
    let binary: string
    try { binary = asepriteBinary() } catch (error) { failure(error); return }
    execFile(binary, args, { timeout: 120_000, maxBuffer: 1024 * 1024, signal, killSignal: signal ? 'SIGKILL' : undefined }, (error, stdout, stderr) => {
      if (!error) { success(); return }
      failure(Object.assign(new Error(`Aseprite: ${error.message}`), { stdout, stderr, code: error.code, signal: error.signal }))
    })
  })
}

/** Export to a fresh temporary path. Aseprite on macOS can hang after writing the complete PNG. */
export async function exportAnimationSheet(source: string, png: string): Promise<{ bytes: Buffer; width: number; height: number } | null> {
  const controller = new AbortController()
  const { signal } = controller
  const readSheet = async () => {
    try {
      const bytes = await readFile(png)
      const { width, height } = PNG.sync.read(bytes)
      return { bytes, width, height }
    } catch {
      return null
    }
  }
  const waitForSheet = async () => {
    for (;;) {
      await delay(500, undefined, { signal })
      const sheet = await readSheet()
      if (sheet) return sheet
    }
  }
  try {
    return await Promise.race([
      execute(['-b', source, '--sheet-type', 'horizontal', '--sheet', png], signal).then(readSheet),
      waitForSheet()
    ])
  } finally {
    controller.abort()
  }
}

/**
 * One bridge job, routed by its operation: a model review (infra/reviewBridge) or an Aseprite run. Fixed operation and
 * filenames only. The agent cannot supply a command or Lua script.
 */
export async function processAsepriteJob(root: string, path: string, session: string, script: string, run: Runner = execute,
  review: Reviewer | null = reviewer): Promise<void> {
  const job = dirname(resolve(path))
  if (dirname(job) !== root || !/^[0-9a-f-]{36}$/.test(job.slice(root.length + 1))) return
  if (realpathSync(job) !== job || existsSync(join(job, 'result.json'))) return
  try {
    const request = parse(JSON.parse(readFileSync(input(job, 'request.json'), 'utf8')) as unknown, session)
    // Refuse pre-existing outputs, including symlinks, before Aseprite writes them.
    for (const name of ['output.aseprite', 'output.png', 'output.json', 'conflict.json', 'in.json', 'schema.json', 'answer.json', 'log.txt']) {
      try { lstatSync(join(job, name)); throw new Error(`출력 파일이 이미 있습니다: ${name}`) }
      catch (error) { if (!record(error) || error.code !== 'ENOENT') throw error }
    }
    if (request.operation === 'review') {
      atomic(join(job, 'result.json'), await runReviewJob(job, request, review, (name) => input(job, name)))
      return
    }
    await runAsepriteJob(job, request, script, run)
    atomic(join(job, 'result.json'), { ok: true })
  } catch (error) {
    const detail: Result = { ok: false, error: error instanceof Error ? error.message : String(error) }
    if (record(error)) {
      if (typeof error.stdout === 'string') detail.stdout = error.stdout.slice(-8000)
      if (typeof error.stderr === 'string') detail.stderr = error.stderr.slice(-8000)
      if (typeof error.code === 'number' || typeof error.code === 'string') detail.code = error.code
      if (typeof error.signal === 'string') detail.error += ` (${error.signal})`
    }
    atomic(join(job, 'result.json'), detail)
  }
}

/** The Aseprite operations: the fixed Lua script with the job's checked pictures, then the output it must leave. */
async function runAsepriteJob(job: string, request: AsepriteRequest, script: string, run: Runner): Promise<void> {
  if (request.operation === 'export' || request.operation === 'animation-export') {
    const source = input(job, 'source.aseprite')
    await run(request.operation === 'export' ? ['-b', source, '--save-as', join(job, 'output.png')] :
      ['-b', source, '--sheet-type', 'horizontal', '--format', 'json-array', '--sheet', join(job, 'output.png'), '--data', join(job, 'output.json')])
    input(job, 'output.png')
    if (request.operation === 'animation-export') input(job, 'output.json')
  } else if (request.operation === 'patch-frames') {
    const source = input(job, 'source.aseprite')
    const png = (name: string): string => {
      const file = input(job, name)
      const image = PNG.sync.read(readFileSync(file))
      if (image.width !== request.canvas[0] || image.height !== request.canvas[1]) throw new Error('프레임과 캔버스 크기가 다릅니다')
      return file
    }
    const frames = request.frames.map(({ frame, duration, pixels, expected }) => ({
      frame, duration,
      png: pixels ? png(`frame-${frame}.png`) : undefined,
      expected: expected ? png(`expected-${frame}.png`) : undefined
    }))
    const file = join(job, 'output.aseprite')
    const conflict = join(job, 'conflict.json')
    writeFileSync(join(job, 'in.json'), JSON.stringify({ source, file, conflict, canvas: request.canvas, count: request.count, frames }), { flag: 'wx' })
    await run(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', join(dirname(script), 'patch_frames.lua')])
    input(job, existsSync(conflict) ? 'conflict.json' : 'output.aseprite')
  } else if (request.operation === 'restore-frames') {
    const source = input(job, 'source.aseprite')
    const baseline = input(job, 'baseline.aseprite')
    const file = join(job, 'output.aseprite')
    const mismatch = join(job, 'mismatch.json')
    writeFileSync(join(job, 'in.json'), JSON.stringify({ source, baseline, file, mismatch, canvas: request.canvas, count: request.count, frame: request.frame }), { flag: 'wx' })
    await run(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', join(dirname(script), 'restore_frames.lua')])
    input(job, existsSync(mismatch) ? 'mismatch.json' : 'output.aseprite')
  } else if (request.operation === 'rig-build') {
    const png = (name: string): string => {
      const file = input(job, name)
      const image = PNG.sync.read(readFileSync(file))
      if (image.width !== request.canvas[0] || image.height !== request.canvas[1]) throw new Error('프레임과 캔버스 크기가 다릅니다')
      return file
    }
    const frames = request.frames.map((frame, i) => ({
      ms: frame.ms,
      body: png(`body-${i}.png`),
      fx: Object.fromEntries(frame.fx.map((index) => [request.fx[index], png(`fx-${i}-${index}.png`)]))
    }))
    const payload = { file: join(job, 'output.aseprite'), canvas: request.canvas, palette: request.palette, fx: request.fx, frames, tags: request.tags }
    writeFileSync(join(job, 'in.json'), JSON.stringify(payload), { flag: 'wx' })
    await run(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', join(dirname(script), 'build.lua')])
    input(job, 'output.aseprite')
  } else if (request.operation === 'animation') {
    const frames = request.durations.map((duration, i) => {
      const png = input(job, `frame-${i}.png`)
      const image = PNG.sync.read(readFileSync(png))
      if (image.width !== request.canvas[0] || image.height !== request.canvas[1]) throw new Error('프레임과 캔버스 크기가 다릅니다')
      return { png, duration }
    })
    atomic(join(job, 'in.json'), { file: join(job, 'output.aseprite'), canvas: request.canvas, palette: request.palette, frames })
    await run(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', script])
    input(job, 'output.aseprite')
  } else {
    const layers = request.layers.map((name, i) => {
      const png = input(job, `layer-${i}.png`)
      const image = PNG.sync.read(readFileSync(png))
      if (image.width !== request.canvas[0] || image.height !== request.canvas[1]) throw new Error('레이어와 캔버스 크기가 다릅니다')
      return { name, png }
    })
    atomic(join(job, 'in.json'), { file: join(job, 'output.aseprite'), canvas: request.canvas, palette: request.palette, layers })
    await run(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', script])
    input(job, 'output.aseprite')
  }
}

/** The client copies a done job's output the moment result.json appears; a failed one is the 진단 its error names. */
const KEEP_DONE_MS = 10 * 60_000
const KEEP_FAILED_MS = 7 * 24 * 60 * 60_000
/** No result: the app closed mid-job, and the client stopped waiting after 125 s. */
const KEEP_UNFINISHED_MS = 24 * 60 * 60_000
const SWEEP_EVERY_MS = 60 * 60_000

/**
 * Removes job folders nobody reads any more. They were never removed, and their files, each one the app kept open
 * while watching, ran it out of file descriptors so Aseprite could not start (spawn EBADF, 2026-11-24).
 */
export function sweepAsepriteJobs(root: string, now = Date.now()): void {
  let names: string[]
  try { names = readdirSync(root) } catch { return }
  for (const name of names) {
    const job = join(root, name)
    try {
      if (!/^[0-9a-f-]{36}$/.test(name) || !lstatSync(job).isDirectory()) continue
      const result = join(job, 'result.json')
      let keep = KEEP_UNFINISHED_MS
      let since = statSync(job).mtimeMs
      if (existsSync(result)) {
        since = statSync(result).mtimeMs
        let ok = false
        try { const value = JSON.parse(readFileSync(result, 'utf8')) as unknown; ok = record(value) && value.ok === true } catch { /* unreadable: kept as a failure */ }
        keep = ok ? KEEP_DONE_MS : KEEP_FAILED_MS
      }
      if (now - since > keep) rmSync(job, { recursive: true, force: true })
    } catch { /* A job removed or changing meanwhile is looked at again next sweep. */ }
  }
}

interface Host { root: string; session: string; watcher: FSWatcher; heartbeat: NodeJS.Timeout; sweep: NodeJS.Timeout }
const hosts = new Map<string, Host>()
let repo: string | null = null
let reviewer: Reviewer | null = null

/** `review` runs the model reviews a run without network leaves here (agents/review). */
export function configureAsepriteBridge(repoRoot: string, review: Reviewer | null = null): void {
  repo = repoRoot
  reviewer = review
}

export function syncAsepriteHosts(games: GameEntry[]): void {
  if (repo === null) return
  const roots = new Set(games.map((game) => {
    const root = resolve(makeDir(game.path), '.aseprite-bridge')
    mkdirSync(root, { recursive: true })
    try { writeFileSync(join(root, '.gitignore'), '*\n!.gitignore\n', { flag: 'wx' }) }
    catch (error) {
      if (!record(error) || error.code !== 'EEXIST') console.warn('Aseprite 브리지의 .gitignore를 만들지 못했습니다.', error)
    }
    return realpathSync(root)
  }))
  for (const [root, host] of hosts) {
    if (roots.has(root)) continue
    clearInterval(host.heartbeat)
    clearInterval(host.sweep)
    void host.watcher.close()
    rmSync(join(root, 'host.json'), { force: true })
    hosts.delete(root)
  }
  for (const root of roots) {
    if (hosts.has(root)) continue
    mkdirSync(root, { recursive: true })
    sweepAsepriteJobs(root)
    const session = randomUUID()
    const script = resolve(repo, 'tools/make/parts.lua')
    const busy = new Set<string>()
    // Only request.json starts a job: every other file of the jobs left here held an open file each (spawn EBADF, 2026-11-24).
    const watcher = watch(root, { ignoreInitial: true, depth: 2, ignored: (path, stats) => stats?.isFile() === true && basename(path) !== 'request.json' })
    const advertise = (): void => {
      // A game folder can disappear while the app is open; a heartbeat must not crash it.
      try { atomic(join(root, 'host.json'), { version: 1, session, pid: process.pid }) }
      catch { /* A missing heartbeat makes clients stop instead of waiting on a dead host. */ }
    }
    watcher.on('ready', advertise)
    watcher.on('all', (event, path) => {
      if ((event !== 'add' && event !== 'change') || !path.endsWith('/request.json') || busy.has(path)) return
      busy.add(path)
      void processAsepriteJob(root, path, session, script).catch((error: unknown) => {
        // The job was removed while running, so there is no result to publish.
        if (record(error) && error.code === 'ENOENT' && !existsSync(dirname(path))) return
        console.warn('Aseprite 작업 결과를 기록하지 못했습니다.', path, error)
      }).finally(() => busy.delete(path))
    })
    watcher.on('error', () => undefined)
    const heartbeat = setInterval(advertise, 10_000)
    heartbeat.unref()
    const sweep = setInterval(() => sweepAsepriteJobs(root), SWEEP_EVERY_MS)
    sweep.unref()
    hosts.set(root, { root, session, watcher, heartbeat, sweep })
  }
}
