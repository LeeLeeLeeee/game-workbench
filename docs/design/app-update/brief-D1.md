당신은 Workbench 앱(Electron, TypeScript, 게임 제작 도구)의 설계자입니다. 한국어로 씁니다. 코드와 파일은 읽기만 하고 고치지 않습니다. 마지막 답 전체가 설계 문서가 됩니다(마크다운).

## 설계할 것: 등록 소유권 (D1)

앱은 만든 에셋을 게임 폴더(`<game>/assets/characters/<name>/` 등)에 "등록"합니다. 등록 코드는 `/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts`, 등록 에셋 약속은 `docs/asset-layout.md`입니다. 앱이 그 폴더의 어떤 파일을 자기 것으로 보고 교체하거나 지울 수 있는지 정해져 있지 않아 문제가 생깁니다.

지난 묶음에서 "등록할 때 제작 기록을 게임에 넣지 않기"(gaps.md G-110, G-113)를 다섯 번 고쳤는데, 고칠 때마다 게임 파일을 잘못 지우거나 덮는 경우가 새로 나와 이번 묶음으로 넘겼습니다. 자료(모두 `/Users/iyeonghyeon/agent-lab/game-workbench/` 아래):
- `docs/design/app-update/followups.md`의 "등록 소유권 설계" 절(지금도 남은 기존 문제, 모인 방향)
- 리뷰 아홉 개: `docs/design/app-update/reviews/T2-review.md`(Fable 네 번), `T2-review-astra.md`, `T2-rereview-astra.md`, `T2-review-astra-3.md`, `T2-last-astra.md`. 재현 테스트 `T2-repro.test.ts`, `T2-repro-2.test.ts`
- 브랜치 `app/w1-files`의 `docs/design/app-update/notes/T2.md`(발견별 "T2 탓/기존" 판정 표, 후속 절). `git -C /Users/iyeonghyeon/agent-lab/game-workbench show app/w1-files:docs/design/app-update/notes/T2.md`로 읽습니다
- 실제 게임 두 개: `~/agent-lab/games/ink-archive`, `~/agent-lab/games/ember-miner`의 `assets/characters/*/registered.json`과 폴더 내용. 지금 `archive_floor`, `archive_hero`, `mine_rock`은 Godot이 게임 쪽 `.import`를 다시 써서 다시 등록할 수 없습니다

## 문서에 담을 것

1. 한 문단 결론: 소유권 규칙 한 줄 요약과 이 규칙이 막는 사고들
2. 소유권 규칙: 등록 폴더의 파일을 종류(앱이 등록하며 해시를 기록한 파일, 사용자가 둔 파일, Godot이 만든 파일, 제작 기록, 옛 등록이 남긴 파일 등)로 나누고, 등록과 재등록 때 각각 앱이 할 수 있는 일(복사, 교체, 지우기, 남기기, 충돌로 알림)
3. 기록 형식: `registered.json`에 무엇을 남길지(파일별 해시, 출처, 등록 버전 등). 예전 기록과의 호환과 이전(migration)
4. 재등록 순서: 비교, 충돌 판정, 교체, 실패 복구의 순서와 원자성. 하드 링크가 안 되는 디스크, 도중 종료, 등록 폴더 설정을 바꾼 경우, 같은 이름의 다른 에셋
5. 리뷰가 찾은 경우마다 이 규칙으로 어떻게 되는지 표(발견, 지금 동작, 규칙 적용 뒤)
6. 지금 막힌 세 에셋을 푸는 방법(사용자가 할 일이 있으면 그것도)
7. 구현 단계 나누기(작게, 순서대로)와 각 단계의 테스트
8. 정하지 못한 것과 사용자에게 물을 것

추측은 추측이라고 쓰고, 코드에서 확인한 것은 파일:줄을 붙입니다.
