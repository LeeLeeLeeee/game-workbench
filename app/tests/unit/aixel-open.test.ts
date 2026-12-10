import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findAixelApp, openInAixel, type AixelOpenRequest } from '../../src/main/aixel/openInAixel'

// M36a 「aixel에서 열기」: a fake aixel folder whose "Electron" answers the handoff with the code the test sets.
const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function fakeAixel(handoffCode: number): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-open-'))
  dirs.push(root)
  // `npm run dev` writes the request it was started with.
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'aixel', scripts: { dev: 'node -e "require(\'fs\').writeFileSync(\'started.json\', process.env.AIXEL_OPEN)"' } }))
  mkdirSync(join(root, 'node_modules', 'electron', 'dist'), { recursive: true })
  writeFileSync(join(root, 'node_modules', 'electron', 'path.txt'), 'fake-electron')
  const bin = join(root, 'node_modules', 'electron', 'dist', 'fake-electron')
  writeFileSync(bin, `#!/bin/sh\nprintf '%s|%s|%s' "$AIXEL_OPEN" "$AIXEL_OPEN_HANDOFF" "$ELECTRON_RENDERER_URL" > "$1/handoff.txt"\nexit ${handoffCode}\n`)
  chmodSync(bin, 0o755)
  mkdirSync(join(root, 'out', 'main'), { recursive: true })
  writeFileSync(join(root, 'out', 'main', 'index.js'), '')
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

  it('says so when the handoff fails', async () => {
    const root = fakeAixel(1)
    const result = await openInAixel(root, request, join(root, 'log.txt'))
    expect(result).toMatchObject({ status: 'problem' })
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
