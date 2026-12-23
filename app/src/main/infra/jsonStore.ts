import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, closeSync, openSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'

// JSON files the app writes (INV-4): written whole to a temp file and renamed over the target.

export const jsonBytes = (data: unknown): Buffer => Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf8')

/** UTF-8, 2-space JSON written to a temp file and renamed over the target. */
export function writeJsonAtomic(file: string, data: unknown, createParent = true): void {
  writeFileAtomic(file, jsonBytes(data), createParent)
}

export function writeFileAtomic(file: string, bytes: Buffer, createParent = true): void {
  if (createParent) mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  const fd = openSync(tmp, 'wx')
  try {
    try {
      for (let done = 0; done < bytes.length;) {
        const wrote = writeSync(fd, bytes, done, bytes.length - done)
        if (wrote <= 0) throw new Error(`임시 파일에 ${done}/${bytes.length}바이트만 썼습니다.`)
        done += wrote
      }
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, file)
  } catch (error) {
    try { rmSync(tmp, { force: true }) } catch (cleanupError) { console.warn('임시 파일을 지우지 못했습니다.', cleanupError) }
    throw error
  }
}

/** Parsed JSON, or undefined when the file does not exist. Invalid JSON throws (never overwrite a file we cannot read). */
export function readJsonOptional(file: string): unknown {
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, 'utf8'))
}

export const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')

export const sha256File = (file: string): string => sha256(readFileSync(file))
