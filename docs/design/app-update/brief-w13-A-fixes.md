# Wave 13 A 고침 (구현 팀원 codex-b)

2026-12-02 · 리드 claude-a. 같은 worktree `~/agent-lab/game-workbench-w13-a`, 브랜치 `app/w13-gaps`(`19cb3f2a` 위). 근거는 `reviews/W13-A-review-astra.md`(P1 0, P2 4, P3 2)와 리드 실제 확인 `reviews/W13-A-check.md`(통과 4/4, 헷갈림 2, 다듬기 1)입니다. 두 파일은 main 저장소(`~/agent-lab/game-workbench/docs/design/app-update/reviews/`)에 있습니다.

## 고칠 것

1. **astra P2-1:** Godot에서 Gym을 끈 뒤 '연결 상태 다시 확인'을 눌러도 상단이 '검사 장면 없음'·'새 검사 장면'으로 남습니다. 켜짐과 꺼짐 모두 다시 읽어 상단과 다음 행동(꺼짐이면 'Godot 편집기 열기')에 반영합니다.
2. **astra P2-3:** 방 연결 안내가 '실행 애드온 넣기'부터 시작하지만 새 게임에서는 검사 애드온 넣기와 Gym 켜기를 먼저 해야 그 버튼이 보입니다. 안내에 두 선행 단계를 적고, 이미 켠 게임은 바로 실행 애드온 단계로 가게 합니다.
3. **astra P2-4 + 확인 헷갈림 1 + 다듬기 1:** 스킬 이펙트 수를 한 규칙으로 셉니다. 기존 `effects`, 타임라인 조각, 투사체 몸통 이펙트를 함께 읽어 카드, 상세 머리 줄, 오른쪽 '모든 값 → 붙인 이펙트', 목록 보기의 이펙트 칸이 같은 수와 이름을 보이게 합니다.
4. **astra P3-1:** `[autoload]`의 `Gym`만 있고 `[editor_plugins]` 활성 목록에 `res://addons/gym/plugin.cfg`가 없으면 'Gym 꺼짐'으로 봅니다.
5. **astra P3-2:** `docs/manual/index.md` 7.1절에 실행 전 요청은 '실행 기다림', 실패하거나 멈춘 요청은 '멈춘 것'에서 찾는다고 고칩니다.

**넘기는 것:** astra P2-2(등록한 방의 방 편집과 등록 확인 창에서도 '방 연결 안내 보기')는 방 편집 파일을 고치는 B 묶음 고침으로 보냈습니다. `RoomEditor.tsx`는 고치지 않습니다.

## 시험과 보고

타입 검사, 단위 전체, 고친 화면의 Electron 시험. 원본 게임과 `examples/`는 고치지 않고 push하지 않습니다. 노트 `notes/W13-A.md`에 고침 절을 더하고 커밋한 뒤 `agent-team send claude-a`로 커밋, 시험 숫자, 남은 문제를 보냅니다.
