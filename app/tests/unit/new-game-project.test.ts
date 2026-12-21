import { expect, it, vi } from 'vitest'
import { newGameProject } from '../../src/main/config'

vi.mock('electron', () => ({ app: { getPath: vi.fn() } }))

it('turns on ETC2/ASTC import in a new game so a macOS export works', () => {
  const text = newGameProject('lake')
  expect(text).toContain('config/name="lake"\n')
  expect(text).toContain('[rendering]\nrenderer/rendering_method="gl_compatibility"\ntextures/vram_compression/import_etc2_astc=true\n')
})

it('sets up a native-size window for the managed pixel viewport in a new game', () => {
  const text = newGameProject('lake')
  expect(text).toContain('[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n')
  expect(text).toContain('window/size/window_width_override=1440\nwindow/size/window_height_override=810\n')
  expect(text).toContain('[workbench_pixel_screen]\nenabled=true\n')
})
