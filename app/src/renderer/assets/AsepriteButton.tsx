import { useState } from 'react'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'

export function AsepriteButton({ gameId, name, source, motion }: { gameId: string; name: string; source: 'maker' | 'registered'; motion?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.wb.openAssetInAseprite(gameId, name, source, motion)
      if (!result.ok) setError(result.message)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return <div className="aseprite-open">
    <Button disabled={busy} icon={busy ? <Spinner /> : undefined} onClick={() => void open()} title="Aseprite 작업 파일을 엽니다. 작업 파일이 없으면 PNG를 엽니다.">{busy ? '여는 중…' : 'Aseprite로 열기'}</Button>
    {error && <p className="caption" role="alert">{error}</p>}
  </div>
}
