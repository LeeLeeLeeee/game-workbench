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

  it('drops a grouped deletion if another direction changed on reload', () => {
    const before = plan(p => {
      p.motions.push({ ...p.motions[0], motionId: 'west', gameName: 'attack-w' })
      p.files.push({ ...p.files[2], path: 'attack-w.png', motion: 'attack-w' })
      p.choices = [{ kind: 'removed-motion', id: 'removed:m', motionId: 'm', gameName: 'attack', uses: [],
        directions: [{ motionId: 'm', dir: 's' }, { motionId: 'west', dir: 'w' }] }]
    })
    const remove = { 'removed:m': { kind: 'removed-motion', pick: 'delete' } } as const
    const next = structuredClone(before)
    expect(carryAnswers(before, next, remove)).toEqual(remove)
    next.files[3].game = 'new'
    expect(carryAnswers(before, next, remove)).toEqual({})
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

  it.each(['assetId', 'libraryId'] as const)('carries nothing when the %s changes', field => {
    expect(carryAnswers(plan(), plan((p) => { p.source = { ...p.source, [field]: 'other' } }), answers)).toEqual({})
  })
})
