import { PNG } from 'pngjs'
import { planPathEffect, pathEffectPixels } from '../../shared/pathEffectPixels'
import { parsePlacement, pathApplies, pathValue, type PathPlacement, type PathRef } from '../../shared/paths'
import { newEffectLayer, withEffectLayers } from '../../shared/playAssets'
import type { PlaySaveResult } from '../../shared/types'
import { readSettings } from '../workbench'
import { getPath } from './pathStore'
import { publishPathEffect } from './playAssets'

export function exportPathEffect(game: string, ref: PathRef, sha256: string, placement: PathPlacement): PlaySaveResult {
  try {
    const source = pathValue(getPath(game, ref))
    if (source.sha256 !== sha256) throw new Error('원본 판의 내용이 달라졌습니다. 판을 다시 열어 주세요.')
    if (!pathApplies(readSettings(game).view === 'top' ? 'top-down' : 'side', source.path))
      throw new Error('옆모습 게임의 옆모습 경로를 골라 주세요.')
    const applied = pathValue(parsePlacement(placement))
    const plan = pathValue(planPathEffect(source.path, applied))
    const { frameWidth, frameHeight, frameCount } = plan.sheet
    const png = new PNG({ width: frameWidth * frameCount, height: frameHeight })
    for (let i = 0; i < frameCount; i++) {
      const pixels = pathEffectPixels(plan, i)
      const stride = frameWidth * 4
      for (let y = 0; y < frameHeight; y++) png.data.set(pixels.subarray(y * stride, (y + 1) * stride), (y * frameCount + i) * stride)
    }
    const material = newEffectLayer('layer-1', { style: 'sheet', sheet: plan.sheet })
    const effect = withEffectLayers({
      id: 'new', name: source.path.name, description: source.path.meaning, pathSource: { ...source, placement: applied }
    }, [{ ...material, attach: 'attacker' }])
    return publishPathEffect(game, effect, PNG.sync.write(png))
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
