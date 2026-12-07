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
  if (choice.kind === 'file') {
    const paths = choice.rigPaths ? [...choice.rigPaths, 'asset.json'] : [choice.path]
    return JSON.stringify([choice, paths.map(row)])
  }
  const pair = plan.motions.find((m) => m.motionId === choice.motionId) ?? null
  const sheets = plan.files.filter((f) => f.motion !== null && (f.motion === choice.gameName || f.motion === pair?.gameName)).map((f) => row(f.path))
  // hand lives in asset.json; a new hand edit in the game changes that file.
  const extra = choice.kind === 'hand' ? [row('asset.json')] : []
  return JSON.stringify([choice, pair, sheets, extra])
}

/** Whether `answer` is allowed for `choice` (keep-game requires a valid hand or rig). */
export function answerAllowed(choice: AixelImportChoice, answer: AixelImportAnswer): boolean {
  if (answer.kind !== choice.kind) return false
  return !((choice.kind === 'hand' || choice.kind === 'file') && choice.keepGameDisabledReason && 'pick' in answer && answer.pick === 'keep-game')
}

/**
 * Answers of `before` that still hold in `next`: same choice id, and the files, values and motion behind the choice
 * did not change. An answer given while looking at a picture the game has since saved again is dropped and asked again.
 */
export function carryAnswers(before: AixelImportPlan | null, next: AixelImportPlan, answers: Record<string, AixelImportAnswer>): Record<string, AixelImportAnswer> {
  if (!before || before.source.assetId !== next.source.assetId) return {}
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
