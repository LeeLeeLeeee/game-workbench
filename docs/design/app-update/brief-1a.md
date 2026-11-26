# 구현 1a 지시: T1, T4, T5

당신은 구현 1a입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs`, 브랜치 `app/w1-bugs`. 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`를 읽고 따릅니다. 한국어로 기록합니다.

순서: T1 → T4 → T5. 셋은 서로 독립입니다.

## T1. 에셋 효과 셰이더의 헤드리스 컴파일 오류 (G-098)

- 증상: 앱이 만든 `effect.gdshader`를 Godot 4.7 헤드리스로 불러오면 컴파일 오류가 한 줄 납니다. 창 모드에서는 오류가 없습니다. 셰이더가 `TEXTURE`를 함수 인자로 넘기는 줄이 원인으로 보입니다(예: `~/agent-lab/games/ink-archive/generated/asset-effects/` 아래 `effect.gdshader`의 `fx_result(TEXTURE…)`). gaps.md의 G-098 줄과 그 근거에 오류 원문이 있습니다.
- 셰이더 본문(`effectChainGlsl`)은 WebGL2 미리보기와 `.gdshader` 출력이 같이 씁니다(`app/src/shared/effectShader.ts`). 미리보기 결과가 바뀌지 않게 고칩니다.
- 확인: 고친 셰이더를 임시 Godot 프로젝트(게임 폴더 복사본 또는 최소 프로젝트)에서 헤드리스와 창 모드 둘 다로 불러 오류 0줄. 기존 효과 단위 테스트 통과. 가능하면 헤드리스 컴파일을 확인하는 테스트를 `test:godot` 쪽에 더합니다.

## T4. 로직 검사의 헤드리스 로그 오류를 통과로 덮지 않기 (G-038)

- 증상: 로직 검사를 헤드리스로 돌렸을 때 통과로 기록됐지만, 로그에는 실행 애드온의 물리 공간 오류가 880번, 종료 때 리소스 오류가 남았습니다. 앱 화면은 통과만 보였습니다.
- 앱이 Godot을 돌리고 결과를 판정하는 곳을 `app/src/main/gym/`에서 찾아, 실행 로그의 `ERROR`와 `WARNING` 줄을 세어 결과에 함께 싣고, 0이 아니면 통과 대신 "경고와 함께 통과"처럼 구분되게 합니다. 화면 표시가 필요하면 결과 데이터까지만 만들고, 화면 파일은 보고에 적습니다(화면은 다른 자리 범위일 수 있음).
- 참고: 게임 B에서 오디오 드라이버를 지정하지 않으면 종료 때 오류가 남던 원인은 ember-miner 커밋 `e3154f2`에 있습니다.

## T5. `hold` 갈래 자동 정리가 손질한 칸을 지우는 문제 (G-070)

- `hold` 갈래는 기준 그림을 그대로 두고 조금씩만 움직이는 대기 동작 제작 방식입니다. 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/tools/animate/RUNBOOK.md`를 읽습니다.
- 증상: 에이전트가 손질한 원본 픽셀을 자동 정리가 잡티로 보고 지웠습니다. gaps.md G-070 줄과 근거를 봅니다.
- 손질한 칸(손질 기록에 남은 칸)은 자동 정리 대상에서 빼고, 이를 확인하는 테스트를 더합니다.
