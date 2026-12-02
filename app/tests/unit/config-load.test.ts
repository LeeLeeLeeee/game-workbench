import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => h.dir }, dialog: {}, shell: {}, ipcMain: { handle: vi.fn() } }))
let file: string

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'wb-config-load-'))
  file = join(h.dir, 'config.json')
  vi.resetModules()
})
afterEach(() => rmSync(h.dir, { recursive: true, force: true }))

it('starts with defaults for a malformed game list and preserves the original settings', async () => {
  const original = '{"games":{}}'
  writeFileSync(file, original)
  const { configLoadWarning, loadConfig } = await import('../../src/main/config')
  expect(loadConfig().games).toEqual([])
  const backup = readdirSync(h.dir).find((entry) => entry.startsWith('config.json.broken-'))!
  expect(backup).toBeDefined()
  expect(readFileSync(join(h.dir, backup), 'utf8')).toBe(original)
  expect(configLoadWarning()).toContain(backup)
})

it('keeps valid games and fields alongside malformed settings', async () => {
  const valid = { id: 'mine', path: '/game', name: 'Mine' }
  writeFileSync(file, JSON.stringify({ games: [null, valid, { id: 'bad', path: 3, name: 'Bad' }],
    last: { gameId: 'mine', tab: 'gym', item: 12 } }))
  const { configLoadWarning, loadConfig } = await import('../../src/main/config')
  const expected = { games: [{ ...valid, godotPath: null }], last: { gameId: 'mine', tab: 'gym', item: null } }
  expect(loadConfig()).toMatchObject(expected)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject(expected)
  expect(configLoadWarning()).toContain('games[0], games[2], last.item')
})

it('leaves an unreadable configuration where it was', async () => {
  mkdirSync(file)
  const { loadConfig } = await import('../../src/main/config')
  expect(loadConfig().games).toEqual([])
  expect(readdirSync(h.dir)).toEqual(['config.json'])
})

it('preserves the original when JSON parsing fails', async () => {
  writeFileSync(file, '{')
  const { loadConfig } = await import('../../src/main/config')
  expect(loadConfig().games).toEqual([])
  const backup = readdirSync(h.dir).find((entry) => entry.startsWith('config.json.broken-'))!
  expect(backup).toBeDefined()
  expect(readFileSync(join(h.dir, backup), 'utf8')).toBe('{')
})
