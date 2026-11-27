import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'vitest'
import { registerMake, registeredCurrent } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer'

const SRC = '/Users/iyeonghyeon/agent-lab/games/ember-miner'
const sha = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex')
const log = (label: string, value: unknown): void => console.log('@@ ' + label + ': ' + JSON.stringify(value))
const copy = (char: string): string => {
  const game = mkdtempSync(join(tmpdir(), 'wb-d1-'))
  for (const rel of ['.workbench', 'palettes', 'art/make/' + char, 'assets/characters/' + char]) {
    if (existsSync(join(SRC, rel))) cpSync(join(SRC, rel), join(game, rel), { recursive: true })
  }
  return game
}
const tree = (dir: string, rel = ''): string[] => readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? tree(dir, join(rel, e.name)) : [join(rel, e.name)]).sort()

for (const [char, step] of [['ore_cart', '05-prop'], ['mine_tiles16', '05-tileset'], ['rock_crab', '04-touch']] as const) {
  it('old build meets a v2 record: ' + char, () => {
    const game = copy(char)
    const rec = join(game, 'art/make', char, 'registered.json')
    const dest = join(game, 'assets/characters', char)
    log(char + ' v1 baseline current?', registeredCurrent(game, char, step))
    // a v2-shaped record as D1 section 3 describes: keys are game-folder paths, values carry sha256 and role
    const files: Record<string, unknown> = {}
    for (const f of tree(dest).filter((f) => !f.endsWith('.import') && !f.includes('/') && f !== 'asset.json')) files[f] = { sha256: sha(join(dest, f)), role: 'output' }
    const v2 = { version: 2, outputContractVersion: 1, sourceId: 's1', registrationId: 'r1', asset: char, kind: 'x', dir: 'assets/characters/' + char, revision: 1, at: 'x', files }
    writeFileSync(rec, JSON.stringify(v2, null, 2))
    log(char + ' v2 keys', Object.keys(files))
    log(char + ' old build: registeredCurrent', registeredCurrent(game, char, step))
    // a game-only work file in the step folder, as in T2-last-astra P1-1
    mkdirSync(join(dest, step), { recursive: true })
    if (process.env.EXTRA) writeFileSync(join(dest, step, 'my-tiles.aseprite'), 'user work')
    const before = tree(dest)
    const result = registerMake(game, char)
    const after = JSON.parse(readFileSync(rec, 'utf8')) as { version: number; files: Record<string, unknown>; registrationId?: string }
    log(char + ' registerMake', result)
    log(char + ' record after: version', after.version)
    log(char + ' record after: files', after.files)
    log(char + ' record keeps v2 ids', after.registrationId)
    log(char + ' game files lost', before.filter((f) => !tree(dest).includes(f)))
  })
}
