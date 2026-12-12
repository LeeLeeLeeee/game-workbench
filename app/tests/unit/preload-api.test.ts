import { contextBridge, ipcRenderer } from 'electron'
import { expect, it, vi } from 'vitest'
import type { WorkbenchApi } from '../../src/shared/contracts/api'

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() }
}))

it('exposes the same invoke and event methods under the domain and flat names', async () => {
  await import('../../src/preload')
  const [key, api] = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0] as [string, WorkbenchApi]
  expect(key).toBe('wb')
  for (const domain of [api.config, api.assets, api.maker, api.gym, api.agents, api.events]) {
    expect(Object.keys(domain).length).toBeGreaterThan(0)
    for (const [name, method] of Object.entries(domain)) {
      expect(api).toHaveProperty(name, method)
    }
  }

  await api.gym.saveSkillChecks('game', 'skill', { version: 1, cases: [] })
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:save-skill-checks', 'game', 'skill', { version: 1, cases: [] })
  await api.migrationConfirmOriginal('game')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:migration-confirm-original', 'game')
  await api.config.exportGame('game', { enableEtc2: true, withoutJson: false })
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:export-game', 'game', { enableEtc2: true, withoutJson: false })
  await api.config.getGameExportState('game')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:get-game-export-state', 'game')
  await api.config.cancelGameExport('game')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:cancel-game-export', 'game')
  const unsubscribe = api.events.onChanged(vi.fn())
  const [channel, listener] = vi.mocked(ipcRenderer.on).mock.calls[0]
  expect(channel).toBe('wb:changed')
  unsubscribe()
  expect(ipcRenderer.removeListener).toHaveBeenCalledWith(channel, listener)
  api.events.onGameExportChanged(vi.fn())
  expect(ipcRenderer.on).toHaveBeenLastCalledWith('wb:game-export-changed', expect.any(Function))
  api.events.onGodotImportWait(vi.fn())
  expect(ipcRenderer.on).toHaveBeenLastCalledWith('wb:godot-import-wait', expect.any(Function))
})
