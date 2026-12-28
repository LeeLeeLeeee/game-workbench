import { libraryLinks } from '../../src/main/aixel/links'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { aixelRequest, findAixelApp, openInAixel, type AixelOpenRequest } from '../../src/main/aixel/openInAixel'
import type { GameEntry } from '../../src/shared/types'

// M36a 「aixel에서 열기」: a fake aixel folder whose "Electron" answers the handoff with the code the test sets.
const dirs: string[] = []
// `npm run dev` writes the request it was started with and says what electron-vite says when the window starts.
const DEV_STARTS = 'node -e "require(\'fs\').writeFileSync(\'started.json\', process.env.AIXEL_OPEN); console.log(\'starting electron app...\')"'
const DEV_FAILS = 'node -e "console.error(\'Error: Port 5173 is already in use\'); process.exit(1)"'
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function fakeAixel(handoffCode: number, { built = 'AIXEL_OPEN_HANDOFF', dev = DEV_STARTS }: { built?: string; dev?: string } = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-open-'))
  dirs.push(root)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'aixel', scripts: { dev } }))
  mkdirSync(join(root, 'node_modules', 'electron', 'dist'), { recursive: true })
  writeFileSync(join(root, 'node_modules', 'electron', 'path.txt'), 'fake-electron')
  const bin = join(root, 'node_modules', 'electron', 'dist', 'fake-electron')
  writeFileSync(bin, `#!/bin/sh\nprintf '%s|%s|%s' "$AIXEL_OPEN" "$AIXEL_OPEN_HANDOFF" "$ELECTRON_RENDERER_URL" > "$1/handoff.txt"\nexit ${handoffCode}\n`)
  chmodSync(bin, 0o755)
  mkdirSync(join(root, 'out', 'main'), { recursive: true })
  writeFileSync(join(root, 'out', 'main', 'index.js'), built)
  return root
}

const request: AixelOpenRequest = { library: '/lib', screen: 'motions', assetId: 'a1', motion: 'attack' }

async function waitFor(file: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    try { return readFileSync(file, 'utf8') } catch { await new Promise((done) => setTimeout(done, 100)) }
  }
  throw new Error(`no ${file}`)
}

describe('openInAixel', () => {
  it('hands the request to a running aixel without this app\'s Electron settings', async () => {
    const root = fakeAixel(0)
    process.env.ELECTRON_RENDERER_URL = 'http://localhost:5173'
    try {
      const result = await openInAixel(root, request, join(root, 'log.txt'))
      expect(result.status).toBe('opened')
    } finally {
      delete process.env.ELECTRON_RENDERER_URL
    }
    const [sent, handoff, rendererUrl] = readFileSync(join(root, 'handoff.txt'), 'utf8').split('|')
    expect(JSON.parse(sent)).toEqual(request)
    expect(handoff).toBe('1')
    expect(rendererUrl).toBe('')
  })

  it('starts aixel with npm run dev when none is running', async () => {
    const root = fakeAixel(3)
    const result = await openInAixel(root, request, join(root, 'log.txt'))
    expect(result.status).toBe('started')
    expect(JSON.parse(await waitFor(join(root, 'started.json')))).toEqual(request)
  })

  it('starts aixel from its sources when the handoff ends any other way (M36a review 3)', async () => {
    const root = fakeAixel(1)
    const result = await openInAixel(root, request, join(root, 'log.txt'))
    expect(result.status).toBe('started')
    expect(JSON.parse(await waitFor(join(root, 'started.json')))).toEqual(request)
  })

  it('does not run a build that does not know the handoff (M36a review 3)', async () => {
    const root = fakeAixel(0, { built: '// an older aixel main' })
    const result = await openInAixel(root, request, join(root, 'log.txt'))
    expect(result.status).toBe('started')
    expect(existsSync(join(root, 'handoff.txt'))).toBe(false)
    expect(JSON.parse(await waitFor(join(root, 'started.json')))).toEqual(request)
  })

  it('says why, where the log is and what to do when npm run dev ends before the window (M36a review 4)', async () => {
    const root = fakeAixel(3, { dev: DEV_FAILS })
    const result = await openInAixel(root, request, join(root, 'log.txt'))
    expect(result.status).toBe('problem')
    expect(result.message).toContain('Error: Port 5173 is already in use')
    expect(result.message).toContain(join(root, 'log.txt'))
    expect(result.message).toContain('npm run dev를 직접 실행해 오류를 보세요')
  })
})

describe('findAixelApp', () => {
  it('uses the folder set in 설정 and refuses one that is not aixel', () => {
    const root = fakeAixel(0)
    expect(findAixelApp(root, '/nowhere/app')).toEqual({ root })
    expect(findAixelApp('/nowhere', '/nowhere/app')).toMatchObject({ problem: expect.stringContaining('설정 › aixel') })
  })

  it('finds aixel beside this repository', () => {
    const parent = mkdtempSync(join(tmpdir(), 'wb-aixel-beside-'))
    dirs.push(parent)
    mkdirSync(join(parent, 'aixel'))
    writeFileSync(join(parent, 'aixel', 'package.json'), '{"name":"aixel"}')
    expect(findAixelApp(null, join(parent, 'game-workbench', 'app'))).toEqual({ root: join(parent, 'aixel') })
    expect(findAixelApp(null, join(parent, 'x', 'y', 'app'))).toMatchObject({ problem: expect.any(String) })
  })
})

describe('aixelRequest', () => {
  function library(app?: string) {
    const path = mkdtempSync(join(tmpdir(), 'wb-aixel-link-'))
    dirs.push(path)
    writeFileSync(join(path, 'library.json'), JSON.stringify({ schemaVersion: 1, name: '보관함', libraryId: path, app }))
    return path
  }
  it('shows only the name for unmarked or unknown apps, and keeps a short future app identifier', () => {
    const links = libraryLinks({ aixelLibrary: library(), aixelExtraLibraries: [library('aixel-future'), library('aixel-3d')] })
    expect(links.map(link => link.label)).toEqual(['보관함', '보관함', '3D · 보관함'])
    expect(links[1].app).toBe('aixel-future')
  })
  it('routes requests only to the selected linked library and explains unsupported apps', () => {
    const dot = library('aixel')
    const paint = library('aixel-paint')
    const game = { id: 'g', name: '나루', path: '/game', godotPath: null, aixelLibrary: paint, aixelExtraLibraries: [dot] }
    expect(aixelRequest(game, { screen: 'path' })).toMatchObject({ status: 'problem' })
    expect(aixelRequest(game, { screen: 'path', library: paint })).toMatchObject({ status: 'problem', message: expect.stringContaining('2D') })
    expect(aixelRequest(game, { screen: 'path', library: dot })).toEqual({ library: dot, screen: 'path' })
    expect(aixelRequest(game, { screen: 'path', library: library() })).toMatchObject({ status: 'problem' })
  })

  it('opens a room suggestion as an editable prop request for the same game', () => {
    const game = { id: 'g', name: '나루', path: '/game', godotPath: null, aixelLibrary: library() }
    const form = { cols: 5, rows: 2, heightAllowance: 1, view: 'top-down', tileSize: 16 } as const
    const idea = { screen: 'new-prop', room: '북문', form, name: '갈대', request: '물가에 놓을 갈대 한 포기' } as const
    expect(aixelRequest(game, idea)).toEqual({ library: game.aixelLibrary, screen: 'new-asset', kind: 'prop', gameId: 'g',
      name: idea.name, request: idea.request, room: { game: game.name, name: '북문', form } })
    expect(aixelRequest({ ...game, aixelLibrary: null }, idea)).toMatchObject({ status: 'problem' })
  })

  it('sends a character without an aixel ID to its screen even before a library is linked (M36a review 6)', () => {
    const game = mkdtempSync(join(tmpdir(), 'wb-aixel-request-'))
    dirs.push(game)
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench', 'settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
    mkdirSync(join(game, 'assets', 'characters', 'knight'), { recursive: true })
    const entry: GameEntry = { id: 'g', path: game, name: 'g', godotPath: null, aixelLibrary: null }
    expect(aixelRequest(entry, { screen: 'motions', character: 'knight', motion: 'attack' })).toMatchObject({ status: 'not-managed' })
    expect(aixelRequest(entry, { screen: 'path' })).toMatchObject({ status: 'problem' })
  })

  it('asks aixel to pick this game as the one to send to only when told so (W176)', () => {
    const path = mkdtempSync(join(tmpdir(), 'wb-aixel-game-'))
    dirs.push(path)
    const entry: GameEntry = { id: 'g', path, name: 'g', godotPath: null, aixelLibrary: library() }
    expect(aixelRequest(entry, { screen: 'asset', assetId: 'a' })).toEqual({ library: entry.aixelLibrary, screen: 'asset', assetId: 'a' })
    expect(aixelRequest(entry, { screen: 'asset', assetId: 'a', sendHere: true })).toEqual({ library: entry.aixelLibrary, screen: 'asset', assetId: 'a', sendTo: 'g' })
  })
})
