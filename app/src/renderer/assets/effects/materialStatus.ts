import type { EffectMaterialView } from '../../../shared/assetEffects'
import type { ScreenStatus } from '../../ui'

/**
 * The effects tab's 상태 한 줄 and whether 머티리얼 만들기 is on (AssetFx-Export): 만드는 중, 켠 효과 없음, 실패, 효과 없음,
 * 없음, 만들어짐 · 같음, 다름. What is true now comes before an earlier failure (F2b P3-7), and a material made before
 * nothing was on says so (lead decision 2).
 */
export function materialStatus({ effects, active, making, failure, saveFailed, view }: {
  /** The target's effects, and how many of them the material draws (on, one 빛 번짐). */
  effects: number
  active: number
  making: boolean
  failure: string | null
  /** The target's effects did not save: nothing is made from them. */
  saveFailed: boolean
  /** null while the state is read. */
  view: EffectMaterialView | null
}): { status: ScreenStatus; canMake: boolean } {
  const made = view !== null && view.state !== null && view.state !== 'missing'
  const status = ((): ScreenStatus => {
    if (making) return { word: '이펙트 재질 만드는 중' }
    if (active === 0 && made) return { word: '이펙트 재질 갱신 필요', rest: '켠 효과 없음' }
    if (effects === 0) return { word: '효과 없음' }
    if (active === 0) return { word: '켠 효과 없음' }
    if (failure !== null) return { word: '이펙트 재질 만들기 실패' }
    if (view?.problem) return { word: '이펙트 재질 읽기 실패' }
    if (view === null) return { word: '이펙트 재질 확인 중' }
    if (view.state === 'missing') return { word: '이펙트 재질 없음', rest: `효과 ${active}개 켬` }
    if (view.state === 'same') return { word: '이펙트 재질 저장됨', rest: '현재 효과와 같음' }
    return { word: '이펙트 재질 갱신 필요' }
  })()
  // White only when there is something to make; no Enter on it (it makes new files, 2차 rule).
  const canMake = !making && active > 0 && !saveFailed && view !== null && view.problem === null && (view.state !== 'same' || failure !== null)
  return { status, canMake }
}
