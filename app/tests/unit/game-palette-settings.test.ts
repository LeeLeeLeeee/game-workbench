import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { registerConfigIpc } from '../../src/main/config'
import { readSettings, writeJsonAtomic } from '../../src/main/workbench'
import { EVENTS } from '../../src/shared/ipc'
import type { WorkbenchApi } from '../../src/shared/contracts/api'

const ipc = vi.hoisted(() => ({
  getPath: vi.fn(),
  saveSettings: null as WorkbenchApi['saveSettings'] | null
}))

vi.mock('electron', () => ({ app: { getPath: ipc.getPath } }))
vi.mock('../../src/main/context', () => ({
  handle: (name: string, callback: WorkbenchApi['saveSettings']) => {
    if (name === 'saveSettings') ipc.saveSettings = callback
  }
}))

it('announces the first game palette after saving it, without waiting for a settings watcher', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-first-palette-'))
  ipc.getPath.mockReturnValue(dir)
  const emit = vi.fn(() => expect(readSettings(dir).palette).toBe('palettes/pixel-knights-24.gpl'))
  try {
    writeJsonAtomic(join(dir, 'config.json'), { games: [{ id: 'g1', path: dir, name: 'Game', godotPath: null }] })
    registerConfigIpc({ getWindow: () => null, emit }, { reviewCount: () => 0, activeTargets: () => [], waiting: () => null }, () => undefined,
      async () => { throw new Error('No game is added in this test.') })
    expect(ipc.saveSettings).not.toBeNull()
    const settings = { ...readSettings(dir), palette: 'palettes/pixel-knights-24.gpl' }
    ipc.saveSettings?.('g1', settings)
    expect(emit).toHaveBeenCalledExactlyOnceWith(EVENTS.changed, { gameId: 'g1', scope: 'settings' })
    ipc.saveSettings?.('g1', { ...settings, characterDir: 'characters' })
    expect(emit).toHaveBeenCalledTimes(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
