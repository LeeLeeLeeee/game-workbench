import { beforeEach, expect, it, vi } from 'vitest'
import type { AssetEffect } from '../../src/shared/assetEffects'
import type { ChangedEvent } from '../../src/shared/types'
import { resetHooks, settleRender } from '../fixtures/react-hooks'

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns
}))
import { useAssetEffects } from '../../src/renderer/assets/effects/useAssetEffects'

const effect = (id: string): AssetEffect => ({ id, kind: 'shake' }) as unknown as AssetEffect
let file: AssetEffect[], reads: (() => void)[], listeners: Set<(event: ChangedEvent) => void>, asset = 0
const flush = async (): Promise<void> => { for (let n = 0; n < 20; n++) await Promise.resolve() }
const render = (): ReturnType<typeof useAssetEffects> => settleRender(() => useAssetEffects('g', `asset-${asset}`))
const shown = (): string[] => render().list('walk').map(({ id }) => id)

beforeEach(async () => {
  resetHooks(); reads = []; listeners = new Set(); file = [effect('a')]; asset++
  vi.stubGlobal('window', { wb: {
    // Reads the file as it is now; answers when the test says so.
    assetEffectsGet: () => { const targets = { walk: file }; return new Promise((resolve) => reads.push(() => resolve({ folder: '/f', problem: null, file: { targets } }))) },
    assetEffectsSave: async (_game: string, _asset: string, _target: string, list: AssetEffect[]) => { file = list; return { ok: true } },
    onChanged: (listener: (event: ChangedEvent) => void) => { listeners.add(listener); return () => listeners.delete(listener) }
  } })
  render()
  reads.shift()!()
  await flush()
  expect(shown()).toEqual(['a'])
})
const changedOutside = (): void => { for (const listener of listeners) listener({ gameId: 'g', scope: 'assetEffects' }) }

it('a read that began before an edit does not bring the old list back once the edit is saved', async () => {
  changedOutside()
  render().change('walk', [effect('a'), effect('b')])
  expect(await render().whenSaved('walk')).toBe(true)
  reads.shift()!()
  await flush()
  expect(shown()).toEqual(['a', 'b'])
  reads.shift()!()
  await flush()
  expect(shown()).toEqual(['a', 'b'])
})

it('an older read that answers last does not replace the newer one', async () => {
  changedOutside()
  file = [effect('c')]
  changedOutside()
  reads[1]()
  await flush()
  reads[0]()
  await flush()
  expect(shown()).toEqual(['c'])
})
