import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { PYTHON_FIX, PYTHON_REQUIREMENT, useTestPython } from './fixtures/test-python.mjs'

const app = fileURLToPath(new URL('../', import.meta.url))
const repo = fileURLToPath(new URL('../../', import.meta.url))
const npm = process.env.npm_execpath
const minute = 60_000
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const seconds = (start) => ((performance.now() - start) / 1000).toFixed(1)
const exclusions = {
  unit: 'tests/unit/gym-*.test.ts',
  godot: 'tests/godot/gym-*.test.ts',
  e2e: 'gym:',
  python: 'tools/gym'
}

function readVitest(path) {
  const report = readJson(path)
  return [report.numPassedTests, report.numFailedTests, report.numPendingTests + report.numTodoTests]
}

function readPlaywright(path) {
  const { stats, errors } = readJson(path)
  if (errors.length) console.error(`E2E 시험 밖 오류 ${errors.length}건`)
  return [stats.expected, stats.unexpected + stats.flaky, stats.skipped]
}

function readPytest(python, path) {
  // Python's standard XML parser can read pytest's built-in JUnit report.
  const report = spawnSync(python, ['-c', `
import json, sys, xml.etree.ElementTree as ET
suite = ET.parse(sys.argv[1]).getroot().find('testsuite')
failed = int(suite.get('failures')) + int(suite.get('errors'))
skipped = int(suite.get('skipped'))
print(json.dumps([int(suite.get('tests')) - failed - skipped, failed, skipped]))
`, path], { encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' })
  if (report.status !== 0) throw new Error(report.error?.message ?? report.stderr.trim())
  return JSON.parse(report.stdout)
}

function stopStage(child, signal = 'SIGKILL') {
  if (!child.pid) return
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', timeout: 5000 })
    if (result.status !== 0) child.kill('SIGKILL')
    return
  }

  try {
    process.kill(-child.pid, signal)
  } catch (error) {
    if (error.code === 'ESRCH') return
    console.error(error.message)
    child.kill(signal)
  }
}

async function stopTimedOutStage(name, child) {
  if (name === 'E2E' && process.platform !== 'win32') {
    // Playwright needs time to close Electron, which runs in a separate group.
    stopStage(child, 'SIGTERM')
    await delay(2000)
  }
  stopStage(child)
}

export async function runSuite(name, excluded, command, args, options, report, readReport, timeoutMs) {
  console.log(`\n=== ${name} ===`)
  const start = performance.now()
  const stdio = name === 'Python' ? ['inherit', 'pipe', 'inherit'] : 'inherit'
  const child = spawn(command, args, { stdio, ...options, detached: process.platform !== 'win32' })
  let lastPythonTest
  let pending = ''
  if (name === 'Python') child.stdout?.setEncoding('utf8').on('data', (chunk) => {
    process.stdout.write(chunk)
    const lines = (pending + chunk).split('\n')
    pending = lines.pop() ?? ''
    // Pytest prints the node ID and a space before test setup runs.
    for (const line of [...lines, pending]) {
      const test = /^(\S+\.py::.+?)(?:\s+(?:PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\b|\s+$)/u.exec(line)
      if (test) lastPythonTest = test[1]
    }
  })
  let shutdown
  const timer = setTimeout(() => {
    console.error(`\n${name} 시험 시간 제한 초과 (${timeoutMs}ms)${lastPythonTest ? `: ${lastPythonTest}` : ''}`)
    shutdown = stopTimedOutStage(name, child)
  }, timeoutMs)
  const result = await new Promise((resolve, reject) => {
    const interrupt = (signal) => {
      stopStage(child)
      process.exitCode = signal === 'SIGINT' ? 130 : 143
      reject(new Error(`${name} 시험 중단 (${signal})`))
    }
    process.once('SIGINT', interrupt)
    process.once('SIGTERM', interrupt)
    const finish = (result) => {
      clearTimeout(timer)
      process.off('SIGINT', interrupt)
      process.off('SIGTERM', interrupt)
      resolve(result)
    }
    child.once('error', (error) => finish({ error }))
    child.once('exit', (status, signal) => finish({ status, signal }))
  })
  const timedOut = Boolean(shutdown)
  await shutdown
  const duration = seconds(start)
  console.log(`${name} ${duration}초`)
  if (result.error) console.error(result.error.message)

  let counts = ['—', '—', '—']
  if (!timedOut) {
    try {
      counts = readReport(report)
    } catch (error) {
      console.error(`${name} 결과 파일을 읽을 수 없습니다. ${error.message}`)
      process.exitCode = 1
    }
  }
  if (timedOut || result.status !== 0 || counts[1] > 0) process.exitCode = 1
  return {
    시험: name, 통과: counts[0], 실패: counts[1], 건너뜀: counts[2],
    '시간(초)': duration, 종료: timedOut ? '시간 제한 초과' : (result.status ?? result.signal ?? '실행 실패'), 제외: excluded
  }
}

function vitest(reports, name, excluded, command, reportName, timeoutMs) {
  const report = join(reports, reportName)
  return runSuite(name, excluded, process.execPath, [
    npm, ...command, '--', '--exclude', excluded,
    '--reporter=default', '--reporter=json', `--outputFile.json=${report}`
  ], { cwd: app }, report, readVitest, timeoutMs)
}

async function pythonSuite(report) {
  const python = useTestPython()
  if (python) {
    return runSuite('Python', exclusions.python, python, [
      '-u', '-m', 'pytest', '-v', '--color=no', 'tools', `--ignore=${exclusions.python}`, `--junitxml=${report}`
    ], { cwd: repo }, report, path => readPytest(python, path), 10 * minute)
  }
  const maySkip = (process.env.WB_TEST_SKIP_MISSING ?? '').split(',').map(name => name.trim())
    .some(name => name === 'all' || name === 'python')
  const configured = process.env.WB_TEST_PYTHON_UNAVAILABLE
  console.log('\n=== Python ===')
  if (maySkip) {
    console.log('시험 준비물 없음(python), WB_TEST_SKIP_MISSING으로 건너뜀')
  } else {
    console.error(`- python: ${PYTHON_REQUIREMENT} 없음${configured ? ` (WB_TEST_PYTHON=${configured})` : ''}. ${PYTHON_FIX}`)
    process.exitCode = 1
  }
  return {
    시험: 'Python', 통과: '—', 실패: '—', 건너뜀: '—', '시간(초)': '0.0',
    종료: maySkip ? '건너뜀' : '준비물 없음', 제외: exclusions.python
  }
}

async function main() {
  const reports = mkdtempSync(join(tmpdir(), 'wb-test-all-'))
  const start = performance.now()
  try {
    const e2e = join(reports, 'e2e.json')
    const python = join(reports, 'pytest.xml')
    console.log('실행 범위')
    console.log(`단위 tests/unit · 제외 ${exclusions.unit}`)
    console.log(`Godot tests/godot · 제외 ${exclusions.godot}`)
    console.log(`E2E tests/e2e · 제목에서 제외 ${exclusions.e2e}`)
    console.log(`Python tools · 제외 ${exclusions.python}`)
    const results = [
      await vitest(reports, '단위', exclusions.unit, ['test'], 'unit.json', 10 * minute),
      await vitest(reports, 'Godot', exclusions.godot, ['run', 'test:godot'], 'godot.json', 10 * minute),
      await runSuite('E2E', exclusions.e2e, process.execPath, [
        npm, 'run', 'test:e2e', '--', '--grep-invert', exclusions.e2e, '--reporter=list,json'
      ], { cwd: app, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: e2e } }, e2e, readPlaywright, 30 * minute),
      await pythonSuite(python)
    ]
    console.table(results)
    console.log(`전체 ${seconds(start)}초`)
  } finally {
    rmSync(reports, { recursive: true, force: true })
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => {
    console.error(error.message)
    process.exitCode ||= 1
  })
}
