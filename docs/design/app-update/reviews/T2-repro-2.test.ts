import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, it, vi } from 'vitest'
import { registerMake, registeredCurrent } from '../../src/main/assets/transfer'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { newSpec } from '../../src/shared/maker/spec'
import { TILESET_STEPS } from '../../src/shared/maker/steps'
import { newManifest, newStatus } from './fixtures/maker/v3'


const link = vi.hoisted(() => ({ fail: false }))
vi.mock('node:fs', async (real) => {
  const fs = await real<typeof import('node:fs')>()
  return { ...fs, linkSync: (from: string, to: string) => {
    if (link.fail) throw Object.assign(new Error('ENOTSUP: operation not supported, link'), { code: 'ENOTSUP' })
    return fs.linkSync(from, to)
  } }
})
const { todoList } = createTodo(defaultTargets())
let game = ''
const char = 'test_hero'
const make = (): string => join(game, 'art/make', char)
const dest = (): string => join(game, 'assets/characters', char)
const tasks = (): unknown => todoList('game', game, '/repo', () => null, new Date().toISOString()).items.map((i) => (i as { task: string }).task)
const png = (fill: number): Buffer => { const p = new PNG({ width: 16, height: 16 }); p.data.fill(fill); return PNG.sync.write(p) }
const tree = (dir: string, rel = ''): string[] => readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? tree(dir, join(rel, e.name)) : [join(rel, e.name)]).sort()
const log = (label: string, value: unknown): void => console.log(`@@ ${label}: ${JSON.stringify(value)}`)

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-t2-'))
  mkdirSync(join(make(), 'requests'), { recursive: true })
  writeFileSync(join(make(), 'decisions.json'), JSON.stringify({ version: 1, char, decisions: [] }))
  writeFileSync(join(make(), '_display.json'), JSON.stringify({ name: '이름' }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

function character(): void {
  const spec = newSpec(char, { kind: 'template', template: 'human' }, new Date().toISOString(), [])
  if (!spec.ok) throw new Error('fixture')
  mkdirSync(join(make(), '06-parts/layers'), { recursive: true })
  mkdirSync(join(make(), '06-parts/parts'), { recursive: true })
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(make(), 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char, specSha256: createHash('sha256').update(bytes).digest('hex') })
  writeFileSync(join(make(), 'requests/manifest.json'), manifest)
  const status = newStatus()
  status.char = char
  status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
  for (const step of Object.values(status.steps)) step.state = 'done'
  status.steps['06-parts'].outputs = [{ file: '06-parts/recompose.png', label: 'x' }, { file: `06-parts/${char}.aseprite`, label: 'x' }]
  writeFileSync(join(make(), 'status.json'), JSON.stringify(status))
  writeFileSync(join(make(), '06-parts/recompose.png'), png(255))
  for (const part of ['head', 'arm']) {
    writeFileSync(join(make(), `06-parts/layers/${part}.png`), png(255))
    writeFileSync(join(make(), `06-parts/parts/${part}.json`), `{"name":"${part}"}`)
  }
  writeFileSync(join(make(), '06-parts/rig.json'), '{"parts":["head","arm"]}')
  writeFileSync(join(make(), `06-parts/${char}.aseprite`), 'layered v1')
  writeFileSync(join(make(), '06-parts/checks.json'), '{}')
}

function tileset(): void {
  const spec = newSpec(char, { kind: 'tileset', tileset: { tileSize: 16, view: 'side', layout: 16,
    upper: { source: 'words', description: 'grass' }, lower: { source: 'words', description: 'dirt' } } }, new Date().toISOString(), [])
  if (!spec.ok) throw new Error('fixture')
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(make(), 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), specSha256: createHash('sha256').update(bytes).digest('hex'),
    steps: TILESET_STEPS.map((s) => ({ id: s.id, gate: s.gate !== null, file: s.file, outDir: s.outDir })) })
  writeFileSync(join(make(), 'requests/manifest.json'), manifest)
  const status = newStatus()
  status.char = char
  status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
  status.steps = Object.fromEntries(TILESET_STEPS.map((s) => [s.id, { ...structuredClone(status.steps['04-touch']), state: 'done' }]))
  const files = ['tiles.png', 'lower.png', 'tiles.aseprite', 'tileset.json', '05-tileset/review/island.png']
  status.steps['05-tileset'].outputs = files.map((file) => ({ file, label: file }))
  writeFileSync(join(make(), 'status.json'), JSON.stringify(status))
  for (const file of [...files, '05-tileset/tiles.png', '05-tileset/checks.json']) {
    mkdirSync(dirname(join(make(), file)), { recursive: true })
    writeFileSync(join(make(), file), file.endsWith('.png') ? png(10) : '{"v":1}')
  }
}


const all = (): string[] => tree(dest())

it('R1 registered parts folder removed from the game, then 게임에 넣기 again', () => {
  character()
  log('R1 first register', registerMake(game, char))
  rmSync(join(dest(), '06-parts'), { recursive: true })
  log('R1 todo', tasks())
  log('R1 register again', registerMake(game, char))
  log('R1 game tree', all())
})

it('R2 one registered file removed from the game, parts made again', () => {
  character()
  log('R2 first register', registerMake(game, char))
  rmSync(join(dest(), '06-parts/layers/arm.png'))
  writeFileSync(join(make(), '06-parts/rig.json'), '{"parts":["head","arm"],"v":2}')
  log('R2 register again', registerMake(game, char))
})

it('R3 static: a registered root file removed from the game, then made again', () => {
  tileset()
  log('R3 first register', registerMake(game, char))
  rmSync(join(dest(), 'tiles.aseprite'))
  writeFileSync(join(make(), 'tiles.png'), png(200))
  log('R3 todo', tasks())
  log('R3 register again', registerMake(game, char))
})

it('R4 a disk without hard links', () => {
  character()
  log('R4 first register', registerMake(game, char))
  writeFileSync(join(make(), '06-parts/rig.json'), '{"parts":["head","arm"],"v":2}')
  writeFileSync(join(make(), `06-parts/${char}.aseprite`), 'layered v2')
  link.fail = true
  try {
    log('R4 register again', registerMake(game, char))
    log('R4 game tree after failure', all())
    log('R4 register once more', registerMake(game, char))
    log('R4 game tree after second try', all())
  } finally { link.fail = false }
  log('R4 register with links working again', registerMake(game, char))
  log('R4 game tree at the end', all())
})

it('R5 legacy static record (no root hashes), made again', () => {
  tileset()
  log('R5 first register', registerMake(game, char))
  writeFileSync(join(make(), 'registered.json'), JSON.stringify({ version: 1, asset: char, dir: 'assets/characters/' + char, at: 'x', files: { 'tiles.png': 'abc', 'checks.json': 'def' } }))
  log('R5 todo before remake', tasks())
  writeFileSync(join(make(), 'tiles.png'), png(200))
  log('R5 todo after remake', tasks())
  log('R5 register again', registerMake(game, char))
  log('R5 todo after register again', tasks())
})

it('R6 interrupted between capture and publish, then retried', () => {
  character()
  log('R6 first register', registerMake(game, char))
  writeFileSync(join(make(), '06-parts/rig.json'), '{"parts":["head","arm"],"v":2}')
  writeFileSync(join(make(), `06-parts/${char}.aseprite`), 'layered v2')
  // as if the app stopped after moving rig.json into the staging backup
  const staging = join(dest(), '.register-update-11111111-1111-4111-8111-111111111111')
  mkdirSync(join(staging, 'backup'), { recursive: true })
  mkdirSync(join(staging, 'next'), { recursive: true })
  renameSync(join(dest(), '06-parts/rig.json'), join(staging, 'backup/rig.json'))
  writeFileSync(join(staging, 'next/rig.json'), readFileSync(join(make(), '06-parts/rig.json')))
  log('R6 register again', registerMake(game, char))
  log('R6 game tree', all())
  log('R6 rig', readFileSync(join(dest(), '06-parts/rig.json'), 'utf8'))
})
