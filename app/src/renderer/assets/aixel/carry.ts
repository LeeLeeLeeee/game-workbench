import { TRAIL_PARTS, trailPath } from '../../../shared/aixelImport'
import type { AixelImportAnswer, AixelImportChoice, AixelImportPlan } from '../../../shared/aixelImport'

/**
 * What an answer to `choice` was based on: the choice itself, the motion pair it is about, and the hashes of the files it
 * compares. An answer carries over a re-read only when this is the same in both plans (import-contract.md 계획 해시).
 */
function basis(plan: AixelImportPlan, choice: AixelImportChoice): string {
  const row = (path: string) => {
    const file = plan.files.find((f) => f.path === path)
    return file ? [file.path, file.base, file.game, file.bundle] : [path, null]
  }
  if (choice.kind === 'file') return JSON.stringify([choice, row(choice.path), choice.related?.map(row)])
  if (choice.kind === 'removed-direction') return JSON.stringify([choice, row(choice.path)])
  if (choice.kind === 'removed-trail') return JSON.stringify([choice, ['asset.json', ...TRAIL_PARTS.map(trailPath)].map(row)])
  if (choice.kind === 'item-made-for' || choice.kind === 'item-poses' || choice.kind === 'effect-sheet') {
    return JSON.stringify([choice, plan.files.map(file => row(file.path))])
  }
  if (choice.kind === 'removed-motion' && choice.directions) {
    const ids = new Set(choice.directions.map(d => d.motionId))
    const pairs = plan.motions.filter(m => m.motionId && ids.has(m.motionId))
    return JSON.stringify([choice, pairs, pairs.map(m => row(m.gameName + '.png'))])
  }
  const pair = plan.motions.find((m) => m.motionId === choice.motionId) ?? null
  const sheets = plan.files.filter((f) => f.motion !== null && (f.motion === choice.gameName || f.motion === pair?.gameName)).map((f) => row(f.path))
  // hand lives in asset.json; a new hand edit in the game changes that file.
  const extra = choice.kind === 'hand' ? [row('asset.json')] : []
  return JSON.stringify([choice, pair, sheets, extra])
}

/** Whether `answer` is allowed for `choice` (keep-game is off on a hand that no longer fits). */
export function answerAllowed(choice: AixelImportChoice, answer: AixelImportAnswer): boolean {
  if (answer.kind !== choice.kind) return false
  if (choice.kind === 'hand' || choice.kind === 'file' || choice.kind === 'lost-frames') return !choice.keepGameDisabledReason || answer.pick !== 'keep-game'
  if (choice.kind === 'item-poses') return !choice.keepGameDisabledReason || answer.pick !== 'keep'
  return true
}

/**
 * Answers of `before` that still hold in `next`: same choice id, and the files, values and motion behind the choice
 * did not change. An answer given while looking at a picture the game has since saved again is dropped and asked again.
 */
export function carryAnswers(before: AixelImportPlan | null, next: AixelImportPlan, answers: Record<string, AixelImportAnswer>): Record<string, AixelImportAnswer> {
  if (!before || before.source.assetId !== next.source.assetId || before.source.libraryId !== next.source.libraryId) return {}
  const kept: Record<string, AixelImportAnswer> = {}
  for (const choice of next.choices) {
    const answer = answers[choice.id]
    const old = before.choices.find((c) => c.id === choice.id)
    if (!answer || !old || !answerAllowed(choice, answer)) continue
    if (basis(before, old) !== basis(next, choice)) continue
    kept[choice.id] = answer
  }
  return kept
}
