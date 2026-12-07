import { describe, expect, it } from 'vitest'
import type { AixelImportPlan } from '../../src/shared/aixelImport'
import { carryAnswers } from '../../src/renderer/assets/aixel/carry'

function plan(edit: (p: AixelImportPlan) => void = () => undefined): AixelImportPlan {
  const p: AixelImportPlan = {
    planHash: 'h1', status: 'update', why: null, source: { type: 'asset-tool', libraryId: 'l', assetId: 'a', exportVersion: 3 },
    name: 'n', kind: 'character', bundle: '/lib/exports/a', exportedAt: null, installed: null,
    bundleSummary: { base: null, motions: [], colors: 0 },
    files: [
      { path: 'asset.json', state: 'both-changed', base: 'j0', game: 'j1', bundle: 'j2', motion: null, pixels: null, images: null },
      { path: '기준그림.png', state: 'both-changed', base: 'p0', game: 'p1', bundle: 'p2', motion: null, pixels: null, images: null },
      { path: 'attack.png', state: 'bundle-changed', base: 's0', game: 's0', bundle: 's2', motion: 'attack', pixels: null, images: null }
    ],
    motions: [{ motionId: 'm', state: 'changed', gameName: 'attack', bundleName: 'attack', gameFrames: 8, bundleFrames: 6, frameMap: [0, 1, 2, 3, 4, 5, null, null] }],
    choices: [
      { kind: 'file', id: 'file:기준그림.png', path: '기준그림.png', motion: null, pixels: null },
      { kind: 'lost-frames', id: 'lost:m', motionId: 'm', gameName: 'attack', gameFrames: 8, bundleFrames: 6, lostFrames: [6, 7], gameEditedSheet: false,
        values: [{ id: 'v', where: 'hurtbox', file: 'asset.json', label: '맞는 범위', from: 6, to: 7 }] },
      { kind: 'hand', id: 'hand:m', motionId: 'm', gameName: 'attack', gameChange: null }
    ],
    gameKeeps: null, suggested: null
  }
  edit(p)
  return p
}
const answers = {
  'file:기준그림.png': { kind: 'file', pick: 'take-bundle' },
  'lost:m': { kind: 'lost-frames', pick: 'move', moves: { v: 4 } },
  'hand:m': { kind: 'hand', pick: 'keep-game' }
} as const

describe('carryAnswers', () => {
  it('keeps every answer when nothing behind the choices changed', () => {
    expect(carryAnswers(plan(), plan((p) => { p.planHash = 'h2' }), answers)).toEqual(answers)
  })

  it('asks the picture again when the game saved that picture after the pick', () => {
    const next = plan((p) => { p.files[1] = { ...p.files[1], game: 'p1-again' } })
    expect(Object.keys(carryAnswers(plan(), next, answers))).toEqual(['lost:m', 'hand:m'])
  })

  it('drops a move when the values it moved changed, and keep-game on a hand that no longer fits', () => {
    const next = plan((p) => {
      const lost = p.choices[1]
      if (lost.kind === 'lost-frames') lost.values = [{ ...lost.values[0], from: 5 }]
      const hand = p.choices[2]
      if (hand.kind === 'hand') hand.keepGameDisabledReason = '8컷 것이라 맞지 않습니다'
    })
    expect(Object.keys(carryAnswers(plan(), next, answers))).toEqual(['file:기준그림.png'])
  })

  it('asks about the rig again after a part changes without changing the basis PNG', () => {
    const part = '06-parts/parts/arm.json'
    const withRig = (hash: string) => plan(p => {
      const choice = p.choices[0]
      if (choice.kind === 'file') choice.rigPaths = [choice.path, part]
      p.files.push({ ...p.files[1], path: part, game: hash })
    })
    expect(carryAnswers(withRig('arm-before'), withRig('arm-after'), answers)).toEqual({
      'lost:m': answers['lost:m'], 'hand:m': answers['hand:m']
    })
  })

  it('carries nothing to another asset', () => {
    expect(carryAnswers(plan(), plan((p) => { p.source = { ...p.source, assetId: 'b' } }), answers)).toEqual({})
  })
})
