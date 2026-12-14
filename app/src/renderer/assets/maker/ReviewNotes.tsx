import { useState } from 'react'
import type { CandidatePreview, StepCheck } from '../../../shared/maker/files'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { JobStep } from '../../../shared/maker/job'
import type { MakerDiagnosis } from '../../../shared/types'
import { Button, Icon } from '../../ui'
import { CAUSE_WORDS, checkLabel, diagnosisLines, issueGroups, previewQuality, previewSummary, type IssueGroup } from './helpers'

/** A diagnosis this short opens unfolded. */
const SHORT_DIAGNOSIS = 240

/**
 * Under a 디자인 후보: the agent's dry run of 02 (칸 크기 · 키 · 맞음) and how densely it was drawn, problems and dense or
 * speckled drawing as warnings. Nothing without one.
 */
export function CandidateNote({ preview, oneLine = false, kind, sharedWarnings }: { preview: CandidatePreview | null
  sharedWarnings?: ReadonlySet<string>
  /** Names the checks as 자세히 does for this kind (a tileset's alpha is 투명 칸; U2 review P3-2). */
  kind?: ReadyAssetKind
  /** Under a candidate on the review screen: the summary on one line (the rest of it in its title), so three fit side by
   *  side; the warnings below it in full (U1 review: a cut warning cannot be read). */
  oneLine?: boolean }) {
  const summary = previewSummary(preview)
  if (summary === null) return null
  const quality = previewQuality(preview).filter((q) => !q.warn || !sharedWarnings?.has(q.text))
  const problems = preview?.ok && preview.fits
    ? summary.problems.filter((text) => !sharedWarnings?.has(text)) : summary.problems
  const warn = !preview?.ok || !preview.fits || problems.length > 0 || quality.some((q) => q.warn)
  const issues = checkIssues(preview?.checks ?? [], kind)
  if (oneLine) {
    const info = [`미리보기: ${summary.line}`, ...quality.filter((q) => !q.warn).map((q) => q.text)]
    const warnings = [...quality.filter((q) => q.warn).map((q) => q.text), ...problems]
    return <div className="mk-preview-note mk-preview-compact" data-warn={warn}>
      <p className="caption mk-preview-line" title={info.join('\n')}>{info.join(' · ')}</p>
      {warnings.map((text) => <p key={text} className="mk-preview-problem">{text}</p>)}
      {issues}
    </div>
  }
  return <div className="mk-preview-note" data-warn={warn}>
    <p className="caption">미리보기: {summary.line}</p>
    {quality.map((q) => <p key={q.text} className={q.warn ? 'mk-preview-problem' : 'caption'}>{q.text}</p>)}
    {problems.map((p) => <p key={p} className="mk-preview-problem">{p}</p>)}
    {issues}
  </div>
}

/** Lines shown before the rest fold under 나머지. */
const SHOWN_ISSUES = 5

const issueLine = (group: IssueGroup) => <li key={group.text}>
  {group.color && <span className="mk-issue-swatch" style={{ background: group.color }} aria-hidden="true" />}{group.text}
</li>

/**
 * Where each failed check points (U-format issues): `<검사>에 걸린 곳:` and a line per colour and the material it was read
 * as, with its tiles; the colours past the first few fold. Checks without issues (old files) add nothing: their detail
 * is already the reason shown. A plain function, not a component, so the review harness reads its words.
 */
export function checkIssues(checks: readonly StepCheck[], kind?: ReadyAssetKind) {
  const failed = checks.filter((c) => !c.ok && c.issues !== undefined && c.issues.length > 0)
  if (failed.length === 0) return null
  return failed.map((check) => {
    const groups = issueGroups(check.issues ?? [])
    return <div key={`${check.id}/${check.candidate ?? ''}`} className="mk-check-issues">
      <p className="mk-preview-problem">{checkLabel(check.id, kind)}에 걸린 곳: </p>
      <ul>{groups.slice(0, SHOWN_ISSUES).map(issueLine)}</ul>
      {groups.length > SHOWN_ISSUES && <details><summary style={{ minHeight: 36 }}>나머지 {groups.length - SHOWN_ISSUES}가지</summary><ul>{groups.slice(SHOWN_ISSUES).map(issueLine)}</ul></details>}
    </div>
  })
}

/** A failed step's recorded cause and its diagnosis. */
export function FailureNote({ step, diagnosis, onReveal, onRead }: {
  step: JobStep
  diagnosis: MakerDiagnosis | null
  onReveal: (file: string) => void
  onRead: (file: string) => Promise<string | null>
}) {
  if (step.cause === null && diagnosis === null) return null
  return <section aria-label="실패 원인" className="mk-failure">
    {step.cause !== null && <p className="mk-failure-cause">원인: <strong>{CAUSE_WORDS[step.cause]}</strong></p>}
    {diagnosis !== null && <Diagnosis key={diagnosis.file} diagnosis={diagnosis} onReveal={onReveal} onRead={onRead} />}
  </section>
}

function Diagnosis({ diagnosis, onReveal, onRead }: {
  diagnosis: MakerDiagnosis
  onReveal: (file: string) => void
  onRead: (file: string) => Promise<string | null>
}) {
  const [full, setFull] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const readFull = async () => {
    setState('loading')
    const text = await onRead(diagnosis.file).catch(() => null)
    setFull(text)
    setState(text === null ? 'failed' : 'idle')
  }
  const partial = diagnosis.truncated && full === null
  const text = full ?? diagnosis.text
  const lines = text === null ? [] : diagnosisLines(text)
  return <details className="mk-diagnosis" open={!diagnosis.truncated && (diagnosis.text ?? '').length <= SHORT_DIAGNOSIS}>
    <summary style={{ minHeight: 36 }}>에이전트 진단</summary>
    {text === null ? <p className="caption">진단 읽기 실패</p> : <div className="mk-diagnosis-text" aria-label={partial ? '진단 일부' : '진단 전문'} tabIndex={0}>
      {lines.map((line, i) => line.kind === 'heading' ? <p key={i} className="mk-diagnosis-head">{line.text}</p>
        : <p key={i} data-item={line.kind === 'item'}>{line.text}</p>)}
    </div>}
    {partial && <>
      <span className="caption" role="status">{state === 'failed' ? '진단 전문 읽기 실패' : '진단 일부'}</span>
      <Button style={{ minHeight: 36 }} disabled={state === 'loading'} onClick={() => void readFull()}>더 보기</Button>
    </>}
    <Button style={{ minHeight: 36 }} icon={<Icon name="folder" />} onClick={() => onReveal(diagnosis.file)}>진단 파일 위치 열기</Button>
  </details>
}
