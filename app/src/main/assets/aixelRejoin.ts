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
type History = { skipped: Set<string>; aliases: Set<string>; retained: Set<string>; oldBundle?: Map<string, string>; installed: Map<string, string> }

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
  // Incoming IDs linked to a game motion that no import recorded: nothing tells what the person changed on it.
  const unrecorded = new Set<string>()
  const result = { sourcePaths, aliases, retained, skipped, unrecorded }
  if (!layout) return result
  const current = layout.motions
  // A kept motion the person deleted in the game since then comes back as a new one.
  for (const [name, id] of old) {
    if (!retained.has(id) || Object.hasOwn(current, name) || read(name + '.png')) continue
    old.delete(name)
    history?.oldBundle?.delete(name + '.png')
    history?.installed.delete(name + '.png')
  }

  const byId = new Map([...old].map(([name, id]) => [id, name]))
  const files = paths.filter(path => !path.includes('/') && /\.png$/i.test(path)).map(path => path.slice(0, -4))
  // A picture the last import wrote for something else (a trail part) still stops the whole import below.
  const loose = files.filter(name => !history?.installed.has(name + '.png'))
  const taken = new Map([...loose, ...Object.keys(current), ...old.keys()].map(name => [motionKey(name), name]))
  const sentIds = new Set(Array.from(bundle.motions.values(), ({ id }) => id))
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

  // A swap or chain frees its old names together, before any incoming name is assigned.
  const moving = new Set<string>()
  function place(root: string, names: string[]) {
    const entry = bundle.motions.get(root)!
    const prior = byId.get(entry.id)
    const target = prior && (aliases.has(entry.id) || motionKey(prior) === motionKey(root)) ? prior : root
    const suffix = (name: string) => name === root ? '' : '-' + bundle.motions.get(name)!.motion.dir
    const candidate = (name: string) => target === root ? name : target + suffix(name)
    const conflicts = names.filter(name => {
      const match = taken.get(motionKey(candidate(name)))
      return match && !moving.has(match) && old.get(match) !== bundle.motions.get(name)!.id
    })
    const compare = conflicts.includes(root) ? root : conflicts[0]
    const gamePart = conflicts.length ? taken.get(motionKey(candidate(compare)))! : ''
    const bytes = gamePart ? read(gamePart + '.png') : null
    const id = sha256(JSON.stringify([bundle.hash, entry.id, gamePart, fileHash(bytes), current[gamePart]]))
    return { entry, target, suffix, candidate, conflicts, compare, gamePart, bytes, id }
  }
  const roots = [...groups].filter(([root]) => root !== '기준그림')
  for (const [root, names] of roots) {
    if (aliases.has(bundle.motions.get(root)!.id)) continue
    for (const name of names) {
      const prior = byId.get(bundle.motions.get(name)!.id)
      // A name in separate jamo cannot be given to another motion.
      if (prior && prior === prior.normalize('NFC') && motionKey(prior) !== motionKey(name)) moving.add(prior)
    }
  }
  // One that is skipped or linked elsewhere leaves its old name in the game, so the next in the chain is asked about too.
  for (let size = -1; size !== moving.size;) {
    size = moving.size
    for (const [root, names] of roots) {
      const { conflicts, id } = place(root, names)
      const pick = conflicts.length ? answers?.[id]?.pick : undefined
      if (pick === 'skip' || pick === 'link') for (const name of names) moving.delete(byId.get(bundle.motions.get(name)!.id) ?? '')
    }
  }
  const destinations = new Map<string, string | null>()
  for (const [root, names] of roots) {
    const { entry, target, suffix, candidate, conflicts, compare, gamePart, bytes, id } = place(root, names)
    if (!conflicts.length) {
      if (motionKey(target) !== motionKey(root)) aliases.add(entry.id)
      for (const name of names) destinations.set(name, taken.get(motionKey(candidate(name))) ?? candidate(name))
      continue
    }
    const gameName = taken.get(motionKey(target)) ?? target
    const matches = conflicts.map(name => taken.get(motionKey(candidate(name)))!)
    const linkProblem = matches.some(name => sentIds.has(old.get(name) ?? '')) ? '게임의 이 동작은 새 묶음의 다른 동작과 이미 이어져 있습니다.'
      : matches.some(name => !Object.hasOwn(current, name)) ? '게임에 그림만 있고 동작 정보가 없어 이을 수 없습니다.'
        : matches.some(name => name !== name.normalize('NFC')) ? '게임 동작 이름의 한글 자모가 나뉘어 있어 이을 수 없습니다.' : null
    const next = bundle.motions.get(compare)!
    const suffixes = names.map(suffix)
    let index = 2
    while (suffixes.some(part => used.has(motionKey(root + ' ' + index + part)))) index++
    const suggested = root + ' ' + index
    for (const part of suffixes) used.add(motionKey(suggested + part))
    const row = { id, name: root, gameName, suffixes, suggested, skipped: history?.skipped.has(entry.id) ?? false,
      ...(linkProblem && { linkProblem }),
      game: { name: gamePart, ...preview(bytes, join(dir, gamePart + '.png'), current[gamePart]), smooth: layout.display === 'smooth' },
      incoming: { name: compare, ...preview(bundle.inputs.get(next.path), join(folder, next.path), next.motion), smooth: bundle.smooth } }
    prompt.motions.push(row)
    const answer = answers?.[id]
    if (!answer) continue
    if (answer.pick === 'skip') skipped.push(entry.id)
    if (answer.pick !== 'link') {
      // The game's motion stays with every direction it has, also those this bundle leaves out.
      for (const [name, id] of old) if (name === gameName || current[name]?.of === gameName) retained.add(id)
    }
    for (const name of names) {
      const incoming = bundle.motions.get(name)!
      const match = taken.get(motionKey(candidate(name)))
      if (answer.pick === 'link') {
        const dest = match ?? gameName + suffix(name)
        const former = byId.get(incoming.id)
        if (former && former !== dest) old.delete(former)
        if (match) {
          if (!old.has(match)) unrecorded.add(incoming.id)
          old.set(match, incoming.id)
        }
        destinations.set(name, dest)
        if (dest !== name) aliases.add(incoming.id)
        continue
      }
      if (match && old.has(match)) retained.add(old.get(match)!)
      if (answer.pick === 'rename' && typeof answer.name === 'string') {
        // Both stay: a part of the game's motion that has this ID does not move to the new name.
        if (match && old.get(match) === incoming.id) old.delete(match)
        destinations.set(name, answer.name.trim().normalize('NFC') + suffix(name))
        aliases.add(incoming.id)
      } else if (answer.pick === 'skip') {
        // aixel still has it, so the game's copy under another name is not a removed motion.
        retained.add(incoming.id)
        destinations.set(name, null)
      }
    }
  }
  if (prompt.motions.some(row => !answers || !['link', 'skip', 'rename'].includes(answers[row.id]?.pick) ||
      rejoinProblem(prompt, row, answers))) throw new RejoinRequired(prompt)

  // Take every renamed motion out first: a new name can be one that another motion of the bundle leaves.
  const moved: { dest: string; next: ReturnType<Character['motions']['get']> & object; bytes: Buffer }[] = []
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
    if (dest) moved.push({ dest, next, bytes })
  }
  for (const { dest, next, bytes } of moved) {
    const out = dest + '.png'
    if (!aixelMotionName(dest) || bundle.inputs.has(out)) throw new Error('새 동작 이름을 확인하세요. ' + dest)
    sourcePaths.set(out, next.path)
    bundle.motions.set(dest, { ...next, path: out })
    bundle.inputs.set(out, bytes)
    bundle.hashes[out] = sha256(bytes)
    if (bundle.cutIds) bundle.cutIds[dest] = next.cutIds
  }
  return result
}
