import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { labDelete, labList, labSave } from '../../src/main/gym/lab'
import { DEFAULT_A, DEFAULT_B } from '../../src/renderer/gym/effects'
import type { LabDraft } from '../../src/shared/lab'

let game: string
beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-lab-store-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

const draft: LabDraft = {
  name: '두 이펙트', memo: '첫 메모', pick: 'B', A: DEFAULT_A, B: DEFAULT_B, scene: 'hit',
  attacker: { name: 'knight', motion: 'attack', facesLeft: false },
  target: { name: 'bat', motion: 'idle', facesLeft: true },
  hitFrame: 2, seed: 3, savedAt: '2026-12-03T03:00:00.000Z', equip: { attacker: 'pickaxe' }
}
const entry = { ...draft, extra: { version: 2 }, id: 'lab-' + createHash('sha256').update(draft.name + draft.savedAt).digest('hex').slice(0, 12), version: 1 }

it('saves one file per experiment and keeps the original bytes when the same ID arrives again', () => {
  expect(labList(game)).toEqual({ entries: [], problems: [] })
  expect(labSave(game, entry)).toEqual({ ok: true, id: entry.id })
  const dir = join(game, 'gym/lab')
  const file = join(dir, entry.id + '.json')
  const before = readFileSync(file, 'utf8')
  expect(labSave(game, { ...entry, memo: '다른 메모' })).toEqual({ ok: true, id: entry.id })
  expect(readFileSync(file, 'utf8')).toBe(before)
  expect(readdirSync(dir).sort()).toEqual(['.gdignore', entry.id + '.json'])
  expect(labSave(game, { ...draft, savedAt: '2026-12-04T03:00:00.000Z' }).ok).toBe(true)
  expect(labList(game).entries).toMatchObject([{ savedAt: '2026-12-04T03:00:00.000Z' }, entry])
})

it('lists healthy experiments alongside damaged files and sends only the selected file to trash', async () => {
  expect(labSave(game, draft).ok).toBe(true)
  const broken = join(game, 'gym/lab/lab-000000000000.json')
  writeFileSync(broken, '{')
  expect(labList(game)).toEqual({
    entries: [{ ...draft, version: 1, id: entry.id }],
    problems: [expect.stringContaining('lab-000000000000.json')]
  })
  const trash = vi.fn(async (path: string) => rmSync(path))
  expect(await labDelete(game, '../outside', trash)).toMatchObject({ ok: false })
  expect(trash).not.toHaveBeenCalled()
  expect(await labDelete(game, entry.id, trash)).toEqual({ ok: true })
  expect(trash).toHaveBeenCalledWith(join(game, 'gym/lab', entry.id + '.json'))
  expect(existsSync(broken)).toBe(true)
})
