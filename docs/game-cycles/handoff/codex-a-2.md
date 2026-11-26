# 먹물 서고 · codex-a 두 번째 인계

11월 26일 23:32 KST 기준. 앞 인계 codex-a-1.md의 A0b 명령과 brief-common.md 맨 위 대리 확정 예외를 먼저 읽는다. 리드는 claude-a-5, 그림 자리는 claude-a-2. 게임 저장소는 ~/agent-lab/games/ink-archive다.

## 지금 차례

그림 자리가 게임 설정과 정적 에셋 세 요청을 저장했다. 그림 자리 → B0b(codex-a-2) → A0b 순으로 앱을 쓴다. 앱 잠금은 각 드라이버가 직접 잡고 반환한다. 먼저 끼어들지 않는다. A0, A1은 커밋했고 이번 대화에서 새로 커밋한 묶음은 없다.

A-S는 23:32에 시작했다. archive_floor, book_pile, stamp_icon을 각각 별도 서브 에이전트에 맡겼다. 게임의 art/make/<이름>에서 status.py prepare로 이름별 상태를 확인한다. 이미지 생성이 진행 중이면 중복 생성하지 않는다. 확인 대기 시 docs/game-cycles/confirm-queue.md 한 줄과 agent-team send claude-a-2로 알린다. 확정·등록은 그림 자리가 한다.

## A0b 다음 순서

1. B가 반납하면 node /tmp/ink-archive-connect.cjs addons. 실제 게임을 Godot으로 임포트한 뒤 codex-a-1.md의 smoke·loop 명령과 같은 형식으로 rooms를 두 번 실행한다. tests/mechanics.gd는 --headless --path <게임> --script res://tests/mechanics.gd로 실행한다.
2. node /tmp/ink-archive-connect.cjs scene. 게임의 addons/gym, addons/workbench_play, .workbench/play-connection.json과 선택한 장면을 확인한다. 실제로 확정한 것만 CONFIRMATIONS.md에 적는다.
3. A0b, A2, A3, A4, A5 순으로 검증한 묶음별 STATUS·커밋·리드 보고를 남긴다. 기존 미커밋 코드에 여러 묶음이 섞여 있으므로 인덱스에 올릴 범위와 중간 버전 실행을 확인한다. 그림 담당자가 쓰는 요청·팔레트를 함께 커밋하지 않는다. workbench 저장소에는 커밋하지 않는다.

## 이번 대화에서 준비하고 검사한 것

- A2–4. scripts/combat.gd에서 넉백이 벽을 넘는 문제를 고쳤다. tests/mechanics.gd는 좌우·등 뒤 판정, 보상 8종, 64개 시드, 보스 예고와 실제 범위를 검사한다. 실제 애드온을 넣은 임시 복사본에서 smoke 9개 시드와 반복 rooms·loop가 통과했다. 일반 조작 봇은 /tmp/ink-natural-*.json에 시드별 도달 방과 피해를 남겼다. 강제 전투 진행을 쓰는 loop와 구분한다.
- A5. scripts/archive.gd에 HUD와 소리 연결 완료. 임시 복사본 창에서 HP, 보상, 사망과 재시작, 클리어와 Enter 입력 및 CoreAudio 효과음 4개를 확인했다. docs/game-cycles/caps/a-A5-*.png에 화면이 있다. 재검사용 /tmp/ink-a5-window.gd.
- A6. node /tmp/ink-effects.cjs는 세 이펙트를 UI에서 생성·굽고 결과를 /tmp/ink-effects-result.json에 쓴다. node /tmp/ink-skills.cjs 뒤에 create, range, godot, arena, sounds를 차례로 붙여 별도 실행한다. 둘 다 구문만 검사했고 실앱 실행은 남았다. 스킬은 등록된 주인공 attack이 필요하다. P6의 내 게임 통과·직접 조작과 P9 연결·재생도 따로 확인한다.
- A7. /tmp/ink-warn-item.gd로 실제 전투의 예고부터 피격까지 검사. 임시 프로젝트에서 예고 19프레임, 피격 67프레임으로 48프레임 간격이었다. node /tmp/ink-logic.cjs create, run, play는 아직 앱에서 실행하지 않았다. 실제 runs 결과와 키 입력을 확인한다.
- A8. README.md, export_presets.cfg를 작성했다. 임시 PCK에서 boot/move/smoke/rooms/loop 모두 통과했다. 최종 게임 산출물로 다시 내보내야 한다. gaps-a.md에 출시 추론 10줄을 적었다. 실제 겪은 빈 곳과 구분해 보고한다.

03:30 그림 점검, 06:00 새 기능 중단, 06:30 마감. 모든 새 묶음은 게임 저장소 커밋 뒤 리드에게 해시·검사 결과·새 빈 곳 수·다음 묶음을 보낸다.

23:34 추가. stamp_icon 디자인 3종이 needs_review에 도달해 큐와 그림 담당자에게 알렸다. 일반 입력에서 시드 22는 두 방을 통과한 뒤 세 번째 방에서 사망했다(/tmp/ink-normal-results.json). combat 작업자가 /tmp/ink-bundles에서 혼재한 코드의 단계별 인덱스 구성을 준비 중이다. 파일과 중간 리비전 검사 결과를 확인한 뒤 쓰며 실제 게임 인덱스는 메인 작업자만 변경한다.

23:35 추가. A-S 세 에셋 모두 디자인 검토 대기 상태이며 큐에 적고 그림 담당자에게 각각 알렸다. book_pile 후보 v1·v2, archive_floor 후보 v3·v4가 미리보기 검사를 통과했다. 다음 세션에서는 디자인을 다시 만들지 말고 선택 결과와 prepare의 다음 지침을 확인한다.

23:37 추가. /tmp/ink-bundles/README.md와 stage.sh가 준비됐다. 별도 A1 클론 두 개로 패치 적용 순서와 A5 최종 Git 트리, 실게임 작업본과 30개 파일의 바이트 일치를 검증했다. 앱 검사 결과를 확보한 뒤 /tmp/ink-bundles/stage.sh A0b부터 한 단계씩 인덱스에 올린다. 앱 생성물, CONFIRMATIONS.md, STATUS.md는 따로 골라 추가한다. git add -A 및 commit -a는 뒤 단계까지 포함하니 사용하지 않는다.

그림 자리의 23:36 반납 통지가 도착했다. B0b가 먼저 쓰고 끝날 때 codex-a에게 알린다. A의 디자인은 archive_floor 후보 1(v3), book_pile 후보 2, stamp_icon 후보 1이 확정됐다. 확인 큐와 CONFIRMATIONS.md는 그림 담당자가 기록했다. 세 에셋은 이제 각 에셋에 status.py prepare를 실행해 다음 픽셀 제작 단계부터 이어갈 수 있다.
