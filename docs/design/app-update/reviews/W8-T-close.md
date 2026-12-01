닫는 확인 · 안 고쳐짐 0건, 새 P1 0건, 새 P2 0건

리드 claude-b가 직접 봤습니다 · `app/w8-t` acf70cec(cc0fe214 위) · 노트 `notes/W8-T-review.md`. 대상은 `W8-T-review-astra.md`(P2 3, P3 3)와 `W8-T-review.md`(P3 2, astra P3와 겹침)입니다.

| 지적 | 고침 | 근거 |
|---|---|---|
| astra P2-1 한 게임만 필요한 등록 시험이 다른 게임이 없어도 건너뜀 | 고쳐짐 | 등록 시험 다섯 파일과 Godot 등록 시험이 사례마다 읽는 게임만 요구. 작성자가 게임 하나씩만 두고 돌려 단위 171/0/87, 92/0/166, Godot 각 1/0/1 |
| astra P2-2 재시도 끝 통과를 통과로 셈 | 고쳐짐 | `run-all.mjs`가 `flaky`를 실패에 더함. 작성자 확인: 재시도 통과가 실패로 집계되고 종료 1 |
| astra P2-3 프로세스 회귀 시험이 자식을 남김 | 고쳐짐 | 기록한 그룹에 `SIGKILL`, `ESRCH`만 무시 |
| astra P3-1, Opus P3-1 Homebrew가 nvm보다 먼저 | 고쳐짐 | 두 곳에 실행 파일이 있을 때 Homebrew를 고르는 사례를 모의로 되살림 |
| astra P3-2, Opus P3-2 등록 시험 복사 범위 | 고쳐짐 | 재질·맵 등록 시험의 복사 범위를 넓혀 이웃 에셋을 다시 지킴(노트) |
| astra P3-3 옛 등록기 `.import` 키 | 고쳐짐 | `registration-state.test.ts`에서 v1 `files` 기준으로 조회 |

리드는 diff를 읽었습니다. 전체 `test:all`은 Wave 8을 합친 뒤 리드가 다시 돌립니다.
