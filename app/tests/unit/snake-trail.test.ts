import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getCharacter, registeredHandoffAssets } from '../../src/main/assets/scan'
import { readCharacterSettingsFile, readTrailSettings, withCharacterSettings } from '../../src/shared/characterSettings'
import { readSnakeTrail, type SnakeTrail } from '../../src/shared/snakeTrail'

const trail: SnakeTrail = {
  kind: 'snake', count: 9,
  head: { width: 8, height: 8, back: [0, 4] },
  body: { width: 4, height: 4, back: [0, 2], front: [3, 2] },
  tail: { width: 4, height: 2, front: [3, 1] }
}

it('accepts only fixed parts with a horizontal, forward body and in-bounds pixel anchors', () => {
  expect(readSnakeTrail(trail)).toEqual(trail)
  for (const bad of [
    { kind: 'spider' }, { count: 2 }, { count: 16 }, { count: 3.5 }, { tail: undefined },
    { head: { ...trail.head, path: 'other.png' } }, { head: { ...trail.head, back: [8, 0] } },
    { head: { ...trail.head, back: [4, 4] } }, { tail: { ...trail.tail, front: [0, 1] } },
    { tail: { ...trail.tail, height: 513 } }, { tail: { ...trail.tail, front: [-1, 1] } },
    { body: { ...trail.body, front: [1, 2] } }, { body: { ...trail.body, front: [3, 1] } },
    { body: { ...trail.body, width: 512, front: [257, 2] } }
  ]) expect(readSnakeTrail({ ...trail, ...bad })).toBeNull()
})

it('round-trips local overrides independently and can restore defaults', () => {
  const file = { version: 1, characters: { asp: { custom: 'keep' }, rat: { hp: 2 } } }
  const saved = withCharacterSettings(file, 'asp', { trail: { enabled: true, count: 15, box: [-4, -3, 4, 2] } })
  expect(readCharacterSettingsFile(saved).asp.trail).toEqual({ enabled: true, count: 15, box: [-4, -3, 4, 2] })
  expect(withCharacterSettings(saved, 'asp', {})).toEqual(file)
  expect(readTrailSettings({ enabled: false, count: 3 })).toEqual({ enabled: false, count: 3 })
  for (const bad of [{ enabled: 1 }, { count: 16 }, { box: [0, 0, 0, 1] }, { box: [0, -513, 2, 1] }, { box: [0, 0, 2, 1.1] }]) {
    expect(readTrailSettings({ enabled: true, ...bad })).toBeNull()
  }
})

describe('installed trail pictures', () => {
  let game: string
  let dir: string
  function manifest(value?: unknown) {
    const idle = { frameWidth: 8, frameHeight: 8, frameCount: 1, durations: [120], loop: true }
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', motions: { idle }, trail: value }))
  }
  function picture(name: string, width: number, height: number, alpha = 255) {
    const image = new PNG({ width, height })
    image.data.fill(alpha)
    writeFileSync(join(dir, name + '.png'), PNG.sync.write(image))
  }

  beforeEach(() => {
    game = mkdtempSync(join(tmpdir(), 'wb-snake-'))
    dir = join(game, 'assets/characters/asp')
    mkdirSync(dir, { recursive: true })
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
    manifest(trail)
    picture('idle', 8, 8)
    picture('trail-head', 8, 8)
    picture('trail-body', 4, 4)
    picture('trail-tail', 4, 2)
  })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  it('gives the editor three images without listing them as animations', () => {
    const view = getCharacter(game, 'asp')
    expect(view?.trail?.images.tail).toMatch(/^data:image\/png;base64,/)
    expect(view?.motions).toHaveLength(1)
    expect(registeredHandoffAssets(game)[0].motions).toEqual(['idle'])
    manifest()
    expect(getCharacter(game, 'asp')?.motions).toHaveLength(4)
  })

  it('loads legs as parts of one walking character and keeps them out of the motion list', () => {
    manifest({
      kind: 'walk', count: 2, stride: 4, body: { width: 4, height: 4 },
      head: { width: 8, height: 8, front: [0, 0], back: [5, 0] },
      tail: { width: 4, height: 2, front: [0, 0], back: [3, 0] },
      legs: [{ hip: [2, 1], foot: [0, -4], bend: -1 }, { hip: [2, 2], foot: [0, 7], bend: 1 }]
    })
    const view = getCharacter(game, 'asp')
    expect(view?.trail?.kind).toBe('walk')
    expect(view?.trail?.images.head).toMatch(/^data:image\/png;base64,/)
    expect(registeredHandoffAssets(game)[0].motions).toEqual(['idle'])
  })

  it.each(['missing', 'symlink', 'transparent', 'size', 'anchors'])('keeps idle usable when a part is invalid (%s)', reason => {
    if (reason === 'missing' || reason === 'symlink') rmSync(join(dir, 'trail-head.png'))
    if (reason === 'symlink') symlinkSync('idle.png', join(dir, 'trail-head.png'))
    if (reason === 'transparent') picture('trail-head', 8, 8, 0)
    if (reason === 'size') picture('trail-head', 4, 4)
    if (reason === 'anchors') manifest({ ...trail, count: 99 })
    const view = getCharacter(game, 'asp')
    expect(view?.trail).toBeUndefined()
    expect(view?.trailIssue).toBeTruthy()
    expect(view?.motions).toHaveLength(1)
  })
})
