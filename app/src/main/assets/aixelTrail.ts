import { TRAIL_KIND_LABEL, trailPartName, TRAIL_PARTS, trailPath } from '../../shared/aixelImport'
import type { AixelFileCompare, AixelFileState, TrailPart } from '../../shared/aixelImport'
import { readMovementTrail, type MovementTrail } from '../../shared/snakeTrail'
import { comparison } from './aixelFiles'
import { trailToCheck } from './layout'
import { readImage } from './registrationOutput'

export { TRAIL_PART_LABEL, TRAIL_PARTS, trailPath } from '../../shared/aixelImport'

/** A 512×512 picture is about 1 MB before compression, so only a file with something else in it is larger. */
export const MAX_TRAIL_PICTURE_BYTES = 4 * 1024 * 1024

/** Why this picture cannot be drawn with its points, or null. The import and the asset screen both ask here. */
export function trailPictureProblem(trail: MovementTrail, part: TrailPart, bytes: Buffer): string | null {
  if (bytes.length > MAX_TRAIL_PICTURE_BYTES) return '그림 파일이 4MB보다 큽니다.'
  const { width, height } = trail[part]
  let png: ReturnType<typeof readImage>
  try { png = readImage(bytes, trailPath(part)) } catch { return '그림을 읽을 수 없습니다.' }
  if (png.width !== width || png.height !== height) return `그림은 ${png.width}×${png.height}px인데 연결점은 ${width}×${height}px 그림에 맞춰져 있습니다.`
  return png.data.some((value, i) => i % 4 === 3 && value > 0) ? null : '그림이 비어 있습니다.'
}

/** v4 is a v2 character with the three pictures of a snake or a walker; no other version may carry them. */
export function readBundleTrail(version: unknown, raw: unknown, read: (path: string) => Buffer) {
  if (version !== 4) {
    if (raw !== undefined) throw new Error('뱀이나 보행의 부위 정보는 v4 묶음에만 넣을 수 있습니다.')
    return null
  }
  const trail = readMovementTrail(raw)
  if (!trail) throw new Error(`asset.json에서 ${trailToCheck(raw)} 확인하세요.`)
  const pictures = new Map(TRAIL_PARTS.map(part => {
    const path = trailPath(part)
    const bytes = read(path)
    const problem = trailPictureProblem(trail, part, bytes)
    if (problem) throw new Error(`${path}: ${problem}`)
    return [path, bytes]
  }))
  return { trail, pictures }
}

/**
 * `sent` is what aixel last sent. The game is compared with that and not with what the last import left in it: an edit kept
 * over any number of updates is still an edit, and is asked about when aixel changes the same part.
 */
export interface TrailVersions { sent: MovementTrail | null; game: MovementTrail | null; bundle: MovementTrail }

/** What goes with a part's picture. The legs stand on the body picture, so they are the body's. */
function points(trail: MovementTrail | null, part: TrailPart) {
  if (!trail) return null
  const own = Object.entries(trail[part]).sort(([a], [b]) => a < b ? -1 : 1)
  return JSON.stringify(trail.kind === 'walk' && part === 'body' ? [own, trail.legs.map(({ hip, foot, bend }) => [hip, foot, bend])] : own)
}

/** One part is its picture and its points together: neither fits the other side's. */
export function compareTrailPart(row: AixelFileCompare, part: TrailPart, { sent, game, bundle }: TrailVersions, bytes: Buffer | null):
  { state: AixelFileState; pointsDiffer: boolean; keepGameDisabledReason?: string } {
  const pointsDiffer = points(game, part) !== points(bundle, part)
  const problem = !bytes ? '그림이 없습니다.' : !game ? '연결점 정보가 없습니다.' : trailPictureProblem(game, part, bytes)
  if (problem) {
    // Only a picture someone drew in the game is worth asking about; the rest is put back from the bundle.
    if (row.game !== null && row.game !== row.base && row.state !== 'unchanged') {
      return { state: 'both-changed', pointsDiffer, keepGameDisabledReason: `게임의 ${trailPartName((game ?? bundle).kind, part)} 그림을 쓸 수 없습니다. ${problem}` }
    }
    return { state: row.base === null && row.game === null ? 'bundle-added' : 'bundle-changed', pointsDiffer }
  }
  const states = [row.state, comparison(points(sent, part), points(game, part), points(bundle, part))]
  const inGame = states.some(state => state === 'game-changed' || state === 'both-changed')
  const inBundle = states.some(state => state === 'bundle-changed' || state === 'bundle-added' || state === 'both-changed')
  return { state: inGame ? inBundle ? 'both-changed' : 'game-changed' : inBundle ? 'bundle-changed' : 'unchanged', pointsDiffer }
}

/** A snake's default body count or a walker's stride: one number, so the game's own change stays without a question. */
const trailNumber = (trail: MovementTrail) => trail.kind === 'walk' ? trail.stride : trail.count

/** The game's own number, or null when the bundle's is taken. */
export function keptTrailNumber({ sent, game, bundle }: TrailVersions): number | null {
  if (!game || game.kind !== bundle.kind) return null
  const state = comparison(sent && sent.kind === game.kind ? String(trailNumber(sent)) : null, String(trailNumber(game)), String(trailNumber(bundle)))
  return state === 'bundle-changed' || state === 'bundle-added' ? null : trailNumber(game)
}

export function setTrailNumber(trail: MovementTrail, value: number) {
  if (trail.kind === 'walk') trail.stride = value
  else trail.count = value
}

/** 「기본 몸통 수 9마디」, or 「기본 몸통 수 9 → 11마디」 when `next` replaces it. */
export function trailNumberText(trail: MovementTrail, next?: MovementTrail) {
  const value = next ? `${trailNumber(trail)} → ${trailNumber(next)}` : trailNumber(trail)
  return trail.kind === 'walk' ? `기본 보폭 ${value}px` : `기본 몸통 수 ${value}마디`
}

/** Takes one part from the game's trail of the same kind. */
export function keepTrailPart(trail: MovementTrail, game: MovementTrail, part: TrailPart) {
  Object.assign(trail, { [part]: game[part] })
  if (part === 'body' && trail.kind === 'walk' && game.kind === 'walk') Object.assign(trail, { count: game.count, legs: game.legs })
}

/**
 * The bundle moves another way than the game. A snake's head is not a thigh, so the three pictures and the points are one thing:
 * the game's stay together while aixel leaves its own alone, and are asked about once when both sides changed.
 */
export function compareTrailKinds(rows: AixelFileCompare[], { sent, game, bundle }: TrailVersions, bytes: (path: string) => Buffer | null):
  { state: AixelFileState; kinds: { game: MovementTrail['kind']; bundle: MovementTrail['kind'] }; keepGameDisabledReason?: string } | null {
  if (!game || game.kind === bundle.kind) return null
  const all = (trail: MovementTrail | null) => trail && JSON.stringify([trail.kind, trailNumber(trail), TRAIL_PARTS.map(part => points(trail, part))])
  const edited = all(sent) !== all(game) || rows.some(row => row.game !== null && row.game !== row.base && !(row.pixels && row.pixels.game === 0))
  const sentAgain = all(sent) === all(bundle) && rows.every(row => row.bundle === row.base)
  const problem = TRAIL_PARTS.flatMap(part => {
    const picture = bytes(trailPath(part))
    const why = picture ? trailPictureProblem(game, part, picture) : '그림이 없습니다.'
    return why ? [`게임의 ${trailPartName(game.kind, part)} 그림을 쓸 수 없습니다. ${why}`] : []
  })[0]
  const state = !edited ? 'bundle-changed' : problem ? 'both-changed' : sentAgain ? 'game-changed' : 'both-changed'
  return { state, kinds: { game: game.kind, bundle: bundle.kind }, ...(problem && { keepGameDisabledReason: problem }) }
}

export const trailKindName = (trail: MovementTrail) => TRAIL_KIND_LABEL[trail.kind]
