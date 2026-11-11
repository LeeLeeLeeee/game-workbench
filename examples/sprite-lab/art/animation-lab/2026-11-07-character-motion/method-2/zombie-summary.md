# 좀비 · Claude 실제 작화 / Codex 관리자 마무리

실행 모델은 claude-sonnet-5-5, effort max였다. 세 동작의 Aseprite Lua 픽셀 작화와 수정은 Claude가 수행했다. Codex는 원본 이미지를 생성하고, 작화 완료 후 추가 미세 손질을 중단시켜 최종 검수와 clip.py review·파일 복사를 수행했다. Codex가 2번의 그림을 대신 그리지 않았다.

자연 대기의 얼굴을 등록 원본에서 보존하고 목·턱·옷·손목을 정리했다. 걷기는 엇갈리는 다리와 신발, 공격은 예비·뻗기·손 쥠·회수의 연결을 국소 재작화했다. 부위 이동·복사도 사용했으며 기록에서 transform/redraw/cleanup을 구분한다.

모든 실제 픽셀 기록은 before/에서 최종 Aseprite 내보내기까지 정확히 재생된다. 기록 이벤트 수는 화질 점수가 아니다.

[
  {
    "motion": "idle",
    "events": {
      "cleanup": 1318,
      "transform": 5391,
      "redraw": 136
    },
    "replay": true
  },
  {
    "motion": "walk",
    "events": {
      "cleanup": 2433,
      "transform": 3790,
      "redraw": 1106
    },
    "replay": true
  },
  {
    "motion": "attack",
    "events": {
      "cleanup": 3328,
      "transform": 5335,
      "redraw": 101
    },
    "replay": true
  }
]

한계: 작은 대기 움직임, 발 교차의 검은 윤곽 뭉침, 걷기 전환의 기울기 차이, 공격 회수의 단단함이 남는다. 최종 승인·등록은 하지 않았다.
