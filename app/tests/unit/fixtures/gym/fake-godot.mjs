#!/usr/bin/env node
// Stand-in for the Godot executable in runner tests. Records its argv to $FAKE_GODOT_LOG, then acts by
// FAKE_GODOT_MODE: result (write RunResult to --gym-out), error-before (stderr error, then result),
// error-after (result, then stderr error), error-late-chunk (result file first, then the error and `gym: result`
// on stderr, as a busy app reads them), none (no result), hang (never exits).
// Like the add-on, runs write `gym: frame <n>` and `gym: result` to stderr.
// --import creates .godot, then waits for FAKE_GODOT_IMPORT_RELEASE when set, or takes 200 ms.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const args = process.argv.slice(2)
appendFileSync(process.env.FAKE_GODOT_LOG, JSON.stringify(args) + '\n')
async function waitForRelease(release) {
  const deadline = Date.now() + 10_000
  while (!existsSync(release)) {
    if (Date.now() >= deadline) process.exit(1)
    await sleep(10)
  }
}
if (args.includes('--import')) {
  mkdirSync(join(args[args.indexOf('--path') + 1], '.godot'), { recursive: true })
  const release = process.env.FAKE_GODOT_IMPORT_RELEASE
  if (release) await waitForRelease(release)
  else await sleep(200)
  process.exit(0)
}
if (args.includes('-e') && process.env.FAKE_GODOT_EDITOR_RELEASE) {
  await waitForRelease(process.env.FAKE_GODOT_EDITOR_RELEASE)
  process.exit(0)
}
const out = args.find((a) => a.startsWith('--gym-out='))?.slice('--gym-out='.length)
const result = readFileSync(new URL('./run-fail.json', import.meta.url), 'utf8')
const err = "SCRIPT ERROR: Invalid get index 'velocity' (on base: 'Nil').\n   at: _physics_process (res://actors/hero.gd:42)\n"
const mode = process.env.FAKE_GODOT_MODE
if (mode === 'hang') {
  process.stderr.write('gym: frame 3\n')
  setInterval(() => {}, 1000)
}
if (mode === 'result') {
  process.stderr.write('gym: result\n')
  writeFileSync(out, result)
}
if (mode === 'error-before') {
  process.stderr.write('gym: frame 12\n' + err)
  await sleep(50)
  process.stderr.write('gym: result\n')
  writeFileSync(out, result)
}
if (mode === 'error-after') {
  process.stderr.write('gym: result\n')
  writeFileSync(out, result)
  await sleep(50)
  process.stderr.write(err)
}
if (mode === 'error-late-chunk') {
  writeFileSync(out, result)
  await sleep(50)
  process.stderr.write('gym: frame 98\n' + err + 'gym: result\n')
}
