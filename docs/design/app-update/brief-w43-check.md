# W43 앱 확인 지시 (claude-b-2)

리드 claude-b가 맡김 · 2026-12-06 · main cb42465e(W43-1~4 모두 합침, typecheck와 build 통과)

## 목표

W43에서 고친 불편함이 실제 앱 화면에서 풀렸는지, 게임 사본에서 사람처럼 눌러 보고 확인합니다. 리뷰가 아니라 화면 확인입니다. 고칠 점을 찾으면 코드는 고치지 말고 적기만 합니다.

## 준비

- 사본만 씁니다. 원본(`~/agent-lab/games/sunken-shrine`, `attic-windup`, `scarecrow-knight`, `ember-miner`, `ink-archive`, `lantern-keeper`)과 `examples/`는 열지도 고치지도 않습니다.
- 사본 위치: `~/agent-lab/games/.wb-overnight/w43-check/`에 G1(sunken-shrine), G2(attic-windup), G3(scarecrow-knight)를 `cp -R`로 복사합니다. 각 사본 안의 `.workbench/registration-locks`가 있으면 비웁니다.
- 앱 사용자 데이터는 새로 만듭니다: `WB_UD=~/agent-lab/games/.wb-overnight/w43-check/user-data`. 이 config에는 사본 세 개와 확인용 새 게임만 넣습니다. 원본 게임이 config에 있으면 앱이 원본에 host.json을 씁니다.
- 앱 띄우기: `~/agent-lab/games/.wb-overnight/README.md`의 방법과 잠금(app.lock) 규칙을 따릅니다. 운전대는 `~/agent-lab/games/.wb-overnight/driver/wb-driver.mjs`(`WB_UD`, `WB_OWNER=claude-b-2`)와 `wb.sh`입니다. 앱은 main의 `app/out`을 씁니다. 다시 빌드하지 않습니다.
- 에이전트 실행(실제 `claude -p`, `codex exec`)은 꼭 필요한 한두 번만 합니다. 실패 화면은 사본에 이미 남은 실패 상태(타일셋 실패, 견습 무녀 등)로 봅니다.

## 확인할 것 (갈래 보고서의 「앱 확인 순서」도 함께 따름)

보고서: `docs/design/app-update/reports/w43-1.md` ~ `w43-4.md`

1. W43-2: 새 게임 추가(빈 사본 폴더)에서 장르 고르기 → 칸 크기, 기준 키, 화면 크기가 채워짐(F1, F3, F45). 애드온이 저절로 들어감(F2). AI 설정이 한 줄만 보임(F48). 기존 사본에서 장르를 고르면 바뀐 값 한 줄 글(리뷰 수정). 한국어 이름 → 파일 ID, 겹침 미리 알림(F5, F24). 할 일의 만들 순서(F25). 경계 타일 기본값(F8).
2. W43-1: 사본의 실패한 에셋에서 실패 화면(떨어진 그림, 「이대로 쓰기」, 다시 요청 하나, F13, F16, F18, F42). 대기 순번이 상단, 할 일, 오른쪽에서 같음(F14, F29). 두 번째 실패의 「센 모델로 한 번 더」 표시 조건(F20). 후보 공통 경고 한 번(F6).
3. W43-3: G3 사본 밭고랑의 디자인 배경(F44, F47). 칸 색상표에서 지형 이름과 통행, 재질과 타일셋 연결, 전후 비교 선(F32, F39). G1 사본 쿼터뷰 방에 temple_stone 재질(F39). 아이템 놓기(F37), 꼬리표(F35), 캐릭터 배율 고정과 프롭 숫자 배율(F36), 발 붙이기(F43).
4. W43-4: 역할 정하기(F15), 「코드 AI에게 보낼 글」 복사 내용에 역할, gameScale(캐릭터만), 방 아이템, 배율 규칙 줄(F38). 캐릭터 확정 화면의 방 바닥과 주인공 크기 비교(F26, F46, 리뷰 수정 뒤 배율과 발 높이). 굽기 결과(F31). 날려서 맞히기 이펙트(F41)는 가능하면 G3 사본을 Godot(`/Applications/Godot_mono.app/Contents/MacOS/Godot`)으로 띄워 확인. 동작 유무(F28). 캐릭터 주문의 다리 수, 무기 뼈, 쏘기와 던지기(E 묶음).

## 규칙

- 시험(vitest, playwright 시험 파일)은 돌리지 않습니다. 앱 코드와 문서는 고치지 않습니다.
- 화면 규칙: 상태가 글자로 보이는지, 테두리나 줄무늬로 상태를 표시하지 않는지, 재생이나 선택 중에 화면이 밀리지 않는지도 봅니다.
- 잠금은 15분 안에 놓는 규칙이 있지만 이번에는 혼자 쓰므로 끝날 때까지 잡아도 됩니다. 끝나면 앱을 닫고 잠금을 풉니다.

## 출력

- `docs/design/app-update/reports/w43-check.md`: 항목마다 「풀림 / 일부 / 안 풀림 / 못 봄」과 화면에서 본 글을 그대로 적고, 스크린샷은 `docs/design/app-update/reports/w43-check/`에 둡니다. 「고칠 것」(main에서 틀리게 동작)과 「다음에 볼 것」을 나눕니다.
- 끝나거나 막히면 `agent-team send claude-b`로 경로와 요약을 보냅니다.
