import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { targetReactions } from '../../src/shared/play/types'
import { readAssetLayout } from '../../src/main/assets/layout'
import { saveReactions } from '../../src/main/assets/reactions'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { emptyAseprite } from '../fixtures/aseprite'
import { withRegistrationLock } from '../../src/main/assets/registrationTransaction'

let game: string
let file: string
const dest = 'assets/characters/knight'
const maker = 'art/make/knight'
const motion = { frameWidth: 16, frameHeight: 16, frameCount: 1 }
const manifest = { version: 1, kind: 'character', displayName: '기사', future: { keep: true }, motions: { idle: motion, hurt: motion } }
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-reactions-'))
  mkdirSync(join(game, dest), { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  file = join(game, dest, 'asset.json')
  writeFileSync(file, JSON.stringify(manifest))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('saves reactions only and rejects a link to a motion that does not exist', () => {
  const reactions = { light: 'hurt', death: null }
  expect(saveReactions(game, 'knight', reactions)).toEqual({ ok: true })
  const saved = readFileSync(file, 'utf8')
  expect(JSON.parse(saved)).toEqual({ ...manifest, reactions })
  expect(saveReactions(game, 'knight', { death: 'die' })).toMatchObject({ ok: false, message: expect.stringContaining('die') })
  expect(readFileSync(file, 'utf8')).toBe(saved)
})

it('collects reaction warnings without discarding valid motion layouts', () => {
  writeFileSync(file, JSON.stringify({ ...manifest, reactions: { light: 'hurt', death: 'die', down: 99 } }))
  expect(readAssetLayout(join(game, dest))).toMatchObject({
    motions: manifest.motions, reactions: { light: 'hurt', death: null, down: null },
    reactionWarnings: [expect.stringContaining('넘어짐'), expect.stringContaining('die')]
  })
  writeFileSync(file, JSON.stringify({ ...manifest, reactions: [] }))
  expect(readAssetLayout(join(game, dest))).toMatchObject({ motions: manifest.motions, reactionWarnings: [expect.any(String)] })
})

it.each([
  [{}, { light: 'hurt', heavy: null, down: null, death: 'die' }],
  [{ reactions: { light: null } }, { light: null, heavy: null, down: null, death: null }],
  [{ reactions: null }, { light: null, heavy: null, down: null, death: null }]
])('infers hurt and die only when the manifest omits reactions (%j)', (fields, expected) => {
  writeFileSync(file, JSON.stringify({ ...manifest, motions: { ...manifest.motions, die: motion }, ...fields }))
  const layout = readAssetLayout(join(game, dest))
  expect(targetReactions({ reactions: layout.reactions, motions: Object.keys(layout.motions).map((name) => ({ name })) })).toEqual(expected)
})

it.each([
  [['맞기', '쓰러지기'], '맞기', '쓰러지기'],
  [['맞기'.normalize('NFD'), 'Die'], '맞기'.normalize('NFD'), 'Die'],
  [['맞기', '쓰러지기', 'hurt', 'die'], 'hurt', 'die'],
  [['맞음', '쓰러짐', '맞기-e'], '맞음', '쓰러짐'],
  [['걷기', '맞기-e'], null, null]
])('picks the motions a hit and a death play by name (%j, W134)', (names, light, death) => {
  const motions = names.map((name) => ({ name }))
  expect(targetReactions({ motions })).toEqual({ light, heavy: null, down: null, death })
  // What the person linked, or unlinked, stays.
  expect(targetReactions({ motions, reactions: { light: null } })).toMatchObject({ light: null, death: null })
})

it('does not write through an active registration lock', () => {
  withRegistrationLock(game, maker, dest, () => {
    expect(saveReactions(game, 'knight', { light: 'hurt' }).ok).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(manifest)
  })
})

it('preserves saved reaction links when republishing the character', () => {
  const source = new URL('../../../examples/sprite-lab/', import.meta.url)
  const mouse = 'mouse'
  const production = join(game, 'art/make', mouse)
  cpSync(new URL('art/make/mouse', source), production, { recursive: true })
  cpSync(new URL('palettes', source), join(game, 'palettes'), { recursive: true })
  rmSync(join(production, 'registered.json'))
  const preview = registrationPreview(game, mouse)
  expect(preview?.state, JSON.stringify(preview)).toBe('new')
  expect(registerMake(game, mouse, { approval: preview?.approval })).toEqual({ ok: true })
  const reactions = { light: '기준그림' }
  expect(saveReactions(game, mouse, reactions)).toEqual({ ok: true })

  writeFileSync(join(production, '06-parts/mouse.aseprite'), emptyAseprite())
  expect(registrationPreview(game, mouse)?.state).toBe('update')
  expect(registerMake(game, mouse)).toEqual({ ok: true })
  expect(readAssetLayout(join(game, 'assets/characters', mouse))?.reactions).toEqual(reactions)
})
