# 26-1c 최종 리뷰

합치기 전 꼭 고칠 것 3건. 검토 대상은 `app/w26-1c` `a73ccea0`이며, t10에서 main `039d4eea`에 합친 `cf4a756c`로 확인했습니다.

## 합치기 전 꼭 고칠 것

1. **renderer 4 · 자동 저장 응답 전에 값을 되돌리면 확정이 켜집니다.** `app/src/renderer/skills/autosave.ts:20–41`에서 이미 저장 요청을 보냈어도 `dirty`가 거짓이면 상태를 `saved`로 바꿉니다. `app/src/renderer/skills/SkillSheet.tsx:207,250–255,477`은 마지막 저장 응답으로 갱신한 값을 기준으로 변경 여부를 판단하고, `app/src/renderer/skills/RefinePanel.tsx:150–155,197–208`은 같은 조건으로 확정 버튼과 Enter를 막습니다. 응답을 지연시킨 시험에서 피해량을 A에서 B로 바꿔 저장을 시작한 뒤 A로 되돌리자, 첫 응답을 받기 전에 `confirmBlocked`가 거짓이 됐습니다. 첫 응답 뒤에는 A를 다시 저장하게 되므로, 그사이에 실험을 확정하면 아직 끝나지 않은 저장이 적용과 겹칠 수 있습니다. 진행 중인 저장과 뒤따르는 저장이 모두 끝날 때까지 확정을 막고, 두 응답을 늦춰서 버튼과 Enter가 잠금 해제 시점을 지키는지 시험해 주세요.
2. **renderer 7 · 다른 피격자의 그림이 이전 그림과 같은 키를 얻을 수 있습니다.** `app/src/renderer/gym/stageAssets.ts:35,41–54`는 이미지 ID, 데이터 URL 길이, 끝 24자로 새 비트맵이 필요한지 판단합니다. `app/src/renderer/gym/CombatReplay.tsx:87–88,126`에서 피격자의 ID는 `t:idle`처럼 동작 이름을 쓰므로 캐릭터를 바꿔도 같을 수 있습니다. 픽셀 색만 다르고 길이와 끝 24자가 같은 유효한 PNG 두 장을 써 보니, 두 번째 그림을 읽지 않고 첫 번째 비트맵이 계속 반환됐습니다. 이 입력에는 스캔에서 읽은 PNG 전체가 들어옵니다(`app/src/main/assets/scan.ts:174–184,207–231`). 호출부가 이미 메모한 `sources`와 해독 결과에 담은 `sources`를 직접 비교하면, 기존 비트맵을 닫는 시점은 유지하면서 새 그림을 구분할 수 있습니다. 같은 ID와 길이의 서로 다른 PNG로 시험을 추가해 주세요.
3. **shared 2 · 좁은 창에서 경로 안내가 바뀌면 아래 버튼이 움직입니다.** `app/src/renderer/assets/play/PathEditor.tsx:636–642`는 두 안내를 한 요소에 표시하지만 `app/src/renderer/assets/play/pathEditor.css:2`의 줄바꿈은 글 길이에 따라 행 높이를 바꿉니다. 경로를 그린 뒤 창 너비 480px에서 전체 길이를 250ms에서 1ms로 줄이는 Electron E2E를 돌렸습니다. 「그린 순서 뒤집기」 버튼은 시간 입력 줄 상단 기준 95px에서 67px로 28px 올라갔습니다. 366px에서도 18px 움직였습니다. 두 문구에 필요한 자리를 두 상태에서 같은 높이로 확보하고, 480px에서 버튼의 상대 위치가 유지되는지 확인해 주세요. 이때 기존 경로를 보여 주고 저장을 끄는 동작은 확인했습니다.

## 넘길 것

- `app/src/shared/paths.ts`의 `retimeFolds`는 처음으로 접히지 않는 시간을 찾습니다. 출발점으로 되돌아오는 경로는 시간에 따라 찍는 점이 달라져, 어떤 시간에 통과해도 바로 다음 시간에 다시 한 점으로 모일 수 있습니다. 그 경우에도 저장을 막으므로 데이터에는 영향이 없습니다. 안내의 「n ms 이상」을 손볼 때는 계산한 시간이 바로 시도할 수 있는 값이라는 뜻으로 좁힐 수 있습니다.

## 확인한 경로

- renderer 1·2 · 스킬 상세 훅의 호출 순서는 로딩이 끝나도 같습니다(`app/src/renderer/skills/SkillSheet.tsx:286–292`). 맵 「가져오기」는 기존 편집 잠금 중 꺼지고, 실제 외부 변경 충돌을 만든 E2E에서 확인했습니다(`app/src/renderer/assets/maker/RoomEditor.tsx:1791`).
- renderer 3 · 일괄 제작은 시작할 때 기억한 목록으로 요청하며, 성공한 줄을 지울 때 빈 줄과 같은 내용의 줄을 구분합니다. 작업하는 동안 입력과 줄 추가·삭제가 꺼지고 안내 줄은 자리를 유지합니다. 종료 뒤 다시 편집할 수 있는 경로와 검증에서 거절되는 경로를 확인했습니다(`app/src/renderer/assets/home/NewAsset.tsx:429–437,633–674,913–914`).
- renderer 8·9·10 · MCP로 띄운 포커스는 사용자가 탭을 바꾸면 해제됩니다. 애니메이션 재요청은 새 요청을 읽고 화면을 전환한 다음 자동 실행 상태를 남깁니다. 에셋 목록은 읽기에 다시 성공하면 일시 오류가 사라지고 작업 자체의 오류는 따로 유지합니다(`app/src/renderer/App.tsx:113–138,183–189`, `app/src/renderer/assets/AssetsTab.tsx:166–197,217,749–753`, `app/src/renderer/assets/AnimationPanel.tsx:587–592`).
- shared 1 · 제안 미리보기의 `mergeBundles`와 실제 적용이 같은 `mergeSkillChanges`를 씁니다. 공격 방식이 충돌하면 현재 스킬의 공격 방식 세 필드는 함께 유지하고, 그 밖의 제안 값은 적용합니다. 확정 전 안내와 적용 결과를 확인했습니다(`app/src/renderer/skills/SkillSheet.tsx:279,631`, `app/src/shared/playAssets.ts:744–773`, `app/src/main/gym/experiments.ts:584`).

## 시험

- 변경 관련 단위 7파일 147/147 통과(`asset-attachment-action`, `codex-assets-create`, `codex-skills-renderer`, `combat-replay-bitmaps`, `experiments`, `paths`, `play-assets`).
- 선별 E2E 11/11 통과(`animation`, `room-editor`, `skills`, `workbench-mcp`). 첫 선별에는 앞서 필요한 준비 시험과 Python 이미지 의존성이 빠졌습니다. 준비 시험을 포함하고 NumPy와 Pillow가 설치된 Python으로 다시 돌렸습니다.
- `npm run typecheck`, `npm run build`, `git diff --check main HEAD` 통과.
- 위 세 건은 임시 시험에서 각각 재현했습니다. 기존 시험 파일은 그대로 두었습니다.

## 리뷰 뒤 고친 것 (리드 확인)

claude-a가 `app/w26-1c` db9f5b1d까지 고쳤습니다. 리드가 차이를 읽었습니다. 고칠 것 3건과 리드 앱 확인 1건(여러 개 만들기 잠금 안내가 평소 빈 줄로 남던 것)이 닫혔습니다.

- renderer 4(0c169aa0): `useAutosave`가 보낸 저장이 남아 있으면 값이 저장한 값으로 돌아가도 `saving`을 유지합니다.
- renderer 7(0be021af): `useOwnedBitmaps`가 호출부가 메모한 `sources` 자체를 비교합니다. 다른 gym 화면의 `useBitmaps`는 아직 요약 키를 씁니다(followups).
- shared 2(18ce975b): 두 안내를 한 칸에 겹쳐 두고 안 쓰는 쪽을 숨겨 높이가 같습니다. 496px·384px 시험을 고정했습니다.
- renderer 3(de7b06bc): 잠금 안내를 이름표 줄 오른쪽(`.na-batch-head`)에 둡니다.
