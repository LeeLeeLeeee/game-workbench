import { describe, expect, it } from 'vitest'
import type { EffectMaterialView } from '../../src/shared/assetEffects'
import { MaterialBook } from '../../src/renderer/assets/effects/materialBook'
import { materialStatus } from '../../src/renderer/assets/effects/materialStatus'
import { makeFailure } from '../../src/main/assets/effectMaterialView'

const view = (state: 'missing' | 'same' | 'different'): Extract<EffectMaterialView, { problem: null }> =>
  ({ state, resFolder: 'res://generated/asset-effects/character/bat/walk/', madeAt: null, files: state === 'missing' ? [] : ['effect.tres', 'effect.gdshader'], problem: null })

describe('MaterialBook (F2b P2-5: late answers)', () => {
  it('keeps a make in its own target: moving to attack does not show walk as being made, nor walk\'s answer', () => {
    const book = new MaterialBook()
    book.readDone('attack', book.startRead(), view('missing'))
    const make = book.startMake('walk')
    expect(book.entry('walk').making).toBe(true)
    expect(book.entry('attack')).toEqual({ view: view('missing'), making: false, failure: null, failureDetail: null })
    book.makeDone('walk', make, { ok: true, view: view('same') })
    expect(book.entry('attack').view).toEqual(view('missing'))
    expect(book.entry('walk')).toEqual({ view: view('same'), making: false, failure: null, failureDetail: null })
  })

  it('drops a make answer older than a read sent after it (effects changed while making)', () => {
    const book = new MaterialBook()
    const make = book.startMake('idle')
    const read = book.startRead()
    book.readDone('idle', read, view('different'))
    book.makeDone('idle', make, { ok: true, view: view('same') })
    expect(book.entry('idle')).toEqual({ view: view('different'), making: false, failure: null, failureDetail: null })
    // And an older read never covers a newer one.
    const older = book.startRead()
    const newer = book.startRead()
    book.readDone('idle', newer, view('same'))
    book.readDone('idle', older, view('missing'))
    expect(book.entry('idle').view).toEqual(view('same'))
  })

  it('keeps a failure through a read of the same files (the watcher\'s echo), not after they change or effects save (F2b P3-7)', () => {
    const book = new MaterialBook()
    book.readDone('idle', book.startRead(), view('different'))
    book.makeDone('idle', book.startMake('idle'), { ok: false, message: '폴더에 쓸 수 없습니다' }, 'shake 2px')
    expect(book.entry('idle').failure).toBe('폴더에 쓸 수 없습니다')
    book.effectsNow('idle', 'shake 2px')
    book.readDone('idle', book.startRead(), view('different'))
    expect(book.entry('idle').failure).toBe('폴더에 쓸 수 없습니다')
    // The save the make waited for read late: same files, other state; the failure stays.
    book.readDone('idle', book.startRead(), view('same'))
    expect(book.entry('idle').failure).toBe('폴더에 쓸 수 없습니다')
    book.readDone('idle', book.startRead(), { ...view('different'), files: ['effect.gdshader'] })
    expect(book.entry('idle').failure).toBeNull()
    book.makeDone('idle', book.startMake('idle'), { ok: false, message: '다시 실패' }, 'shake 2px')
    book.effectsNow('idle', 'shake 3px')
    expect(book.entry('idle').failure).toBeNull()
  })
})

describe('materialStatus (AssetFx-Export, F2b P3-6/7/8)', () => {
  const base = { label: 'idle', isCharacter: true, effects: 1, active: 1, making: false, failure: null, saveFailed: false }
  it('says what is true now before an earlier failure: nothing on with a material made', () => {
    const r = materialStatus({ ...base, active: 0, failure: '폴더에 쓸 수 없습니다', view: view('same') })
    expect(r.status).toEqual({ word: '머티리얼이 지금 효과와 다름', rest: '켠 효과 없음' })
    expect(r.canMake).toBe(false)
  })
  it('shows different and turns the button on when the state is different (one file left, or effects not saved yet)', () => {
    const r = materialStatus({ ...base, view: view('different') })
    expect(r.status.word).toBe('머티리얼이 지금 효과와 다름')
    expect(r.canMake).toBe(true)
  })
  it('keeps the button off while making, for a failed save, or when the same', () => {
    expect(materialStatus({ ...base, making: true, view: view('different') }).canMake).toBe(false)
    expect(materialStatus({ ...base, saveFailed: true, view: view('different') }).canMake).toBe(false)
    expect(materialStatus({ ...base, view: view('same') })).toEqual({ status: { word: '머티리얼 만들어짐', rest: '지금 효과와 같음 · Godot에서 idle 동작을 재생할 때 연결' }, canMake: false })
    expect(materialStatus({ ...base, failure: '실패', view: view('same') }).canMake).toBe(true)
  })
})

describe('makeFailure (lead, F3: plain words for common file errors)', () => {
  const fsError = (code: string, message: string): Error => Object.assign(new Error(message), { code })
  it('says common file errors plainly and keeps the original as detail', () => {
    const eacces = "EACCES: permission denied, mkdtemp '/game/generated/asset-effects/character/bat/walk/.effect-XXXXXX'"
    expect(makeFailure(fsError('EACCES', eacces))).toEqual({ message: '폴더에 쓸 수 없습니다', detail: eacces })
    expect(makeFailure(fsError('EPERM', 'EPERM: operation not permitted')).message).toBe('폴더에 쓸 수 없습니다')
    expect(makeFailure(fsError('EROFS', 'EROFS: read-only file system')).message).toBe('폴더에 쓸 수 없습니다')
    expect(makeFailure(fsError('ENOSPC', 'ENOSPC: no space left on device')).message).toBe('디스크 공간이 모자랍니다')
    // A code only in the words (an error wrapped in another).
    expect(makeFailure(new Error('셰이더 교체 실패 (Error: EACCES: permission denied)')).message).toBe('폴더에 쓸 수 없습니다')
  })
  it('leaves other reasons, and one naming the backup folder, as they are', () => {
    expect(makeFailure(new Error('켠 효과가 없습니다.'))).toEqual({ message: '켠 효과가 없습니다.' })
    const backup = '셰이더 교체 실패 (Error: EACCES). 머티리얼 복구 실패 (Error: EPERM). 백업 폴더: /game/generated/x/.effect-abc'
    expect(makeFailure(new Error(backup))).toEqual({ message: backup })
  })
})
