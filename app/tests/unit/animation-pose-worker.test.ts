import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findPosePython } from '../../src/main/agents/executable'
import { PoseWorker } from '../../src/main/assets/poseWorker'
import { poseHandles } from '../../src/renderer/assets/animationPoseGeometry'

const scripts = {
  normal: `
    const lines = require('node:readline').createInterface({ input: process.stdin })
    lines.on('line', row => {
      const request = JSON.parse(row)
      const value = request.op === 'load' ? 'loaded' : request.pose.frame
      setTimeout(() => console.log(JSON.stringify({ id: request.id, value })), value === 1 ? 40 : 0)
    })
  `,
  stalled: `
    process.stdin.resume()
    setInterval(() => {}, 1000)
  `
}
let worker: PoseWorker
let children: ChildProcessWithoutNullStreams[] = []
const start = (script: keyof typeof scripts) => {
  const child = spawn(process.execPath, ['-e', scripts[script]])
  children.push(child)
  return child
}

afterEach(() => {
  worker?.close()
  children = []
})

describe('animation pose worker', () => {
  it('skips a Python without the preview packages and uses the absolute interpreter behind a shim', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-pose-python-'))
    try {
      const system = join(root, 'system')
      const login = join(root, 'login')
      mkdirSync(system)
      mkdirSync(login)
      const interpreter = join(root, 'python3.13')
      writeFileSync(interpreter, '#!/bin/sh\nexit 0\n', { mode: 0o700 })
      writeFileSync(join(system, 'python3'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
      writeFileSync(join(login, 'python3'), '#!/bin/sh\ncase "$2" in *numpy*PIL.Image*) printf "%s\\n" "$POSE_TEST_PYTHON";; *) exit 1;; esac\n', { mode: 0o700 })
      await expect(findPosePython({ PATH: [system, login].join(delimiter), POSE_TEST_PYTHON: interpreter }, root)).resolves.toBe(interpreter)
      await expect(findPosePython({ PATH: system }, root)).rejects.toThrow('NumPy와 Pillow')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('names the parts when two handles share an action label', () => {
    const handles = poseHandles({ canvas: [32, 32], groundY: 31, reachTolerance: 1, chains: {}, slots: [], weapons: [], bones: [
      { name: 'root', parent: null, pivot: [15, 15] }, { name: 'spine', parent: 'root', pivot: [15, 13] },
      { name: 'chest', parent: 'spine', pivot: [15, 11] }, { name: 'head', parent: 'chest', pivot: [15, 9] }
    ] })
    expect(handles.map(({ label }) => label)).toEqual(['몸통 이동', '상체 회전 · spine', '상체 회전 · chest', '머리 회전'])
  })

  it('keeps its process and replaces intermediate frames waiting to render', async () => {
    worker = new PoseWorker(() => start('normal'), { sha: 'rig' })
    await worker.open()
    const one = worker.render({ frame: 1, sequence: 1, pose: {} }, {})
    const two = worker.render({ frame: 2, sequence: 2, pose: {} }, {})
    const three = worker.render({ frame: 3, sequence: 3, pose: {} }, {})
    await expect(two).resolves.toBeNull()
    await expect(one).resolves.toMatchObject({ frame: 1, sequence: 1, preview: 1 })
    await expect(three).resolves.toMatchObject({ frame: 3, sequence: 3, preview: 3 })
    expect(children).toHaveLength(1)
  })

  it('loads the snapshot again after timeout and caps process restarts', async () => {
    worker = new PoseWorker(() => start('stalled'), { sha: 'rig' }, 80)
    const render = () => worker.render({ frame: 1, sequence: 1, pose: {} }, {})
    await expect(render()).rejects.toThrow('시간')
    await expect(render()).rejects.toThrow('시간')
    await expect(render()).rejects.toThrow('시간')
    await expect(render()).rejects.toThrow('다시')
    expect(children).toHaveLength(3)
    expect(children.every((child) => child.killed)).toBe(true)

    worker.close()
    let attempts = 0
    worker = new PoseWorker(() => start(++attempts === 1 ? 'stalled' : 'normal'), { sha: 'rig' }, 120)
    await expect(worker.open()).rejects.toThrow('시간')
    await expect(worker.render({ frame: 2, sequence: 1, pose: {} }, {})).resolves.toMatchObject({ preview: 2 })
    expect(attempts).toBe(2)
  })

  it('kills the process and discards in-flight and queued work on close', async () => {
    worker = new PoseWorker(() => start('normal'), { sha: 'rig' })
    await worker.open()
    const one = worker.render({ frame: 1, sequence: 1, pose: {} }, {})
    const two = worker.render({ frame: 2, sequence: 2, pose: {} }, {})
    worker.close()
    await expect(one).resolves.toBeNull()
    await expect(two).resolves.toBeNull()
    expect(children[0].killed).toBe(true)
  })
})
