import { describe, expect, it } from 'vitest'
import { quietGodotEnv } from '../../src/main/infra/quietGodot'

describe('quietGodotEnv', () => {
  const lib = () => '/tmp/quiet-godot.dylib'

  it('QUIET_WINDOW=1인 macOS에서는 Godot에 앞으로 오지 않게 하는 라이브러리를 붙입니다', () => {
    expect(quietGodotEnv({ QUIET_WINDOW: '1' }, 'darwin', lib)).toEqual({ DYLD_INSERT_LIBRARIES: '/tmp/quiet-godot.dylib', QUIET_GODOT_LIBRARY: '/tmp/quiet-godot.dylib' })
    expect(quietGodotEnv({ QUIET_WINDOW: '1', DYLD_INSERT_LIBRARIES: '/a.dylib' }, 'darwin', lib)).toEqual({ DYLD_INSERT_LIBRARIES: '/a.dylib:/tmp/quiet-godot.dylib', QUIET_GODOT_LIBRARY: '/tmp/quiet-godot.dylib' })
  })

  it('이미 붙어 있으면 다시 붙이지 않습니다', () => {
    const both = { QUIET_WINDOW: '1', DYLD_INSERT_LIBRARIES: '/tmp/quiet-godot.dylib', QUIET_GODOT_LIBRARY: '/tmp/quiet-godot.dylib' }
    expect(quietGodotEnv(both, 'darwin', lib)).toEqual({})
  })

  it('보호된 프로그램을 거쳐 DYLD가 지워졌으면 다시 붙입니다', () => {
    expect(quietGodotEnv({ QUIET_WINDOW: '1', QUIET_GODOT_LIBRARY: '/tmp/quiet-godot.dylib' }, 'darwin', lib)).toEqual({ DYLD_INSERT_LIBRARIES: '/tmp/quiet-godot.dylib', QUIET_GODOT_LIBRARY: '/tmp/quiet-godot.dylib' })
  })

  it('변수가 없거나, macOS가 아니거나, 라이브러리를 만들 수 없으면 아무것도 바꾸지 않습니다', () => {
    expect(quietGodotEnv({}, 'darwin', lib)).toEqual({})
    expect(quietGodotEnv({ QUIET_WINDOW: '1' }, 'linux', lib)).toEqual({})
    expect(quietGodotEnv({ QUIET_WINDOW: '1' }, 'darwin', () => null)).toEqual({})
  })
})
