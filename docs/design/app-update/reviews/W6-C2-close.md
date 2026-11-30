P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · 캐릭터 되돌리기·복사 닫는 확인 · 브랜치 `app/w6-c2`, f752a75(397d302 다음 커밋 하나). [astra 둘째 판](W6-C2-review2-astra.md)의 새 8건(P1 1, P2 6, P3 1)이 원래 재현 조건에서 풀렸는지와, f752a75가 새로 깬 것만 봤습니다.

8건 모두 풀렸고, 새로 깬 것은 없습니다. 정상 되돌리기, 복사, 시작 복구가 새로 거부되는 경우는 두 가지 설정에서만 생기고, 둘 다 의도한 안전장치입니다(아래 "새로 깬 것"). 등록된 게임 폴더를 지우는 경로는 남지 않았습니다.

## 8건

각 항목마다, f752a75에 C가 더한 시험이 astra의 재현 조건을 그대로 따르는지 코드를 읽어 대조했습니다. 그 시험을 f752a75에서 돌려 통과를 확인했습니다.

| astra 새 발견 | 결과 | 고친 방식과 시험 |
|---|---|---|
| P1 · 시작 복구가 등록된 캐릭터의 게임 폴더를 삭제 | 풀림 | 두 겹으로 막습니다. ① 등록 폴더가 `.workbench`나 `art/make`와 겹치면(실제 경로 기준 포함) 등록, 미리보기, 등록 복구, 캐릭터 작업 복구가 모두 "등록 폴더와 작업 폴더가 겹칩니다"로 멈춥니다(`requireSeparateRegistrationRoot`). ② 작업 폴더를 만들 때 그 폴더의 장치·inode를 `owner`에 적고, 복구는 `owner`가 맞는 폴더만 다룹니다. 시험: `refuses registration with overlapping folders`(세 경로), `refuses a registration root aliased to the character work folder`, `leaves other folders intact when starting recovery`(겹칠 때와 아닐 때) |
| P2 · 복구가 보존한 Aseprite 저장분을 다음 "다시 요청"이 덮어씀 | 풀림 | 취소한 되돌리기에서 건진 작업은 `_attempt-N`이 아니라 `<제작>/_recovered-character-edits/<복구 ID>`에 둡니다. 다음 시도가 재사용하지 않는 경로입니다. `status.py`도 캐릭터 시도를 보관할 때 대상 파일이 이미 있으면 멈춥니다. 시험: `test_redo_stops_before_overwriting_a_character_attempt` |
| P2 · 복원본을 제자리에 놓은 뒤 편집본이 바뀌어도 등록 당시 상태로 처리 | 풀림 | 일지(2판)에 복원할 출력 파일의 해시(`outputs`)를 남기고, 복원본을 제자리에 놓은 뒤 다시 대조합니다. 다르면 되돌리기를 취소하고 원래 폴더를 되돌립니다. 달라진 복원본은 위 보관 경로에 두고 그 위치를 제작 화면에 알립니다. 시험: `cancels a restore when the published editor alone changes and shows where it was saved` |
| P2 · 상태 교체 뒤 heartbeat 한 번이면 복구가 반복 실패 | 풀림 | 상태 교체 완료 여부를 `status.json` 해시가 아니라 `status.next`가 남아 있는지로 판정합니다. 교체 뒤의 상태 갱신은 그대로 둔 채 남은 보관을 마칩니다. 시험: `finishes archiving after a heartbeat rewrites the already published status` |
| P2 · `kind`를 생략한 캐릭터는 보관한 시도도 되돌릴 수 없음 | 풀림 | `status.py`가 보관할 때 제작 절차와 같은 기본값 `spec.get("kind", "character")`를 씁니다. 시험: `test_character_archives_recorded_inputs_not_modified_current_inputs`(`kind` 생략 경우 포함) |
| P2 · 등록된 키 포즈 PNG가 빠진 보관본도 복원 후보 | 풀림 | 교체할 단계 폴더 안의 활성 `reference` 파일도 보관본의 해시를 등록 기록과 대조합니다. 시험: `refuses an otherwise matching attempt without its registered key pose` |
| P2 · 내보내지 않은 `04-touch` Aseprite 손질이 있어도 부위를 복원 | 풀림 | 부위 복원 전과 중단 복구 중에, `status.py`의 `aseprite_edited`와 같은 기준(`touch.json`의 `aseprite` 해시)으로 확인합니다. 다르면 "PNG로 내보내지 않은 수정이 있습니다"로 멈춥니다. 시험: `checks the touch editor export before restoring parts`(중단 있음·없음) |
| P3 · 과거 시도의 깨진 `rig.json` 하나가 새 이름 복사를 막음 | 풀림 | 보관 시도의 리그가 JSON으로 읽히지 않으면 원래 바이트로 복사하고 이름만 바꾸지 않습니다. 현재 리그가 깨졌을 때는 여전히 멈춥니다. 시험: `copies a corrupt old rig byte for byte without disabling valid attempts` |

## 새로 깬 것

없습니다. 리드가 짚은 두 가지는 이렇습니다.

**정상 되돌리기·복사·시작 복구가 이제 거부되는 경우.** 두 가지입니다.

- **등록 폴더가 `.workbench`나 `art/make`와 겹치는 설정.** 예를 들어 `characterDir`이 `art`, `.`, `.workbench/…`이면 등록 쓰기, 되돌리기, 복사, 시작 복구가 모두 멈춥니다. P1을 막는 의도한 동작이고, 안내문이 설정을 고치라고 알려 줍니다. 먹물 서고, 잉걸 광부, `examples/sprite-lab`은 모두 `assets/characters`라서 해당하지 않습니다.
- **397d302로 만들다 중단된 작업 폴더.** 이 폴더에는 `owner`가 없고 일지가 1판이라, f752a75의 복구는 "앱이 만든 캐릭터 작업 폴더인지 확인할 수 없습니다"로 멈춥니다. 그 캐릭터의 되돌리기와 복사도 매번 이 복구부터 하므로 함께 막힙니다. 397d302는 main에 없으므로, 흐름 확인에 쓴 복사본 말고는 이런 폴더가 없습니다. 병합 전에 흐름 확인용 게임 복사본에 `.workbench/character-edits/`가 남아 있지 않은지만 보면 됩니다.

**등록된 게임 폴더를 지우는 경로.** 남지 않았습니다. f752a75에서 재귀 삭제는 세 곳입니다.

- `finishRestore`의 작업 폴더 정리
- `recoverCharacterEdit`의 작업 폴더 정리
- 복사 끝의 작업 폴더 정리

셋 모두 `.workbench/character-edits/<이름>` 아래만 지웁니다. 그 경로가 등록 폴더와 겹치면 위 안전장치가 먼저 멈춥니다. 복구 쪽은 `owner`의 장치·inode가 맞을 때만 지웁니다.

**시험.**

- 단위 시험 전체(`gym-*` 제외)는 f752a75에서 2,181개 중 2개 실패합니다. `agent-launch`(codex가 없다고 가정하는 시험인데 이 기기에는 codex가 있음)와, 전체 실행 중 시간이 넘친 `codex-assets-overview` 조합 시험입니다. 397d302에서는 `agent-launch` 하나만 실패했습니다. `codex-assets-overview`는 앞선 리뷰들에서도 부하가 걸리면 넘치고 따로 돌리면 통과한 시험입니다.
- Python `test_status.py` 38개 통과.
- `npm run typecheck` 오류 0.

## 확인한 동작

f752a75와 397d302를 `git archive`로 임시 폴더에 풀었습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다. 시험은 픽스처 게임과 임시 폴더의 복사본만 썼습니다.
