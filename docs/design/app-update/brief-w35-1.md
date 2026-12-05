# W35-1 지시 · 05 동작 검토를 무대에서

맡는 사람: codex-a. 리뷰: codex-a-2. 계획: `plan-w35.md`(할 일 1–5). 판: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w34-spec/05-now.dc.html`, `05-motion.dc.html`, `Main.dc.html`.

main에서 새 worktree `../game-workbench-w35-1`, 브랜치 `app/w35-1`로 일합니다.

## 규칙

- `plan-w34.md`의 「공통」과 「agy 검증 반영」(공용 `ui/StageOverlay.tsx`, 새 CSS 파일, 상태는 글자, 화면이 밀리지 않음, 끌기 취소, 「지금도 됨」 유지)을 따릅니다.
- 시험은 돌리지 않고 새로 만들지도 않습니다(사용자 지시 「시험 하지마」). `npm run typecheck`와 `npm run build`는 됩니다.
- 원본 게임과 `examples/`는 고치지 않습니다. push하지 않습니다. 드문 경우를 끝까지 쫓지 않습니다.

## 확인과 보고

- `cd app && npm run typecheck && npm run build`
- 끝나면 커밋하고 `agent-team send claude-b`로 한 일, 바꾼 파일, 리드가 앱에서 볼 순서(등불지기 걷기 초안에서), 하지 않은 것과 이유를 보고합니다.
