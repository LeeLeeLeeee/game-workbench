import type { RejoinAnswers, RejoinMotion, RejoinPrompt } from './aixelImport'

export const motionKey = (name: string) => name.normalize('NFC').toLowerCase()

export function rejoinProblem(prompt: RejoinPrompt, row: RejoinMotion, answers: RejoinAnswers) {
  const answer = answers[row.id]
  if (answer?.pick !== 'rename') return null
  const name = typeof answer.name === 'string' ? answer.name.trim().normalize('NFC') : ''
  if (!name) return '새 이름을 적으세요.'
  if (/^\.|[\\/:\u0000-\u001f]|_(n|albedo)$/i.test(name)) return '다른 이름을 적으세요.'
  const taken = new Set(prompt.occupied.map(motionKey))
  for (const other of prompt.motions) {
    const next = answers[other.id]
    if (row.id === other.id || next?.pick !== 'rename' || typeof next.name !== 'string') continue
    for (const suffix of other.suffixes) taken.add(motionKey(next.name.trim() + suffix))
  }
  const duplicate = row.suffixes.map(suffix => name + suffix).find(part => taken.has(motionKey(part)))
  return duplicate ? '「' + duplicate + '」 이름이 겹칩니다.' : null
}
