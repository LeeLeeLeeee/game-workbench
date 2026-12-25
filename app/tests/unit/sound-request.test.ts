import { afterEach, describe, expect, it, vi } from 'vitest'
import { changeMaking, dropTakes, generateTakes, soundMaking } from '../../src/renderer/assets/sound/soundMaking'
import { MAX_SECONDS, newSoundRequest, SOUND_KINDS, soundRequestProblem, soundRequestText, withKind } from '../../src/shared/soundRequest'

const request = { ...newSoundRequest(), description: '  톱니를 줍는 딸깍 소리 ' }

describe('소리 만들기 request', () => {
  it('needs a description and a length one Sound call can make', () => {
    expect(soundRequestProblem(newSoundRequest())).toBe('어떤 소리인지 적어 주세요')
    expect(soundRequestProblem(request)).toBeNull()
    for (const seconds of ['', '0', '-1', 'abc', String(MAX_SECONDS + 1)]) expect(soundRequestProblem({ ...request, seconds }), seconds).toContain('길이')
    for (const seconds of ['0.1', '1.5', String(MAX_SECONDS)]) expect(soundRequestProblem({ ...request, seconds }), seconds).toBeNull()
  })

  it('changes the length with the kind only while it is the kind’s own', () => {
    expect(withKind(request, 'music').seconds).toBe('60')
    expect(withKind({ ...request, seconds: '2.5' }, 'music').seconds).toBe('2.5')
  })

  it.each(SOUND_KINDS)('writes the plugin, what to make and where the files go: $label', ({ id, label, rules }) => {
    const text = soundRequestText({ ...request, kind: id, seconds: '12.34', takes: 2 })
    expect(text).toContain(`generate-audio 스킬로 게임 ${label}을`)
    expect(text).toContain('다른 방법으로 대신 만들지 말고')
    expect(text).toContain('소리: 톱니를 줍는 딸깍 소리\n길이: 12.3초\n개수: 2개 (')
    for (const rule of rules) expect(text).toContain(rule)
    expect(text).toContain(`${id}-1.wav`)
    expect(text).toContain('게임 폴더에는 넣지 마세요')
  })

  it('does not ask one take to differ from others', () => {
    expect(soundRequestText({ ...request, takes: 1 })).toContain('개수: 1개\n')
  })
})

describe('Codex로 생성', () => {
  afterEach(() => vi.unstubAllGlobals())
  const file = { name: 'effect-1.wav', bytes: new Uint8Array([1]) }

  it('asks once while it works, and keeps the files for the game that asked', async () => {
    let finish: (value: unknown) => void = () => undefined
    const generateSound = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    vi.stubGlobal('window', { wb: { generateSound } })
    changeMaking('a', { request })
    const first = generateTakes('a')
    await generateTakes('a')
    expect(generateSound.mock.calls).toEqual([['a', { kind: 'effect', description: '톱니를 줍는 딸깍 소리', seconds: '1', takes: 1 }]])
    expect(soundMaking('a').since).not.toBeNull()
    finish({ ok: true, files: [file] })
    await first
    expect(soundMaking('a')).toMatchObject({ since: null, problem: null, takes: [{ file }] })
    expect(soundMaking('b').takes).toEqual([])
    dropTakes('a', soundMaking('a').takes.map(({ id }) => id))
    expect(soundMaking('a').takes).toEqual([])
  })

  it('keeps the partial result available and says how many arrived', async () => {
    vi.stubGlobal('window', { wb: { generateSound: async () => ({ ok: true, files: [file] }) } })
    changeMaking('partial', { request: { ...request, takes: 2 } })
    await generateTakes('partial')
    expect(soundMaking('partial')).toMatchObject({ problem: null, notice: expect.stringContaining('2개 중 1개'), takes: [{ file }] })
  })

  it('says why nothing came, and can be asked again', async () => {
    const generateSound = vi.fn().mockResolvedValueOnce({ ok: false, message: 'Sound 플러그인 없음' })
      .mockResolvedValueOnce({ ok: true, files: [] }).mockRejectedValueOnce(new Error('끊김')).mockResolvedValueOnce({ ok: true, files: [file] })
    vi.stubGlobal('window', { wb: { generateSound } })
    for (const problem of ['Sound 플러그인 없음', '받은 소리 파일이 없습니다', '끊김', null]) {
      await generateTakes('c')
      expect(soundMaking('c')).toMatchObject({ since: null, problem })
    }
    expect(soundMaking('c').takes).toHaveLength(1)
  })
})
