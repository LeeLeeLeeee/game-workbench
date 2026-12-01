# 04 손질 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `04-touch/`
- 확인: 확정 · 픽셀 그림 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

손질은 Aseprite 파일 `04-touch/base.aseprite`(RGB, 레이어 하나 `base`)에서 합니다. 크기와 디테일은 여기서 맞춥니다. 01에서 고른 그림이 형태의 기준입니다.

먼저 RUNBOOK의 Aseprite 왕복 검사를 통과시킵니다. Workbench가 켜져 있으면 앱을 통해 저장·내보냅니다. 저장이나 내보내기가 실패하면 손질 도구가 그 작업을 한 번 더 시도합니다. 다시 실패하면 도구 실패로 기록하므로 `04-touch/aseprite-error.json`을 확인하고 검토를 멈춥니다.

1. `python3 tools/make/touch.py <캐릭터 폴더>`가 03 결과와 `04-touch/patches.json`으로 `base.aseprite`를 만들고, 살펴볼 칸 목록 `04-touch/hints.json`(외곽선 빈 곳, 다른 재질 잡티, 팔레트에 없는 꼭 남길 색)을 씁니다. 그림을 보기 전에 이 목록부터 봅니다.
2. 목표 크기로 다시 칠합니다(디자인은 초안). 실루엣·비율·키·색 배치는 03을 따르고, 부서진 덩어리와 얼굴·꼭 남길 디테일을 큰 덩어리와 의도한 강조로 다시 칠합니다. 실루엣과 키는 바꾸지 않습니다. 바꾼 칸은 모두 `04-touch/patches.json`에 `{x, y, before, after, reason}`으로 남기고 `touch.py`를 다시 돌립니다.
3. 사용자가 Aseprite에서 `base.aseprite`를 고쳤으면(`04-touch/touch.json`의 해시와 다름) 그 픽셀이 이깁니다. 차이는 `patches.json`에 이유 "Aseprite에서 손질"로 덧붙습니다. 도구 실패 뒤 "현재 손질 파일로 재시도"를 누르면 손질 파일과 패치를 그대로 씁니다. 일반 다시 요청으로 04나 그 앞 단계부터 다시 하면 `04-touch` 폴더가 통째로 `04-touch/_attempt-<n>/`으로 옮겨지므로 거기서 고친 것은 새 그림에 들어가지 않습니다.
4. `base.png`는 `base.aseprite`에서 내보냅니다. Workbench 연결과 Aseprite CLI를 모두 쓸 수 없거나 왕복한 그림이 다르면, 손질 파일을 보존하고 도구 실패로 기록합니다.

## 검사

- 팔레트 밖 색 0개
- 2px 외곽선 0곳
- 외톨이 점 0개
- 외곽선 빈 곳 0곳
- 고친 칸은 모두 `patches.json`에 있음

1배·4배, 밝은·어두운 배경에서 직접 검토합니다 (그림 생성 없음, 다른 에이전트를 부르지 않음). 검토 체크에 적을 것:

- 무기를 어느 손에 들었나 (요청: 가까운 손). 다르면 그림은 그대로 두고 적습니다.
- 꼭 남길 디테일이 1배에서 보이고, 주변 색과 구분되나(대비).
- 01에서 고른 원본과 02 변환 후보를 비교했을 때 눈 모양·발톱·분리된 팔다리가 유지되나. 손실된 특징은 복원했나.
- 01에서 고른 그림과 비교해 넓은 명암 덩어리·재질별 하이라이트·얼굴의 대비가 1배에서 읽히나. 잘게 흩어진 털·주름·반짝임은 줄였나. 수치 검사와 그림 품질을 따로 평가했나.

꼭 남길 디테일:

- small fierce orange eyes with a dark pupil (#a47b32)
- one lower tusk
- brass belt buckle (#d5b65a)

장비:

- riveted iron shoulder plate on the near shoulder
- leather chest strap with a brass buckle
- short rusty sword with a crossguard in the near (right) hand

결과: `04-touch/base.png`, `04-touch/base.aseprite`. 다 되면 `needs_review`로 쓰고 멈춥니다.
