import { describe, expect, it } from 'vitest'
import { quietWindow } from '../../src/main/quietWindow'

describe('quietWindow', () => {
  it('QUIET_WINDOW=1이면 Dock에 안 나오고 창을 투명하게 만듭니다', () => {
    expect(quietWindow({ QUIET_WINDOW: '1' })).toEqual({ quiet: true, activationPolicy: 'accessory', windowOptions: { show: false, opacity: 0 } })
  })

  it('변수가 없거나 1이 아니면 지금처럼 띄웁니다', () => {
    for (const env of [{}, { QUIET_WINDOW: '0' }, { QUIET_WINDOW: '' }]) {
      expect(quietWindow(env)).toEqual({ quiet: false, activationPolicy: null, windowOptions: {} })
    }
  })
})
