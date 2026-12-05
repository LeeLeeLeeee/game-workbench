# W30-3 최종 리뷰

검토한 커밋은 `1dfd7f3f`와 `398c9277`입니다. 사이에 합친 W30-2는 호출 관계를 확인할 때만 읽었습니다. 코드로 흐름을 확인했습니다. 앱과 시험은 실행하지 않았습니다.

## 합치기 전 고칠 것

### 1. 자동 실행 준비가 길어지면 할 일에서 다른 에셋이 먼저 열립니다

할 일에서 자동으로 열린 후보를 고르거나 중간 단계를 확정하면, 선택을 고정하는 `onRequested`는 IPC 응답을 받은 뒤에야 실행됩니다. 메인은 결정을 먼저 저장하고 에이전트 실행 준비를 기다립니다. 준비를 시작하자마자 변경 이벤트가 나가므로, 실행 파일이나 환경을 찾는 데 150ms 이상 걸리면 할 일 목록이 먼저 바뀔 수 있습니다. 선택한 키가 없는 상태에서 현재 항목이 확인 대기 묶음을 벗어나면 할 일은 다른 확인 항목을 엽니다. 응답이 오면 원래 항목이 다시 열릴 수 있고, 그사이 사용자가 직접 고른 항목도 덮을 수 있습니다. (`app/src/renderer/assets/maker/Progress.tsx:688–714`, `app/src/main/maker/ipc.ts:197–198,336–341,500–504`, `app/src/main/agents/orchestrator.ts:97–103,151–179,300`, `app/src/renderer/todo/TodoTab.tsx:52–66,213–223,481`)

확정을 시작할 때 지금 항목을 고정하고, 응답에서는 등록 성공일 때만 영수증이나 다음 항목으로 넘깁니다. 응답을 기다리는 동안 사용자가 직접 고른 항목을 다시 덮지 않게 합니다. 등록 거절도 같은 고정을 적용할 수 있습니다. 예를 들어 기존 동작 때문에 캐릭터 기준 그림 교체가 막힌 상태에서 「확정(게임에는 넣지 못함)」을 누르면 항목은 「멈춤」으로 바뀝니다. 지금은 이 응답에 `register`가 있으므로 고정 분기를 건너뛰고, 자동으로 열린 항목이라면 등록 실패 안내가 있는 상세 화면이 사라집니다. (`app/src/renderer/assets/maker/Progress.tsx:701–714,933–948`, `app/src/main/maker/finish.ts:26–42`, `app/src/main/assets/staticRegistration.ts:724–732`, `app/src/main/maker/agentTarget.ts:142–154`)

### 2. 도움말을 열면 Aseprite 단추만 남고 주의 문구가 사라집니다

05 관절 및 06 부위 확인 화면에서 머리글의 「Aseprite로 열기」는 계속 쓸 수 있습니다. 옮긴 문구는 오른쪽 패널 본문에 있어 `?`를 열면 숨고, 대신 열리는 도움말에도 들어 있지 않습니다. 특히 06에서는 여기서 고친 그림이 부위에 반영되지 않는다는 안내를 볼 수 없는 채로 편집기를 열 수 있습니다. (`app/src/renderer/assets/maker/Progress.tsx:467–469,1014–1016,1262`, `app/src/renderer/assets/maker/progress/StageNotes.tsx:43–50,73–75`, `app/src/renderer/ui/SidePanel.tsx:59–64`)

단추를 머리글에 둘 경우 문구를 도움말 위에도 보이는 오른쪽 패널의 고정 영역에 두고, 단추의 `aria-describedby`는 그 문구를 계속 가리키게 합니다. 단추와 문구를 패널 한곳에 함께 두는 방법도 가능합니다.

## 함께 확인한 경로

- 등록 성공 시 영수증이 상세 화면보다 먼저 그려지고, 「다음 할 일」과 닫기 동작도 유지됩니다. 첫 지도 확정은 「확인 대기」에 남아 「방 편집 열기」로 이어집니다. 실험은 제작의 `onRequested`를 받지 않고 기존 `onDecided`를 그대로 씁니다. (`app/src/renderer/todo/TodoTab.tsx:224–228,355–376`, `app/src/main/maker/agentTarget.ts:142–145`, `app/src/renderer/assets/maker/Progress.tsx:1050`)
- 06의 부스러기만 실패하고 합치기·Aseprite 검사가 통과한 경우와 01의 고를 수 있는 제외 후보가 남은 경우에 같은 `failedStageUserTask`를 씁니다. 이 조건이 맞으면 상세 머리글은 「내 차례」를 표시하고 다시 요청은 보조 단추로 그립니다. (`app/src/shared/maker/stages.ts:215–228`, `app/src/main/maker/agentTarget.ts:173–179`, `app/src/renderer/assets/maker/Progress.tsx:367–369,925–927,1044–1046`)
