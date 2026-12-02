# Wave 13: 처음 쓰는 사람이 막힌 곳, Wave 11 남은 것, 등록 소유권 설계

2026-12-02 · 리드 claude-a. 사용자 "1, 2, 3 ㄱㄱ".

## 묶음

| 묶음 | 내용 | 맡은 팀원 | 브랜치·worktree | 지시서 |
|---|---|---|---|---|
| A 화면 안내 | 매뉴얼 막힌 곳 1, 2, 4, 5(할 일, 스킬 카드, 방 지원 카드, 로직 검사 연결) | codex-b(gpt-6.2-sol high) | `app/w13-gaps` · `game-workbench-w13-a` | `brief-w13-A.md` |
| B 방 편집 | 매뉴얼 막힌 곳 3(발판 경고) + Wave 11 남은 것 6건(새 P2 미리보기 바닥, H1, H2, D1–D3) | codex-b-2(gpt-6.2-sol high) | `app/w13-room` · `game-workbench-w13-c` | `brief-w13-B.md` |
| C 등록 소유권 | 지금 main에서 남은 경우를 다시 재현하고 설계 노트(고를 것과 권함). 구현하지 않음 | codex-b-3(gpt-6.2-astra max) | `docs/w13-ownership` · `game-workbench-w13-b` | `brief-w13-C.md` |

사용자가 말한 3번(2.5D 비교)은 이미 사용자가 'E + C'를 골라 Wave 11로 만들었습니다(log 08:37). 비교 문서의 마지막 커밋만 main에 없어 합쳤고(33b6fd53), Wave 11에서 손대지 않은 확인 결과를 B에 넣었습니다.

## 닫는 순서

- A, B: 구현 → astra 리뷰(CLI) → 고침 → 리드 실제 확인 → main에 `--no-ff` → t8에서 `npm run test:all` → log. 두 묶음은 고칠 파일이 겹치지 않게 나눴습니다. 합칠 때 겹치면 리드가 풉니다.
- C: 설계 노트 → agy 검토 → 사용자가 고름 → 구현은 다음 묶음.
- 원본 게임(`~/agent-lab/games/ember-miner`, `ink-archive`)과 `examples/`는 고치지 않습니다. push는 사용자 확인 뒤.
