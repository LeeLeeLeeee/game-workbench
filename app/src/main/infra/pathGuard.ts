import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

// Game-folder containment (INV-3) in one place: what a path is after symlinks, and whether it stays under a root.

/** `path` is `root` or under it, both already resolved; `orSame: false` refuses the root itself. */
export function within(path: string, root: string, orSame = true): boolean {
  return (orSame && path === root) || path.startsWith(root + sep)
}

/**
 * The real `path` (symlinks followed) is under the real `root`; `orSame` also accepts the root itself. Both must
 * exist: realpath throws for a missing one, as the checks this replaces did.
 */
export function realInside(path: string, root: string, orSame = false): boolean {
  return within(realpathSync(path), realpathSync(root), orSame)
}

export function directoryExists(path: string): boolean {
  try { return statSync(path).isDirectory() } catch { return false }
}

export interface ResolveInsideOptions {
  mustExist?: boolean
  mustBeFile?: boolean
  /** A symlink at the path itself is refused unless this is true (links above it are judged by where they lead). */
  allowSymlink?: boolean
  /** What the path is, for the message: `<label>는 게임 폴더 안에 있어야 합니다.` */
  label?: string
}

/**
 * `rel` resolved under `root`, refusing an absolute path, `..` out of the root, and a symlink that leads out (for a
 * path not made yet, its nearest existing parent decides). Throws a Korean message.
 */
export function resolveInside(root: string, rel: string, opts: ResolveInsideOptions = {}): string {
  const label = opts.label ?? '경로'
  const outside = new Error(`${label}는 게임 폴더 안에 있어야 합니다.`)
  if (isAbsolute(rel)) throw outside
  const base = resolve(root)
  const path = resolve(base, rel)
  const lexical = relative(base, path)
  if (lexical === '' || lexical === '..' || lexical.startsWith('..' + sep) || isAbsolute(lexical)) throw outside
  const realBase = realpathSync(base)
  if (existsSync(path) || isLink(path)) {
    if (!opts.allowSymlink && lstatSync(path).isSymbolicLink()) throw new Error(`${label}가 바로가기여서 쓸 수 없습니다.`)
    if (!existsSync(path)) throw outside
    if (!within(realpathSync(path), realBase, false)) throw outside
    if (opts.mustBeFile && !lstatSync(realpathSync(path)).isFile()) throw new Error(`${label}가 일반 파일이 아닙니다.`)
    return path
  }
  if (opts.mustExist || opts.mustBeFile) throw new Error(`${label}가 없습니다.`)
  let parent = dirname(path)
  while (!existsSync(parent)) parent = dirname(parent)
  if (!within(realpathSync(parent), realBase)) throw outside
  return path
}

function isLink(path: string): boolean {
  try { return lstatSync(path).isSymbolicLink() } catch { return false }
}

/** A single path part (a name, an id) that matches `pattern`; otherwise `message` is thrown. */
export function assertSafeSegment(segment: string, pattern: RegExp, message: string): string {
  if (segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\') || !pattern.test(segment)) throw new Error(message)
  return segment
}
