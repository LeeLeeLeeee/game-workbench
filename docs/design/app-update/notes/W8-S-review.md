# W8-S 리뷰 반영

‘등록 기록 이전만’을 누른 방은 에셋 목록의 ‘작업 파일 있음’ 카드로 다시 열어도 작업 배치가 보존됩니다. 앱을 다시 시작한 뒤에도 ‘방 편집 열기’를 눌러야 배치를 새 형식으로 바꿉니다.

도달할 수 없는 칸이 있으면 통행 확인을 마친 방도 등록 단추 옆에 칸 수와 좌표를 표시합니다. 2판은 미리보기와 같이 대각선으로 인접한 걸음 칸에도 갈 수 있고, 3판은 높이와 계단에 따른 칸 경계를 검사합니다.

게임 설정은 실행 중이거나 실행을 앞둔 에이전트 작업을 표시하고, 작업을 멈추거나 끝날 때까지 목록에서 빼기를 막습니다. `.DS_Store`와 `._*` 메타데이터 파일만 든 폴더에도 새 게임을 만들 수 있습니다. 목록 이름은 ‘이름 바꾸기’를 눌러 저장한다고 안내합니다.

`npm run typecheck`가 통과했습니다. 관련 단위 시험 6파일(`height-geometry`, `room-editor`, `map-registration`, `game-palette-settings`, `agent-queue`, `real-run-followups`)은 157건 통과, 실패·건너뜀 0건입니다. `WB_REGISTRATION_GAMES=1 npm run test:e2e -- tests/e2e/{room-editor,agent-runner,game-production-settings}.spec.ts`는 50건 통과, 실패·건너뜀 0건입니다.
