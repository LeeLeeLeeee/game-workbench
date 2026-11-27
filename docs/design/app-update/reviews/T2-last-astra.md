P1 3건, P2 1건, P3 0건

**같은 상태에서 재등록했을 때 기준 커밋 `f98c355`가 보존한 게임 파일을 최종 커밋 `b7db635`가 지우거나 덮어쓴 경우를 세 가지 재현했습니다.** 두 예제 게임의 기존 등록본 16개를 그대로 재등록하면 최종 커밋은 모두 성공했고 `assets/` 아래 파일 경로와 SHA-256도 그대로였습니다. 기준 커밋은 3개를 거부했고, 성공한 13개 중 7개에서 `.import` 파일 35개를 지웠습니다.

### P1-1. `.import` 충돌이 풀리면서 게임에만 둔 Aseprite 작업 파일이 지워집니다

1. `ink-archive`의 기존 `archive_floor`를 사용합니다. 게임의 `05-material/tiles.png.import`는 이미 `registered.json`에 기록된 해시와 다릅니다.
2. 게임의 `05-material/`에만 `my-tiles.aseprite`를 추가합니다. 제작 쪽 `05-material/tiles.png`에서 한 픽셀을 바꾸고 재등록합니다.
3. 기준 커밋은 `.import` 충돌로 멈춰 작업 파일을 보존합니다. 최종 커밋은 타일을 반영하고 성공을 반환하지만 `my-tiles.aseprite`를 지웁니다. 충돌 검사는 등록 기록에 있는 파일만 확인하고, 단계 폴더를 교체할 때 게임에서 옮겨 오는 파일은 제외 목록에 든 것뿐입니다. [transfer.ts:194](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:194) · [transfer.ts:200](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:200)

### P1-2. 예전에 등록한 `_attempt-guide.png`의 손수정이 제작 원본으로 덮어써집니다

1. 미등록 상태의 `archive_floor`에서 일반 파일 `05-material/_attempt-guide.png`를 완료 출력에 명시하고 기준 커밋으로 처음 등록합니다. PNG는 게임에 복사되지만 당시 `registered.json`에는 이 파일의 해시가 없습니다.
2. 제작본은 그대로 두고 게임의 `_attempt-guide.png`에서 한 픽셀만 고친 뒤 재등록합니다.
3. 두 커밋 모두 성공을 반환합니다. 기준 커밋은 `_attempt-` 이름을 단계 비교에서 건너뛰어 편집한 픽셀을 남깁니다. 최종 커밋은 일반 PNG도 비교하므로 픽셀 차이 때문에 폴더를 교체합니다. 이때 옛 해시가 없어 손수정 검사를 통과하고 제작 원본이 게임 파일을 덮어씁니다. [transfer.ts:61](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:61) · [transfer.ts:181](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:181) · [transfer.ts:194](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:194)

### P1-3. 원래 등록 폴더를 남기고 설정만 바꾸면 다른 동명 캐릭터의 팔 레이어가 지워집니다

1. `wick_hero`의 제작 폴더에 `_stale-copy/recompose.png`를 만들고, 정상 완성 PNG와 함께 `06-parts`의 완료 출력에 넣습니다. 기준 커밋으로 등록 폴더 A에 등록합니다.
2. A의 `wick_hero`를 등록 폴더 B에 복사하고 A도 그대로 둡니다. B에서만 `asset.json`의 표시 이름과 `_stale-copy/recompose.png` 한 픽셀을 바꿉니다.
3. 앱의 등록 폴더 설정을 B로 바꿉니다. 제작 폴더에서 `06-parts/layers/arm_near_lo.png` 파일을 삭제하고 재등록합니다. 기준 커밋은 B의 PNG가 달라 동명 충돌로 멈춥니다. 최종 커밋은 `_stale-copy/`의 PNG를 비교에서 빼면서 B를 같은 에셋으로 판정합니다. A의 팔 레이어는 남고 B의 팔 레이어가 지워집니다. [transfer.ts:232](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:232) · [transfer.ts:254](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:254)

### P2-1. 이미 빠져 있던 핵심 자세 PNG가 무관한 리그 갱신을 막습니다

1. 기준 커밋으로 등록한 `wick_hero`의 게임 폴더에 `references/pose.png`를 만듭니다. `asset.json`의 `motions.기준그림.keyPoses`에 `{"file":"references/pose.png","columns":1,"frames":[1]}`을 지정한 뒤 PNG만 삭제합니다.
2. 제작 쪽 `06-parts/rig.json`만 바꾸고 재등록합니다.
3. 기준 커밋은 새 리그를 반영합니다. 최종 커밋은 `references/pose.png`를 찾을 수 없다는 오류를 반환하고 기존 리그를 남깁니다. 재등록 전부터 교체 대상 폴더 밖에 없던 파일까지 검사해, 제작본을 전혀 바꾸지 않은 재등록도 거부합니다. 등록 화면은 이 참조를 읽을 수 없으면 캐릭터 기준 그림을 표시합니다. [transfer.ts:182](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:182) · [transfer.ts:201](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:201) · [asset-layout.md:39](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/docs/asset-layout.md:39)

### 앞 리뷰 판정

| 앞 발견 | 판정 | 최종 커밋에서 확인한 결과 |
|---|---|---|
| Astra P1 · 게임에 있던 제외 파일과 그 안의 손수정 유실 | 고쳐짐 | 단계 교체 뒤에도 게임에서 고친 `checks.json`과 `.import`의 내용이 같았습니다. 예제의 `_stale-0054/tiles.png`도 남았습니다. |
| Astra P2 · 리그 부위 `parts/patches.json` 누락 | 고쳐짐 | 부위 파일을 복사했고, 이 파일만 수정해도 재반영 대상으로 잡았습니다. |
| Astra P2 · 핵심 자세 `references/_stale-walk.png` 누락 | 고쳐짐 | 일반 PNG를 복사했고 `keyPoses.file`이 등록본에서 그 파일을 가리켰습니다. |
| Astra P2 · 실제로 옮긴 등록본을 동명 충돌로 거부 | 고쳐짐 | A를 B로 옮기고 설정을 바꾸면 재등록에 성공했습니다. P1-3은 A와 B가 둘 다 남아 있는 경우입니다. |
| Astra P2 · 최초 감시 목록을 읽던 중 PNG 교체 누락 | 고쳐짐 | PNG를 교체하자 `assets` 알림을 한 번 보냈습니다. 빈 `references/` 폴더를 같은 이름으로 교체했을 때도 감시를 다시 걸었습니다. |
| Astra P3 · `.import`로 끝나는 폴더의 감시 누락 | 고쳐짐 | `portraits.import/` 안의 PNG 변경을 알렸고, 감시 준비가 끝난 뒤 일반 `.import` 파일 변경은 무시했습니다. |
| Fable P2 · `.import` 복사, 불필요한 재반영 알림, 재등록 충돌 | 고쳐짐 | 신규 복사와 해시 비교에서 빠졌습니다. `archive_floor`, `archive_hero`, `mine_rock` 모두 변경한 단계 파일을 반영하고 게임 쪽 `.import`를 보존했습니다. |
| Fable P3 · `draw/`, `look/`, `placement.json` 등도 복사 | 범위 밖 | 리드가 정한 제외 목록에 없는 파일은 기존 방식으로 복사합니다. |

**기준 커밋에도 있는 문제.** 두 커밋 모두 단계 교체를 허용한 경우에는 게임에만 둔 미등록 파일이 사라질 수 있습니다. 교체 전에 열어 둔 파일에 Aseprite가 늦게 저장한 내용도 잃을 수 있습니다. 정적 에셋의 루트 완성본을 갱신하지 않는 동작과, 비교하던 완료 PNG가 **전부** 같을 때 다른 폴더의 동명 에셋을 자기 것으로 판정하는 동작도 기존 문제입니다. 감시 시작 중에는 `.import` 생성으로 부모 폴더의 수정 시각이 바뀌면 두 커밋 모두 `assets` 알림을 보냈습니다. [T2.md:92](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/docs/design/app-update/notes/T2.md:92) · [watch.ts:183](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:183)

등록은 두 커밋의 `registerMake`를 독립된 메모리 복제본에서 실행해 비교했습니다. 감시는 파일 교체와 Chokidar `ready` 순서를 제어해 재현했습니다. 저장소와 예제 게임 파일은 읽기만 했습니다.