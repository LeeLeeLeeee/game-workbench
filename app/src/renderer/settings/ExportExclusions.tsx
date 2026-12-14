import { useState } from 'react'
import type { ExportExclusions as Diagnosis } from '../../shared/exportExclusions'
import { errorText } from '../input'
import { Button } from '../ui'

export function ExportExclusions({ gameId }: { gameId: string }) {
  const [result, setResult] = useState<Diagnosis | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const presets = result?.status === 'complete' ? result.presets : null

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
      setNotice('제외 필터 복사 실패 · 입력란의 필터를 직접 선택해 복사하세요.')
    }
  }

  return <div className="field wide">
    <div><Button onClick={() => void diagnose()} disabled={busy}>제외할 파일 확인</Button></div>
    {busy && <p role="status" className="field-help">제외할 파일 확인 중…</p>}
    {problem && <p role="alert" className="field-help">{problem}</p>}
    {result?.status === 'incomplete' && <p role="alert" className="field-help">제외 검사 미완료 · 심볼릭 링크나 바이너리 리소스의 참조를 확인할 수 없습니다.</p>}
    {presets?.length === 0 && <p role="status" className="field-help">Godot 내보내기 프리셋 없음</p>}
    {presets?.map(({ name, platform, candidates, excludeFilter }, index) => (
      <section className="field" key={index}>
        <h3 className="field-label">{platform ? `${name} · ${platform}` : name}</h3>
        {!candidates.length ? <p className="field-help">제외할 파일 없음</p> : <>
          <p className="field-help">제외 후보 {candidates.length}개</p>
          <ul>{candidates.map(file => <li key={file.path} className="field-help"><code>{file.path}</code> · {file.reason}</li>)}</ul>
          <p className="field-help">Godot 내보내기 프리셋의 제외 필터에 붙여 넣으세요.</p>
          <textarea className="input mono" aria-label={`${name} 제외 필터`} value={excludeFilter} rows={3} readOnly />
          <div><Button onClick={() => void copy(name, excludeFilter)} aria-label={`${name} 제외 필터 복사`}>제외 필터 복사</Button></div>
        </>}
      </section>
    ))}
    {notice && <p role="status" className="field-help">{notice}</p>}
  </div>
}
