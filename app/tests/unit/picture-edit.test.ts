import { describe, expect, it } from 'vitest'
import { backgroundBrightness, overviewPicture, dragPictureEdge, dropPicture, pictureLayer, pictureSpeed, replaceSingleBackground, resizePicture } from '../../src/renderer/assets/maker/pictureEdit'
import type { MapPicture } from '../../src/shared/maker/map'

const image = { width: 1920, height: 1080 }
const forest: MapPicture = { id: 'forest', file: 'pictures/forest.png', at: [0, 0], layer: 'back', order: 0, lit: true, display: 'smooth', resolution: 2 }

describe('a room picture changed on the stage', () => {
  it('fills the overview with the fixed sky without changing its saved repeat or other layers', () => {
    const sky: MapPicture = { ...forest, background: { assetId: 'woods', exportVersion: 1, layer: 'sky' }, parallax: 0 }
    expect(overviewPicture(sky)).toEqual({ ...sky, repeat: 'x' })
    expect(sky.repeat).toBeUndefined()
    for (const row of [{ ...sky, order: 1 }, { ...sky, parallax: 0.4 }, { ...sky, layer: 'front' as const }, { ...forest, parallax: 0 }]) {
      expect(overviewPicture(row)).toBe(row)
    }
  })

  it('고른 묶음의 뒤 겹만 함께 어둡게 하고 앞으로 옮기면 원래 밝기로 돌린다', () => {
    const tree = { ...forest, background: { assetId: 'woods', exportVersion: 1, layer: 'tree' } }
    const sky = { ...tree, id: 'sky', background: { ...tree.background, layer: 'sky' } }
    const leaf = pictureLayer({ ...tree, id: 'leaf' }, 'front')
    const other = { ...sky, background: { ...sky.background, assetId: 'else' } }
    const all = [tree, sky, leaf, other, forest]
    const dim = backgroundBrightness(all, 'woods', 60)
    expect(dim.map(row => row.brightness)).toEqual([60, 60, undefined, undefined, undefined])
    expect(backgroundBrightness(dim, 'woods', 100)).toEqual(all)
    expect(pictureLayer(dim[0], 'front').brightness).toBeUndefined()
  })

  it('carries the picture on when a side is pulled past its end', () => {
    expect(dragPictureEdge(forest, image, 'right', 4)).toBe(forest)
    expect(dragPictureEdge(forest, image, 'right', 40)).toEqual({ ...forest, repeat: 'x' })
    expect(dragPictureEdge(forest, image, 'left', -40)).toEqual({ ...forest, repeat: 'x' })
    expect(dragPictureEdge(forest, image, 'bottom', 40)).toBe(forest)
  })
  it('cuts the picture when a side is pushed in, keeping the rest where it is', () => {
    expect(dragPictureEdge(forest, image, 'right', -60)).toEqual({ ...forest, crop: [0, 0, 1800, 1080] })
    expect(dragPictureEdge(forest, image, 'left', 60)).toEqual({ ...forest, at: [60, 0], crop: [120, 0, 1800, 1080] })
    expect(dragPictureEdge(forest, image, 'top', 10)).toEqual({ ...forest, at: [0, 10], crop: [0, 20, 1920, 1060] })
    expect(dragPictureEdge(forest, image, 'right', -5000).crop).toEqual([0, 0, 8, 1080])
  })
  it('gives the cut part back before it carries the picture on, and keeps a carried picture carried', () => {
    const cut = dragPictureEdge(forest, image, 'right', -60)
    expect(dragPictureEdge(cut, image, 'right', 60)).toEqual(forest)
    expect(dragPictureEdge(cut, image, 'right', 90)).toEqual({ ...forest, repeat: 'x' })
    expect(dragPictureEdge({ ...forest, repeat: 'x' }, image, 'right', -60)).toEqual({ ...forest, repeat: 'x', crop: [0, 0, 1800, 1080] })
  })
  it('never cuts a flowing prop', () => {
    const falls: MapPicture = { id: 'falls', file: 'pictures/falls.png', at: [0, 0], layer: 'back', order: 0, prop: 'falls' }
    expect(dragPictureEdge(falls, image, 'right', -60)).toBe(falls)
    expect(dragPictureEdge(falls, image, 'right', 40)).toEqual({ ...falls, repeat: 'x' })
  })
  it('makes the picture smaller, never larger than its file', () => {
    expect(resizePicture(forest, image, 480)).toEqual({ ...forest, resolution: 4 })
    const { resolution: _, ...own } = forest
    expect(resizePicture(forest, image, 5000)).toEqual(own)
    const { display: __, ...pixel } = own
    expect(resizePicture(pixel, image, 5000)).toBe(pixel)
  })
  it('keeps the speed inside what each layer allows', () => {
    expect(pictureSpeed(forest, 0.22)).toEqual({ ...forest, parallax: 0.2 })
    expect(pictureSpeed(forest, 3)).toEqual(forest)
    const front = pictureSpeed({ ...forest, layer: 'front' }, 3)
    expect(front.parallax).toBe(2.5)
    expect(pictureLayer(front, 'back')).toEqual(forest)
  })
  it('lines a dropped picture up with the room when it is about as large or near its side', () => {
    expect(dropPicture([640, 200], [960, 540], [1280, 544])).toEqual([160, 0])
    expect(dropPicture([700, 200], [960, 540], [1280, 544])).toEqual([320, 0])
    expect(dropPicture([500, 200], [960, 540], [1280, 544])).toEqual([0, 0])
    expect(dropPicture([1200, 300], [200, 100], [1280, 544])).toEqual([1080, 250])
    expect(dropPicture([640, 200], [1400, 100], [1280, 544])).toEqual([-60, 150])
  })
})

it('같은 배경 두 장 중 고른 자리의 그림만 바꾸며 새 크기에 맞지 않는 잘라내기는 거절한다', () => {
  const source = { libraryId: 'lib', assetId: '11111111-1111-4111-8111-111111111111', name: '숲', exportVersion: 1 }
  const old: MapPicture = { ...forest, singleBackground: source, at: [-17, 22], layer: 'front', order: 2,
    lit: false, parallax: 1.6, repeat: 'x', crop: [10, 20, 300, 200] }
  const other = { ...forest, singleBackground: source, id: 'second', file: 'pictures/second.png' }
  const next = { ...forest, id: 'new', file: 'pictures/new.png', singleBackground: { ...source, exportVersion: 2 } }
  const before = [other, old]
  expect(replaceSingleBackground(before, old.id, next, { width: 310, height: 220 })).toEqual([
    other, { ...old, id: next.id, file: next.file, singleBackground: { ...next.singleBackground, slot: old.id } }
  ])
  expect(before[1].singleBackground?.exportVersion).toBe(1)
  expect(() => replaceSingleBackground(before, old.id, next, { width: 309, height: 220 })).toThrow('잘라')
  expect(() => replaceSingleBackground(before, old.id, other, image)).toThrow('새 판')
  expect(() => replaceSingleBackground(before, old.id, { ...next, singleBackground: { ...next.singleBackground, libraryId: 'else' } }, image)).toThrow('새 판')
})
