import { useMemo } from 'react'
import { effectLayers, sheetLoops, type EffectFile, type EffectLayer, type SheetSpec, type SkillFile } from '../../../shared/playAssets'
import { suggestPeak } from '../../../shared/skillStage'
import { effectSheetKey } from '../../gym/playDraw'
import { effectPeak, type Fight } from './skillFight'

interface Props {
  effect?: EffectFile; sheets: ReadonlyMap<string, ImageBitmap>; skill: SkillFile; index: number; fight: Fight
  left: number; scale: number; cuts: number; locked: boolean; change: (next: (now: SkillFile) => SkillFile) => void
}

export function EffectCuts(props: Props) {
  const { effect, sheets } = props
  if (!effect) return null
  const layers = effectLayers(effect).filter(layer => !layer.hidden)
  return layers.map(layer => {
    if (layer.style !== 'sheet' || sheetLoops(layer.sheet, layer.lasts)) return null
    const image = sheets.get(effectSheetKey(effect.id, layer.sheet.file))
    return image && <LayerCuts key={layer.id} {...props} image={image} layer={layer} multiple={layers.length > 1} />
  })
}

export function suggested(image: ImageBitmap, sheet: SheetSpec) {
  const { frameWidth: w, frameHeight: h } = sheet
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  return suggestPeak(sheet.durations.map((_, frame) => {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(image, w * frame, 0, w, h, 0, 0, w, h)
    const pixels = ctx.getImageData(0, 0, w, h).data
    let count = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) count++
    return count
  }))
}

function LayerCuts({ image, layer, multiple, skill, fight, index, left, scale, cuts, locked, change }: Props & {
  image: ImageBitmap; layer: EffectLayer & { sheet: SheetSpec }; multiple: boolean
}) {
  const { sheet, trigger } = layer, { frameWidth: w, frameHeight: h } = sheet
  const suggestion = useMemo(() => multiple ? null : suggested(image, sheet), [image, sheet, multiple])
  const ref = skill.effects[index], peak = ref.peak?.layer === layer.id ? ref.peak.frame : suggestion
  const { hit, picked, delay, match, move } = effectPeak(skill, ref, fight, layer, peak, cuts)
  const delta = match?.delta ?? 0
  const label = !picked ? '정점 컷을 고르세요' : !hit ? '맞지 않음' : !match ? '나오지 않음' :
    delta === 0 ? '명중과 동시에 · 0ms' : `${Math.abs(delta)}ms ${delta > 0 ? '늦음' : '빠름'}`
  const patch = (part: Partial<typeof ref>) => change(now => ({ ...now, effects: now.effects.map((item, i) => i === index ? { ...item, ...part } : item) }))
  return <div className="st-row st-peaks">
    <span className="st-name" title={layer.id}>{multiple ? layer.id : '정점'}</span>
    <div style={{ left: left + delay * scale }}>
      {sheet.durations.map((ms, frame) => <button key={frame} type="button" disabled={locked} aria-pressed={peak === frame}
        title={`${frame + 1}번 컷 · ${ms}ms`} aria-label={`${frame + 1}번 컷을 정점으로`} style={{ width: Math.max(4, ms * scale) }}
        onClick={() => patch({ peak: { layer: layer.id, frame } })}>
        <canvas width={w} height={h} style={{ imageRendering: sheet.display === 'smooth' ? 'auto' : undefined }} ref={node => { node?.getContext('2d')?.drawImage(image, frame * w, 0, w, h, 0, 0, w, h) }} />
      </button>)}
      <span>{picked && (ref.peak ? '정점이 ' : '추천 정점이 ')}{label}</span>
      {match && delta !== 0 && <button type="button" disabled={locked || !move}
        title={trigger !== 'inherit' ? '레이어의 시작 조건으로 정해집니다' : match.frame === null ? '더 가까운 시작 컷이 없습니다' : ref.at === 'hit' ? '맞는 순간에 시작' : `동작 ${match.frame + 1}번 컷에서 ${match.delayMs}ms 뒤 시작`}
        onClick={() => move && peak !== null && patch({ ...move, peak: { layer: layer.id, frame: peak } })}>정점에 맞추기</button>}
    </div>
  </div>
}
