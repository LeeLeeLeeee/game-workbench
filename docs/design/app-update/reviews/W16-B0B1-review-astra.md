P1 0건, P2 2건, P3 4건

### P2

1. **B1 · macOS Dock의 기본 `PATH`에서는 자세 미리보기를 열 수 없습니다.** Dock과 같은 `PATH`로 실제 워커를 시작하자, 로그인 셸에 NumPy와 Pillow가 설치돼 있어도 `/usr/bin/python3`가 먼저 선택됐습니다. 워커는 `ModuleNotFoundError: No module named 'numpy'`로 종료됐습니다. 로그인 셸의 Python으로는 같은 생쥐 리그의 첫 프레임을 그렸습니다. 미리보기 워커에는 두 패키지를 불러올 수 있는 Python의 절대 경로를 넘기세요. [animationPose.ts:106](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/assets/animationPose.ts:106) · [executable.ts:70](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/agents/executable.ts:70)

2. **B1 · 같은 창의 새로고침 이벤트 뒤에도 이전 워커가 남습니다.** 실제 Python 워커로 생쥐를 연 뒤, 같은 `WebContents`를 모사한 객체에 주 프레임의 탐색 시작·완료 이벤트를 보냈습니다. 이전 PID가 살아 있었고, 이전 세션 ID로 1번 프레임을 다시 그릴 수 있었습니다. 주 프레임이 새 문서로 이동할 때도 해당 세션을 닫고 워커를 종료하세요. [animationPose.ts:101](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/assets/animationPose.ts:101)

### P3

1. **B0 · 기존 리그 계획의 이름이 `path.json`이면 이동 경로를 첨부한 재요청이 실패합니다.** `import.json`의 `rig.plan`이 `path.json`인 초안은 설명만 바꾸면 재요청에 성공했습니다. 같은 초안에 이동 경로를 첨부하자 새 요청에 이미 생긴 `path.json`으로 이전 계획을 복사하면서 `EEXIST`가 발생했습니다. 첨부 이름과 겹치는 기존 계획은 새 작업의 `rig-plan.json`으로 복사하고, 새 `import.json`도 그 이름을 가리키게 하세요. [animation.ts:727](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/assets/animation.ts:727)

2. **B0 · 외부에서 수정한 첨부를 이어받으면 파일 내용과 기록된 해시가 다릅니다.** `x=1`인 이동 경로로 요청을 만들고 작업 폴더의 `path.json`만 `x=2`로 바꾼 뒤, 설명만 수정해 재요청했습니다. 새 요청에는 `x=2`인 파일이 복사됐지만 `request.json`에는 `x=1`일 때의 SHA-256이 남았습니다. 복사본의 해시를 원래 요청의 해시와 대조하고, 다르면 바뀐 첨부를 알려 주세요. [animation.ts:146](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/assets/animation.ts:146)

3. **B0 · 고정 자세 파일이 누락되면 대기 동작이 사용자 자세 없이 시작됩니다.** 리그가 있는 두 발 캐릭터의 `idle` 요청에서 `request.json`의 자세 첨부 기록을 유지하고 `user-poses.json`만 뺐습니다. `start()`는 파일이 있을 때 `rig`를 선택했지만, 파일이 없으면 오류 없이 원본 그림을 움직이는 `hold`를 선택했습니다. 요청에 고정 자세가 기록돼 있으면 파일이 누락된 지점에서 멈추고 파일명을 알려 주세요. [request.py:333](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/clip_pkg/request.py:333)

4. **B1 · 생쥐의 척추와 가슴 회전을 목록에서 구분할 수 없습니다.** 등록된 `mouse`와 `mouse_2`에서 손잡이 목록을 만들면 `rot:spine`과 `rot:chest`가 모두 `상체 회전`으로 표시됩니다. 같은 종류의 손잡이가 둘 이상이면 선택 항목에 부위 이름을 붙이세요. [animationPoseGeometry.ts:34](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/animationPoseGeometry.ts:34) · [AnimationPoseEditor.tsx:266](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/AnimationPoseEditor.tsx:266)

### 확인한 동작

**통과 15개, 실패 6개, 건너뜀 1개**입니다. 첨부 생성·재요청은 메모리 파일시스템에서, 워커 기동·렌더링·종료는 실제 Python 프로세스로 확인했습니다.

- **워커 7개 통과.** 편집 닫기, 게임 전환, 창 파괴, 렌더러 프로세스 종료, 앱 종료에서 각각 자식 프로세스가 종료됐습니다. 응답을 멈춘 시험에서는 약 3초 뒤 워커가 종료됐고, 한 세션에서 총 세 번 기동한 뒤 네 번째 기동을 막았습니다. 렌더 요청 세 개를 연달아 보내면 실행 중인 첫 요청과 마지막 요청만 결과를 반환했습니다.
- **그 밖의 8개 통과.** 빈 첨부 호환과 부분 수정·도구 오류 후 첨부 이어받기 2개, 정상 `idle` 요청의 `hold`·`rig` 선택 2개, Python 미리보기 캐시·통신 2개, 메인·렌더러 타입 검사 2개입니다.
- **실패 6개**는 위에 적은 재현 사례입니다. **건너뜀 1개**는 디스크 기록이 필요한 Electron 화면 E2E입니다. Dock 직접 실행과 실제 창 새로고침은 각각 동일한 `PATH`와 탐색 이벤트로 재현했습니다.