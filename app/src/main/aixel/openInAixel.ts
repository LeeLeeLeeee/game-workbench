import { spawn } from 'node:child_process'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { AixelOpenResult, AixelOpenTarget, RoomPropForm } from '../../shared/aixelOpen'
import type { GameEntry } from '../../shared/types'
import { effectAixelId } from '../assets/playAssets'
import { registeredAsset } from '../assets/scan'
import { aixelRequestProblem } from '../../shared/aixelScreen'
import { libraryLinks } from './links'
import { installedAixel, readAixelManagement } from './library'

/**
 * 「aixel에서 열기」. aixel (an electron-vite app run from its folder) takes the request in `AIXEL_OPEN`:
 * 1. a handoff start (`AIXEL_OPEN_HANDOFF=1`, Electron straight on the folder) gives it to the aixel already running and
 *    exits 0; it exits 3 when none is running;
 * 2. then `npm run dev` starts aixel from its sources with the request, and the new window opens it.
 * An aixel:// address needs a packaged app (macOS registers schemes per app bundle), so the dev run cannot use one.
 */

/** The request aixel reads (aixel src/shared/openRequest.ts). */
export type AixelOpenRequest = {
  library: string
  screen: 'asset' | 'motions' | 'path'
  assetId?: string
  motion?: string
  sendTo?: string
} | {
  library: string
  screen: 'new-asset'
  kind: 'prop'
  name: string
  request: string
  gameId: string
  room: { game: string; name: string; form: RoomPropForm }
}

const HANDOFF_NOBODY = 3
const HANDOFF_TIMEOUT_MS = 20_000
/** A built aixel main that knows the handoff start has this in it; an older build would open a plain window. */
const HANDOFF_MARK = 'AIXEL_OPEN_HANDOFF'
/** electron-vite prints this once its builds are done and it starts the aixel window. */
const START_MARK = 'starting electron app'
const START_WAIT_MS = 120_000
const SET_FOLDER = '설정 › aixel에서 「aixel 앱 폴더」를 고르세요.'

/** An aixel app folder: its package.json says `aixel`. */
export function isAixelApp(folder: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { name?: unknown }
    return pkg.name === 'aixel'
  } catch {
    return false
  }
}

/**
 * The aixel folder: the one set in 설정, else `aixel` beside this repository (~/agent-lab/aixel next to
 * ~/agent-lab/game-workbench).
 */
export function findAixelApp(configured: string | null, appPath: string): { root: string } | { problem: string } {
  if (configured) return isAixelApp(configured) ? { root: configured }
    : { problem: `설정한 aixel 앱 폴더에 aixel이 없습니다(${configured}). ${SET_FOLDER}` }
  const beside = resolve(appPath, '..', '..', 'aixel')
  return isAixelApp(beside) ? { root: beside } : { problem: `aixel 앱 폴더를 찾지 못했습니다. ${SET_FOLDER}` }
}

/** The aixel request for a target, or why there is none. */
export function aixelRequest(game: GameEntry, target: AixelOpenTarget): AixelOpenRequest | Exclude<AixelOpenResult, { status: 'opened' | 'started' }> {
  // An asset without an aixel ID goes where that is explained (the character screen), linked library or not.
  let assetId = target.screen === 'asset' ? target.assetId : null
  if (target.screen === 'effect') {
    assetId = effectAixelId(game.path, target.effectId)
    if (!assetId) return { status: 'not-managed', message: '이 이펙트는 aixel ID가 없습니다. aixel에서 새로 만들어 보내세요.' }
  }
  if (target.screen === 'motions') {
    const asset = registeredAsset(game.path, target.character)
    assetId = asset ? readAixelManagement(game.path, asset.dir)?.assetId ?? null : null
    if (!assetId) return { status: 'not-managed', message: `${target.character}은 aixel ID가 없습니다. 먼저 aixel로 이전하세요.` }
  }
  const links = libraryLinks(game)
  if (!links.length) return { status: 'problem', message: '이 게임에 aixel 라이브러리를 잇지 않았습니다. 설정 › aixel에서 라이브러리를 고르세요.' }
  const owner = assetId && installedAixel(game.path).find(row => row.source.assetId === assetId)?.source.libraryId
  const link = links.length === 1 ? links[0] : owner ? links.find(row => row.libraryId === owner)
    : target.library ? links.find(row => row.path === target.library) : undefined
  if (!link || (target.library && link.path !== target.library)) return { status: 'problem',
    message: owner ? '이 에셋을 가져온 보관함을 다시 연결하세요.' : '요청을 받을 보관함을 고르세요.' }
  const problem = aixelRequestProblem(link, links.length, !!owner)
  if (problem) return { status: 'problem', message: problem }
  const library = link.path
  if (target.screen === 'new-prop') {
    return { library, screen: 'new-asset', kind: 'prop', name: target.name, request: target.request,
      gameId: game.id, room: { game: game.name, name: target.room, form: target.form } }
  }
  if (target.screen === 'path' || !assetId) return { library, screen: 'path' }
  if (target.screen === 'motions') return { library, screen: 'motions', assetId, ...(target.motion ? { motion: target.motion } : {}) }
  return { library, screen: 'asset', assetId, ...(target.screen === 'asset' && target.sendHere ? { sendTo: game.id } : {}) }
}

/** This app's own Electron settings (a dev run's renderer address, run-as-node) must not reach aixel. */
function aixelEnv(request: AixelOpenRequest): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) if (!key.startsWith('ELECTRON_')) env[key] = value
  env.AIXEL_OPEN = JSON.stringify(request)
  return env
}

function electronOf(root: string): string | null {
  try {
    const bin = join(root, 'node_modules', 'electron', 'dist', readFileSync(join(root, 'node_modules', 'electron', 'path.txt'), 'utf8').trim())
    return existsSync(bin) ? bin : null
  } catch {
    return null
  }
}

/** 1: hands the request to a running aixel. Exit code, or null when it did not end in time. */
function handoff(electron: string, root: string, request: AixelOpenRequest): Promise<number | null> {
  return new Promise((done) => {
    const child = spawn(electron, [root], { cwd: root, env: { ...aixelEnv(request), AIXEL_OPEN_HANDOFF: '1' }, stdio: 'ignore' })
    const timer = setTimeout(() => { child.kill(); done(null) }, HANDOFF_TIMEOUT_MS)
    child.once('error', () => { clearTimeout(timer); done(null) })
    child.once('exit', (code) => { clearTimeout(timer); done(code) })
  })
}

/** Whether the built main knows the handoff start (an older build would run as a plain second window). */
function knowsHandoff(root: string): boolean {
  try {
    return readFileSync(join(root, 'out', 'main', 'index.js'), 'utf8').includes(HANDOFF_MARK)
  } catch {
    return false
  }
}

/**
 * 2: starts aixel from its sources; its output goes to `log`. Waits until electron-vite starts the window, and says why
 * when npm run dev ends before that (a build error, a port in use).
 */
function startDev(root: string, request: AixelOpenRequest, log: string): Promise<string | null> {
  mkdirSync(dirname(log), { recursive: true })
  const out = openSync(log, 'a')
  const from = fstatSync(out).size
  const written = (): string => { try { return readFileSync(log).subarray(from).toString('utf8') } catch { return '' } }
  return new Promise((done) => {
    let settled = false
    const finish = (why: string | null): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      clearTimeout(timer)
      child.unref()
      done(why)
    }
    const child = spawn('npm', ['run', 'dev'], { cwd: root, env: aixelEnv(request), detached: true, stdio: ['ignore', out, out] })
    closeSync(out)
    const poll = setInterval(() => { if (written().includes(START_MARK)) finish(null) }, 300)
    // Still building after this long: say it is starting rather than wait on.
    const timer = setTimeout(() => finish(null), START_WAIT_MS)
    child.once('error', (error) => finish(`aixel을 띄우지 못했습니다(npm run dev): ${error.message}`))
    child.once('exit', (code) => {
      const text = written()
      if (text.includes(START_MARK)) return finish(null)
      const last = text.split('\n').map((line) => line.trim()).filter(Boolean).at(-1)
      finish(`aixel을 띄우지 못했습니다. npm run dev가 창을 띄우기 전에 끝났습니다(끝 코드 ${code ?? '없음'})${last ? `: ${last}` : ''}. ` +
        `aixel 폴더(${root})에서 npm run dev를 직접 실행해 오류를 보세요. 기록: ${log}`)
    })
  })
}

export async function openInAixel(root: string, request: AixelOpenRequest, log: string): Promise<AixelOpenResult> {
  const electron = electronOf(root)
  if (!electron) return { status: 'problem', message: `aixel 폴더에 Electron이 없습니다. ${root}에서 npm install을 먼저 하세요.` }
  // The handoff start runs aixel's built main (out/, written by both npm run dev and npm run build). A build without the
  // handoff, nobody running (3), or any other ending: start aixel from its sources, which also rebuilds out/.
  if (knowsHandoff(root)) {
    const code = await handoff(electron, root, request)
    if (code === 0) return { status: 'opened', message: 'aixel 창에서 열었습니다.' }
    if (code !== HANDOFF_NOBODY) console.warn('aixel 넘기기 실행이 예상 밖으로 끝났습니다. npm run dev로 띄웁니다.', code)
  }
  const failed = await startDev(root, request, log)
  if (failed) return { status: 'problem', message: failed }
  return { status: 'started', message: 'aixel을 띄우는 중입니다. 창이 뜨면 그 화면을 엽니다.' }
}
