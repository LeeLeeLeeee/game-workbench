import { useState } from 'react'
import type { ExportExclusions as Diagnosis } from '../../shared/exportExclusions'
import { errorText } from '../input'
import { Button } from '../ui'

export function ExportExclusions({ gameId }: { gameId: string }) {
  const [result, setResult] = useState<Diagnosis | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')

  async function diagnose() {
    setBusy(true)
    setResult(null)
    setNotice('')
    setProblem('')
    try {
      setResult(await window.wb.diagnoseExportExclusions(gameId))
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function copy(name: string, filter: string) {
    try {
      await navigator.clipboard.writeText(filter)
      setNotice(`${name} · 제외 필터 복사됨`)
    } catch {
      setNotice('제외 필터 복사 실패')
    }
  }

  return <div className="field wide">
    <div><Button onClick={() => void diagnose()} disabled={busy}>제외할 파일 확인</Button></div>
    {busy && <p role="status" className="field-help">제외할 파일 확인 중…</p>}
    {problem && <p role="alert" className="field-help">{problem}</p>}
    {result?.presets.length === 0 && <p role="status" className="field-help">Godot 내보내기 프리셋 없음</p>}
    {result?.presets.map(({ name, platform, candidates, excludeFilter }, index) => (
      <section className="field" key={index}>
        <h3 className="field-label">{platform ? `${name} · ${platform}` : name}</h3>
        {!candidates.length ? <p className="field-help">제외할 파일 없음</p> : <>
          <p className="field-help">제외 후보 {candidates.length}개</p>
          <ul>{candidates.map(file => <li key={file.path} className="field-help"><code>{file.path}</code> · {file.reason}</li>)}</ul>
          <textarea className="input mono" aria-label={`${name} 제외 필터`} value={excludeFilter} rows={3} readOnly />
          <div><Button onClick={() => void copy(name, excludeFilter)} aria-label={`${name} 제외 필터 복사`}>제외 필터 복사</Button></div>
        </>}
      </section>
    ))}
    {notice && <p role="status" className="field-help">{notice}</p>}
  </div>
}
