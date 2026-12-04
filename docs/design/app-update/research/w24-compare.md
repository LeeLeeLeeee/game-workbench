# Wave 24 · 부분 수정 컷의 수정 전과 수정 뒤

조사 기준 커밋은 `9af6da1d`입니다. **부분 수정의 검토 화면에서 「바뀜」 컷을 고르면 무대에 같은 번호의 수정 전·뒤 그림을 나란히 보여 주는 안**을 추천합니다. 전 그림은 해당 요청에 보존한 Aseprite 사본에서 꺼냅니다. 「바뀜」 표시를 계산한 때와 같은 두 버전을 보여 줘야 합니다.

## 어떤 그림을 쓸 수 있나

| 출처 | 들어 있는 것과 쓰임 |
| --- | --- |
| 요청의 `.baseline/draft.aseprite`와 `previous.json` | 부분 수정의 비교 기준입니다. 보통 바로 앞의 검사한 작업본을 복사하고 해시를 기록합니다. 범위 실패에서 다시 시작할 때는 실패 전 보존 사본을 이어받습니다. 도구 실패에서 작업을 이어 가는 일부 경로도 수정 중 파일과 비교 기준을 따로 지킵니다. 로컬 보존 사본을 우선 쓰고, 없거나 해시가 다르면 이전 요청 폴더의 작업본 중 기록과 해시가 일치하는 것만 쓸 수 있습니다. Python 검사도 이 기준으로 같은 번호의 픽셀을 비교합니다. [animation.ts:1219](../../../../app/src/main/assets/animation.ts#L1219), [animation.ts:1239](../../../../app/src/main/assets/animation.ts#L1239), [animation.ts:1495](../../../../app/src/main/assets/animation.ts#L1495), [scope.py:26](../../../../tools/animate/clip_pkg/scope.py#L26), [scope.py:107](../../../../tools/animate/clip_pkg/scope.py#L107) |
| Wave 23 실행 중 비교 캐시 | 기준 사본의 해시와 컷 크기·수로 나눈 캐시에 컷별 픽셀 해시를 둡니다. 바뀐 번호는 계산할 수 있고, 캐시에 그림 데이터는 없습니다. 실행 중 작업본 내보내기에는 그림이 있으나 이어지는 저장을 반영합니다. 검토의 전 그림을 얻는 경로로 삼으면 같은 기준을 보장하기 어렵습니다. [animation.ts:1288](../../../../app/src/main/assets/animation.ts#L1288), [animation.ts:1343](../../../../app/src/main/assets/animation.ts#L1343) |
| `.sealed` 봉인 사본 | 해당 요청에서 마지막으로 검사한 작업본을 해시로 찾아 손수정을 되돌리는 데 씁니다. 비교하고 싶은 이전 요청의 기준을 가리키는 기록은 현재 요청의 `previous.json`에 있습니다. 이전 요청의 `sheet.png`는 그 요청을 다시 검사하거나 정리할 때 바뀌거나 없어질 수 있습니다. [review.py:406](../../../../tools/animate/clip_pkg/review.py#L406), [animation.ts:624](../../../../app/src/main/assets/animation.ts#L624), [assets/ipc.ts:83](../../../../app/src/main/assets/ipc.ts#L83) |
| 검토 무대의 「기준 그림」과 「결과 위에 표시」 | 기준 그림은 요청에 쓴 참조 그림입니다. 「결과 위에 표시」는 이전에 고칠 곳을 표시한 컷에 한해 보관한 그림을 꺼냅니다. 보존 사본은 어떤 컷을 표시했는지와 관계없이 부분 수정 전의 같은 번호를 제공합니다. [AnimationPanel.tsx:981](../../../../app/src/renderer/assets/AnimationPanel.tsx#L981), [AnimationPanel.tsx:1035](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1035), [animation.ts:1443](../../../../app/src/main/assets/animation.ts#L1443) |

수정 뒤에는 검토 화면이 이미 받은 검사 완료 시트를 씁니다. 검토 읽기는 시트 해시·규격·컷 시간을 검사한 뒤 결과를 싣습니다. 손으로 저장하고 아직 다시 검사하지 않았다면 화면은 마지막 검사 시트를 보여 줍니다. 비교도 같은 시트를 따라야 화면의 「바뀜」과 실제 두 그림이 같은 검사 결과를 가리킵니다. 다시 검사한 뒤에는 새 시트와 새 변경 기록을 함께 씁니다. [animation.ts:574](../../../../app/src/main/assets/animation.ts#L574), [animation.ts:606](../../../../app/src/main/assets/animation.ts#L606), [animation.ts:736](../../../../app/src/main/assets/animation.ts#L736), [animation.ts:825](../../../../app/src/main/assets/animation.ts#L825), [review.py:500](../../../../tools/animate/clip_pkg/review.py#L500)

## 검토 화면까지 가져오기

- **필요할 때 내보내기**를 추천합니다. 기존 범위 충돌 화면은 `preservedDraft`로 사본을 찾고, 사본 해시를 다시 확인한 뒤 `exportDraftSheet`로 임시 폴더에 가로 PNG 시트를 내보냅니다. 이 함수는 요청의 컷 수·크기와 일치하는 시트만 돌려주고 임시 파일은 정리합니다. 현재 IPC는 범위 검사에 실패한 요청에서만 그림을 내주므로, 검토용 읽기 IPC에 같은 사본 검사와 내보내기를 재사용하는 편이 좋습니다. [assets/ipc.ts:57](../../../../app/src/main/assets/ipc.ts#L57), [animation.ts:1263](../../../../app/src/main/assets/animation.ts#L1263), [asepriteBridge.ts:114](../../../../app/src/main/maker/asepriteBridge.ts#L114)
- 검토용 호출은 게임·에셋·요청의 소유권, 검토 시트 해시, 부분 수정 여부, 선택 컷의 번호와 `revision.redrawn`을 확인합니다. 저장 경로는 기존 메인 프로세스 조회가 정합니다. 첫 「바뀜」 컷을 볼 때 기준 사본을 한 번 내보내고, 보존 사본 해시와 컷 규격이 같은 동안 결과를 재사용하면 컷을 고를 때마다 Aseprite를 띄우지 않아도 됩니다. 시트 한 장을 전달하면 앞뒤로 고를 때 빠르고, 요청한 컷만 잘라 보내면 큰 시트의 전송과 디코딩을 줄일 수 있습니다. 이미 시트 자르기 함수가 있습니다. 화면은 요청이나 검토 시트가 바뀐 뒤 도착한 응답을 버립니다. [animation.ts:606](../../../../app/src/main/assets/animation.ts#L606), [animation.ts:1239](../../../../app/src/main/assets/animation.ts#L1239), [animation.ts:1274](../../../../app/src/main/assets/animation.ts#L1274), [animation.ts:1384](../../../../app/src/main/assets/animation.ts#L1384), [AnimationPanel.tsx:1140](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1140)
- 부분 수정 요청을 저장하거나 검사할 때 **전 그림 PNG를 함께 남기는 방식**도 가능합니다. 첫 비교에서 기다릴 일은 줄어듭니다. 그 대신 요청·검사 단계에 내보내기 작업과 파일이 늘고, 기존 요청은 여전히 Aseprite 사본에서 읽어야 합니다. 필요할 때 내보내는 안에서는 읽는 중과 실패를 같은 사진 칸 안에 표시합니다. 보존 사본 검증이나 내보내기가 실패해도 현재 그림의 재생과 검토는 계속할 수 있습니다. [animation.ts:1263](../../../../app/src/main/assets/animation.ts#L1263), [animation.ts:1495](../../../../app/src/main/assets/animation.ts#L1495), [review.py:424](../../../../tools/animate/clip_pkg/review.py#L424)

## 화면 자리

| 후보 | 고를 때 볼 점 |
| --- | --- |
| **무대의 두 칸** | 「바뀜」 컷을 선택하면 재생이 이미 멈춥니다. 확대 칸의 기존 자리를 써서 「수정 전 · 4번」과 「수정 뒤 · 4번」을 같은 정수 배율로 보여 줄 수 있습니다. 현재의 「기준 그림」 자리를 비교할 때만 전 그림으로 바꾸고, 재생을 시작하거나 변경 없는 컷을 고르면 기존 무대로 돌아옵니다. 기준 그림을 항상 남기려면 세 번째 확대 칸이 필요해 배율이 작아질 수 있습니다. [AnimationPanel.tsx:1058](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1058), [AnimationPanel.tsx:1087](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1087) |
| **프레임 줄에 수정 전 작은 칸** | 여러 컷의 전 그림을 한눈에 볼 수 있습니다. 지금은 컷을 42px 상자에 맞추고, 컷 번호·경고·시간과 다시 수정할 컷을 고르는 조작이 함께 있습니다. 가로로 두 그림을 놓으면 한 화면에서 볼 컷 수가 줄고 세로로 쌓으면 줄이 높아집니다. 세부 픽셀을 보는 데는 무대의 큰 두 칸이 유리합니다. [AnimationPanel.tsx:1140](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1140) |

「이전 프레임 겹쳐 보기」는 **현재 시트에서 시간상 앞 컷**을 같은 자리에 얹습니다. 수정 전·뒤 비교는 **같은 번호의 두 검사본**을 봅니다. 비교할 때 겹침·관절선·경로를 잠시 빼고 두 시트의 픽셀로 보여 주면 바뀐 칸을 보기 쉽습니다. 현재 무대의 장착 무기는 손 정보로 따로 합성합니다. 전 그림의 손 정보까지 같은 버전으로 확인하기 전에는 비교 모드에서 양쪽 모두 시트 픽셀만 쓰는 편이 일관됩니다. 재생으로 돌아가면 쓰던 겹침과 표시 설정을 다시 적용할 수 있습니다. [AnimationPanel.tsx:1095](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1095), [AnimationPanel.tsx:1136](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1136)

비교가 가능한 검토에서는 처음부터 기준 그림 칸과 전 그림 칸에 필요한 폭·높이 중 큰 값을 잡습니다. 컷 규격과 무대 크기로 배율을 정해 썸네일을 고르거나 그림을 읽어도 배율과 화면 높이가 바뀌지 않게 합니다. 기존 「실제 크기」 칸을 유지한다면 그 폭도 계속 계산에 포함합니다. 읽는 중·읽기 실패는 예약한 칸에 한 줄로 보여 주고, 프레임 줄과 확인 단추는 움직이지 않게 합니다. Wave 23에서 `redrawn`으로 검증한 컷에만 전 그림을 내줍니다. 전체 다시 요청, 일반 새 동작, 변경 기록이 없는 요청, 「시간 바뀜」만 있는 컷은 기존 검토 화면을 씁니다. [AnimationPanel.tsx:1079](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1079), [AnimationPanel.tsx:1140](../../../../app/src/renderer/assets/AnimationPanel.tsx#L1140)

구현을 확인할 때는 부분 수정 뒤 「바뀜」 컷에서 같은 번호의 전·뒤 그림이 보이는지, 보존 사본을 이어받는 재요청과 손수정 재검사 뒤에도 기준이 맞는지 봅니다. 컷을 빠르게 바꾸거나 저장 후 검사 결과가 갱신될 때 늦게 온 그림이 다른 컷에 붙지 않는지, 사본이 없을 때도 현재 그림으로 검토할 수 있는지 확인합니다.
