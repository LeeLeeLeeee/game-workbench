import type { StepId } from '../../../../shared/maker/steps'

/** Result names in the request preview. */
export const REQUEST_OUTPUT: Record<StepId, string> = {
  '01-design': '디자인 후보',
  '02-pixel': '변환한 픽셀 그림',
  '03-clean': '정리한 픽셀 그림',
  '04-touch': '손질한 픽셀 그림',
  '05-joints': '관절 배치',
  '06-parts': '나눈 부위 그림',
  '06-poses': '무기 자세 그림',
  '07-directions': '방향 그림',
  '05-item': '아이콘과 잡는 점',
  '05-prop': '바닥 기준점과 부딪히는 영역',
  '05-tileset': '타일 모음과 이음새 미리보기',
  '05-wall': '벽 조각과 견본 방',
  '05-map': '배치 초안',
  '05-material': '재질과 변형'
}
