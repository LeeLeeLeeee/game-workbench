import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SKETCH_REF_FILE, STYLE_REF_FILE } from '../../shared/maker/files'
import { jsonBytes } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import type { SkeletonChangeFiles } from './ports'
import { stickFigurePng } from './stickFigurePng'

function snapshot(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile()) throw new Error(`요청을 고치려면 일반 파일이 필요합니다: ${path}`)
  return { dev: stat.dev, ino: stat.ino, mode: stat.mode, bytes: readFileSync(path) }
}

function unchanged(path: string, saved: ReturnType<typeof snapshot>) {
  const current = snapshot(path)
  if (current === null || saved === null) return current === saved
  return current.dev === saved.dev && current.ino === saved.ino && current.bytes.equals(saved.bytes)
}

export function writeSkeletonChangeFiles(base: string, files: SkeletonChangeFiles): void {
  const output: [string, Buffer | null][] = [
    ['spec.json', files.spec],
    ['skeleton.json', jsonBytes(files.skeleton)],
    ['skeleton-ref.png', stickFigurePng(files.reference, files.scale)],
    [STYLE_REF_FILE, files.styleImage === null ? null : Buffer.from(files.styleImage.slice(files.styleImage.indexOf(',') + 1), 'base64')],
    ...files.directions.map(({ file, ref }): [string, Buffer] => [file, stickFigurePng(ref, files.scale)]),
    ...Object.entries(files.markdown).map(([file, markdown]): [string, Buffer] => [file, Buffer.from(markdown)]),
    [SKETCH_REF_FILE, files.sketch],
    ['requests/manifest.json', jsonBytes(files.manifest)],
    ['decisions.json', jsonBytes(files.decisions)]
  ]
  replaceMakerFiles(base, output)
}

export function replaceMakerFiles(base: string, output: [string, Buffer | null][], expected?: ReadonlyMap<string, Buffer>): void {
  const moved = '요청을 고치는 동안 파일이 바뀌었습니다. 다시 열고 시도하세요.'
  const target = (file: string) => resolveInside(base, file, { label: '요청 변경 파일' })
  const changes = output.flatMap(([file, bytes]) => {
    const prior = snapshot(target(file))
    const before = expected?.get(file)
    if (before !== undefined && !prior?.bytes.equals(before)) throw new Error(moved)
    if (prior === null ? bytes === null : bytes !== null && bytes.equals(prior.bytes)) return []
    return [{ file, prior, bytes }]
  })
  const work = mkdtempSync(join(base, '.request-change-'))
  let preserveBackup = false
  try {
    // Prepare replacements and the rollback bytes before changing any request file.
    const prepared = changes.map(({ file, prior, bytes }, index) => {
      const next = join(work, 'next-' + index)
      const backup = join(work, 'backup-' + index)
      if (prior !== null) writeFileSync(backup, prior.bytes, { mode: prior.mode })
      if (bytes !== null) writeFileSync(next, bytes, { mode: prior?.mode })
      return { file, prior, backup, next, installed: snapshot(next) }
    })
    const applied: typeof prepared = []
    try {
      for (const change of prepared) {
        const path = target(change.file)
        if (!unchanged(path, change.prior)) throw new Error(moved)
        mkdirSync(dirname(path), { recursive: true })
        if (change.installed === null) rmSync(path)
        else renameSync(change.next, path)
        applied.push(change)
      }
    } catch (error) {
      for (const change of applied.reverse()) {
        try {
          const path = target(change.file)
          // Preserve an editor's replacement and edits made in place after our write.
          if (!unchanged(path, change.installed)) continue
          if (change.prior === null) rmSync(path)
          else renameSync(change.backup, path)
        } catch (rollbackError) {
          preserveBackup = true
          console.warn('요청 변경 파일 복원에 실패했습니다.', change.file, rollbackError)
        }
      }
      throw error
    }
  } finally {
    if (!preserveBackup) {
      try { rmSync(work, { recursive: true, force: true }) } catch (error) { console.warn('요청 변경 임시 파일을 지우지 못했습니다.', error) }
    }
  }
}
