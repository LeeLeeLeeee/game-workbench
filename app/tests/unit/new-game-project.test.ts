import { expect, it, vi } from 'vitest'
import { newGameProject } from '../../src/main/config'

vi.mock('electron', () => ({ app: { getPath: vi.fn() } }))

it('turns on ETC2/ASTC import in a new game so a macOS export works', () => {
  const text = newGameProject('lake')
  expect(text).toContain('config/name="lake"\n')
  expect(text).toContain('[rendering]\nrenderer/rendering_method="gl_compatibility"\ntextures/vram_compression/import_etc2_astc=true\n')
})
