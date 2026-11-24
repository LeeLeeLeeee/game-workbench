import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENT_EFFORTS } from '../../shared/agents'
import { isAgentId } from '../agents/providers'
import type { Reviewer } from '../agents/review'

// The bridge's model review (2026-11-24): a Codex run's commands have no network, so tools/make/model_review.py asks
// the app through the Aseprite bridge folder. It shares the folder and request.json with Aseprite jobs, nothing else.

/** A model review for a run whose commands have no network: pictures are picture-<i>.png in the job. */
export type ReviewRequest = { operation: 'review'; by: 'claude' | 'codex'; model: string; effort: string | null; prompt: string; schema: Record<string, unknown>; pictures: number }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The checked review fields of a request.json whose operation is `review`. */
export function parseReviewRequest(value: Record<string, unknown>): ReviewRequest {
  const { by, model, effort, prompt, schema, pictures } = value
  if (!isAgentId(by)) throw new Error('판단할 프로그램이 claude·codex가 아닙니다')
  if (typeof model !== 'string' || !/^[A-Za-z0-9][\w.-]{0,63}$/.test(model)) throw new Error('잘못된 판단 모델')
  if (effort !== null && (typeof effort !== 'string' || !AGENT_EFFORTS[by].includes(effort))) throw new Error('잘못된 판단 깊이')
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 200_000) throw new Error('잘못된 판단 질문')
  if (!record(schema) || JSON.stringify(schema).length > 100_000) throw new Error('잘못된 답 형식')
  if (typeof pictures !== 'number' || !Number.isInteger(pictures) || pictures < 1 || pictures > 16) throw new Error('잘못된 그림 수')
  return { operation: 'review', by, model, effort, prompt, schema, pictures }
}

/**
 * Runs one review in `job`: log.txt is written here, and the result.json body comes back. `input` names a plain file
 * of the job (the bridge's own check); a missing reviewer is refused.
 */
export async function runReviewJob(job: string, request: ReviewRequest, review: Reviewer | null, input: (name: string) => string): Promise<{ ok: true; text: string; returncode: number | null }> {
  if (review === null) throw new Error('이 앱은 판단을 실행할 수 없습니다')
  const pictures = Array.from({ length: request.pictures }, (_, i) => input(`picture-${i}.png`))
  const out = await review({ by: request.by, model: request.model, effort: request.effort, prompt: request.prompt, schema: request.schema, dir: job, pictures })
  writeFileSync(join(job, 'log.txt'), out.log)
  return { ok: true, text: out.text, returncode: out.returncode }
}
