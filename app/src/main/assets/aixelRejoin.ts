import { join } from 'node:path'
import type { RejoinAnswers, RejoinPrompt } from '../../shared/aixelImport'
import { motionKey, rejoinProblem } from '../../shared/aixelRejoin'
import { sha256 } from '../infra/jsonStore'
import { aixelMotionName, type AixelBundle } from './aixelBundle'
import { picture } from './aixelFiles'
import { fileHash } from './aixelMerge'

export class RejoinRequired extends Error {
  constructor(readonly prompt: RejoinPrompt) { super('게임과 이름이 같은 동작을 어떻게 받을지 고르세요.') }
}

type Character = Extract<AixelBundle, { kind: 'character' }>
type History = { skipped: Set<string>; aliases: Set<string>; retained: Set<string> }

function preview(bytes: Buffer | null | undefined, path: string, motion?: Record<string, unknown>) {
  const image = picture(bytes, path, typeof motion?.frameCount === 'number' ? motion.frameCount : null)?.ref ?? null
  const times = motion?.durations
  return { image, times: Array.isArray(times) && times.length === image?.frameCount &&
    times.every((ms): ms is number => typeof ms === 'number' && ms > 0) ? times : [] }
}

// Resolve each root and its directions before the usual file, frame and skill comparisons.
// Only the in-memory copy changes. Image previews still read the original bundle paths.
export function rejoinMotions(bundle: Character, folder: string, dir: string, paths: string[], read: (path: string) => Buffer | null,
  layout: { motions: Record<string, Record<string, unknown>>; display?: unknown } | undefined, old: Map<string, string>, history?: History, answers?: RejoinAnswers) {
  const sourcePaths = new Map<string, string>()
  const aliases = new Set(history?.aliases)
  const retained = new Set(history?.retained)
  const skipped: string[] = []
  const result = { sourcePaths, aliases, retained, skipped }
  if (!layout) return result
  const current = layout.motions

  const byId = new Map([...old].map(([name, id]) => [id, name]))
  const files = paths.filter(path => !path.includes('/') && /\.png$/i.test(path)).map(path => path.slice(0, -4))
  const taken = new Map([...Object.keys(current), ...old.keys()].map(name => [motionKey(name), name]))
  const prompt: RejoinPrompt = { motions: [], occupied: [...files, ...taken.values(), ...bundle.motions.keys(),
    ...[...bundle.inputs.keys()].filter(path => path.endsWith('.png')).map(path => path.slice(0, -4))] }
  const used = new Set(prompt.occupied.map(motionKey))
  const groups = new Map<string, string[]>()
  for (const [name, { motion }] of bundle.motions) {
    const root = motion.of ?? name
    const names = groups.get(root) ?? []
    names.push(name)
    groups.set(root, names)
  }

  const destinations = new Map<string, string | null>()
  for (const [root, names] of groups) {
    if (root === '기준그림') continue
    const entry = bundle.motions.get(root)!
    const prior = byId.get(entry.id)
    const target = prior && (aliases.has(entry.id) || retained.has(entry.id) || motionKey(prior) === motionKey(root)) ? prior : root
    const suffix = (name: string) => name === root ? '' : '-' + bundle.motions.get(name)!.motion.dir
    const candidate = (name: string) => target === root ? name : target + suffix(name)
    const conflict = names.find(name => {
      const match = taken.get(motionKey(candidate(name)))
      return match && old.get(match) !== bundle.motions.get(name)!.id
    })
    if (!conflict) {
      if (target !== root) aliases.add(entry.id)
      for (const name of names) destinations.set(name, candidate(name))
      continue
    }
    const gameName = taken.get(motionKey(target)) ?? target
    const compare = taken.has(motionKey(target)) ? root : conflict
    const gamePart = taken.get(motionKey(candidate(compare)))!
    const next = bundle.motions.get(compare)!
    const bytes = read(gamePart + '.png')
    const id = sha256(JSON.stringify([bundle.hash, entry.id, gamePart, fileHash(bytes), current[gamePart]]))
    const suffixes = names.map(suffix)
    let index = 2
    while (suffixes.some(part => used.has(motionKey(root + ' ' + index + part)))) index++
    const suggested = root + ' ' + index
    for (const part of suffixes) used.add(motionKey(suggested + part))
    const row = { id, name: root, gameName, suffixes, suggested, skipped: history?.skipped.has(entry.id) ?? false,
      game: { ...preview(bytes, join(dir, gamePart + '.png'), current[gamePart]), smooth: layout.display === 'smooth' },
      incoming: { ...preview(bundle.inputs.get(next.path), join(folder, next.path), next.motion), smooth: bundle.smooth } }
    prompt.motions.push(row)
    const answer = answers?.[id]
    if (!answer) continue
    if (answer.pick === 'skip') skipped.push(entry.id)
    for (const name of names) {
      const incoming = bundle.motions.get(name)!
      const match = taken.get(motionKey(candidate(name)))
      if (answer.pick === 'link') {
        const dest = match ?? gameName + suffix(name)
        const former = byId.get(incoming.id)
        if (former && former !== dest) old.delete(former)
        if (match) old.set(match, incoming.id)
        destinations.set(name, dest)
        if (dest !== name) aliases.add(incoming.id)
        continue
      }
      if (match && old.has(match)) retained.add(old.get(match)!)
      if (answer.pick === 'rename' && typeof answer.name === 'string') {
        destinations.set(name, answer.name.trim().normalize('NFC') + suffix(name))
        aliases.add(incoming.id)
      } else if (answer.pick === 'skip') destinations.set(name, null)
    }
  }
  if (prompt.motions.some(row => !answers || !['link', 'skip', 'rename'].includes(answers[row.id]?.pick) ||
      rejoinProblem(prompt, row, answers))) throw new RejoinRequired(prompt)

  for (const [name, dest] of destinations) {
    const next = bundle.motions.get(name)!
    if (next.motion.of) next.motion.of = destinations.get(next.motion.of) ?? next.motion.of
    if (dest === name) continue
    const path = next.path
    const bytes = bundle.inputs.get(path)!
    bundle.motions.delete(name)
    bundle.inputs.delete(path)
    delete bundle.hashes[path]
    if (bundle.cutIds) delete bundle.cutIds[name]
    if (!dest) continue
    const out = dest + '.png'
    if (!aixelMotionName(dest) || bundle.inputs.has(out)) throw new Error('새 동작 이름을 확인하세요. ' + dest)
    sourcePaths.set(out, path)
    bundle.motions.set(dest, { ...next, path: out })
    bundle.inputs.set(out, bytes)
    bundle.hashes[out] = sha256(bytes)
    if (bundle.cutIds) bundle.cutIds[dest] = next.cutIds
  }
  return result
}
