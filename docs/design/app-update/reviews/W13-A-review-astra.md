P1 0건, P2 4건, P3 2건

## P2

1. **Godot에서 Gym을 끄면 로직 검사의 다음 행동이 갱신되지 않습니다.** 검사 장면이 없는 게임에서 Gym을 켠 채 「로직 검사」를 엽니다. Godot에서 Gym을 끄고 앱으로 돌아와 「연결 상태 다시 확인」을 누르면 연결 단계에는 「파일 넣음 · Gym 꺼짐」이 나오지만, 화면 상단에는 「검사 장면 없음」과 「새 검사 장면」이 남습니다. 연결을 다시 읽을 때 켜짐과 꺼짐을 모두 장면 목록에 반영하고, 꺼진 상태에서는 상단에도 「Godot 편집기 열기」를 표시해야 합니다. [GymTab.tsx:133](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/gym/GymTab.tsx:133) · [GymTab.tsx:385](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/gym/GymTab.tsx:385)

2. **기존 방을 편집기로 열면 지원 경고에서 연결 안내로 갈 수 없습니다.** `workbench-map.json`이 없는 게임에서 제작 단계가 `05-map` 하나뿐인 높이 있는 방 카드를 열면 곧바로 방 편집기로 들어갑니다. 「게임에 넣기」 옆에는 지원 파일이 없다는 경고가 뜨지만, 「방 연결 안내 보기」는 방 제작 화면에만 있습니다. 편집기와 등록 확인창의 호환성 경고에서도 같은 안내를 열 수 있어야 합니다. [AssetPage.tsx:63](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/assets/home/AssetPage.tsx:63) · [RoomEditor.tsx:1357](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/assets/maker/RoomEditor.tsx:1357) · [RoomEditor.tsx:1399](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/assets/maker/RoomEditor.tsx:1399)

3. **새 게임에서는 방 연결 안내가 처음 누르라고 하는 버튼이 보이지 않습니다.** 안내는 「로직 검사 → 게임과 연결 → 실행 애드온 넣기」로 시작합니다. 새 게임에서 그 화면을 열면 「검사 애드온 넣기」만 누를 수 있습니다. 파일을 넣은 뒤에도 Godot에서 Gym을 켜야 「실행 애드온 넣기」 버튼이 나타납니다. 방 연결 안내에 이 두 선행 단계를 적고, 이미 Gym을 켠 게임은 바로 실행 애드온 단계로 가도록 안내해야 합니다. [GuideDialog.tsx:138](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/guide/GuideDialog.tsx:138) · [PlayConnection.tsx:83](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/gym/PlayConnection.tsx:83)

4. **같은 스킬의 이펙트가 카드에는 나오고 목록에서는 사라집니다.** 타임라인의 「맞음」 사건에 이펙트 하나를 붙이면 카드와 상세에는 「이펙트 1개」가 나오지만, 목록 보기의 이펙트 칸에는 「없음」이 나옵니다. 목록은 옛 `effects` 배열만 읽습니다. 날림 스킬의 「날아가는 몸통 이펙트」에만 하나를 지정한 경우에는 카드와 상세도 0개입니다. 세 화면이 기존 이펙트·타임라인·투사체 몸통의 연결을 함께 읽고, 카드는 붙인 개수, 목록은 연결된 이름을 표시하도록 맞춰야 합니다. [SkillTable.tsx:139](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/assets/play/SkillTable.tsx:139) · [playAssets.ts:389](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/shared/playAssets.ts:389)

## P3

1. **Gym 자동 로드 항목만 남은 게임도 「Gym 켜짐」으로 표시합니다.** 애드온 파일이 있고 `project.godot`의 `[autoload]`에 `Gym`이 있지만 `[editor_plugins]`의 활성 목록에는 Gym이 없는 게임을 열면 재현됩니다. 플러그인 상태를 표시할 때는 활성 목록에서 `res://addons/gym/plugin.cfg`도 확인해야 합니다. [playConnection.ts:36](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/gym/playConnection.ts:36) · [tscn.ts:195](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/gym/tscn.ts:195)

2. **사용 설명서가 실행 전 요청을 「멈춘 것」에서 찾으라고 안내합니다.** 자동 이어 하기를 끄고 요청을 저장한 뒤 설명서 7.1절을 따라가면, 실제 요청은 「실행 기다림」에 있습니다. 해당 절에 실행 전 요청은 「실행 기다림」에서, 실패하거나 중단된 요청은 「멈춘 것」에서 찾는다고 적어야 합니다. [index.md:199](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/docs/manual/index.md:199)

## 확인한 동작

| 직접 실행한 검사 | 통과 | 실패 | 확인 내용 |
|---|---:|---:|---|
| 타입 검사 | 1 | 0 | `npm run typecheck` |
| 할 일 분류 | 5 | 0 | 실험 요청의 자동 이어 하기 켜짐·꺼짐, 실행 대기열 진입, 실패, 다른 게임의 빈 목록 |
| 스킬 집계와 표시 | 7 | 2 | 빈 값, 옛 형식, 옛 형식과 타임라인의 혼합, 카드·상세 집계 통과. 목록의 타임라인 이펙트와 투사체 몸통 집계 실패 |
| Gym 상태와 방 안내의 첫 버튼 | 6 | 3 | 파일 복사·켜짐·꺼짐과 게임별 상태 구분 통과. 자동 로드만 있는 게임의 상태, 빈 게임과 파일만 복사한 게임에서 안내가 지목한 버튼 표시 실패 |

직접 검증은 **19건 통과, 5건 실패**입니다. 상태 입력과 화면 렌더링은 메모리에서 검사했습니다. 기존 방의 편집기 경로와 Gym을 끈 뒤 상단이 갱신되지 않는 경로는 코드로 확인했습니다. 파일을 생성하는 전체 단위 시험과 Electron 시험은 이번 리뷰에서 **2종 건너뛰었습니다**. 코드·문서·게임 파일은 수정하지 않았습니다.