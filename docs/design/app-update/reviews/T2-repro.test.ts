import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, it } from 'vitest'
import { registerMake, registeredCurrent } from '../../src/main/assets/transfer'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { newSpec } from '../../src/shared/maker/spec'
import { TILESET_STEPS } from '../../src/shared/maker/steps'
import { newManifest, newStatus } from './fixtures/maker/v3'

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

it('E2 static asset made again after registration', () => {
  tileset()
  log('E2 first register', registerMake(game, char))
  log('E2 registered tree', tree(dest()))
  // the finish step runs again: new root results and a new working copy
  writeFileSync(join(make(), 'tiles.png'), png(200))
  writeFileSync(join(make(), 'tileset.json'), '{"v":2}')
  writeFileSync(join(make(), '05-tileset/tiles.png'), png(200))
  log('E2 registeredCurrent after remake', registeredCurrent(game, char, '05-tileset'))
  log('E2 todo after remake', tasks())
  log('E2 register again', registerMake(game, char))
  log('E2 game root tiles.png is the new one', readFileSync(join(dest(), 'tiles.png')).equals(png(200)))
  log('E2 game root tileset.json', readFileSync(join(dest(), 'tileset.json'), 'utf8'))
  log('E2 game 05-tileset/tiles.png is the new one', existsSync(join(dest(), '05-tileset/tiles.png')) ? readFileSync(join(dest(), '05-tileset/tiles.png')).equals(png(200)) : 'absent')
  log('E2 todo after register again', tasks())
})

it('E3 update interrupted after the first file', () => {
  character()
  log('E3 first register', registerMake(game, char))
  writeFileSync(join(make(), '06-parts/rig.json'), '{"parts":["head","arm"],"v":2}')
  writeFileSync(join(make(), `06-parts/${char}.aseprite`), 'layered v2')
  // as if the app stopped between the two renames of updateRegistered
  writeFileSync(join(dest(), '06-parts/rig.json'), readFileSync(join(make(), '06-parts/rig.json')))
  log('E3 todo', tasks())
  log('E3 register again', registerMake(game, char))
  log('E3 game aseprite', readFileSync(join(dest(), `06-parts/${char}.aseprite`), 'utf8'))
})

it('E4 a part removed by the remake', () => {
  character()
  log('E4 first register', registerMake(game, char))
  rmSync(join(make(), '06-parts/layers/arm.png'))
  rmSync(join(make(), '06-parts/parts/arm.json'))
  log('E4 todo (removal only)', tasks())
  log('E4 register (removal only)', registerMake(game, char))
  log('E4 game 06-parts (removal only)', tree(join(dest(), '06-parts')))
  log('E4 todo after', tasks())
  writeFileSync(join(make(), '06-parts/rig.json'), '{"parts":["head"]}')
  log('E4 register (rig changed too)', registerMake(game, char))
  log('E4 game 06-parts', tree(join(dest(), '06-parts')))
  log('E4 leftovers', readdirSync(dest()).filter((f) => f.startsWith('.')))
})
