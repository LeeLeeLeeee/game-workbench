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
      setNotice(`${name} 제외 필터를 복사했습니다.`)
    } catch {
      setNotice('복사하지 못했습니다. 제외 필터를 직접 선택해 복사하세요.')
    }
  }

  return <div className="field wide">
    <div><Button onClick={() => void diagnose()} disabled={busy}>배포 제외 진단</Button></div>
    {busy && <p role="status" className="field-help">배포 프리셋과 등록 기록을 읽고 있습니다.</p>}
    {problem && <p role="alert" className="field-help">{problem}</p>}
    {result?.presets.length === 0 && <p role="status" className="field-help">게임 폴더에 Godot 배포 프리셋이 없습니다.</p>}
    {result?.presets.map(({ name, platform, candidates, excludeFilter }, index) => (
      <section className="field" key={index}>
        <h3 className="field-label">{platform ? `${name} · ${platform}` : name}</h3>
        {!candidates.length ? <p className="field-help">추가로 제외할 작업 파일을 확인하지 못했습니다.</p> : <>
          <ul>{candidates.map(file => <li key={file.path} className="field-help"><code>{file.path}</code> · {file.reason}</li>)}</ul>
          <p className="field-help">게임에서 이 파일을 쓰는지 확인한 뒤 Godot 배포 프리셋의 제외 필터에 제안 값을 붙여 넣으세요.</p>
          <textarea className="input mono" aria-label={`${name} exclude_filter`} value={excludeFilter} rows={3} readOnly />
          <div><Button onClick={() => void copy(name, excludeFilter)} aria-label={`${name} exclude_filter 복사`}>제외 필터 복사</Button></div>
        </>}
      </section>
    ))}
    {notice && <p role="status" className="field-help">{notice}</p>}
  </div>
}
