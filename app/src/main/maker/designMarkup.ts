import type { DesignMarkupComparison, DesignMarkupView, MarkupBase, MarkupRef } from '../../shared/markup'
import { isMarkupRef, supportsDesignMarkup } from '../../shared/markup'
import { fail, ok, type Result } from '../../shared/maker/result'
import { ASSET_NAME } from '../../shared/validators'
import type { Decision } from '../../shared/maker/files'
import type { MakerActionResult } from '../../shared/types'
import { latestMarkupRevision, markupDraftPath, markupPicture, pinMarkup, readMarkup, readMarkupPng, saveMarkupDraft } from '../assets/markup'
import { sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { createMakeStore, makeDir } from './store'
import { readProgress, requestRedo } from './usecases'
import { mkdirSync } from 'node:fs'

const STEP = '01-design'
const CHANGED = '그림이 바뀌었습니다. 새 원본에서 영역을 다시 표시하세요.'
const UNAVAILABLE = '현재 시도의 디자인 후보를 열고 작업이 끝난 뒤 표시하세요.'

function withMarkup<T>(work: () => T): Result<T> {
  try {
    return ok(work())
  } catch (error) {
    return fail([{ field: 'markup', message: error instanceof Error ? error.message : String(error) }])
  }
}

function candidate(gamePath: string, char: string, file: string, now: string, editing = true) {
  if (typeof char !== 'string' || !ASSET_NAME.test(char) || typeof file !== 'string') throw new Error(UNAVAILABLE)
  const asset = resolveInside(makeDir(gamePath), char, { mustExist: true })
  const store = createMakeStore(gamePath)
  const job = readProgress(store, char, now)
  const step = job.steps.find(entry => entry.id === STEP)
  if (!supportsDesignMarkup(job.kind) || job.broken || !step ||
      (editing && !step.canRedo) ||
      (!step.candidates.includes(file) && !step.outputs.some(output => output.file === file))) throw new Error(UNAVAILABLE)
  const bytes = readMarkupPng(asset, file)
  return { asset, job, step, store, id: sha256(file), bytes, sourceSha256: sha256(bytes), picture: markupPicture(bytes) }
}

function rootOf(asset: string): string {
  return resolveInside(asset, STEP + '/.markup')
}

export function openDesignMarkup(gamePath: string, char: string, file: string, now: string): Result<DesignMarkupView> {
  return withMarkup(() => {
    const { asset, job, step, id, sourceSha256, picture } = candidate(gamePath, char, file, now)
    const root = rootOf(asset)
    const revision = latestMarkupRevision(root, id)
    const saved = revision ? readMarkup(root, markupDraftPath(id, revision)) : null
    if (saved && saved.ref.id === id && saved.sourceFile === file && saved.sourceSha256 === sourceSha256 && saved.ref.attempt === step.attempt) {
      return { picture, sourceSha256, attempt: step.attempt, ref: saved.ref, marks: saved.marks, staleTexts: [] }
    }
    const ref = previousMarkup(job.decisions, step.attempt)
    const previous = saved ?? (ref ? readMarkup(root, 'input', ref) : null)
    return { picture, sourceSha256, attempt: step.attempt, ref: null, marks: [], staleTexts: previous?.marks.map(mark => mark.text) ?? [] }
  })
}

export function saveDesignMarkup(gamePath: string, char: string, file: string, base: MarkupBase, marks: unknown, now: string): Result<MarkupRef> {
  return withMarkup(() => {
    const { asset, step, id, bytes, sourceSha256, picture } = candidate(gamePath, char, file, now)
    if (base?.sourceSha256 !== sourceSha256 || base?.attempt !== step.attempt) throw new Error(CHANGED)
    const root = rootOf(asset)
    mkdirSync(root, { recursive: true })
    return saveMarkupDraft(root, id, {
      kind: 'design', file, attempt: step.attempt, width: picture.width, height: picture.height, sha256: sourceSha256
    }, bytes, marks)
  })
}

export function redoDesignMarkup(gamePath: string, char: string, file: string, ref: MarkupRef, now: string): MakerActionResult {
  const ready = withMarkup(() => {
    const { asset, step, id, store, sourceSha256 } = candidate(gamePath, char, file, now)
    if (!isMarkupRef(ref) || ref.attempt !== step.attempt || ref.id !== id) throw new Error(CHANGED)
    const root = rootOf(asset)
    const saved = readMarkup(root, markupDraftPath(id, ref.revision), ref)
    if (saved.sourceSha256 !== sourceSha256 || saved.sourceFile !== file || saved.ref.revision !== latestMarkupRevision(root, id)) {
      throw new Error(CHANGED)
    }
    if (saved.marks.length === 0) throw new Error('고칠 곳을 그리고 할 일을 적으세요.')
    pinMarkup(root, ref, saved.files)
    return store
  })
  if (!ready.ok) return ready
  return requestRedo(ready.value, char, STEP, '그림에 표시한 곳 고치기', now, false, ref)
}

function previousMarkup(decisions: Decision[], attempt: number): MarkupRef | undefined {
  return decisions.findLast(dec => dec.step === STEP && dec.kind === 'redo' && dec.markup?.attempt === attempt - 1)?.markup
}

export function compareDesignMarkup(gamePath: string, char: string, file: string, now: string): Result<DesignMarkupComparison> {
  return withMarkup(() => {
    const { asset, job, step, picture } = candidate(gamePath, char, file, now, false)
    const ref = previousMarkup(job.decisions, step.attempt)
    if (!ref) throw new Error('이 결과를 요청할 때 보낸 표시가 없습니다.')
    const sent = readMarkup(rootOf(asset), 'input', ref)
    return { original: sent.picture, result: picture, marks: sent.marks }
  })
}
