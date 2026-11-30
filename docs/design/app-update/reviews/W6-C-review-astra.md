P1 1건, P2 7건, P3 0건

1. **P1 · 기준 자세가 참조하는 팔 레이어를 확인 없이 다른 그림으로 채웁니다.** [staticRegistration.ts:573](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/staticRegistration.ts:573)  
   **재현** — `wick_hero`의 게임 `asset.json`에서 기준 자세가 `06-parts/layers/arm_near_lo.png`를 가리키게 합니다. 제작 리그에서 팔 슬롯을 비워 등록한 뒤 게임 쪽 팔 PNG를 지웁니다. 제작 쪽에 픽셀이 다른 팔 PNG를 넣고 슬롯을 되살리면, 등록기는 확인 없이 새 PNG를 쓰는 `update`를 만듭니다. 기존 기준 자세가 새 팔을 표시하게 됩니다.  
   **수정** — 기준 자세를 포함한 게임의 모든 자세 참조를 검사하고, 참조 중인 경로가 비었을 때도 마지막 설치 해시를 대조해야 합니다. 다른 그림을 연결하려면 교체 확인을 받아야 합니다.

2. **P2 · 기존 동작이 쓰는 팔 레이어는 원본이 있어도 복구할 수 없습니다.** [staticRegistration.ts:585](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/staticRegistration.ts:585)  
   **재현** — 게임의 `run` 자세가 팔 레이어를 가리키는 상태에서 제작 리그의 팔 슬롯을 비워 등록합니다. 게임 쪽 팔 PNG만 지우고 제작 폴더에는 마지막 설치본을 그대로 둡니다. 슬롯이 비어 있으면 누락 경고와 함께 `current`가 나오고, 같은 팔을 슬롯에 다시 연결하면 `blocked`가 됩니다. 두 경우 모두 `run`의 PNG를 복구할 수 없습니다.  
   **수정** — 누락 자세 복구 대상을 기록의 `role === 'reference'`로 한정하지 말고, 게임 자세가 참조하는 `layer`도 포함해야 합니다. 마지막 설치 해시가 일치하면 해당 경로의 복구를 제시할 수 있습니다.

3. **P2 · 이전 시도에 보관한 Aseprite 편집본을 찾지 못합니다.** [staticRegistration.ts:593](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/staticRegistration.ts:593)  
   **재현** — `archive_hero`를 v2로 이전한 뒤 `04-touch`를 다시 제작해 원래 편집본을 보관합니다. 게임 쪽 `base.aseprite`를 지우면 마지막 설치 해시와 일치하는 `04-touch/_attempt-N/base.aseprite`가 있어도 복구가 막힙니다. 검색 경로에 `04-touch`가 두 번 들어갑니다.  
   **수정** — 보관 폴더를 검색할 때 원본 경로에서 단계 접두어를 한 번 제거해야 합니다. `parts/` 같은 단계 내부 경로는 유지해야 합니다.

4. **P2 · v1 게임에서 자세로 쓰지 않은 파일을 v2가 활성 자세로 인수합니다.** [registrationState.ts:403](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/registrationState.ts:403)  
   **재현** — v1 등록 뒤 제작 쪽 기준 자세만 `04-touch/base.png`를 가리키도록 바꿉니다. 게임 `asset.json`에는 그 참조가 없지만, v1이 복사한 단계 PNG의 해시가 맞으면 이전 기록에 `role: reference`, `state: active`, `origin: adopted`가 들어갑니다.  
   **수정** — 인수할 자세 목록은 게임에 등록된 `asset.json`에서 읽고, 각 참조의 실제 경로와 v1 해시를 대조해야 합니다. 제작 쪽에서 나중에 추가한 자세는 다음 등록에서 처리해야 합니다.

5. **P2 · 이전 설치본을 입증해도 캐릭터의 v1 이전이 막힙니다.** [registrationState.ts:452](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/registrationState.ts:452)  
   **재현** — v1 `archive_hero`의 `04-touch`를 다시 제작해 새 기준 그림을 만듭니다. 게임의 `기준그림.png`, 게임에 설치된 `04-touch/base.png`, 제작 폴더의 이전 시도 `base.png`가 모두 v1 기록의 해시와 일치해도 인수 근거가 없다고 판정합니다. 이어 현재 제작본을 기준으로 교체 검사를 하면서 `attack`, `idle`, `walk` 때문에 이전까지 막습니다.  
   **수정** — 등록 당시 시도와 설치 경로의 해시로 기존 기준 그림을 입증하고, 일치하면 기존 게임 파일 그대로 v2 기록을 만들어야 합니다. 새 기준 그림의 영향 검사는 실제 교체를 요청할 때 적용해야 합니다.

6. **P2 · v1이 자동으로 만든 `motions.variants` 때문에 정상 타일셋을 이전할 수 없습니다.** [staticRegistration.ts:497](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/staticRegistration.ts:497) · [transfer.ts:413](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/transfer.ts:413)  
   **재현** — `variants.png`가 있는 타일셋을 v1으로 등록하면 루트 PNG를 수집하는 코드가 같은 파일을 가리키는 단일 프레임 `motions.variants`를 만듭니다. 제작본과 게임본이 같고 `tileset.json`의 변형 정보도 일치하지만, v2 이전은 `variants.png`를 다른 동작과의 충돌로 판정합니다.  
   **수정** — v1 자동 생성 항목의 프레임 정보, 타일셋 메타데이터, 설치 해시가 모두 맞는 경우를 인수 대상으로 인정해야 합니다. 사용자가 편집한 동작에는 기존 충돌 검사를 적용해야 합니다.

7. **P2 · 미리보기 뒤 게임에 동작 PNG가 생겨도 기준 그림 교체가 진행됩니다.** [staticRegistration.ts:435](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/staticRegistration.ts:435)  
   **재현** — 기준 그림만 있는 캐릭터에서 제작 기준 그림을 바꾸고 등록 계획을 만듭니다. 쓰기 직전 게임 폴더에 `roll.png`를 추가하면 기존 계획의 해시 검사는 전부 통과합니다. 같은 상태에서 계획을 다시 만들면 새 동작 `roll`이 기준 그림 변경의 영향을 받으므로 교체가 차단됩니다.  
   **수정** — 게시 직전 등록 잠금 안에서 게임 루트의 동작 PNG 목록을 다시 읽고, 미리보기 때와 달라졌으면 교체를 중단해야 합니다.

8. **P2 · 등록 중단 직후 부위 캐릭터의 새 동작 요청이 `rig: false`로 저장됩니다.** [animation.ts:169](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c/app/src/main/assets/animation.ts:169)  
   **재현** — 부위 캐릭터를 재등록하다 기존 `rig.json`을 옮긴 직후 중단합니다. 기준 그림이 남아 있는 이 시점에는 등록 화면이 복구 필요 상태인데도 새 동작 요청이 성공하고 `request.json`에 `rig: false`가 기록됩니다. 등록을 복구해도 요청의 변경 검사는 리그를 비교하지 않아 잘못된 입력이 남습니다.  
   **수정** — 새 동작 요청도 같은 등록 잠금 안에서 미완료 거래를 확인하고, 복구가 끝난 게임 상태에서 리그와 부위 파일을 함께 읽어야 합니다.

**확인 범위와 시험 수** — `ownership.md` 7절 5–7단계와 `brief-w6-C5.md`를 기준으로 v1 인수, 편집본·자세 복구, 기준 그림 교체, 중단 뒤 새 동작 요청 경로를 확인했습니다. **통과 32건, 실패 8건, 건너뜀 2건**입니다. 두 실제 게임의 에셋 16개에서 각각 ‘이전 계획이 게임 쪽 등록 마커만 씀’과 ‘이전 뒤 재등록할 변경이 없음’을 확인했습니다. 실패 8건은 위 보호 조건을 메모리 파일시스템에서 재현한 결과입니다. 작업 폴더가 읽기 전용이어서 실제 디스크 게시와 중단 복구는 검증하지 못했고, 두 게임의 PCK 내보내기 시험은 건너뛰었습니다. 파일은 수정하지 않았습니다.