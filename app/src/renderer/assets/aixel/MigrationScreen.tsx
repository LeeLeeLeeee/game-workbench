import { useEffect, useState } from 'react'
import { ASSET_KINDS } from '../../../shared/maker/kinds'
import { isMigrationAseprite, migrationHandEditNote, type MigrationBatchCommand, type MigrationEntry, type MigrationPreparedHead,
  type MigrationRecheck, type MigrationScreenData, type MigrationSource, type MigrationStep } from '../../../shared/migration'
import { errorText } from '../../input'
import { Button, ScreenHeader } from '../../ui'
import './migration.css'

const folderName = (root: string) => root.split(/[\\/]/).at(-1) ?? root
const kindLabel = (kind: string) => ASSET_KINDS.find(item => item.id === kind)?.label ?? (kind === 'effect' ? '이펙트' : kind)
const sourceLabels: Record<MigrationSource['mode'], string> = { game: '게임 사본', original: '게임 원본', rehearsal: '리그 연습 사본' }
const steps: Record<MigrationStep, string> = { prepare: '준비', compare: '비교', adopt: '등록·재생 확인', ownership: '관리 기록' }
const states: Record<MigrationEntry['status']['state'], string> = {
  pending: '대기', running: '진행 중', complete: '완료', deferred: '보류', failed: '실패', managed: '이미 관리 중'
}

// 「다시 조사」 queued an entry for 「옮기기」 while its pick can still be revised or dropped.
const queuedDeferral = (entry: MigrationEntry) => entry.status.state === 'pending' && !entry.abandonedAt ? entry.queuedFrom : undefined

/** One entry of a plan; exported for its render test. */
export function MigrationEntryRow({ entry, lockReason, recheck, abandon }: {
  entry: MigrationEntry; lockReason: string | null; recheck: (pick: MigrationRecheck) => void; abandon: () => void
}) {
  const [lastEdit, setLastEdit] = useState(entry.recheck?.lastEdit ?? '')
  const [headSet, setHeadSet] = useState(false)
  const { status } = entry
  const links = [...new Set(entry.source.references.filter(ref => ref.kind === 'asset').map(ref => ref.value))]
  const queued = queuedDeferral(entry)
  const deferred = status.state === 'deferred' && !entry.abandonedAt ? status : queued
  const candidates = deferred?.candidates ?? []
  const heads = candidates.flatMap((candidate): MigrationPreparedHead[] => {
    const confirmed = /^(.+) v([1-9]\d*)$/.exec(candidate)
    if (confirmed) return [{ state: 'confirmed', stageId: confirmed[1], version: Number(confirmed[2]) }]
    const draft = entry.prepared?.heads.find(head => head.state === 'draft' && candidate === `${head.stageId} 작업본`)
    return draft ? [draft] : []
  })
  const needsSource = (deferred?.reason === 'ambiguous-source' || deferred?.reason === 'comparison-differs') && candidates.length > 0
  const needsHeads = deferred?.reason === 'prepared-changed' && candidates.length > 0
  const reason = lockReason ?? (needsSource && !candidates.includes(lastEdit) ? '손질본 미선택'
    : needsHeads && (!headSet || candidates.length !== heads.length) ? '비교할 판 미확인' : null)
  return <li className="mg-entry">
    <div><strong>{entry.source.name}</strong> · {kindLabel(entry.source.kind)}<div className="mg-path">{entry.source.originalPath}</div>
      {links.length > 0 && <div className="mg-path">먼저 옮길 에셋: {links.join(', ')}</div>}</div>
    <div>
      <b>{entry.abandonedAt ? '그만둠' : states[status.state]}</b>
      {'step' in status && <> · {steps[status.step]}</>}
      {'message' in status && <p>{status.message}</p>}
      {entry.source.kind === 'character' && entry.source.destination.mode === 'registered' &&
        isMigrationAseprite(needsSource && lastEdit ? lastEdit : entry.prepared?.lastEdit) && <p>{migrationHandEditNote}</p>}
      {deferred && <>
        <p>{queued ? '다시 조사함 · 「옮기기」에서 옮김' : deferred.fix}</p>
        {needsSource && <label>손질본 <select className="input" value={lastEdit} onChange={event => setLastEdit(event.target.value)}>
          <option value="">고르기</option>{candidates.map(candidate => <option key={candidate}>{candidate}</option>)}
        </select></label>}
        {needsHeads && <label><input type="checkbox" checked={headSet} onChange={event => setHeadSet(event.target.checked)} /> 이 판을 다시 비교 · {candidates.join(', ')}</label>}
        {!needsSource && !needsHeads && candidates.length > 0 && <ul>{candidates.map(candidate => <li key={candidate}>{candidate}</li>)}</ul>}
        <div className="mg-entry-actions">
          <Button disabled={Boolean(reason)} disabledReason={reason} onClick={() => recheck({
            entryId: entry.entryId, ...(needsSource && { lastEdit }), ...(needsHeads && { prepared: heads })
          })}>다시 조사</Button>
          {!entry.registration && !entry.published && !entry.ownership && <Button disabled={Boolean(lockReason)} disabledReason={lockReason} onClick={abandon}>이 항목 그만두기</Button>}
        </div>
      </>}
    </div>
  </li>
}

export function MigrationScreen({ gameId, onBack }: { gameId: string; onBack: () => void }) {
  const [data, setData] = useState<MigrationScreenData>({ copies: [], plans: [] })
  const [selected, setSelected] = useState<string[]>([])
  const [withoutStyle, setWithoutStyle] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let visible = true
    let timer = 0
    const read = async () => {
      try {
        const result = await window.wb.migrationList(gameId)
        if (visible) setData(result)
      } catch (error) {
        if (visible) setNotice(errorText(error))
      } finally {
        if (visible) timer = window.setTimeout(() => void read(), 700)
      }
    }
    void read()
    return () => { visible = false; window.clearTimeout(timer) }
  }, [gameId])

  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    setNotice('')
    try { await fn(); setData(await window.wb.migrationList(gameId)) }
    catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  const batch = (command: MigrationBatchCommand) => void act(async () => {
    const result = await window.wb.migrationBatch(gameId, command)
    setNotice(result.filter(item => item.why).map(item => `${folderName(item.root)} · ${item.why}`).join('\n'))
  })
  const toggle = (root: string) => setSelected(paths => paths.includes(root) ? paths.filter(path => path !== root) : [...paths, root])
  const picked = data.copies.filter(copy => selected.includes(copy.source.root))
  const needsBackup = new Set(data.copies.filter(copy => copy.source.mode === 'original' && copy.backupConfirmed !== true).map(copy => copy.source.root))
  const backupReason = '백업 확인 필요'
  const pickedNeedsBackup = picked.some(copy => needsBackup.has(copy.source.root))
  const confirmOriginal = () => void act(async () => {
    const root = await window.wb.migrationConfirmOriginal(gameId)
    if (root) setSelected(paths => [...new Set([...paths, root])])
  })
  const planTarget = (root: string, planId: string) => ({ root, planId })
  const activePlans = data.plans.filter(({ plan }) => selected.includes(plan.source.root) && !needsBackup.has(plan.source.root))
  const inProgress = (root: string) => data.plans.some(({ plan, busy }) => plan.source.root === root && (busy || plan.entries.some(entry =>
    ['pending', 'running', 'failed'].includes(entry.status.state) || ['pending', 'installed', 'reverting'].includes(entry.registration?.state ?? ''))))
  const selectable = {
    execute: activePlans.filter(({ plan, busy }) => !busy && plan.entries.some(entry => entry.status.state === 'pending') &&
      !plan.entries.some(entry => entry.status.state === 'running')),
    resume: activePlans.filter(({ plan, busy }) => !busy && plan.entries.some(entry => entry.status.state === 'running')),
    'retry-failed': activePlans.filter(({ counts, busy }) => !busy && counts.failed > 0)
  }
  const surveyReason = busy ? '처리 중…' : picked.length === 0 ? '이전 대상 미선택'
    : pickedNeedsBackup ? backupReason
    : picked.some(copy => !copy.library) ? 'aixel 라이브러리 미연결'
    : picked.some(copy => inProgress(copy.source.root)) ? '이전 진행 중' : null

  return <main className="mg-screen" aria-label="aixel 일괄 이전">
    <ScreenHeader title="aixel 일괄 이전" back={{ label: '에셋', onClick: onBack }} />
    <div className="mg-scroll">
      <section>
        <div className="mg-heading"><h2>이전 대상</h2><div>
          <Button disabled={busy} disabledReason="처리 중…" onClick={() => void act(async () => {
            const root = await window.wb.migrationPickCopy(gameId, false)
            if (root) setSelected(paths => [...new Set([...paths, root])])
          })}>게임 사본 고르기</Button>
          <Button disabled={busy} disabledReason="처리 중…" onClick={() => void act(async () => {
            const root = await window.wb.migrationPickCopy(gameId, true)
            if (root) setSelected(paths => [...new Set([...paths, root])])
          })}>연습 사본 고르기</Button>
          <Button disabled={busy} disabledReason="처리 중…" onClick={confirmOriginal}>게임 원본 고르기</Button>
        </div></div>
        {data.copies.map(copy => <div className="mg-copy" key={copy.source.root}>
          <label><input type="checkbox" checked={selected.includes(copy.source.root)} onChange={() => toggle(copy.source.root)} />
            <strong>{folderName(copy.source.root)}</strong> · {sourceLabels[copy.source.mode]}
            <span className="mg-path">{copy.source.root}</span>
          </label>
          <div><div className="mg-path">{copy.library?.root ?? 'aixel 라이브러리 미연결'}</div>
            <Button disabled={busy || inProgress(copy.source.root)} disabledReason={busy ? "처리 중…" : "이전 진행 중"}
              onClick={() => void act(() => window.wb.migrationPickLibrary(gameId, copy.source.root))}>{copy.library ? '라이브러리 바꾸기' : 'aixel 라이브러리 연결'}</Button>
            {copy.source.mode === 'game' && copy.library && <label><input type="checkbox"
              disabled={busy || inProgress(copy.source.root)} checked={withoutStyle.includes(copy.source.root)}
              onChange={event => {
                const checked = event.currentTarget.checked
                setWithoutStyle(paths => checked ? [...paths, copy.source.root] : paths.filter(path => path !== copy.source.root))
              }} />화풍 없이 이전</label>}
            {needsBackup.has(copy.source.root) && <Button disabled={busy} disabledReason="처리 중…" onClick={confirmOriginal}>백업 확인</Button>}
          </div>
        </div>)}
      </section>
      <section>
        <div className="mg-heading"><h2>이전 계획</h2></div>
        <div className="mg-actions">
          <Button variant="primary" disabled={Boolean(surveyReason)} disabledReason={surveyReason} onClick={() => batch({ action: 'survey',
            copies: picked.flatMap(copy => copy.library ? [{ source: copy.source, library: copy.library,
              ...(withoutStyle.includes(copy.source.root) ? { withoutStyle: true as const } : {}) }] : [])
          })}>조사</Button>
          {(['execute', 'resume', 'retry-failed'] as const).map((action, index) => <Button key={action} disabled={busy || !selectable[action].length}
            disabledReason={busy ? '처리 중…' : pickedNeedsBackup ? backupReason : ['옮길 계획 미선택', '중단된 계획 미선택', '실패한 계획 미선택'][index]}
            onClick={() => batch({ action, plans: selectable[action].map(({ plan }) => planTarget(plan.source.root, plan.planId)) })}>
            {['옮기기', '이어서 옮기기', '실패 항목 다시 옮기기'][index]}
          </Button>)}
        </div>
        <div className="mg-notice" role="status">{notice || (busy ? '처리 중…' : '')}</div>
        {data.plans.map(({ plan, counts, busy: running }) => {
          const priority: MigrationEntry[] = []
          const waiting: MigrationEntry[] = []
          const other: MigrationEntry[] = []
          for (const entry of plan.entries) {
            if (!entry.abandonedAt && (entry.status.state === 'deferred' || queuedDeferral(entry))) priority.push(entry)
            else if (!entry.abandonedAt && entry.status.state === 'pending') waiting.push(entry)
            else other.push(entry)
          }
          const renderEntry = (entry: MigrationEntry) => <MigrationEntryRow key={entry.entryId} entry={entry}
            lockReason={busy || running ? '이전 진행 중' : needsBackup.has(plan.source.root) ? backupReason : null}
            recheck={pick => batch({ action: 'recheck', ...planTarget(plan.source.root, plan.planId), entries: [pick] })}
            abandon={() => batch({ action: 'abandon', ...planTarget(plan.source.root, plan.planId), entryId: entry.entryId })} />
          return <article className="mg-plan" key={plan.planId} aria-label={`${folderName(plan.source.root)} 계획`}>
            <div className="mg-heading"><h3>{folderName(plan.source.root)} · {sourceLabels[plan.source.mode]} · {new Date(plan.createdAt).toLocaleString('ko-KR')}</h3>
              <span>{[
                plan.source.mode === 'original' && (needsBackup.has(plan.source.root) ? backupReason : '백업 확인됨'),
                plan.withoutStyle && '화풍 없이 이전',
                running ? '진행 중' : plan.entries.some(entry => entry.status.state === 'running') && '중단됨'
              ].filter(Boolean).join(' · ')}</span></div>
            <p role="status">전체 {counts.total} · 완료 {counts.complete} · 보류 {counts.deferred} · 실패 {counts.failed} · 이미 관리 {counts.managed}</p>
            <progress aria-label="처리한 항목 수" max={counts.total || 1} value={counts.complete + counts.deferred + counts.failed} />
            {(priority.length > 0 || other.length > 0) && <ul className="mg-entries">{[...priority, ...other].map(renderEntry)}</ul>}
            {waiting.length > 0 && <details className="mg-waiting">
              <summary>대기 {waiting.length}개</summary>
              <ul className="mg-entries">{waiting.map(renderEntry)}</ul>
            </details>}
            {plan.retained.length > 0 && <details><summary>이전 대상 폴더에 남기는 자료 {plan.retained.length}개</summary>
              <ul>{plan.retained.map(item => <li key={item.originalPath}>{item.originalPath} · {item.reason}
                {item.references.length > 0 && <ul>{item.references.map(ref => <li key={`${ref.file}:${ref.value}`}>{ref.file} · {ref.value}</li>)}</ul>}
              </li>)}</ul>
            </details>}
          </article>
        })}
      </section>
    </div>
  </main>
}
