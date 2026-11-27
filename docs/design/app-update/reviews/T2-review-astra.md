P1 3건, P2 5건, P3 0건

1. **[P1] 완성된 타일이 바뀌어도 ‘게임에 넣기’가 성공으로 끝납니다.** [transfer.ts:103](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:103) · [transfer.ts:223](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:223)  
   **재현** 타일셋을 등록하고 `tiles.png`를 다시 생성하면 재반영할 일이 표시되지 않습니다. ‘게임에 넣기’를 다시 눌러도 게임의 `tiles.png`는 이전 그림입니다. 부모 커밋에서도 게임이 읽는 루트 파일은 갱신하지 못했지만, 같은 재생성에 재반영 알림은 띄웠습니다. **완성본이 달라졌을 때까지 알림이 사라진 것은 기능 퇴행입니다.**  
   **고칠 방향** 최초 등록 때 최종 PNG·JSON의 해시를 기록하고 제작본과 비교합니다. 게임 쪽 손수정을 보호하면서 변경을 반영하거나, 갱신을 지원하기 전까지는 미반영 상태와 이유를 표시해야 합니다.

2. **[P1] 정적 에셋 등록이 게임 밖 공유 폴더의 등록 기록을 덮어씁니다.** [transfer.ts:245](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:245) · [transfer.ts:266](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:266)  
   **재현** `art/make`가 심볼릭 링크로 게임 밖의 공유 제작 폴더를 가리키는 상태에서 타일셋을 처음 등록하면, 공유 폴더에 있던 해당 에셋의 `registered.json`이 현재 게임의 기록으로 바뀝니다. 정적 에셋 경로는 파일이 제작 폴더 안에 있는지만 검사합니다.  
   **고칠 방향** 복사를 시작하기 전에 제작 폴더와 등록 기록을 쓸 위치의 실제 경로를 게임 루트 기준으로 검사합니다.

3. **[P1] 재등록 도중 Aseprite에서 저장한 편집본이 사라집니다.** [transfer.ts:146](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:146) · [transfer.ts:164](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:164)  
   **재현** 제작 폴더의 `.aseprite`를 수정하고 재등록합니다. 앱이 게임 쪽 파일의 해시를 검사한 뒤 파일을 교체하기 직전에 Aseprite가 게임 쪽 파일을 저장하면, 앱은 그 저장본을 제작본으로 덮고 성공을 반환합니다.  
   **고칠 방향** 실제 교체 시점에 확보한 파일을 등록 해시와 대조하고, 충돌하면 두 버전을 보존합니다. 실패 복구 때도 대상이 여전히 앱이 방금 쓴 버전일 때만 되돌려야 합니다.

4. **[P2] 제작본에서 뺀 부위가 새 동작에 섞이고, 같은 이름의 부위를 다시 등록할 수 없습니다.** [transfer.ts:137](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:137) · [animation.ts:172](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/animation.ts:172)  
   **재현** `parts/shield.json`을 등록한 뒤 제작본에서 지우고 재등록하면, 게임에는 파일이 남고 등록 기록에서만 빠집니다. 새 동작은 그 파일까지 복사합니다. 옛 방패에만 쓰인 색상 기호를 리그에서 빼면 리그 로딩이 `unknown symbol`로 중단됩니다. 이후 다른 내용의 `shield.json`을 등록하려 해도 앱은 게임에 남은 옛 파일을 손수정으로 판단해 거부합니다.  
   **고칠 방향** 등록 기록에 현재 사용하는 부위와 이전에 등록한 부위의 마지막 해시를 구분해 보관합니다. 기존 파일을 보존하면서 새 동작에는 현재 부위만 복사할 수 있습니다.

5. **[P2] 여러 파일 중 하나만 교체된 뒤 앱이 종료되면 재등록으로 복구할 수 없습니다.** [transfer.ts:146](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:146) · [transfer.ts:167](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:167)  
   **재현** `rig.json`과 `.aseprite`를 함께 바꾸고 첫 파일 교체 직후 프로세스가 종료된 상태에서 재시도합니다. 등록 기록에는 두 파일의 옛 해시가 남아 있어, 앱이 직접 교체한 첫 파일을 손수정으로 판단합니다. 두 번째 파일은 계속 이전 버전입니다. 기존 재시도 테스트는 파일 하나가 이미 복사된 경우만 검사합니다. [asset-transfer.test.ts:145](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:145)  
   **고칠 방향** 교체 전에 파일별 이전·새 해시를 기록합니다. 재시도에서는 이미 적용한 파일, 아직 적용할 파일, 사용자가 바꾼 파일을 구분해야 합니다.

6. **[P2] 유효한 하위 경로에 둔 핵심 자세 PNG가 등록에서 빠집니다.** [transfer.ts:242](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:242) · [asset-layout.md:37](/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md:37)  
   **재현** `walk.png`와 `references/walk/front.png`를 최종 출력에 포함하고 `walk`의 `keyPoses.file`에 후자를 지정합니다. 등록은 성공하고 `asset.json`에도 경로가 남지만, PNG가 복사되지 않아 앱에서 핵심 자세를 볼 수 없습니다. 부모 커밋은 같은 입력에서 PNG를 복사했습니다.  
   **고칠 방향** 최종 동작 목록의 `keyPoses.file`을 따라가서 캐릭터 폴더 안의 PNG인지 확인한 뒤 복사합니다. 참조 파일이 누락되면 등록할 때 알려야 합니다.

7. **[P2] 감시 시작 중 PNG 교체와 `.import` 생성이 겹치면 실제 그림 변경을 놓칩니다.** [watch.ts:114](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:114) · [watch.ts:199](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:199)  
   **재현** 초기 스캔과 감시 준비 완료 사이에 기존 `walk.png`를 같은 이름으로 교체하고 `walk.png.import`를 생성하면 `assets` 변경 알림이 오지 않습니다. 반대로 같은 구간에 `.import`만 생겼다 사라지면 알림이 옵니다. 기존 테스트는 `.import` 검사와 PNG 쓰기를 시간상 분리합니다. [watch.test.ts:63](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/watch.test.ts:63)  
   **고칠 방향** 초기 스캔 전후에 `.import`를 제외한 파일의 이름과 수정 시각·크기 등 교체를 식별할 정보를 비교합니다.

8. **[P2] 애드온 설치 성공 응답에는 Godot 가져오기 필요 상태가 없습니다.** [playConnection.ts:103](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/gym/playConnection.ts:103) · [playConnection.ts:115](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/gym/playConnection.ts:115)  
   **재현** `install-gym`과 `install-runtime`을 각각 성공시키면 두 응답 모두 `ok`와 `connection`만 반환합니다. 사운드 복사에서 반환하는 `godotImportRequired`가 빠져 있습니다. T2 노트에 Gym 담당 작업인 T4로 인계했다고 적혀 있으며, 리뷰 대상 커밋에서는 이 요구사항이 미완료입니다. [T2.md:29](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/docs/design/app-update/notes/T2.md:29)  
   **고칠 방향** 두 설치의 복사 성공 응답에 가져오기 필요 상태를 넣고, 각 IPC 응답을 테스트합니다.

## 확인한 동작

- 신규 타일셋에는 루트의 `tiles.png`, `lower.png`, `tileset.json`, `tiles.aseprite`, `asset.json`이 남았습니다. `05-tileset`의 검사 기록과 `_stale-*`는 제작 폴더에 남았습니다. G-110·G-113의 신규 등록 사례는 해결됐고, 추가된 테스트도 등록 폴더의 파일 목록을 정확히 검사합니다. [asset-transfer.test.ts:115](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:115)
- `ink-archive`와 `ember-miner`는 등록 폴더 루트의 타일셋·맵을 읽습니다. 정리 화면은 `art/make`의 제작 이력을 읽습니다. 정상적인 부위 재등록 후에는 기존 동작 PNG, `asset.json`, `asset-effects.json`이 보존됐고 Aseprite 열기도 등록된 `06-parts` 편집 파일을 찾았습니다. [map_tiles.gd:22](/Users/iyeonghyeon/agent-lab/games/ink-archive/scripts/map_tiles.gd:22) · [mine_room.gd:27](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/mine_room.gd:27) · [cleanup.ts:110](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/cleanup.ts:110)
- `0157719`의 등록·사운드·애드온 코드를 메모리 파일시스템에서 실행했습니다. 감시 문제는 초기 스캔과 이벤트 순서를 제어해 재현했습니다. 사운드 복사 성공 때만 `godotImportRequired: true`가 반환됐습니다. Node와 렌더러 TypeScript 검사에서 오류가 없었고, 추가·수정한 TypeScript 줄에 `any`는 없었습니다. 실제 OS 파일 감시와 Vitest 전체 스위트는 재실행하지 않았습니다.