import { useEffect, useRef, useState } from 'react'
import type { RegistrationFileChoices, RegistrationSearchAction, RegistrationSearchResult } from '../../../../shared/contracts/maker'
import { errorText } from '../../../input'
import { Button } from '../../../ui'

export function RegistrationFileChoiceForm({ review, disabled, onApprove }: {
  review: RegistrationFileChoices
  disabled: boolean
  onApprove: (approval: string) => void
}) {
  const [files, setFiles] = useState<Record<string, string>>({})
  return <fieldset disabled={disabled}>
    <legend>게임 파일 처리 선택</legend>
    <ul>{review.files.map(({ path, keep, replace, removes }) => <li key={path}>
      <label>
        <code>{path}</code>{' '}
        <select value={files[path] ?? ''} onChange={event => {
          const decision = event.target.value
          setFiles(previous => ({ ...previous, [path]: decision }))
        }}>
          <option value="">선택하세요</option>
          <option value="keep" disabled={!keep}>지금 게임 파일 유지</option>
          <option value="replace" disabled={!replace}>{removes ? '게임 파일 보관 후 삭제' : '다음부터 제작본으로 교체'}</option>
        </select>
      </label>
    </li>)}</ul>
    <Button variant="primary" disabled={disabled || review.files.some(({ path }) => !files[path])}
      onClick={() => onApprove(JSON.stringify({ token: review.token, files }))}>선택대로 게임에 다시 넣기</Button>
  </fieldset>
}

export function RegistrationFinder({ gameId, char, previous, onChanged }: {
  gameId: string
  char: string
  previous?: string
  onChanged: () => void | Promise<void>
}) {
  const [result, setResult] = useState<RegistrationSearchResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  useEffect(() => () => {
    if (pending.current) void window.wb.makerSearchRegistration(gameId, char, 'cancel').catch(() => undefined)
  }, [gameId, char])

  const search = async (action: RegistrationSearchAction) => {
    setBusy(true)
    setError(null)
    pending.current = action !== 'cancel'
    try {
      const next = await window.wb.makerSearchRegistration(gameId, char, action)
      pending.current = next.state === 'more'
      setResult(next)
      if (next.state === 'reinstall') await onChanged()
    } catch (e) {
      pending.current = false
      setError(errorText(e))
    } finally { setBusy(false) }
  }
  const link = async (approval: string) => {
    setBusy(true)
    setError(null)
    try {
      const linked = await window.wb.makerLinkRegistration(gameId, char, approval)
      if (!linked.ok) {
        setResult(null)
        setError(linked.message ?? '등록본을 연결할 수 없습니다.')
        return
      }
      await onChanged()
    } catch (e) { setError(errorText(e)) }
    finally { setBusy(false) }
  }
  return <div role="group" aria-label="이동한 등록본 찾기">
    {previous && <p className="caption">기록에 있는 경로 <code>{previous}</code></p>}
    {result?.message && <p role="status">{result.message}</p>}
    {error && <p role="alert">{error}</p>}
    {result?.expected && <p>현재 설정의 경로 <code>{result.expected}</code></p>}
    {!!result?.found?.length && <div>찾은 경로<ul>{result.found.map(path => <li key={path}><code>{path}</code></li>)}</ul></div>}
    {!!result?.remaining?.length && <div>확인하지 못한 경로{result.pending ? ` · 대기 폴더 ${result.pending}개` : ''}<ul>
      {result.remaining.map(path => <li key={path}><code>{path}</code></li>)}</ul></div>}
    {!!result?.changedPaths?.length && <div>마지막 등록 이후 달라진 파일<ul>
      {result.changedPaths.map(path => <li key={path}><code>{path}</code></li>)}</ul></div>}
    {result?.state === 'more' ? <>
      <Button disabled={busy} onClick={() => void search('continue')}>이어서 찾기</Button>
      <Button disabled={busy} onClick={() => void search('cancel')}>탐색 취소</Button>
    </> : <Button disabled={busy} onClick={() => void search('start')}>이동한 등록본 찾기</Button>}
    {result?.approval && <Button disabled={busy} onClick={() => void link(result.approval!)}>이 경로에 연결</Button>}
  </div>
}
