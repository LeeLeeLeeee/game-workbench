import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { PoseWorker } from '../../src/main/assets/poseWorker'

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
