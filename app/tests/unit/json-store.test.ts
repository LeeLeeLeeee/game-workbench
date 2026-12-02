import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { writeJsonAtomic } from '../../src/main/infra/jsonStore'

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, renameSync: vi.fn(fs.renameSync) }
})

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'wb-json-store-')) })
afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

it('uses a different temporary path for each write at the same time', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const file = join(root, 'data.json')
  writeJsonAtomic(file, { count: 1 })
  writeJsonAtomic(file, { count: 2 })
  const [first, second] = vi.mocked(renameSync).mock.calls
  expect(first[0]).not.toBe(second[0])
  expect(readdirSync(root)).toEqual(['data.json'])
  expect(readFileSync(file, 'utf8')).toBe('{\n  "count": 2\n}\n')
})

it('removes its temporary file when replacement fails', () => {
  const file = join(root, 'data.json')
  mkdirSync(file)
  expect(() => writeJsonAtomic(file, { count: 1 })).toThrow()
  expect(readdirSync(root)).toEqual(['data.json'])
})
