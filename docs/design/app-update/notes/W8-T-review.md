# W8-T · 리뷰 반영

등록 시험은 사례가 읽는 게임의 고정 커밋이 있을 때 실행합니다. 두 게임의 등록 16건을 합산하는 시험과 두 게임의 캐릭터를 같은 복사본에 쓰는 시험은 둘 다 필요합니다. 재질 재등록 시험에는 게임 전체를, 맵 등록 시험에는 `art/make` 전체를 다시 넣어 v1 이웃 에셋도 스냅숏으로 확인합니다. 옛 등록기 비교에는 v1에 기록된 `.import`와 기록되지 않은 `.import`를 함께 두고, 단계 폴더 기준의 파일명으로 기록을 조회합니다.

전체 시험 명령은 Playwright에서 재시도 끝에 통과한 사례를 실패로 집계합니다. 가짜 에이전트 시험은 종료 중 부모가 먼저 사라져도 기록한 프로세스 그룹에 `SIGKILL`을 보냅니다. 이미 그룹이 사라진 경우의 `ESRCH`만 무시합니다. Homebrew와 nvm에 모두 실행 파일이 있을 때 Homebrew가 선택되는지 임시 실행 파일로 확인합니다.

### 시험 결과

관련 단위 시험 9파일은 303건 통과, 0건 실패, 1건 건너뜀이었습니다. 건너뛴 옛 등록기 비교는 [T1 노트](W8-T1.md)의 `WB_D1_OLD_TRANSFER` 설정으로 따로 실행해 통과했습니다. `npm run test:godot -- tests/godot/registration-export.test.ts`는 2건 통과, 0건 실패, 0건 건너뜀이었습니다. `npm run typecheck`도 통과했습니다. 가짜 에이전트가 자식 종료를 건너뛰도록 만든 실험에서는 단언이 실패했고, 시험 정리가 남은 자식을 종료했습니다. Playwright 모의 보고서에서 재시도 통과 1건이 있으면 Playwright가 코드 0을 반환해도 전체 명령이 실패 1건과 종료 코드 1을 반환했습니다. 재시도 통과가 없으면 종료 코드 0을 반환했습니다.

게임 경로를 하나씩 연결한 임시 홈으로 같은 등록 단위 시험 6파일을 실행했습니다. 먹물 서고만 있으면 171건, 잉걸 갱도만 있으면 92건이 통과했습니다. 실패는 0건이고, 각각 87건과 166건을 건너뛰었습니다. Godot 등록 내보내기는 각 환경에서 1건 통과하고 다른 게임의 1건을 건너뛰었습니다. 이 확인에서 Godot 명령에 파일명을 빠뜨려 gym을 포함한 나머지 Godot 시험도 실행됐습니다.

손댄 시험은 `tests/unit/{agent-launch,agent-runner,character-registration,map-registration,material-registration,registration-state,static-registration}.test.ts`, `tests/godot/registration-export.test.ts`, `tests/run-all.mjs`입니다. 단위 시험은 이 노트에 적은 단위 시험 7파일에 `registration-output.test.ts`와 `todo-review.test.ts`를 더해 `cd app && npx vitest run <파일 목록>`으로 실행했습니다.
