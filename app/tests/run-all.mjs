import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../', import.meta.url))
const repo = fileURLToPath(new URL('../../', import.meta.url))
const reports = mkdtempSync(join(tmpdir(), 'wb-test-all-'))
const npm = process.env.npm_execpath
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const seconds = (start) => ((performance.now() - start) / 1000).toFixed(1)

function readVitest(path) {
  const report = readJson(path)
  return [report.numPassedTests, report.numFailedTests, report.numPendingTests + report.numTodoTests]
}

function readPlaywright(path) {
  const { stats, errors } = readJson(path)
  if (errors.length) console.error(`E2E 시험 밖 오류 ${errors.length}건`)
  return [stats.expected, stats.unexpected + stats.flaky, stats.skipped]
}

function readPytest(path) {
  // Python's standard XML parser can read pytest's built-in JUnit report.
  const report = spawnSync('python3', ['-c', `
import json, sys, xml.etree.ElementTree as ET
suite = ET.parse(sys.argv[1]).getroot().find('testsuite')
failed = int(suite.get('failures')) + int(suite.get('errors'))
skipped = int(suite.get('skipped'))
print(json.dumps([int(suite.get('tests')) - failed - skipped, failed, skipped]))
`, path], { encoding: 'utf8' })
  if (report.status !== 0) throw new Error(report.error?.message ?? report.stderr.trim())
  return JSON.parse(report.stdout)
}

function runSuite(name, excluded, command, args, options, report, readReport) {
  console.log(`\n=== ${name} ===`)
  const start = performance.now()
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  const duration = seconds(start)
  if (result.error) console.error(result.error.message)

  let counts = ['—', '—', '—']
  try {
    counts = readReport(report)
  } catch (error) {
    console.error(`${name} 결과 파일을 읽을 수 없습니다. ${error.message}`)
    process.exitCode = 1
  }
  if (result.status !== 0 || counts[1] > 0) process.exitCode = 1
  return {
    시험: name, 통과: counts[0], 실패: counts[1], 건너뜀: counts[2],
    '시간(초)': duration, 종료: result.status ?? result.signal ?? '실행 실패', 제외: excluded
  }
}

function vitest(name, excluded, command, reportName) {
  const report = join(reports, reportName)
  return runSuite(name, excluded, process.execPath, [
    npm, ...command, '--', '--exclude', excluded,
    '--reporter=default', '--reporter=json', `--outputFile.json=${report}`
  ], { cwd: app }, report, readVitest)
}

const start = performance.now()
try {
  const e2e = join(reports, 'e2e.json')
  const python = join(reports, 'pytest.xml')
  const results = [
    vitest('단위', 'tests/unit/gym-*.test.ts', ['test'], 'unit.json'),
    vitest('Godot', 'tests/godot/core-loop.test.ts', ['run', 'test:godot'], 'godot.json'),
    runSuite('E2E', 'gym:', process.execPath, [
      npm, 'run', 'test:e2e', '--', '--grep-invert', 'gym:', '--reporter=list,json'
    ], { cwd: app, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: e2e } }, e2e, readPlaywright),
    runSuite('Python', 'tools/gym', 'python3', [
      '-m', 'pytest', '-q', 'tools', '--ignore=tools/gym', `--junitxml=${python}`
    ], { cwd: repo }, python, readPytest)
  ]
  console.table(results)
  console.log(`전체 ${seconds(start)}초`)
} finally {
  rmSync(reports, { recursive: true, force: true })
}
