# W26-1b 최종 리뷰 · main: 망가진 첫 요청

리뷰: claude-b(리드). 만든 이: codex-a. 가지 `app/w26-1b` 9bc839b9. 결과: 고칠 것 없음, 합침(9dfefcab).

- main 5: `animationAssets`가 해시 폴더 안의 요청을 차례로 읽다가 첫 `request.json`이 깨졌거나 해시가 맞지 않으면 그 요청만 건너뛰고 다음 요청에서 에셋 이름을 찾습니다. 해시 계산은 `animationAssetHash`로 한 곳에서 합니다.
- 확인: 시험 병합(t8) 타입 검사, 관련 단위 112 통과. codex-a 단위 전체(gym 제외, 시험당 60초) 2,807 통과·9 건너뜀·0 실패.
