import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getGameMake, saveCriteria, saveGameMake, saveSkeleton, sendToAgent } from '../../src/main/maker/usecases'
import { PNG } from 'pngjs'
import { evenCharacterHeight, validHumanHeight } from '../../src/shared/maker/kinds'
import { projectSide } from '../../src/shared/maker/projection'
import { scaleHeight, validateSkeleton } from '../../src/shared/maker/skeleton3d'
import type { SpecFile } from '../../src/shared/maker/files'
import { generateSkeleton, generateSkeletonAtHeight, type TemplateId } from '../../src/shared/maker/templates'

const NOW = '2026-11-27T01:00:00.000Z'
let game: string
let store: ReturnType<typeof createMakeStore>

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-character-height-'))
  store = createMakeStore(game)
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

function draft(char: string, template: TemplateId = 'human'): void {
  expect(createAsset(store, char, { kind: 'template', template }, NOW)).toEqual({ ok: true })
  expect(saveCriteria(store, char, {
    description: 'A library keeper.',
    palette: { file: null, colors: ['#221e31', '#e8cb87'] }
  })).toEqual({ ok: true })
}

function output(char: string) {
  const folder = join(game, 'art', 'make', char)
  const files = ['spec.json', 'skeleton.json', 'skeleton-ref.png', ...readdirSync(join(folder, 'requests')).sort().map((name) => `requests/${name}`)]
  return Object.fromEntries(files.map((name) => [name, createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')]))
}

it('preserves the skeleton and request bytes for a game without settings', () => {
  draft('library_keeper')
  expect(sendToAgent(store, 'library_keeper', NOW)).toEqual({ ok: true })
  expect(output('library_keeper')).toMatchInlineSnapshot(`
    {
      "requests/01-design.md": "8c2d3c7c2dbd27d2c30104591809746bcb2aa1619b73bb59f3282efe94858b85",
      "requests/02-pixel.md": "4ab32bf4beee4b1fe0e0c02696ba257dce2217753ef92d1415036d87dc5ad0ef",
      "requests/03-clean.md": "063b436d736fedb54088da7d7acd084a4ac3a9e4fee5f0c26caf2716e5121f73",
      "requests/04-touch.md": "7625345a83f28251fa64e4cdb9a596ec99775b7a4f35e02b4b8033886b06083f",
      "requests/05-joints.md": "568db743ae91e7961e0195242ec60d7d833b941946b3c6740e4857de64beebfb",
      "requests/06-parts.md": "0814a7fcc9417f8a627ba4f78288a2631cbc847d072de9baffdf0e33e592749e",
      "requests/manifest.json": "0ed739e86ef9a3aa2048045db43e9e150515c44f3d070430a963f620c8f15fec",
      "skeleton-ref.png": "9920fae6dcd78b953dbc067de93c839ea94ab9b6e52a1d99c830d7bc20616abe",
      "skeleton.json": "3832b384a5ed6b4bb0a052ce895697d1bfbc39342f13b248c033db74f9bab70f",
      "spec.json": "bc867cf285c3c789fbfe11cee9c9fae63bde17645c4d82567866965b5f73995f",
    }
  `)
})

it('preserves the skeleton and request bytes for quarter view without a height ratio', () => {
  expect(saveGameMake(store, 'quarter', 32)).toEqual({ ok: true })
  draft('library_keeper')
  expect(sendToAgent(store, 'library_keeper', NOW)).toEqual({ ok: true })
  expect(output('library_keeper')).toMatchInlineSnapshot(`
    {
      "requests/01-design.md": "657540fdbaf2bb757925d3c960432a99f3430e5d52dc0090eca233c388507eeb",
      "requests/02-pixel.md": "b6b01b65f70815924f30a74f2aa158048f6edf6b11c75f9452211b91b8fa6704",
      "requests/03-clean.md": "063b436d736fedb54088da7d7acd084a4ac3a9e4fee5f0c26caf2716e5121f73",
      "requests/04-touch.md": "86e68a9b0467a0628664ef1d15015a01e436d3077e503c17f0cbaef7d710e6a8",
      "requests/manifest.json": "1dbc2063a8d7af034adfdab8cd91c602b92a7f4ddec5abfb68a86a07bd87ccfa",
      "skeleton-ref.png": "4ae779f34cc6f031637eb4fed87ec999e8c88b224d781c0990b61bb8b3b7691e",
      "skeleton.json": "37065817cffb09c6980228e1da5d1188ed000a793c1651f11fa7bd33a92783ce",
      "spec.json": "ed52a05a1c5694fa3461a6544739033e633727e86618420af4fb534a7cc7c090",
    }
  `)
})

function written(char: string, file: string): Buffer {
  return readFileSync(join(game, 'art', 'make', char, file))
}

it.each([
  [32, 1.5, [48, 36, 72]],
  [16, 3, [48, 36, 72]],
  [22, 1.5, [34, 24, 50]]
])('applies the ratio at %ipx × %f to each new biped and rounds to even pixels', (tile, ratio, expected) => {
  expect(saveGameMake(store, 'quarter', tile, ratio)).toEqual({ ok: true })
  const templates = ['human', 'small', 'giant'] as const
  for (const [index, template] of templates.entries()) {
    draft(template, template)
    expect(sendToAgent(store, template, NOW)).toEqual({ ok: true })
    const { height, canvas } = JSON.parse(written(template, 'skeleton.json').toString())
    const spec: SpecFile = JSON.parse(written(template, 'spec.json').toString())
    expect(height).toBe(expected[index])
    expect(spec).toMatchObject({ skeleton: { from: { template, humanHeight: tile * ratio } } })
    const ref = PNG.sync.read(written(template, 'skeleton-ref.png'))
    expect(ref.width).toBeGreaterThanOrEqual(canvas[0])
    expect(ref.height).toBeGreaterThan(0)
    expect(written(template, 'requests/01-design.md').toString()).toContain('skeleton-ref.png')
    expect(written(template, 'requests/02-pixel.md').toString()).toContain('논리')
  }
})

it('keeps saved drafts fixed, allows an individual edit and restores template defaults when cleared', () => {
  expect(saveGameMake(store, 'side', 32, 1.5)).toEqual({ ok: true })
  draft('earlier')
  draft('earlier_spider', 'spider')
  const spec: SpecFile = JSON.parse(written('earlier', 'spec.json').toString())
  if (!('skeleton' in spec)) throw new Error('Expected a character draft')
  const before = written('earlier', 'spec.json')
  expect(saveGameMake(store, 'side', 32, 0.3).ok).toBe(false)
  expect(saveGameMake(store, 'side', 32, 0.25).ok).toBe(false)
  expect(saveGameMake(store, 'side', 32, 3.75).ok).toBe(false)
  expect(getGameMake(store).characterHeightRatio).toBe(1.5)
  expect(saveGameMake(store, 'side', 32, 2)).toEqual({ ok: true })
  expect(written('earlier', 'spec.json')).toEqual(before)
  const edited = scaleHeight(spec.skeleton, 40 / 48)
  if (!edited.ok) throw new Error(JSON.stringify(edited.problems))
  expect(saveSkeleton(store, 'earlier', edited.value)).toEqual({ ok: true })
  expect(sendToAgent(store, 'earlier', NOW)).toEqual({ ok: true })
  expect(JSON.parse(written('earlier', 'skeleton.json').toString()).height).toBe(40)
  expect(saveGameMake(store, 'side', 32, null)).toEqual({ ok: true })
  expect(getGameMake(store)).not.toHaveProperty('characterHeightRatio')
  draft('later')
  draft('later_spider', 'spider')
  expect(sendToAgent(store, 'later', NOW)).toEqual({ ok: true })
  expect(JSON.parse(written('later', 'skeleton.json').toString()).height).toBe(64)
  const earlierSpider = JSON.parse(written('earlier_spider', 'spec.json').toString())
  const laterSpider = JSON.parse(written('later_spider', 'spec.json').toString())
  expect(laterSpider.skeleton).toEqual(earlierSpider.skeleton)
})

it('keeps the projected heights exact and the skeletons usable throughout the settings range', () => {
  for (let humanHeight = 12; humanHeight <= 113.75; humanHeight += 0.25) {
    expect(validHumanHeight(humanHeight)).toBe(true)
    for (const [template, factor] of [['human', 1], ['small', 0.75], ['giant', 1.5]] as const) {
      const skeleton = generateSkeletonAtHeight(template, humanHeight)
      const label = `${template} at ${humanHeight}px`
      expect(projectSide(skeleton).height, label).toBe(evenCharacterHeight(humanHeight * factor))
      expect(validateSkeleton(skeleton), label).toMatchObject({ broken: [], notReady: [] })
    }
  }
})

it('uses the original biped geometry and pose when no custom height is configured', () => {
  for (const template of ['human', 'small', 'giant'] as const) {
    expect(generateSkeletonAtHeight(template, undefined)).toEqual(generateSkeleton(template))
  }
})
