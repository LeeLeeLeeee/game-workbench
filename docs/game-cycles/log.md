# 밤샘 기록 (리드 claude-a-5)

결정과 팀원 교대를 시간 순으로 적습니다.

- 2026-11-26 사용자: `plan.md` 보완본으로 시작 지시. 1단계부터 4단계, 아침 `report.md`까지 리드가 이어서 진행.
- 앱 격리 장치 확인: `WB_USER_DATA`(app/src/main/index.ts:18), `autoContinue`·`notify`(app/src/main/config.ts:87–88), Godot `/Applications/Godot_mono.app/Contents/MacOS/Godot`, Aseprite `/opt/homebrew/bin/aseprite` 있음.
- Fable(t2g, claude-a fable high) 1단계 시작. ../game-technique-atlas 읽기 확인됨(roguelite.html 앞 60줄). codex-a-3 빼기 요청(rmwxlv86j).
- codex-a-3 빠짐(사용자 승인). 지금: 리드, claude-a-4(에셋 효과 마무리), Fable(전략).
- 에셋 효과: claude-a-4 고침 af0eaa0(저장), 21434d3(머티리얼 화면) — 리드가 diff로 확인(폴더 바뀐 저장 거절, 종료 전 3초 flush, 순번으로 옛 응답 버림). F3 진행 중.
- 에셋 효과 F3: tsc 통과, vitest 1679/1실패(agent-launch PATH, 원래 있던 것), playwright 135/1실패(asset-intents.spec:114 배율 버튼 시점, 그 spec 재실행 3/3 통과 → 흔들림으로 봄). 효과 탭 12화면 × 2크기 목표 지킴. 2ad7e7c 알림 줄바꿈. 실패 문구를 사람 말로(리드 결정).
- 에셋 효과 main에 합침 583a14d(fx/asset-effects b89885e까지). tsc 통과, app/out 빌드 23:02 → 2–3단계 앱 기준점. 이 동안 앱을 다시 빌드하지 않음. worktree game-workbench-fx 정리(링크 푼 뒤), 브랜치 fx/asset-effects는 남김.
- 밤샘 앱 환경 준비: ~/agent-lab/games/.wb-overnight/ (user-data/config.json autoContinue·notify false, README에 띄우는 법과 앱 잠금 app.lock).

## 1단계 결정 (리드, 2026-11-26 23:15, strategy.md 9절)

1. "앱 화면 먼저" = 종류마다 첫 번째는 앱 화면, 반복은 도구도 가능, 요청 만들기와 확정은 항상 앱 화면. (추천대로)
2. 앱 차례: **잠금은 `mkdir ~/agent-lab/games/.wb-overnight/app.lock`**(원자적, 성공한 자리만 앱을 띄움, 안에 `owner.txt`). `docs/game-cycles/app-turn.md`에는 사용 시작과 반납을 기록으로만 남김. 한 차례 30분 안쪽, 기다리기만 할 때는 반납.
3. 에셋 6종의 확정과 "게임에 넣기"는 그림 자리가 모두 누름(`confirm-queue.md`). (추천대로)
4. 전용 `config.json`은 리드가 만들어 둠: `~/agent-lab/games/.wb-overnight/user-data/config.json`(전략의 `.wb-userdata` 대신 이 경로). 게임 등록과 `app-launch.md`(실제로 띄워 본 명령)는 그림 자리 G0.
5. 앱의 "실행"이 띄우는 에이전트: `claude`, 단 `claudePath`를 claude-b 런처(`~/.nvm/versions/node/v22.12.0/bin/claude-b`)로 둠. 팀(claude-a)과 한도를 나누려는 것. claude-b도 차면 `codex`로 바꾸고 `gaps-art.md`에 시각을 적음.
6. 정리 화면 휴지통(C2): 게임 A 폴더 안의 지난 시도 1건만. macOS 휴지통이라 되돌릴 수 있음. 다른 곳은 하지 않음.
7. Godot 내보내기 틀은 내려받지 않음. 사이클 12번은 `.pck`와 실행 명령까지, 빈 곳으로 기록.
8. 앱 빌드 기준점: main `583a14d`(에셋 효과 포함), `app/out` 23:02. E1 시도함.
9. 이름과 폴더: `ink-archive`(먹물 서고), `ember-miner`(불씨 광부) 그대로.
10. 시간 관문: 03:30에 "꼭" 그림의 진행을 보고 5-7절 줄이는 순서를 적용할지 정함. 3단계 코드와 그림은 06:00에 멈추고 X8, G8 마감을 06:30까지. 4단계 평가 06:30–07:30, 리드 `report.md` 08:00까지.

Godot 명령은 `/Applications/Godot_mono.app/Contents/MacOS/Godot`(전략의 `godot`). Aseprite `/opt/homebrew/bin/aseprite`.
