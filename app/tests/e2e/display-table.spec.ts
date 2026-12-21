import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { displayRect, readDisplay, type DisplayRect } from '../../src/shared/display'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const app = join(__dirname, '..', '..')
const godot = requirePrereqs('godot').godot ?? ''
type GodotRect = DisplayRect & { filter: string; mipmaps: boolean }

const MODES = [
  {}, { display: 'pixel', resolution: 1 }, { display: 'pixel', resolution: 2 },
  { display: 'smooth', resolution: 1 }, { display: 'smooth', resolution: 2 },
  { display: 'smooth', resolution: 2.5 }, { display: 'smooth', resolution: 4 },
  { display: 'smooth', resolution: 0.5 }, { display: 'smooth', resolution: 16.5 }
]
// Keep transformed edges representable at Godot float32 precision.
const SIZES = [{ width: 80, height: 40 }, { width: 160, height: 120 }]
const POINTS = [{ x: 0, y: 0 }, { x: 100.25, y: -50.75 }]
const CASES = MODES.flatMap((mode) => SIZES.flatMap((size) => [
  { x: 0, y: 0 }, { x: 20, y: 10 }, { x: size.width, y: size.height }
].flatMap((anchor) => POINTS.flatMap((at) => [1, 1.5].flatMap((scale) =>
  [false, true].map((flip) => ({ ...mode, ...size, anchor, at, scale, flip })))))))

test('app display rectangles and filters agree with Godot Sprite2D placements', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = mkdtempSync(join(tmpdir(), 'wb-display-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Display table"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/display-table.gd'), join(game, 'display-table.gd'))
    const input = join(game, 'input.json')
    writeFileSync(input, JSON.stringify({ cases: CASES }))
    const { stdout } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://display-table.gd', '--', input],
      { timeout: 60_000 })
    const line = stdout.split('\n').find((text) => text.startsWith('{"rects"'))
    expect(line, stdout).toBeTruthy()
    const { rects } = JSON.parse(line ?? '{}') as { rects: (GodotRect | null)[] }
    expect(rects).toHaveLength(CASES.length)
    for (const [i, row] of CASES.entries()) {
      const label = JSON.stringify(row)
      const problems: string[] = []
      const display = readDisplay(row, problems, 'case')
      const actual = rects[i]
      if (problems.length) {
        expect(actual, label).toBeNull()
        continue
      }
      expect(actual, label).not.toBeNull()
      const smooth = display.display === 'smooth'
      expect(actual?.filter, label).toBe(smooth ? 'linear' : 'nearest')
      expect(actual?.mipmaps, label).toBe(smooth)
      const expected = displayRect({ ...row, ...display }, row.at, row.scale, row.flip)
      for (const field of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs((actual?.[field] ?? Infinity) - expected[field]), `${label} · ${field}`).toBeLessThanOrEqual(1e-6)
      }
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
