import type { DesignMarkupComparison, DesignMarkupView, MarkupBase, MarkupRef, MarkupSource, TouchMarkupBasis } from '../../shared/markup'
import { isMarkupRef, supportsDesignMarkup } from '../../shared/markup'
import { fail, ok, type Result } from '../../shared/maker/result'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import type { Decision } from '../../shared/maker/files'
import type { MakerActionResult } from '../../shared/types'
import { latestMarkupRevision, markupDraftPath, markupPicture, pinMarkup, readMarkup, readMarkupPng, saveMarkupDraft } from '../assets/markup'
import { sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { createMakeStore, makeDir } from './store'
import { readProgress, requestRedo } from './usecases'
import { mkdirSync, readFileSync } from 'node:fs'
import { PNG } from 'pngjs'

type MarkupStep = '01-design' | '04-touch'
export const TOUCH_SOURCE = '04-touch/base.png'
const CLEAN = '03-clean/clean.png'
const TOUCH_CHANGED = '손질의 입력이나 저장 파일이 바뀌었습니다. 03 입력과 04 손질을 다시 확인하세요.'
const REFLECT = 'Aseprite에서 저장한 내용이 그림에 반영되지 않았습니다. [Aseprite 저장 반영]을 누르세요.'
const CHANGED = '그림이 바뀌었습니다. 새 원본에서 영역을 다시 표시하세요.'
const UNAVAILABLE = '현재 시도의 디자인 후보를 열고 작업이 끝난 뒤 표시하세요.'

function withMarkup<T>(work: () => T): Result<T> {
  try {
    return ok(work())
  } catch (error) {
    return fail([{ field: 'markup', message: error instanceof Error ? error.message : String(error) }])
  }
}

function candidate(gamePath: string, char: string, file: string, now: string, stage: MarkupStep, editing = true) {
  const touch = stage === '04-touch'
  const unavailable = touch ? '작업이 끝난 현재 손질 그림을 열고 표시하세요.' : UNAVAILABLE
  if (typeof char !== 'string' || !ASSET_NAME.test(char) || typeof file !== 'string') throw new Error(unavailable)
  const asset = resolveInside(makeDir(gamePath), char, { mustExist: true })
  const store = createMakeStore(gamePath)
  const job = readProgress(store, char, now)
  const step = job.steps.find(entry => entry.id === stage)
  if (job.broken || !step || (editing && !step.canRedo) ||
      (touch && (job.kind === 'map' || file !== TOUCH_SOURCE || !['needs_review', 'done'].includes(step.state) ||
        (editing && job.steps.some(entry => entry.state === 'running')))) ||
      (!touch && !supportsDesignMarkup(job.kind)) ||
      (!step.candidates.includes(file) && !step.outputs.some(output => output.file === file))) throw new Error(unavailable)
  const bytes = readMarkupPng(asset, file)
  const cleanSha256 = touch ? store.readStatus(char)?.steps[stage]?.inputs?.[CLEAN] : undefined
  return { asset, job, step, store, cleanSha256, id: sha256(file), bytes, sourceSha256: sha256(bytes), picture: markupPicture(bytes) }
}

function rootOf(asset: string, stage: MarkupStep): string {
  return resolveInside(asset, stage + '/.markup')
}

function touchBasis(asset: string, cleanSha256: string | undefined, sourceSha256: string) {
  const read = (file: string) => readFileSync(resolveInside(asset, file, { mustBeFile: true }))
  const record = read('04-touch/touch.json')
  const saved: unknown = JSON.parse(record.toString())
  const basis: TouchMarkupBasis = {
    clean: sha256(read(CLEAN)), patches: sha256(read('04-touch/patches.json')),
    aseprite: sha256(read('04-touch/base.aseprite')), record: sha256(record)
  }
  if (!isRecord(saved) || typeof saved.aseprite !== 'string' || cleanSha256 !== basis.clean ||
      (saved.clean !== undefined && saved.clean !== basis.clean) ||
      (saved.patches !== undefined && saved.patches !== basis.patches) ||
      (saved.base !== undefined && saved.base !== sourceSha256)) throw new Error(TOUCH_CHANGED)
  return { basis, unexported: saved.aseprite !== basis.aseprite }
}

function sameBasis(left: TouchMarkupBasis | undefined, right: TouchMarkupBasis): boolean {
  return left?.clean === right.clean && left.patches === right.patches && left.aseprite === right.aseprite && left.record === right.record
}

export function openMakerMarkup(gamePath: string, char: string, file: string, now: string, stage: MarkupStep = '01-design'): Result<DesignMarkupView> {
  return withMarkup(() => {
    const { asset, job, step, id, cleanSha256, sourceSha256, picture } = candidate(gamePath, char, file, now, stage)
    const root = rootOf(asset, stage)
    const touch = stage === '04-touch' ? touchBasis(asset, cleanSha256, sourceSha256) : null
    if (touch?.unexported) {
      if (step.state !== 'needs_review') throw new Error('확정한 그림 뒤에 Aseprite가 저장되었습니다. 04 손질에서 새 시도를 시작해 그림을 다시 확인하세요.')
      return { picture, sourceSha256, attempt: step.attempt, ref: null, marks: [], staleTexts: [], reflectAttempt: step.attempt }
    }
    const revision = latestMarkupRevision(root, id)
    const saved = revision ? readMarkup(root, markupDraftPath(id, revision)) : null
    const basisSha256 = touch ? sha256(JSON.stringify(touch.basis)) : undefined
    if (saved && saved.ref.id === id && saved.sourceFile === file && saved.sourceSha256 === sourceSha256 &&
        saved.ref.attempt === step.attempt && (touch ? sameBasis(saved.basis, touch.basis) : saved.kind === 'design')) {
      return { picture, sourceSha256, basisSha256, attempt: step.attempt, ref: saved.ref, marks: saved.marks, staleTexts: [] }
    }
    const ref = previousMarkup(job.decisions, step.attempt, stage)
    let previous = saved ?? (ref ? readMarkup(root, 'input', ref) : null)
    if (!previous && step.attempt > 1) {
      const archived = resolveInside(asset, `${stage}/_attempt-${step.attempt - 1}/.markup`)
      const oldRevision = latestMarkupRevision(archived, id)
      if (oldRevision) {
        const draft = readMarkup(archived, markupDraftPath(id, oldRevision))
        if (draft.ref.attempt === step.attempt - 1 && draft.sourceFile === file) previous = draft
      }
    }
    return { picture, sourceSha256, basisSha256, attempt: step.attempt, ref: null, marks: [], staleTexts: previous?.marks.map(mark => mark.text) ?? [] }
  })
}

export function saveMakerMarkup(gamePath: string, char: string, file: string, base: MarkupBase, marks: unknown, now: string, stage: MarkupStep = '01-design'): Result<MarkupRef> {
  return withMarkup(() => {
    const { asset, step, id, bytes, cleanSha256, sourceSha256, picture } = candidate(gamePath, char, file, now, stage)
    if (base?.sourceSha256 !== sourceSha256 || base?.attempt !== step.attempt) throw new Error(CHANGED)
    const touch = stage === '04-touch' ? touchBasis(asset, cleanSha256, sourceSha256) : null
    if (touch?.unexported) throw new Error(REFLECT)
    if (touch && base.basisSha256 !== sha256(JSON.stringify(touch.basis))) throw new Error(TOUCH_CHANGED)
    const source: MarkupSource = {
      ...(touch ? { kind: 'touch', basis: touch.basis } as const : { kind: 'design' } as const),
      file, attempt: step.attempt, width: picture.width, height: picture.height, sha256: sourceSha256
    }
    const root = rootOf(asset, stage)
    mkdirSync(root, { recursive: true })
    return saveMarkupDraft(root, id, source, bytes, marks)
  })
}

export function redoMakerMarkup(gamePath: string, char: string, file: string, ref: MarkupRef, now: string, stage: MarkupStep = '01-design'): MakerActionResult {
  const ready = withMarkup(() => {
    const { asset, step, id, store, cleanSha256, sourceSha256 } = candidate(gamePath, char, file, now, stage)
    if (!isMarkupRef(ref) || ref.attempt !== step.attempt || ref.id !== id) throw new Error(CHANGED)
    const root = rootOf(asset, stage)
    const saved = readMarkup(root, markupDraftPath(id, ref.revision), ref)
    if (saved.sourceSha256 !== sourceSha256 || saved.sourceFile !== file || saved.ref.revision !== latestMarkupRevision(root, id)) {
      throw new Error(CHANGED)
    }
    if (stage === '04-touch') {
      const touch = touchBasis(asset, cleanSha256, sourceSha256)
      if (touch.unexported) throw new Error(REFLECT)
      if (!sameBasis(saved.basis, touch.basis)) throw new Error(TOUCH_CHANGED)
    }
    if (saved.marks.length === 0) throw new Error('고칠 곳을 그리고 할 일을 적으세요.')
    pinMarkup(root, ref, saved.files)
    return store
  })
  if (!ready.ok) return ready
  return requestRedo(ready.value, char, stage, '그림에 표시한 곳 고치기', now, false, ref)
}

function previousMarkup(decisions: Decision[], attempt: number, stage: MarkupStep): MarkupRef | undefined {
  return decisions.findLast(dec => dec.step === stage && dec.kind === 'redo' && dec.markup?.attempt === attempt - 1)?.markup
}

function outsideMask(sent: ReturnType<typeof readMarkup>, bytes: Buffer): DesignMarkupComparison['outside'] {
  const original = PNG.sync.read(sent.files.get('source.png')!)
  const result = PNG.sync.read(bytes)
  if (original.width !== result.width || original.height !== result.height) return undefined
  const { width, height } = result
  const mask = PNG.sync.read(sent.files.get('mask.png')!)
  if (mask.width !== width || mask.height !== height) throw new Error('보낸 마스크와 그림의 크기가 다릅니다.')
  const changed = new PNG({ width, height })
  const highlightColor = [255, 0, 170, 210]
  changed.data.fill(0)
  let count = 0
  for (let i = 0; i < result.data.length; i += 4) {
    if (mask.data[i] !== 0 || (original.data[i + 3] === 0 && result.data[i + 3] === 0)) continue
    if (original.data.subarray(i, i + 4).equals(result.data.subarray(i, i + 4))) continue
    changed.data.set(highlightColor, i)
    count += 1
  }
  return { count, highlight: markupPicture(PNG.sync.write(changed)).src }
}

export function compareMakerMarkup(gamePath: string, char: string, file: string, now: string, stage: MarkupStep = '01-design'): Result<DesignMarkupComparison> {
  return withMarkup(() => {
    const { asset, job, step, picture, bytes } = candidate(gamePath, char, file, now, stage, false)
    const ref = previousMarkup(job.decisions, step.attempt, stage)
    if (!ref) throw new Error('이 결과를 요청할 때 보낸 표시가 없습니다.')
    const sent = readMarkup(rootOf(asset, stage), 'input', ref)
    const outside = stage === '04-touch' ? outsideMask(sent, bytes) : undefined
    return { original: sent.picture, result: picture, marks: sent.marks, ...(outside && { outside }) }
  })
}
