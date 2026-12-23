import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { displayRect, pictureAt, type DisplayRect } from '../../src/shared/display'
import { mapPictureFile, readMapPictures, roomPictureOrder } from '../../src/shared/maker/map'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const app = join(__dirname, '..', '..')
const godot = requirePrereqs('godot').godot ?? ''
type GodotPicture = DisplayRect & { id: string; filter: string; mipmaps: boolean; z: number }
const common = { width: 80, height: 40, at: [-3, 5], layer: 'back', order: 0 }
const pictures = [
  { ...common, id: 'pixel-still', parallax: 0, order: 3 },
  { ...common, id: 'half-steps', at: [0, 0], parallax: 0.5, order: 1 },
  { ...common, id: 'grounded' },
  { ...common, id: 'front', layer: 'front', display: 'smooth', resolution: 2.5, order: 2 },
  ...[1, 2, 2.5, 4].map((resolution, i) => ({
    ...common, id: `smooth-${i}`, display: 'smooth', resolution, parallax: 0.5, order: 1
  })),
  { ...common, id: 'bad-front', layer: 'front', parallax: 2.6 },
  { ...common, id: 'fast-front', layer: 'front', parallax: 1.3 },
  { ...common, id: 'bad-back', parallax: 1.3 },
  { ...common, id: 'bad-pixel', display: 'pixel', resolution: 2 },
  { ...common, id: 'bad-smooth', display: 'smooth', resolution: 16.5 },
  { ...common, id: 'bad-order', order: 4 },
  { ...common, id: 'bad-file', file: 'pictures/not-the-id.png' },
  { ...common, id: 'bad-display-type', display: 5 }
]
const cameras = [[0, 0], [5, -3], [-7, 9]]
const cases = ['side', 'quarter'].map((view) => ({ view, pictures, cameras }))

test('app picture rectangles, order and filters agree with the Godot room loader', async () => {

  const game = mkdtempSync(join(tmpdir(), 'wb-pictures-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Picture table"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/picture-table.gd'), join(game, 'picture-table.gd'))
    const input = join(game, 'input.json')
    writeFileSync(input, JSON.stringify({ cases }))
    const { stdout } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://picture-table.gd', '--', input],
      { timeout: 60_000, env: { ...process.env, XDG_DATA_HOME: game } })
    const line = stdout.split('\n').find((text) => text.startsWith('{"cases"'))
    expect(line, stdout).toBeTruthy()
    const results = (JSON.parse(line ?? '{}') as { cases: { problems: string[]; cameras: GodotPicture[][] }[] }).cases
    expect(results).toHaveLength(cases.length)
    const sorted = roomPictureOrder(pictures.flatMap(({ width, height, ...row }) => {
      const picture = readMapPictures([{ file: mapPictureFile(row.id), ...row }])?.[0]
      return picture ? [{ ...picture, width, height }] : []
    }))
    for (const [i, result] of results.entries()) {
      const { view } = cases[i]
      expect(result.problems, view).toHaveLength(pictures.length - sorted.length)
      expect(result.cameras, view).toHaveLength(cameras.length)
      for (const [c, [x, y]] of cameras.entries()) {
        const row = result.cameras[c]
        expect(row.map(({ id }) => id), view).toEqual(sorted.map(({ id }) => id))
        for (const [j, { width, height, ...picture }] of sorted.entries()) {
          const label = `${view} · ${picture.id} · camera (${x}, ${y})`
          const smooth = picture.display === 'smooth'
          expect(row[j], label).toMatchObject({
            filter: smooth ? 'linear' : 'nearest', mipmaps: smooth, z: picture.layer === 'back' ? -4 : 8
          })
          const position = pictureAt({ x: picture.at[0], y: picture.at[1] }, { x, y }, picture)
          const expected = displayRect({ width, height, resolution: picture.resolution, anchor: { x: 0, y: 0 } }, position)
          for (const field of ['x', 'y', 'width', 'height'] as const) {
            expect(Math.abs(row[j][field] - expected[field]), `${label} · ${field}`).toBeLessThanOrEqual(1e-6)
          }
        }
      }
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
