import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkPrereqsOf, declaredPrereqs, missingPrereqsMessage, PREREQS, prereqState, requirePrereqs } from '../fixtures/test-prereqs'
import { CAPTURE_DIRS, CAPTURE_FILES, captureDir, runName, runResults, startTestRun } from '../fixtures/test-run'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

// Built, so this file's own text declares nothing (a run reads every chosen file's declarations).
const declare = (args: string): string => `${'require'}Prereqs(${args})`
const need = requirePrereqs
const temp = (): string => mkdtempSync(join(tmpdir(), 'wb-test-prep-'))

describe('시험 준비물 (이슈 6)', () => {
  it('없는 Godot를 시작 전에 알리고, 건너뛰기를 허락한 것만 뺀다', () => {
    const env = { GODOT_BIN: '/nonexistent/Godot' }
    const message = missingPrereqsMessage(['godot', 'godot'], env)!
    expect(message).toContain('- godot: Godot 실행 파일 없음 (GODOT_BIN=/nonexistent/Godot). GODOT_BIN에 Godot 실행 파일 경로를 지정하세요.')
    expect(message).toContain('WB_TEST_SKIP_MISSING=godot')
    expect(message.match(/- godot:/g)).toHaveLength(1)
    expect(missingPrereqsMessage(['godot'], { ...env, WB_TEST_SKIP_MISSING: 'godot' })).toBeUndefined()
    expect(missingPrereqsMessage(['godot'], { ...env, WB_TEST_SKIP_MISSING: 'all' })).toBeUndefined()
  })

  it('requirePrereqs: 있으면 경로, 없으면 실패, 허락하면 undefined(그 시험이 이유를 달고 건너뜀)', () => {
    const godot = join(temp(), 'Godot')
    writeFileSync(godot, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    vi.stubEnv('GODOT_BIN', godot)
    expect(need('godot')).toEqual({ godot })
    vi.stubEnv('GODOT_BIN', '/nonexistent/Godot')
    expect(() => need('godot')).toThrow(/godot: Godot 실행 파일 없음/)
    vi.stubEnv('WB_TEST_SKIP_MISSING', 'godot')
    expect(need('godot')).toEqual({ godot: undefined })
  })

  it('PATH의 Godot를 찾으면 절대 경로를 돌려준다', () => {
    const dir = temp()
    const godot = join(dir, 'review-godot')
    writeFileSync(godot, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    expect(prereqState(['godot'], { GODOT_BIN: 'review-godot', PATH: dir }).values.godot).toBe(godot)
  })

  it('Godot 경로가 디렉터리나 실행할 수 없는 파일이면 준비물 없음이다', () => {
    const dir = temp()
    const file = join(dir, 'Godot')
    writeFileSync(file, 'not an executable')
    for (const path of [dir, file]) {
      expect(prereqState(['godot'], { GODOT_BIN: path }).blocking).toContain('- godot:')
      expect(prereqState(['godot'], { GODOT_BIN: path, WB_TEST_SKIP_MISSING: 'godot' }).skipped).toEqual(['godot'])
    }
  })

  it('Godot 경로는 GODOT_BIN 하나로 읽고, 옛 이름 WB_TEST_GODOT는 경고하고 쓴다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(PREREQS.godot.value({ GODOT_BIN: '/a', WB_TEST_GODOT: '/b' })).toBe('/a')
    expect(warn).not.toHaveBeenCalled()
    expect(PREREQS.godot.value({ WB_TEST_GODOT: '/b' })).toBe('/b')
    expect(warn).toHaveBeenCalledWith('WB_TEST_GODOT는 옛 이름입니다. Godot 경로는 GODOT_BIN에 지정하세요.')
  })

  it('Python은 그것을 선언한 시험 파일을 고를 때만 요구한다', () => {
    const dir = temp()
    const python = join(dir, 'python.test.ts')
    const plain = join(dir, 'plain.test.ts')
    writeFileSync(python, `${declare("'python'")}\n`)
    writeFileSync(plain, 'const x = 1\n')
    expect(() => checkPrereqsOf([python, plain], {})).toThrow(/- python: Pillow, NumPy, pytest가 든 Python 3\.10 이상 없음/)
    expect(() => checkPrereqsOf([plain], {})).not.toThrow()
    expect(() => checkPrereqsOf([python], { WB_TEST_SKIP_MISSING: 'python' })).not.toThrow()
  })

  it('고른 시험 파일들이 선언한 준비물만 모아 검사한다', () => {
    const dir = temp()
    const a = join(dir, 'a.test.ts')
    const b = join(dir, 'b.test.ts')
    writeFileSync(a, `const godot = ${declare("'godot'")}.godot ?? ''\n`)
    writeFileSync(b, 'const x = 1\n')
    expect(declaredPrereqs(readFileSync(a, 'utf8'))).toEqual(['godot'])
    expect(() => declaredPrereqs(declare("'gpu'"))).toThrow('알 수 없는 시험 준비물: gpu')
    expect(() => checkPrereqsOf([a, b], { GODOT_BIN: '/nonexistent/Godot' })).toThrow(/- godot:/)
    expect(() => checkPrereqsOf([b], { GODOT_BIN: '/nonexistent/Godot' })).not.toThrow()
  })
})

describe('시험 이름 선택과 실행 도구', () => {
  const cli = (args: string[], overrides: NodeJS.ProcessEnv = {}) => {
    const env = { ...process.env, ...overrides }
    delete env.WB_TEST_SKIP_MISSING
    if (overrides.WB_TEST_SKIP_MISSING) env.WB_TEST_SKIP_MISSING = overrides.WB_TEST_SKIP_MISSING
    return spawnSync(process.execPath, args, { env, encoding: 'utf8', timeout: 20_000 })
  }

  it('리포터를 바꿔도 고른 화면 시험에서 Godot 누락을 실패로 보여 준다', () => {
    const result = cli(['node_modules/@playwright/test/cli.js', 'test', 'tests/e2e/smoke.spec.ts', '--reporter=list',
      '--workers=1', '--max-failures=1'], { GODOT_BIN: join(temp(), 'missing-godot') })
    expect(result.status, result.stdout + result.stderr).toBe(1)
    expect(result.stdout + result.stderr).toContain('- godot:')
  })

  it('Vitest 이름 필터로 고르지 않은 파일의 준비물은 실행을 막지 않는다', () => {
    const args = ['node_modules/vitest/vitest.mjs', 'run', 'tests/unit/test-python.test.ts', 'tests/unit/room-editor.test.ts']
    const env = { GODOT_BIN: join(temp(), 'missing-godot') }
    const plain = cli([...args, '-t', 'tries PATH'], env)
    expect(plain.status, plain.stdout + plain.stderr).toBe(0)
    const chosen = cli([...args, '-t', 'keeps exit picture positions in Godot'], env)
    expect(chosen.status).toBe(1)
    expect(chosen.stdout + chosen.stderr).toContain('- godot:')
    const skipped = cli([...args, '-t', 'keeps exit picture positions in Godot'], { ...env, WB_TEST_SKIP_MISSING: 'godot' })
    expect(skipped.status, skipped.stdout + skipped.stderr).toBe(0)
  })

  it('잘못 지정한 Python도 Python을 선언한 시험에만 영향을 준다', () => {
    const args = ['node_modules/vitest/vitest.mjs', 'run', 'tests/unit/test-python.test.ts']
    const result = cli(args, { WB_TEST_PYTHON: join(temp(), 'missing-python') })
    expect(result.status, result.stdout + result.stderr).toBe(0)
  })
})

describe('실행별 캡처 폴더 (이슈 6)', () => {
  it('이름은 <시각>-<가지>-<임의>, 폴더에 쓸 수 없는 글자는 -로', () => {
    expect(runName(new Date(2026, 11, 21, 9, 5, 7), 'w100p/testprep', 'a1b2c3')).toBe('20261221-090507-w100p-testprep-a1b2c3')
  })

  it('같은 초에 같은 가지에서 시작한 두 실행도 다른 폴더를 쓴다', () => {
    const now = new Date(2026, 11, 21, 9, 5, 7)
    expect(runName(now, 'w100p/testprep')).not.toBe(runName(now, 'w100p/testprep'))
  })

  it('실행마다 캡처 폴더 아래 자기 폴더를 만들고, 다시 읽은 설정(워커)은 같은 폴더를 쓴다', () => {
    const base = temp()
    const first: NodeJS.ProcessEnv = { WB_SHOTS: base, WB_W2_SHOTS: join(base, 'w2') }
    expect(startTestRun(first, () => 'run-1')).toBe('run-1')
    expect(first.WB_SHOTS).toBe(join(base, 'run-1'))
    expect(existsSync(join(base, 'w2', 'run-1'))).toBe(true)
    const worker = { ...first }
    expect(startTestRun(worker, () => 'run-other')).toBe('run-1')
    const second: NodeJS.ProcessEnv = { WB_SHOTS: base }
    startTestRun(second, () => 'run-2')
    expect(readdirSync(base).sort()).toEqual(['run-1', 'run-2', 'w2'])
  })

  it('외부 실행 이름에 상위 경로가 있어도 결과 폴더를 벗어나지 않는다', () => {
    expect(runResults({ WB_TEST_RUN: '../..' })).toMatch(/^test-results[/\\][\w.-]+$/)
  })

  it('외부의 같은 이름을 받은 별도 실행도 캡처 폴더를 각각 만든다', () => {
    const base = temp()
    const inherited = { WB_TEST_RUN: 'review', WB_SHOTS: base }
    const first = startTestRun({ ...inherited }, () => 'run-one')
    const second = startTestRun({ ...inherited }, () => 'run-two')
    expect([first, second]).toEqual(['run-one', 'run-two'])
    expect(readdirSync(base).sort()).toEqual(['run-one', 'run-two'])
  })

  it('캡처 변수가 없으면 이번 실행의 결과 폴더 안에 쓴다', () => {
    const app = temp()
    const env: NodeJS.ProcessEnv = {}
    startTestRun(env, () => 'run-9')
    expect(captureDir('AIXEL_SHOTS', 'aixel-import-shots', app, env)).toBe(join(app, 'test-results', 'run-9', 'aixel-import-shots'))
    expect(existsSync(join(app, 'test-results', 'run-9', 'aixel-import-shots'))).toBe(true)
  })
})

describe('시험 파일 점검 (새 시험이 같은 문제로 돌아가지 않게)', () => {
  const files = (dir: string): string[] => readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f))
  const all = ['tests/e2e', 'tests/unit', 'tests/godot', 'tests/fixtures'].flatMap(files)
    .filter((file) => !file.endsWith('test-prep.test.ts'))
    .map((file) => ({ file, source: readFileSync(file, 'utf8') }))

  it('그림을 남기는 환경 변수는 모두 실행별 폴더 목록(또는 사람이 고른 한 파일 목록)에 있다', () => {
    const known = new Set<string>([...CAPTURE_DIRS, ...CAPTURE_FILES])
    const used = new Set(all.flatMap(({ source }) => [...source.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map(([, name]) => name)))
    const capture = [...used].filter((name) => /(?:^|_)(?:SHOTS?|CAPTURES|CAPS|RECORD)(?:_|$)/.test(name))
    expect(capture.filter((name) => !known.has(name))).toEqual([])
  })

  it('고정 임시 캡처 경로 대신 실행별 캡처 경로를 쓴다', () => {
    expect(all.filter(({ source }) => /\b(?:SHOTS|CAPTURES|CAPS)\s*=\s*['"]\/tmp\//.test(source)).map(({ file }) => file)).toEqual([])
  })

  it('준비물 누락을 개별 시험의 옛 Godot skip으로 숨기지 않는다', () => {
    expect(all.filter(({ source }) => /\.skip(?:If)?\(\s*!\s*(?:existsSync\()?\b(?:godot|GODOT|hasGodot)\b/.test(source))
      .map(({ file }) => file)).toEqual([])
  })

  it('Godot 경로와 옛 이름, 다른 세션의 임시 폴더를 시험 파일이 직접 쓰지 않는다', () => {
    const direct = all.filter(({ file }) => !file.endsWith('test-prereqs.ts'))
      .filter(({ source }) => /Godot_mono\.app|\bWB_TEST_GODOT\b|\/private\/tmp\//.test(source))
    expect(direct.map(({ file }) => file)).toEqual([])
  })

  it('Godot·등록 게임이 없으면 건너뛰거나 실패하는 시험은 그 준비물을 선언한다', () => {
    // registration-game-fixture checks the fixture itself, test-python the Python search (with stand-in Pythons).
    const missing = all.filter(({ file }) => !file.startsWith('tests/fixtures/') && !/(?:registration-game-fixture|test-python)\.test\.ts$/.test(file))
      .flatMap(({ file, source }) => {
        const declared = new Set<string>(declaredPrereqs(source))
        const needs: string[] = []
        if (/\.skip(?:If)?\(\s*[^'"`]*\b(?:godot|GODOT|hasGodot)\b/.test(source)) needs.push('godot')
        for (const [, game] of source.matchAll(/(?:copyRegistrationSnapshot|copyRegistrationGame|missingRegistrationGame)\('([a-z-]+)'/g)) needs.push(game)
        if (/\bregistrationGameMaterials\b/.test(source)) needs.push('ink-archive', 'ember-miner')
        for (const [, game] of source.matchAll(/copyV1RegistrationGame\('([a-z-]+)'/g)) needs.push(game)
        if (/process\.env\.GODOT_BIN\b/.test(source)) needs.push('godot')
        if (/name: 'ink-archive', commit:/.test(source)) needs.push('ink-archive', 'ember-miner')
        // Runs Python itself, or the map tools that need its picture tools.
        if (/\bexecFile(?:Sync)?\(\s*['"]python3['"]/.test(source)) needs.push('python')
        return [...new Set(needs)].filter((name) => !declared.has(name)).map((name) => `${file}: ${name}`)
      })
    expect(missing).toEqual([])
  })

  it('화면 시험은 준비물을 fixtures/e2e-prereqs로 선언한다(이름 필터로 고르지 않은 파일이 실행을 막지 않게)', () => {
    const direct = all.filter(({ file }) => file.endsWith('.spec.ts'))
      .filter(({ source }) => /import \{[^}]*\brequirePrereqs\b[^}]*\} from '\.\.\/fixtures\/test-prereqs'/.test(source))
    expect(direct.map(({ file }) => file)).toEqual([])
  })
})
