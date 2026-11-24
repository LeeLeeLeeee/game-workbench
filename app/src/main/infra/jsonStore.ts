import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// JSON files the app writes (INV-4): written whole to a temp file and renamed over the target.

/** UTF-8, 2-space JSON written to a temp file and renamed over the target. */
export function writeJsonAtomic(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}

/** Parsed JSON, or undefined when the file does not exist. Invalid JSON throws (never overwrite a file we cannot read). */
export function readJsonOptional(file: string): unknown {
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, 'utf8'))
}

export const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')

export const sha256File = (file: string): string => sha256(readFileSync(file))
