P1 5건, P2 6건, P3 2건

## P1

1. **이전 버전에서 등록한 에셋의 제작 원본을 통째로 옮길 수 있습니다.** `registered.json`이 생기기 전에 등록한 에셋은 제작본과 등록본의 최종 PNG가 같으면 앱에서 등록된 것으로 판정합니다. 같은 에셋을 정리 화면에서 열면 ‘만들다 만 에셋’으로 나옵니다. 메모리 재현에서도 등록 판정은 `true`였고 제작 폴더는 휴지통 이동 후보에 포함됐습니다. 정리에서도 `registeredFromMake`를 사용하고, 등록 기록 없이 PNG가 일치하는 사례를 테스트에 넣어야 합니다. [cleanup.ts:105](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:105) · [transfer.ts:154](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/transfer.ts:154)

2. **게임이 직접 읽는 파일도 제작 폴더와 함께 옮길 수 있습니다.** 캐릭터 폴더 설정을 `art/make`로 지정하고 게임이 `art/make/hero/idle.png`를 읽는 상태에서, `hero`에 `spec.json`이 있고 등록 기록이 없으면 정리 화면에서 `hero` 전체를 옮길 수 있습니다. `art/make` 자체가 공유 폴더를 가리키는 심볼릭 링크여도 현재 검사는 그 아래의 실제 디렉터리를 허용합니다. 이동 직전에 실제 경로를 확인해 게임의 에셋 경로와 겹치거나 제작 영역 밖을 가리키는 후보를 제외해야 합니다. [cleanup.ts:30](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:30) · [cleanup.ts:103](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:103) · [scan.ts:382](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/scan.ts:382)

3. **사용자 확인을 기다리거나 터미널에서 제작 중인 에셋도 통째로 옮길 수 있습니다.** 디자인을 `needs_review`에 두거나 복사한 명령으로 터미널에서 제작을 시작한 뒤 정리를 열면, 각각 ‘디자인 확인 대기’, ‘디자인 작업 중’이라고 적힌 폴더를 고를 수 있습니다. 그 폴더를 옮기면 현재 결과와 비교용 시도까지 함께 사라집니다. 앱의 실행 대기열과 별도로 제작 단계도 검사하고, 확인 대기 에셋은 사용자가 제작을 포기했다고 명시한 뒤에만 폴더째 옮길 수 있게 해야 합니다. [cleanup.ts:105](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:105) · [assets/ipc.ts:64](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/ipc.ts:64)

4. **다른 맵이 사용 중인 완성 타일셋과 소품을 옮길 수 있습니다.** 타일셋을 확정하고 게임에 등록하기 전에 맵의 재료로 선택합니다. 정리에서 ‘모든 단계 확정’으로 표시된 타일셋을 옮긴 뒤 맵을 다시 제작하면, 맵이 원래 제작 폴더에서 `tiles.png`를 읽지 못해 중단됩니다. 소품도 같은 경로를 씁니다. 다른 맵의 제작 요청이 참조하는 타일셋·소품은 정리 후보에서 제외하고, 어떤 맵이 사용하는지 표시해야 합니다. [cleanup.ts:113](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:113) · [mapAssetSources.ts:56](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/maker/mapAssetSources.ts:56) · [map.py:33](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/tools/make/map.py:33)

5. **일괄 이동 도중 작업이 시작된 폴더도 휴지통으로 갑니다.** 두 에셋을 고르고 첫 번째 폴더를 옮기는 동안 두 번째 에셋에서 작업을 시작하면, 두 번째 폴더까지 이동합니다. 실제 `trashCleanup`에 모의 휴지통을 연결한 재현 결과는 `trashed: 2, skipped: 0`이었습니다. 각 폴더를 옮기기 직전에 등록·실행 상태를 다시 검사하고, 이동이 끝날 때까지 같은 에셋의 새 실행과 등록을 막아야 합니다. [cleanup.ts:150](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:150) · [cleanup.ts:173](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:173)

## P2

1. **‘전체’에서 확인 중인 시도나 미완성 에셋까지 한 번에 선택됩니다.** 정리 목록에 ‘만들다 만 에셋’만 남긴 뒤 `전체`의 상단 체크박스를 누르면 모든 에셋이 선택되고 그대로 옮길 수 있습니다. 또한 확정 단계에서 자동 선택된 지난 시도는 단계가 다시 확인 중으로 바뀌어도 선택이 유지됩니다. `전체`에서는 종류 수와 관계없이 `suggested` 항목만 선택하고, 확인 중으로 바뀐 항목의 자동 선택은 해제해야 합니다. [CleanupTab.tsx:46](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/cleanup/CleanupTab.tsx:46) · [CleanupTab.tsx:106](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/cleanup/CleanupTab.tsx:106)

2. **실행 상태 응답이 늦으면 마무리 중인 동작을 게임에 넣을 수 있습니다.** 에이전트가 검토용 시트를 만든 직후 화면을 열고 `agentRunGet` 응답을 지연시키면, ‘재생·정지하며 확인함’을 체크한 뒤 버튼이나 Enter로 등록할 수 있습니다. 메인 프로세스도 해당 요청의 실행 여부를 확인하지 않아 이후 손질이 등록본에서 빠질 수 있습니다. 화면은 최초 조회가 끝날 때까지 등록을 잠그고, 메인 프로세스는 파일을 복사하기 직전에 실행 상태를 검사해야 합니다. 현재 E2E는 실행·종료 이벤트를 화면에 직접 보내므로 이 경쟁을 잡지 못합니다. [AnimationPanel.tsx:337](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/AnimationPanel.tsx:337) · [assets/ipc.ts:37](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/ipc.ts:37) · [animation.spec.ts:243](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/e2e/animation.spec.ts:243)

3. **앱 재시작을 거친 에이전트는 종료 후에도 ‘게임에 넣기’가 잠겨 있습니다.** 에이전트 프로세스가 살아 있는 상태에서 앱을 재시작하고 검토 화면을 연 뒤, 그 프로세스가 자연 종료할 때까지 기다리면 재현됩니다. 화면은 최초 조회와 이벤트에 의존하고, 이전 세션의 프로세스가 자연 종료되는 경로는 종료 이벤트를 보내지 않습니다. 복구한 프로세스의 종료도 알리거나, 마무리 중인 화면에서 상태를 다시 조회해야 합니다. [runner.ts:307](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/agents/runner.ts:307) · [useAgentRun.ts:17](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/ui/useAgentRun.ts:17)

4. **G-112가 발생한 등록 맵 화면에는 바탕을 빼는 기능이 없습니다.** `에셋 → 맵 → mine_room`을 열면 여전히 불투명한 `map-preview.png`가 표시돼 검은 경계점을 확인할 수 없습니다. 새 선택지는 제작 화면에만 있습니다. 등록할 때 바탕을 뺀 미리보기나 이를 재구성할 타일셋 정보를 보존하고, 등록 맵 화면에서도 두 보기를 전환할 수 있어야 합니다. [AssetsTab.tsx:545](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/AssetsTab.tsx:545) · [G-112 원문 근거:33](/Users/iyeonghyeon/agent-lab/game-workbench/docs/game-cycles/gaps-b.md:33)

5. **‘바탕 재질 빼기’가 게임에 보이는 소품 픽셀까지 지웁니다.** 바탕 타일과 같은 위치에 같은 색의 불투명한 소품 픽셀을 놓고 바탕을 빼면 그 픽셀도 투명해집니다. 이미 소품을 합성한 PNG 전체에 색 비교를 적용하기 때문입니다. 단일 픽셀 재현에서 불투명도는 255에서 0으로 바뀌었습니다. 게임처럼 해당 타일셋의 지형에서 먼저 바탕을 빼고 소품을 마지막에 합성해야 합니다. 이 순서면 다른 타일셋의 지형도 보존됩니다. [mapBackdrop.ts:34](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/mapBackdrop.ts:34) · [mapBackdrop.ts:99](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/mapBackdrop.ts:99)

6. **전에 고른 할 일이 목록에서 사라지면 ‘다시 요청’ 후 다른 에셋으로 넘어갑니다.** A를 직접 선택한 뒤 외부 작업으로 A가 목록에서 사라지면 화면은 검토 항목 B를 보여 주지만 저장된 선택은 A입니다. 이때 B에서 ‘다시 요청’을 누르면 사라진 A의 키를 유지해 다음 검토 항목 C가 표시됩니다. 다시 요청할 때는 실제 요청을 보낸 B의 키를 보존해야 합니다. [TodoTab.tsx:121](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/todo/TodoTab.tsx:121) · [TodoTab.tsx:126](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/todo/TodoTab.tsx:126)

## P3

1. **정리 화면이 옮길 용량을 두 번 셉니다.** 에셋 전체와 그 안의 지난 시도를 함께 고르면 상단에는 두 행의 용량을 더해 표시하지만, 실제로는 상위 폴더 하나만 옮깁니다. 선택 용량과 전체 용량을 계산할 때 상위 폴더에 이미 포함된 파일을 제외해야 합니다. [CleanupTab.tsx:95](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/cleanup/CleanupTab.tsx:95) · [cleanup.ts:158](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:158)

2. **할 일 도움말의 ‘다시 요청하면 그 항목에 머뭅니다’가 새 동작에는 맞지 않습니다.** 검토할 항목이 둘 이상일 때 새 동작에서 ‘다시 요청’을 누르면 새 요청 ID가 생기고 화면은 다음 검토 항목으로 넘어갑니다. 현재 동작을 유지한다면 도움말에 ‘에셋 제작에서 다시 요청하면’이라고 적용 범위를 적으면 됩니다. [TodoTab.tsx:57](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/todo/TodoTab.tsx:57) · [TodoTab.tsx:249](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/todo/TodoTab.tsx:249)

## 확인한 동작

- 정리의 실제 이동 경로는 Electron의 `shell.trashItem`입니다. 앱이 영구 삭제하는 경로는 발견하지 않았습니다. 위 P1은 **어떤 폴더를 Mac 휴지통으로 보내도록 허용하는가**에 관한 문제입니다. [assets/ipc.ts:69](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/ipc.ts:69)
- G-064의 개별 항목과 묶음은 등록 에셋의 표시 이름을 쓰고, 이름이 없으면 폴더 이름을 씁니다. `animationTarget.ts` 변경 후에도 실행·선택에 쓰는 에셋 ID는 유지됩니다. 기본 배율은 무대와 그림 크기로 계산해 재생 프레임이 바뀌어도 같은 배율을 씁니다. 마무리 상태와 잠금 이유는 글자로 표시됩니다.
- 정리 날짜는 사용자 시간대로 표시됩니다. 소리 도움말의 스킬 사용 시 재생과 앱 미리듣기에서의 반복 재생 설명은 게임 코드와 일치합니다.
- `1144bbc`의 차이와 앞뒤 캡처 10장을 확인했습니다. 소리 화면은 캡처가 없어 코드와 문구를 대조했습니다. `npm run typecheck`와 배율·맵 바탕 단위 테스트 2파일 5건은 직접 실행해 통과했습니다. E2E는 테스트 코드와 노트의 결과를 검토했고 이번 리뷰에서 다시 실행하지 않아, 재생·선택 중 화면 위치는 실측하지 않았습니다. 변경분에 TypeScript `any` 타입 사용은 없었고 작업 트리는 깨끗했습니다.