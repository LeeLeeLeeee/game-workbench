// What each make step does, said while it has no result yet.
import type { StepId } from '../../../../shared/maker/steps'

/** What a step does, shown while it has no result yet. */
export const STEP_NOTES: Record<StepId, string> = {
  '01-design': '그림 AI로 디자인을 그립니다. 2장 이상이면 여기서 하나를 고릅니다.',
  '02-pixel': '디자인 그림에서 칸을 찾아 픽셀 그림으로 옮기고, 팔레트 색으로 맞춥니다.',
  '03-clean': '외곽선을 1px로 맞추고 잡티를 정리합니다.',
  '04-touch': '칸 단위로 손질합니다. 여기서 확정한 픽셀 그림이 관절·부위·동작의 기준 그림이 됩니다.',
  '05-joints': '확정한 픽셀 그림 위에 관절을 맞춥니다.',
  '06-parts': '확정한 관절을 따라 부위를 나눕니다. 다시 합친 그림이 픽셀 그림과 같아야 합니다.',
  '05-item': '아이콘과 잡는 점을 저장합니다. 밝고 어두운 바탕에서 확인합니다.',
  '05-prop': '바닥 기준점과 부딪히는 영역을 맞춥니다. 밝고 어두운 격자에서 확인합니다.',
  '05-tileset': '타일을 이어 붙여 만든 섬과 타일 모음을 확인합니다. 붉게 표시한 경계의 타일을 골라 다시 요청합니다.',
  '05-map': '칸 색상표(한 칸을 한 색으로 줄인 그림)를 지형으로 나누고 프롭 위치를 초안으로 저장합니다. Godot에서 직접 배치하세요.',
  '05-material': '이어 붙인 재질과 변형을 확인합니다. 어긋난 이음새를 표시해 다시 요청합니다.'
}
