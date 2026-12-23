import { expect, it, vi } from 'vitest'

vi.mock('../../src/main/config', () => ({ agentSettings: () => { throw new Error('not in this test') } }))
const { providerOf } = await import('../../src/main/agents/providers')

const job = { model: 'm', prompt: '자연스러운가', schema: { type: 'object' }, dir: '/game/art/make/.aseprite-bridge/j', pictures: ['/j/picture-0.png', '/j/picture-1.png'] }

it('runs fixed, read-only reviews', () => {
  // Codex in its read-only sandbox with the pictures attached; Claude with only the Read tool on the job folder.
  expect(providerOf('codex').buildReviewArgs({ ...job, by: 'codex', effort: 'high' })).toEqual(['exec', '--skip-git-repo-check', '-s', 'read-only', '-C', job.dir, '-m', 'm',
    '-c', 'model_reasoning_effort="high"', '-i', '/j/picture-0.png', '-i', '/j/picture-1.png',
    '--output-schema', `${job.dir}/schema.json`, '-o', `${job.dir}/answer.json`, '--', '자연스러운가'])
  const claude = providerOf('claude').buildReviewArgs({ ...job, by: 'claude', effort: null })
  expect(claude.slice(2)).toEqual(['--model', 'm', '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', 'Read', '--add-dir', job.dir])
  expect(claude[1]).toContain('/j/picture-0.png, /j/picture-1.png (Read로 엽니다)')
})
