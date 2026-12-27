import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FIGHTER_DEFAULTS } from '../../../shared/characterSettings'
import type { RoomActorImage } from '../../../shared/maker/room'
import { STANDIN_HERO, standinName } from '../../../shared/maker/standin'
import type { CharacterView } from '../../../shared/types'
import { Button } from '../../ui'
import { CharacterScreen } from '../character/CharacterScreen'
import { useCharacterGame } from '../character/useCharacterGame'
import { StageValue } from './RoomStageParts'

// A single frame for the existing jump stage. No character or sheet is written to the game.
function preview(actor: RoomActorImage): CharacterView {
  const { width, height, data } = actor.image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  const badge = { text: '임시', tier: 'notyet' as const }
  return {
    name: STANDIN_HERO, role: 'player', displayName: standinName(STANDIN_HERO), dir: '', summary: '', paletteName: null,
    paletteIssue: null, paletteSwatches: [], badge, weaponPart: false,
    motions: [{ name: '기준그림', file: actor.file, sheet: { image: canvas.toDataURL(), sheetWidth: width, sheetHeight: height,
      frameWidth: width, frameHeight: height, frameCount: 1 }, expectedFrames: 1, hasVisibleFrames: true, framesLabel: '1', fps: 10,
      checks: [], autoBadge: badge, colors: [], offPalette: [], offPixels: [], offSummary: null, light: null, normalIssuePixels: [] }]
  }
}

function HeroSpeed({ gameId, disabled }: { gameId: string; disabled: boolean }) {
  const save = useCharacterGame(gameId, STANDIN_HERO)
  const speed = save.settings.speed ?? FIGHTER_DEFAULTS.speed.player
  return <StageValue label="주인공 빠르기" value={speed} text={`1초에 ${speed}px`} disabled={disabled || !save.game}
    onChange={value => save.commit(settings => ({ ...settings, speed: Math.max(1, Math.min(600, Math.round(value))) }))} />
}

export function StandinHero({ gameId, actor, side, disabled }: { gameId: string; actor: RoomActorImage; side: boolean; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const character = useMemo(() => open && preview(actor), [open, actor])
  useEffect(() => {
    if (!open) return
    dialog.current?.showModal()
    dialog.current?.focus()
  }, [open])
  if (!side) return <HeroSpeed gameId={gameId} disabled={disabled} />
  return <>
    <Button disabled={disabled} onClick={() => setOpen(true)}>뛰어 보기</Button>
    {character && createPortal(<dialog ref={dialog} className="room-create-screen standin-jump" onClose={() => setOpen(false)}>
      <CharacterScreen gameId={gameId} character={character} characters={[]} backLabel="방으로" onBack={() => dialog.current?.close()}
        onInspect={() => {}} onCharacter={() => {}} onShow={() => {}} onGym={() => {}} onReload={() => {}} />
    </dialog>, document.body)}
  </>
}
