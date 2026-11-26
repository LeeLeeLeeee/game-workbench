import type { EffectMaterialView } from '../../../shared/assetEffects'
import type { ScreenStatus } from '../../ui'

/**
 * The effects tab's 상태 한 줄 and whether 머티리얼 만들기 is on (AssetFx-Export): 만드는 중, 켠 효과 없음, 실패, 효과 없음,
 * 없음, 만들어짐 · 같음, 다름. What is true now comes before an earlier failure (F2b P3-7), and a material made before
 * nothing was on says so (lead decision 2).
 */
export function materialStatus({ label, isCharacter, effects, active, making, failure, saveFailed, view }: {
  /** The target's name on screen (walk, map-preview). */
  label: string
  isCharacter: boolean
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
    if (making) return { word: '머티리얼 만드는 중', rest: label }
    if (active === 0 && made) return { word: '머티리얼이 지금 효과와 다름', rest: '켠 효과 없음' }
    if (effects === 0) return { word: '효과 없음', rest: `다음: 효과 더하기 · ${label}` }
    if (active === 0) return { word: '켠 효과 없음', rest: `다음: 효과 켜기 · ${label}` }
    if (failure !== null) return { word: '머티리얼 만들기 실패', rest: `다음: 머티리얼 만들기 · ${failure}` }
    if (view?.problem) return { word: '머티리얼 상태를 읽을 수 없음', rest: view.problem }
    if (view === null) return { word: '머티리얼 확인 중', rest: label }
    if (view.state === 'missing') return { word: '머티리얼 없음', rest: `다음: 머티리얼 만들기 · ${label}에 효과 ${active}개 켬` }
    if (view.state === 'same') return { word: '머티리얼 만들어짐', rest: `지금 효과와 같음 · Godot에서 ${isCharacter ? `${label} 동작을 재생할 때` : '그림을 보이는 노드에'} 연결` }
    return { word: '머티리얼이 지금 효과와 다름', rest: '다음: 머티리얼 만들기 · 만든 뒤 효과를 고침' }
  })()
  // White only when there is something to make; no Enter on it (it makes new files, 2차 rule).
  const canMake = !making && active > 0 && !saveFailed && view !== null && view.problem === null && (view.state !== 'same' || failure !== null)
  return { status, canMake }
}
