import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMakerView } from '../../src/renderer/assets/home/AssetPage'
import type { MakerView } from '../../src/shared/types'
import { renderOnce, resetHooks } from '../fixtures/react-hooks'

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns
}))
vi.mock('../../src/renderer/assets/maker/Progress', () => ({ Progress: () => null }))
vi.mock('../../src/renderer/assets/maker/MakerActions', () => ({ MakerActions: () => null }))
vi.mock('../../src/renderer/assets/maker/kindScreens', () => ({ screenOf: () => null }))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Icon: 'i' }))
const requests: ((value: MakerView | null) => void)[] = []
let changed: () => void
const render = () => renderOnce(() => useMakerView('g', 'potion'))
const view = (displayName: string) => ({ displayName } as MakerView)
beforeEach(() => {
  resetHooks(); requests.length = 0
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), wb: {
    makerGet: () => new Promise<MakerView | null>((resolve) => requests.push(resolve)),
    onChanged: (cb: (event: { gameId: string; scope: string }) => void) => { changed = () => cb({ gameId: 'g', scope: 'maker' }); return () => undefined }
  } })
})
afterEach(() => vi.unstubAllGlobals())
describe('asset detail refresh ordering', () => {
  it('does not let a slower previous read replace the newer status', async () => {
    render(); changed()
    expect(requests).toHaveLength(2)
    requests[1](view('새 결과: 내 차례')); await Promise.resolve()
    expect(render().view?.displayName).toBe('새 결과: 내 차례')
    requests[0](view('이전 결과: 작업 중')); await Promise.resolve()
    expect(render().view?.displayName).toBe('새 결과: 내 차례')
  })
})
