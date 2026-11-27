P1 4건, P2 8건, P3 0건

**`797c3f4`는 병합 보류를 권합니다.** 걷기 동작이 사용하는 PNG, 다른 등록 폴더에 있는 동명 에셋의 부위, 편집기가 교체 전에 열어 둔 파일에 저장한 내용이 모두 재등록 성공 후 사라지는 순서를 재현했습니다. 이전 해시와 일치한다는 사실만으로는 앱이 그 파일을 지워도 된다고 판단할 수 없습니다. T2의 원래 지시도 기존 등록 파일을 지우거나 옮기는 변경을 금지합니다. [brief-1b.md:5](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-1b.md:5)

## P1

1. **제작 결과가 불완전하면 정상적인 게임 파일까지 지웁니다.** 부위 캐릭터를 등록한 뒤 제작 폴더에서만 `rig.json`과 `.aseprite`를 빼고 완료 상태 그대로 재등록했습니다. 앱은 성공을 반환하고 게임의 두 파일과 등록 해시를 지웠습니다. 타일셋은 제작 파일을 그대로 두고 마지막 단계의 `outputs`만 빈 배열로 바꿔도 게임에 `asset.json`만 남았습니다. **고칠 방향**은 게임 파일을 옮기기 전에 종류별 필수 결과와 출력 목록을 검증하고, 제작본에서 파일이 사라졌다는 이유로 기존 등록본을 삭제하지 않는 것입니다. [transfer.ts:245](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:245) · [transfer.ts:267](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:267)

2. **다른 동작이 참조하는 그림과 사용자가 먼저 둔 파일을 지웁니다.** `walk`의 핵심 자세가 `06-parts/layers/arm.png`를 가리키게 등록한 뒤 제작 리그에서 팔을 빼고 재등록했습니다. `asset.json`에는 경로가 남았지만 PNG는 지워져 걷기 동작에서 자세가 사라졌습니다. 게임에 사용자가 먼저 둔 `parts/extra.json`도 제작본에 같은 내용이 한 번 등장하면 앱이 복사한 적 없이 등록 기록에 들어가고, 다음 제작본에서 빠지면 삭제됐습니다. **고칠 방향**은 새 동작에 사용할 부위 목록을 따로 관리하고 기존 파일을 보존하는 것입니다. 내용이 같다는 이유만으로 기존 파일의 소유권을 가져와서도 안 됩니다. [transfer.ts:259](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:259) · [transfer.ts:273](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:273)

3. **등록 폴더 설정을 바꾸면 다른 에셋의 부위를 지웁니다.** A에 캐릭터를 등록하고 B에 이름·기준 그림·팔 파일 내용이 같은 별도 에셋을 뒀습니다. 등록 폴더 설정을 B로 바꾸고 제작본에서 팔을 빼자 재등록이 성공했습니다. A의 팔은 남고 B의 팔이 지워졌으며 등록 기록도 B로 바뀌었습니다. **고칠 방향**은 유효한 등록 기록의 폴더와 현재 대상이 다르면 재등록을 중단하는 것입니다. 경로를 바꾸려면 어느 에셋을 이전할지 명시해야 합니다. [transfer.ts:298](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:298) · [transfer.ts:305](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:305)

4. **교체 전에 열어 둔 파일에 저장한 손수정은 백업과 함께 사라집니다.** 게임의 `.aseprite`와 팔 PNG를 쓰기용으로 열어 둔 상태에서 하나를 교체하고 하나를 제거했습니다. 앱이 두 원본을 백업으로 옮겨 해시를 확인한 뒤, 등록 기록을 쓰기 직전에 기존 파일 핸들로 수정 내용을 저장했습니다. 재등록은 성공했고 두 편집본 모두 등록 폴더와 백업에서 사라졌습니다. 편집기의 저장 순서를 모사한 재현입니다. **고칠 방향**은 교체한 원본을 등록 성공과 동시에 영구 삭제하지 않고, 늦게 저장한 내용도 사용자가 확인하고 회수할 수 있게 보존하는 것입니다. [transfer.ts:200](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:200) · [transfer.ts:231](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:231)

## P2

1. **백업 복구가 링크를 따라가 다른 동작의 핵심 자세를 지웁니다.** 백업 폴더의 `backup`이 같은 에셋 안의 `references/walk`를 가리키고, 그곳의 핵심 자세 PNG가 사라진 팔 레이어와 같은 해시인 상태에서 재등록했습니다. 팔은 복구됐지만 걷기 자세 PNG가 지워졌고 앱은 성공을 반환했습니다. **고칠 방향**은 복구 전에 백업이 해당 등록 작업의 실제 폴더인지 확인하고, 백업 경로의 어느 디렉터리라도 심볼릭 링크이면 원본을 그대로 두는 것입니다. [transfer.ts:172](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:172) · [transfer.ts:175](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:175)

2. **첫 중단에서 남은 백업이 두 번째 중단의 복구를 막습니다.** 리그 2판을 게임에 놓은 직후 중단된 상태에서 재시도하면 등록은 끝나지만 1판 백업이 남습니다. 이어서 3판을 등록하다 2판을 백업한 직후 다시 중단하면, 현재 등록 해시에 맞는 백업이 하나뿐이어도 “백업이 여러 개”라며 거부합니다. 게임에는 `rig.json`이 없는 상태가 계속됩니다. **고칠 방향**은 각 등록 작업의 대상·해시·완료 상태를 기록해 해당 작업의 백업을 복구하고, 복구가 끝난 작업의 잔여물을 식별해 정리하는 것입니다. [transfer.ts:167](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:167) · [transfer.ts:231](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:231)

3. **하드 링크를 지원하지 않는 저장소에서는 실패 후 리그가 게임에서 빠집니다.** `linkSync`가 `ENOTSUP`를 반환하게 하고 리그를 갱신했습니다. 원본을 백업으로 옮긴 뒤 새 파일 배치와 원상복구가 모두 실패했습니다. 다시 눌러도 리그는 백업에만 남았습니다. **고칠 방향**은 원본을 옮기기 전에 지원 여부를 확인하고, 새 파일 배치와 복구 양쪽에 기존 파일을 덮어쓰지 않는 복사 방법을 두는 것입니다. [transfer.ts:205](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:205) · [transfer.ts:223](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:223)

4. **게임에서 빠진 등록 파일을 앱으로 복구할 수 없습니다.** 게임 쪽 `06-parts` 폴더만 지우고 다시 등록하면 기준 커밋에서는 복구됐지만 이번 커밋은 손수정 충돌로 거부했습니다. 타일셋도 게임의 `tiles.aseprite`만 지우고 다시 만들면 재반영 알림이 뜨지만, 눌러도 거부되고 알림이 남습니다. **고칠 방향**은 누락과 내용 변경을 구분하고, 사용자가 복구를 선택하면 현재 비어 있는 경로만 제작본으로 채우는 것입니다. [transfer.ts:254](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:254) · [transfer.ts:269](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:269)

5. **이전 버전에서 등록한 정적 에셋은 처음 다시 만들 때 갱신이 막힙니다.** `0157719`로 타일셋을 등록하고, 이전 완성본을 `_attempt-1`에 보관한 뒤 타일을 바꿨습니다. 게임 파일이 보관본과 바이트 단위로 같아도 `797c3f4`는 루트 해시가 없다는 이유로 거부하고 재반영 알림을 남깁니다. **고칠 방향**은 제작 이력의 완성본과 게임 파일을 대조해 일치를 확인한 경우 기존 해시를 복원하는 것입니다. 일치를 확인할 수 없는 파일을 보존한다는 노트의 판단에는 동의합니다. [transfer.ts:260](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:260) · [status.py:169](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/status.py:169)

6. **이전 등록 기록에서 이미 빠진 부위는 여전히 새 동작에 섞입니다.** `0157719`에서 팔을 등록한 뒤 제작본에서 빼고 재등록해, 게임에만 `arm.json`이 남은 상태를 만들었습니다. `797c3f4`로 재등록해도 새 동작은 그 팔을 복사했습니다. 내용이 다른 팔을 같은 이름으로 다시 넣는 것도 거부됐습니다. **고칠 방향**은 출처가 불분명한 옛 파일은 보존하되, 새 동작에는 현재 리그가 사용하는 부위만 복사하고 동명 파일은 사용자가 선택할 수 있게 하는 것입니다. [animation.ts:172](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/animation.ts:172) · [T2.md:61](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/docs/design/app-update/notes/T2.md:61)

7. **이전 버전이 빠뜨린 핵심 자세 PNG는 재등록해도 복구되지 않습니다.** 제작본에 `references/walk/front.png`가 있는 캐릭터를 `0157719`로 등록한 뒤 `797c3f4`에서 다시 등록했습니다. 성공이 반환되고 할 일도 비었지만, 게임의 `asset.json`에 적힌 PNG는 여전히 없었고 걷기 자세도 보이지 않았습니다. **고칠 방향**은 재등록 때도 게임의 `keyPoses.file`을 확인해 빠진 파일을 복구하거나 복구 실패를 알리는 것입니다. [transfer.ts:330](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:330) · [transfer.ts:359](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:359)

8. **정적 PNG의 크기를 바꾸면 등록은 성공하지만 미리보기가 잘립니다.** `ink-archive`의 `archive_room`을 메모리에 복제해 `map-preview.png`를 448×224에서 896×224로 넓히고 재등록했습니다. 그림은 바뀌었지만 자동 생성된 프레임 폭은 448로 남아 앱은 `2개 · 기대 1개`로 검사에 실패했고 썸네일에는 왼쪽 절반만 나왔습니다. **고칠 방향**은 앱이 생성한 단일 프레임 크기를 PNG와 함께 갱신하고, 사용자가 지정한 레이아웃은 보존하는 것입니다. [transfer.ts:357](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:357) · [scan.ts:439](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/scan.ts:439)

## 앞 리뷰별 판정

| 앞 리뷰의 발견 | 판정 | 다시 확인한 결과 |
|---|---|---|
| Astra P1-1 · Fable P2-2 정적 에셋 갱신과 알림 | 덜 고쳐짐 | 루트 파일 미갱신은 기존 문제, 알림 누락은 T2 회귀라는 구분이 맞습니다. 새 등록본은 갱신 후 알림이 사라집니다. 옛 등록본은 P2-5가 남습니다. |
| Astra P1-2 게임 밖 공유 제작 폴더에 기록 | 고쳐짐 | 기준 커밋에서 거부하고 `0157719`에서 허용하던 경로를 다시 거부합니다. 공유 폴더의 기존 기록도 보존됐습니다. |
| Astra P1-3 재등록 직전 편집기 저장 유실 | 덜 고쳐짐 | 기존 문제라는 판단이 맞습니다. 경로로 다시 저장한 편집본은 교체 직전과 실패 복구 중 모두 보존됐습니다. 먼저 열어 둔 파일에 저장하면 P1-4가 발생합니다. |
| Astra P2-4 · Fable P2-1 제거한 부위와 동명 재등록 | 덜 고쳐짐 | T2 회귀가 맞습니다. 새 등록본은 제거 후 동명 재등록까지 됩니다. 옛 등록본에는 P2-6이 남고, 새 삭제 방식은 P1-2를 일으킵니다. |
| Astra P2-5 · Fable P3-1 중단 뒤 재시도 | 덜 고쳐짐 | 인위적으로 일부 파일만 바꾼 상태는 기준 커밋도 거부했고, T2의 파일별 교체가 실제로 그 상태를 만든다는 설명이 맞습니다. 한 번의 중단은 복구했고 두 번째는 P2-2로 막혔습니다. |
| Astra P2-6 하위 경로 핵심 자세 PNG | 덜 고쳐짐 | T2 회귀가 맞습니다. 최초 등록은 PNG를 복사하고 누락 시 거부합니다. 기존 등록을 복구하는 경로에는 P2-7이 남습니다. |
| Astra P2-7 · Fable P3-2 초기 감시 | 고쳐짐 | PNG와 `.import`가 함께 바뀌는 T2 회귀, PNG 단독 교체 누락과 일시적인 `.import` 오인이라는 기존 문제를 모두 재현해 수정 결과를 확인했습니다. |
| Astra P2-8 애드온 설치 후 Godot 가져오기 상태 | 남김 동의 | 세 커밋 모두 `install-gym`·`install-runtime` 성공 응답에는 `ok`와 `connection`만 있습니다. 요구사항은 미완료지만 Gym IPC가 T4 담당이라 이관 판단에 동의하며 위 건수에서 제외했습니다. [brief-common.md:33](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md:33) |

Fable이 같은 커밋에 추가한 P2-A·B·C도 각각 이번 P2-3·4·5에서 재현했습니다. Fable P3의 백업 폴더 잔존은 다음 중단에서 실제 복구를 막아 P2-2로 집계했습니다. [Fable 재리뷰](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-review.md:126)

## 확인한 동작

- **테스트가 실제로 잡는 회귀가 있습니다.** 등록 36개와 초기 감시 3개의 테스트를 메모리 파일시스템에서 실행했습니다. `0157719`에서 실패한 등록 14개·감시 3개가 `797c3f4`에서는 모두 통과했습니다. 사운드 테스트 4개와 Node·렌더러 타입 검사도 통과했습니다. 소리 복사 성공 응답에는 `godotImportRequired: true`가 있었습니다.
- **통과한 테스트의 한계도 재현했습니다.** 편집기 테스트는 파일 경로에 저장하고, 중단 테스트는 백업 한 개에서 재시도하며, 핵심 자세 테스트는 최초 등록을 검사합니다. 정적 PNG 테스트는 크기를 유지합니다. 옛 정적 등록 테스트는 보관본을 대조할 수 있는 경우까지 다루지 않고 등록 거부를 기대합니다. 위 발견들은 이 조건들을 바꿔 결과 파일·등록 기록·동작 조회값까지 확인한 것입니다. [편집기 저장 테스트](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:222) · [중단 복구 테스트](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:267) · [핵심 자세 테스트](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:349) · [옛 등록 테스트](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:175)
- `ink-archive`와 `ember-miner`에서 에셋 8개씩을 메모리에 복제해 변경 없이 재등록했습니다. 16개 모두 성공했고 게임의 `assets/` 파일 해시는 전후가 같았습니다. 정적 에셋 10개는 제작 폴더의 등록 기록에 루트 해시가 추가됐습니다. P2-5는 이 절차보다 **먼저 다시 제작할 때** 발생합니다.
- **이번 변경과 별개인 기존 삭제 경로도 확인했습니다.** 최초 등록 폴더가 공개된 직후 다른 작업이 그 안에 파일을 만들고 등록 기록 쓰기가 실패하면, 세 커밋 모두 폴더 전체를 지워 그 파일까지 사라졌습니다. 위 건수에서는 제외했습니다. 실패 시 앱이 직접 배치했고 내용도 그대로인 파일만 회수하도록 범위를 줄여야 합니다. [transfer.ts:378](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:378)
- 저장소와 실제 게임 파일은 수정하지 않았습니다. 감시 이벤트 순서, 열린 파일 핸들, 하드 링크 오류는 메모리에서 제어했습니다. 실제 OS 감시·Aseprite·외장 디스크와 Vitest 전체 스위트는 이번 재실행 범위에서 제외했습니다.