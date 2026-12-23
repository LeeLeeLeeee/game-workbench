import { contextBridge, ipcRenderer } from 'electron'
import { expect, it, vi } from 'vitest'
import type { WorkbenchApi } from '../../src/shared/contracts/api'
import { IPC } from '../../src/shared/ipc'

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), sendSync: vi.fn(), on: vi.fn(), removeListener: vi.fn() }
}))

it('exposes a method for every IPC name, and the events', async () => {
  await import('../../src/preload')
  const [key, api] = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0] as [string, WorkbenchApi]
  expect(key).toBe('wb')
  expect(Object.keys(api)).toEqual(expect.arrayContaining(Object.keys(IPC)))

  await api.saveSkillChecks('game', 'skill', { version: 1, cases: [] })
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:save-skill-checks', 'game', 'skill', { version: 1, cases: [] })
  await api.migrationConfirmOriginal('game')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:migration-confirm-original', 'game')
  await api.exportGame('game', { enableEtc2: true, withoutJson: false })
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:export-game', 'game', { enableEtc2: true, withoutJson: false })
  await api.getGameExportState('game')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:get-game-export-state', 'game')
  await api.cancelGameExport('game')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('wb:cancel-game-export', 'game')
  api.motionNameRules()
  expect(ipcRenderer.sendSync).toHaveBeenCalledWith(IPC.motionNameRules)
  const unsubscribe = api.onChanged(vi.fn())
  const [channel, listener] = vi.mocked(ipcRenderer.on).mock.calls[0]
  expect(channel).toBe('wb:changed')
  unsubscribe()
  expect(ipcRenderer.removeListener).toHaveBeenCalledWith(channel, listener)
  api.onGameExportChanged(vi.fn())
  expect(ipcRenderer.on).toHaveBeenLastCalledWith('wb:game-export-changed', expect.any(Function))
  api.onGodotImportWait(vi.fn())
  expect(ipcRenderer.on).toHaveBeenLastCalledWith('wb:godot-import-wait', expect.any(Function))
})
