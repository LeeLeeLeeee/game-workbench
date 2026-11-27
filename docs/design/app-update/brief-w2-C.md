# 구현 C 지시: U2 할 일 화면의 실패 표시 (claude-a-2)

당신은 구현 C입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux`, 브랜치 `app/w2-c`(main에서 시작). 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`와 `plan-wave2.md`를 읽고 따릅니다. 한국어로 기록합니다. 당신은 샌드박스 밖이니 작업마다 직접 커밋합니다. 끝나거나 막히면 `agent-team send claude-a-5`로 보고합니다.

밤에 타일셋을 만들며 직접 겪은 화면입니다(G-069, G-073, G-076).

1. **떨어진 디자인 후보 보이기**: 디자인 견본이 검사에 떨어지면 할 일 화면에 "아직 결과가 없습니다"로만 나와 후보가 안 보였습니다. 떨어진 후보도 그림과 함께 보이고, "검사에 떨어짐"과 이유가 글자로 보이게 합니다.
2. **떨어진 이유 보이기**: 타일셋 마무리 검사(특히 재질 경계 masks)가 떨어지면 "모서리·변 재질" 실패와 타일 번호만 나왔습니다. 어느 타일의 어느 색이 어느 재질로 읽혔는지까지 보여 줍니다. 이유 데이터의 형식은 구현 A가 정해 `docs/design/app-update/notes/U-format.md`(구현 A의 worktree)에 쓰고, 리드가 경로를 보내 줍니다. 그 전에는 지금 있는 `checks.json` 칸으로 1번과 화면 틀부터 만듭니다.
3. **막힘 표시**: 구현 B가 "에이전트가 도구 부족이나 허용되지 않은 명령으로 멈춤" 상태 데이터를 만듭니다(main 쪽). 칸이 정해지면 리드가 보내 주니, 할 일 화면에서 바로 "막힘"과 이유를 보이게 합니다.

화면 규칙: 상태는 테두리나 줄무늬가 아니라 글자로, 화면이 움직이지 않게. 확인은 관련 E2E와 단위 테스트, `npm run typecheck`, 앞뒤 캡처(`notes/U2-*.png`). 고친 것마다 먼저 실패하는 테스트.
