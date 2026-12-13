import { useCallback, useEffect, useState } from 'react'
import type { AixelPaletteChoices, AixelPaletteUse } from '../../shared/aixelImport'
import type { AixelPaletteRef } from '../../shared/types'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'

/** The words after a palette was copied: what changed, and which registered assets now have colours outside it. */
export function paletteUseText(result: Extract<AixelPaletteUse, { ok: true }>, update: boolean): string {
  const off = result.offPaletteAssets
  const done = update ? `게임 팔레트를 갱신했습니다 · 지금 v${result.version}` : `${result.file}에 v${result.version} 사본을 썼습니다`
  const names = off.slice(0, 5).join(', ') + (off.length > 5 ? ` 외 ${off.length - 5}개` : '')
  return `${done} · ${off.length ? `팔레트 밖 색이 있는 에셋 ${off.length}개: ${names}` : '팔레트 밖 색이 있는 에셋 없음'}`
}

/**
 * 게임 설정 › 게임 팔레트 › aixel 팔레트 (palettes.md 6절): pick a library palette; the game keeps a .gpl copy of its
 * version, and a newer version in aixel shows 「게임 팔레트 갱신」 instead of changing the game by itself.
 */
export function AixelPaletteField({ gameId, linked, disabled, onUsed }: {
  gameId: string
  linked: AixelPaletteRef | undefined
  disabled: boolean
  /** Re-reads the settings so the swatches show the new copy. */
  onUsed: () => Promise<void>
}) {
  const [choices, setChoices] = useState<AixelPaletteChoices | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const read = useCallback(() => {
    window.wb.aixelPalettes(gameId).then(setChoices, (e: unknown) => setMessage(errorText(e)))
  }, [gameId])
  // A version raised in aixel shows when the window is used again.
  useEffect(() => {
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [read, linked?.paletteId, linked?.version])

  const use = async (paletteId: string, update: boolean): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await window.wb.aixelUsePalette(gameId, paletteId)
      if (!result.ok) { setMessage(result.message); return }
      await onUsed()
      read()
      setMessage(paletteUseText(result, update))
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (choices === null) return <p className="caption"><Spinner />aixel 팔레트를 읽는 중…</p>
  if (choices.library === null) {
    return <p className="caption">{choices.why ?? 'aixel 라이브러리를 먼저 이으세요. 「게임」 탭의 aixel 라이브러리에서 폴더를 고릅니다.'}</p>
  }
  const state = choices.linked
  const missing = state !== null && !choices.palettes.some((p) => p.paletteId === state.paletteId)
  const newer = state !== null && state.latest !== null && state.latest > state.version
  const hint = choices.palettes.length === 0 ? 'aixel에서 팔레트를 먼저 만드세요 (라이브러리 › 팔레트 › 만들기).'
    : state === null ? '고르면 게임 폴더의 palettes/aixel에 .gpl 사본을 씁니다.'
      : missing ? `aixel에서 이 팔레트를 찾을 수 없습니다 · 게임 사본 v${state.version} 그대로 씀`
        : `게임에 v${state.version} 사본${newer ? '' : ' · aixel과 같은 판'}`
  const folder = choices.library.split(/[\\/]/).filter(Boolean).at(-1) ?? choices.library
  return <>
    <p className="field-help" title={choices.library}>라이브러리 「{folder}」 · 팔레트 {choices.palettes.length}개</p>
    <select aria-label="aixel 팔레트 고르기" className="input" value={state?.paletteId ?? ''} disabled={disabled || busy || choices.palettes.length === 0}
      onChange={(e) => { if (e.target.value) void use(e.target.value, false) }}>
      {state === null && <option value="">고르세요</option>}
      {missing && <option value={state.paletteId}>{state.paletteId} (aixel에 없음)</option>}
      {choices.palettes.map((p) => <option key={p.paletteId} value={p.paletteId}>{p.name} v{p.version} · {p.colors.length}색</option>)}
    </select>
    <div className="path-row">
      <p className="field-help" role="status">{hint}{newer && ` · 새 판 v${state.latest} 있음 (바뀐 색 ${state.changedColors}개)`}</p>
      {newer && <Button disabled={disabled || busy} onClick={() => void use(state.paletteId, true)}>게임 팔레트 갱신</Button>}
    </div>
    {choices.unreadable.length > 0 && <p className="field-help">읽지 못한 aixel 팔레트: {choices.unreadable.join(', ')}</p>}
    <p className="field-help" aria-live="polite">{busy ? '게임 팔레트를 쓰는 중…' : message ?? ' '}</p>
  </>
}
