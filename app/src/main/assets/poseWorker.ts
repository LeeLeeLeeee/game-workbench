import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface, type Interface } from 'node:readline'
import type { PosePreview, PoseRenderRequest, PoseRenderResult, PoseRig, WeaponTips } from '../../shared/animationPose'

const MAX_STARTS = 3

interface Waiting {
  id: number
  accept: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface Task {
  request: PoseRenderRequest
  tips: WeaponTips
  resolve: (result: PoseRenderResult | null) => void
  reject: (error: unknown) => void
}

/** One command in flight and at most one waiting render. Restarting always reloads the same snapshot. */
export class PoseWorker {
  private child: ChildProcessWithoutNullStreams | null = null
  private lines: Interface | null = null
  private waiting: Waiting | null = null
  private latest: Task | null = null
  private active = false
  private closed = false
  private starts = 0
  private serial = 0

  constructor(
    private readonly spawn: () => ChildProcessWithoutNullStreams,
    private readonly snapshot: Record<string, unknown>,
    private readonly timeoutMs = 3000
  ) {}

  async open(): Promise<PoseRig> {
    if (this.closed) throw new Error('자세 편집이 닫혔습니다.')
    if (this.starts >= MAX_STARTS) throw new Error('미리보기를 여러 번 시작하지 못했습니다. 자세 편집을 닫고 다시 열어 주세요.')
    this.starts += 1
    const child = this.spawn()
    this.child = child
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    this.lines = lines
    const failed = (error: Error): void => {
      if (this.child === child) this.stop(error)
    }
    let detail = ''
    child.stderr.setEncoding('utf8').on('data', (data: string) => { detail = (detail + data).slice(-500) })
    child.once('error', failed)
    child.stdin.on('error', failed)
    child.once('close', () => failed(new Error(detail.trim() || '자세 미리보기 프로세스가 종료됐습니다.')))
    lines.on('line', (line) => {
      if (this.child !== child) return
      try {
        const response = JSON.parse(line) as { id?: number; value?: unknown; error?: string }
        const waiting = this.waiting
        if (!waiting || response.id !== waiting.id) throw new Error('자세 미리보기 응답 순서가 어긋났습니다.')
        this.waiting = null
        clearTimeout(waiting.timer)
        if (response.error !== undefined) waiting.reject(new Error(response.error))
        else waiting.accept(response.value)
      } catch { failed(new Error('자세 미리보기 응답을 읽을 수 없습니다.')) }
    })
    try { return await this.send<PoseRig>(child, { ...this.snapshot, op: 'load' }) }
    catch (error) {
      if (this.child === child) this.stop(new Error('등록 부위 리그를 불러오지 못했습니다.'))
      throw error
    }
  }

  render(request: PoseRenderRequest, tips: WeaponTips): Promise<PoseRenderResult | null> {
    if (this.closed) return Promise.resolve(null)
    return new Promise((resolve, reject) => {
      this.latest?.resolve(null)
      this.latest = { request, tips, resolve, reject }
      if (!this.active) void this.drain()
    })
  }

  close(): void {
    this.closed = true
    this.latest?.resolve(null)
    this.latest = null
    this.stop(new Error('자세 편집이 닫혔습니다.'))
  }

  private async drain(): Promise<void> {
    this.active = true
    while (this.latest) {
      const { request, tips, resolve, reject } = this.latest
      this.latest = null
      try {
        if (!this.child) await this.open()
        const child = this.child
        if (!child) throw new Error('자세 미리보기를 시작하지 못했습니다.')
        const preview = await this.send<PosePreview>(child, { op: 'render', pose: { ...request.pose, frame: request.frame }, tips })
        resolve(this.closed ? null : { frame: request.frame, sequence: request.sequence, preview })
      } catch (error) {
        if (this.closed) resolve(null)
        else reject(error)
      }
    }
    this.active = false
  }

  private send<T>(child: ChildProcessWithoutNullStreams, command: Record<string, unknown>): Promise<T> {
    return new Promise((accept, reject) => {
      const id = ++this.serial
      const message = JSON.stringify({ ...command, id })
      const timer = setTimeout(() => this.stop(new Error('자세 미리보기 응답 시간이 지났습니다.')), this.timeoutMs)
      this.waiting = { id, timer, accept: (value) => accept(value as T), reject }
      child.stdin.write(message + '\n')
    })
  }

  private stop(error: Error): void {
    const child = this.child
    this.child = null
    this.lines?.close()
    this.lines = null
    child?.kill('SIGKILL')
    if (!this.waiting) return
    clearTimeout(this.waiting.timer)
    this.waiting.reject(error)
    this.waiting = null
  }
}
