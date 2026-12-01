P1 0건, P2 0건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 C5 리뷰 반영 닫는 확인 · 브랜치 `app/w7-c` 53669a13(worktree `game-workbench-w6-c`) · 노트 `notes/W7-C5-review.md`. 기준은 [내 C5 리뷰](W7-C5-review.md) P2-1과 [astra C5 리뷰](W7-C5-review-astra.md)의 P2 셋, P3 둘입니다.
- 내 P2-1, astra P2 첫째: Aseprite 저장이나 내보내기 호출이 끊기면 한 번 더 하는 것을, 손질(04) 말고 애니메이션 검토와 아이템 마무리에도
- astra P2 둘째: 브리지와 명령줄 Aseprite가 모두 없으면 손질 단계가 성공을 반환
- astra P2 셋째: 도구 실패 뒤 다시 요청하면 손수정이 빠짐
- astra P3: 사전 검사가 한 번 끊겨도 멈춤, 내보낸 픽셀이 달라도 손질 파일을 바꿈

모두 풀렸으므로 C5는 닫아도 됩니다. 리드가 특히 물은 "손수정이 사라지는 경로"는 찾지 못했습니다(아래 절). 남은 것은 작은 것 하나입니다. 애니메이션이 도구 실패로 멈춰도 할 일은 그것을 도구 실패로 보여 주지 않습니다(P3-1). 손수정을 잃지 않는 문구 문제라 C5를 막지 않고, 다음에 C 줄에서 고치거나 `followups.md`에 남기면 됩니다.

## P3

### P3-1. 애니메이션의 도구 실패는 할 일에서 일반 실패와 같게 보입니다

[cli.py](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/animate/clip_pkg/cli.py) (`AsepriteError`면 `cause="tool"`) · [animationTarget.ts](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/animationTarget.ts) (53행)

애니메이션 도구는 이제 두 번 끊기면 동작 작업의 `status.json`에 `cause: "tool"`을 적습니다. 그런데 앱의 할 일은 동작 작업의 `cause`를 읽지 않습니다. 실패한 동작은 다른 실패와 똑같이 멈춘 것으로 오르고, 그 줄에는 Aseprite가 낸 원래 오류 문장(예: `exit=-15`)과 "아래 이유를 보고 다시 요청하세요"가 붙습니다. 다시 요청은 고칠 점을 적어야 눌리는데(`retryAnimation`), 이 경우는 그림에 고칠 점이 없습니다.

손수정은 잃지 않습니다. 동작을 다시 요청하면 앱이 옛 작업의 `draft.aseprite`를 새 작업으로 복사하므로(`retryAnimation`), 사용자가 Aseprite에서 고친 프레임이 이어집니다. 그래서 문구만의 문제로 봤습니다.

**고칠 방향.** 동작 작업의 `cause === "tool"`이면 할 일에 "Aseprite 저장 또는 내보내기에 실패했습니다"와 "Aseprite를 확인한 뒤 다시 요청하세요"를 보이고, 다시 요청에 고칠 점을 요구하지 않습니다. 손질 단계에 이번에 생긴 "현재 손질 파일로 재시도" 단추(아래 표)와 같은 꼴입니다.

## 손수정이 사라지는 경로

아래 표의 "손수정" 열은 그 경우에 손수정이 남는지(남음) 사라지는지를 적습니다. 모든 경우에 남았습니다. "04"는 손질 단계, "03 + 패치"는 앞 단계 그림에 지금까지의 패치를 입힌 그림입니다. `touch.py`(손질 단계)에서 사용자의 손수정은 두 곳에 있습니다. Aseprite에서 고친 `base.aseprite`와, 그 차이를 옮겨 적는 `patches.json`입니다. 경우마다 코드를 따라가고, 시험이 덮는 곳은 시험으로 확인했습니다.

| 경우 | 손수정 |
|---|---|
| Aseprite가 없음(브리지와 명령줄 모두) | 남음. 파일을 쓰기 전에 도구 실패로 멈춥니다(astra P2 둘째) |
| 손수정 읽기(`export(base.aseprite)`)가 두 번 끊김 | 남음. `base.aseprite`는 읽기만 하고, 패치는 메모리에만 있다가 버려집니다. 다음 실행이 같은 손수정을 다시 읽습니다 |
| 새 파일 저장이나 내보내기가 두 번 끊김 | 남음. 새 파일은 숨은 임시 폴더에서 만들고, 실패하면 `base.aseprite`와 `patches.json`을 건드리지 않습니다 |
| 내보낸 그림의 크기나 픽셀이 03 + 패치와 다름 | 남음. 예전에는 그대로 교체했지만, 이제 도구 실패로 멈추고 교체하지 않습니다(astra P3 둘째) |
| 내보내는 동안 사용자가 `base.aseprite`를 저장함 | 남음. 해시가 바뀌면 교체하지 않고 멈춥니다 |
| 패치를 쓴 뒤 교체 전에 앱이 꺼짐 | 남음, 두 번 들어가지도 않음. 다음 실행에서 `base.aseprite`와 03 + 패치의 차이가 없어 새 패치가 생기지 않습니다 |
| 도구 실패 뒤 할 일의 "현재 손질 파일로 재시도" | 남음. 이 단추는 결정에 `resumeTouch`를 적고, `status.py`는 그때만 04 폴더를 `_attempt-<n>`으로 옮기지 않고 단계 기록만 비웁니다. 04 뒤 단계는 다시 확인할 상태가 됩니다(astra P2 셋째). E2E "retries an Aseprite tool failure with the current touch files from Todo"가 재시도 뒤에도 손질 파일이 남는지 봅니다 |
| 일반 "다시 요청"(04나 그 앞부터) | 예전과 같이 04 폴더를 `_attempt-<n>`으로 옮깁니다. 지우지는 않고, 새 그림에 들어가지 않는다는 것은 요청서와 지침에 적혀 있습니다 |

애니메이션은 위 P3-1의 "손수정은 잃지 않습니다"와 같습니다. 아이템 마무리의 왕복(`roundtrip_aseprite`)은 마무리 단계가 실행될 때마다 확정한 그림에서 새로 만드는 "편집할 그림" 파일만 씁니다. 이 커밋 전에도 같은 파일을 같은 방식으로 만들었으므로, 이번 고침으로 손수정이 새로 사라지는 길은 없습니다.

## 리뷰 항목

| 기준 | 결과 |
|---|---|
| 내 P2-1, astra P2 첫째 · 애니메이션과 아이템 마무리 | 풀림. 다시 시도가 `aseprite_io.retry_aseprite` 공용 함수로 옮겨졌고, 두 번 실패하면 `AsepriteError`를 냅니다. 애니메이션의 프레임 가져오기(`build_animation`), 재생 검토와 보기(`export_animation` 두 곳), 아이템 마무리의 왕복이 이것을 씁니다. 실패하면 애니메이션은 작업 `status.json`, 마무리는 단계 기록에 `cause: tool`을 적습니다. 프레임 수, 캔버스, 팔레트 검사는 다시 시도 밖입니다 |
| astra P2 둘째 · Aseprite가 없으면 성공 반환 | 풀림(위 표) |
| astra P2 셋째 · 도구 실패 뒤 손수정 이어받기 | 풀림(위 표) |
| astra P3 · 사전 검사의 한 번 끊김 | 풀림. 사전 왕복 검사(`aseprite_io.check`)도 저장과 내보내기를 한 번 더 합니다 |
| astra P3 · 내보낸 픽셀이 달라도 교체 | 풀림(위 표) |

## 확인한 동작

53669a13을 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다.

- Python `test_touch`, `test_item`, `test_prop`, `test_material_tile`, `test_tileset`, `test_wall`, `test_status`, `test_aseprite_io`, `tools/animate/test_clip.py`: 434개 통과. 리그 예제(`examples/part-lab/rock_golem/rig-a9`)가 필요한 1개는 노트대로 뺐습니다.
- vitest `todo-review`, `todo-blocked`, `maker-requests`, `maker-job` 99개 통과, `npm run typecheck` 오류 0.
- E2E `todo.spec.ts` "retries an Aseprite tool failure with the current touch files from Todo" 통과.
- 이 기기의 실제 Aseprite로 사전 왕복 검사(`aseprite_io.check`)가 통과했습니다(경로 `direct`, 픽셀 일치).
- 애니메이션 할 일 문구(P3-1)와 `retryAnimation`의 작업본 복사는 코드로 확인했습니다.
