#!/usr/bin/env node
// Stand-in for `claude` / `codex` in tests (never the real CLIs). Plays the steps of $FAKE_AGENT_SCRIPT, a JSON array:
//   { "out": <object or text> }       one stdout line (objects are JSON-encoded, like stream-json / --json)
//   { "err": "text" }                 one stderr line
//   { "write": ["/abs/file", "text"] } writes a file (folders made)
//   { "wait": "/abs/file" }           waits until the file exists
//   { "waitInScope": "file" }          waits for a file in the run’s first editable folder
//   { "sleep": 100 }                  milliseconds
//   { "child": "/abs/pid-file" }      starts `sleep 600` in this process group and writes its pid
//   { "exit": 1 }                     ends with this code (default 0 after the last step)
// With $FAKE_AGENT_ARGS set, {args, cwd, pid, scope} is written there first (scope: $WB_AGENT_SCOPE).
// 설정's model lists ask `claude --help` and `codex debug models` (2026-11-17): those print a fixed answer and play
// nothing, so opening 설정 never acts as a run.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const asked = process.argv.slice(2).join(' ')
if (asked === '--help') {
  process.stdout.write("Options:\n  --model <model>   Model for the current session. Use an alias for the latest model (e.g.\n                    'fable', 'opus', or 'sonnet') or a model's full name.\n  --effort <level>  Effort level\n")
  process.exit(0)
}
if (asked === 'debug models') {
  process.stdout.write(`${JSON.stringify({ models: [{ slug: 'gpt-fake', display_name: 'GPT Fake', visibility: 'list' }, { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide' }] })}\n`)
  process.exit(0)
}

if (asked === 'models') {
  console.log('gemini-fake\tGemini Fake')
  process.exit(0)
}
if (process.argv[2] === '-p' && process.argv[3] === '/permissions') {
  const args = process.argv.slice(2)
  const file = args[args.indexOf('--settings') + 1]
  const settings = JSON.parse(readFileSync(file, 'utf8'))
  if (process.env.FAKE_AGY_PREFLIGHT) {
    writeFileSync(process.env.FAKE_AGY_PREFLIGHT, JSON.stringify({ args, cwd: process.cwd(), settings }))
  }
  for (const rule of settings.permissions.allow) console.log(`global\tallow\t${rule}`)
  if (process.env.FAKE_AGY_EXTRA_RULE) console.log(`project\tallow\t${process.env.FAKE_AGY_EXTRA_RULE}`)
  process.exit(0)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const parentPid = process.ppid
const children = new Set()
// A killed test host cannot run teardown, and the detached agent can wait at a gate indefinitely.
const watchParent = setInterval(() => {
  if (parentPid > 1 && process.ppid === parentPid) return
  for (const child of children) child.kill()
  process.exit(1)
}, 50)
watchParent.unref()

if (process.env.FAKE_AGENT_ARGS) writeFileSync(process.env.FAKE_AGENT_ARGS, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), pid: process.pid, scope: process.env.WB_AGENT_SCOPE ?? null }))
const steps = JSON.parse(readFileSync(process.env.FAKE_AGENT_SCRIPT, 'utf8'))

for (const step of steps) {
  if ('out' in step) process.stdout.write(`${typeof step.out === 'string' ? step.out : JSON.stringify(step.out)}\n`)
  if ('err' in step) process.stderr.write(`${step.err}\n`)
  if ('write' in step) {
    mkdirSync(dirname(step.write[0]), { recursive: true })
    writeFileSync(step.write[0], step.write[1])
  }
  if ('wait' in step) while (!existsSync(step.wait)) await sleep(50)
  if ('waitInScope' in step) {
    const { dirs: [dir] } = JSON.parse(process.env.WB_AGENT_SCOPE)
    const file = join(dir, step.waitInScope)
    while (!existsSync(file)) await sleep(50)
  }
  if ('sleep' in step) await sleep(step.sleep)
  if ('child' in step) {
    const child = spawn('sleep', ['600'], { stdio: 'ignore' })
    children.add(child)
    child.once('exit', () => children.delete(child))
    writeFileSync(step.child, String(child.pid))
  }
  if ('exit' in step) {
    process.exitCode = step.exit
    break
  }
}
