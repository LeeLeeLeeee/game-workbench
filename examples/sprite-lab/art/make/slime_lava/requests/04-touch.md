# 04 손질 · slime_lava

- 캐릭터 폴더: `art/make/slime_lava/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `04-touch/`
- 확인: 확정 · 픽셀 그림 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

손질은 Aseprite 파일 `04-touch/base.aseprite`(RGB, 레이어 하나 `base`)에서 합니다. 크기와 디테일은 여기서 맞춥니다.
설정 시트가 있으면 `01-design/<선택 후보>.main.json`의 `sheet`를 먼저 봅니다. 본체는 형태의 기준, 확대도와 색상표는 얼굴·손발·재질 클러스터 복원의 참고입니다. 확대도의 추가 픽셀을 그대로 축소하지 않습니다. `04-touch/references.json`에도 연결을 남깁니다.

먼저 RUNBOOK의 Aseprite 왕복 검사를 통과시킵니다. Workbench가 켜져 있으면 앱을 통해 저장·내보냅니다. 저장 오류는 `04-touch/aseprite-error.json`을 확인하고 이 단계만 다시 요청합니다. 02·03을 다시 만들지 않습니다.

1. `python3 tools/make/touch.py <캐릭터 폴더>`가 03 결과와 `04-touch/patches.json`으로 `base.aseprite`를 만들고, 살펴볼 칸 목록 `04-touch/hints.json`(외곽선 빈 곳, 다른 재질 잡티, 팔레트에 없는 꼭 남길 색)을 씁니다. 그림을 보기 전에 이 목록부터 봅니다.
2. 칸 단위로 고칩니다. 바꾼 칸은 `04-touch/patches.json`에 `{x, y, before, after, reason}`으로 남기고 `touch.py`를 다시 돌립니다.
3. 사용자가 Aseprite에서 `base.aseprite`를 고쳤으면(`04-touch/touch.json`의 해시와 다름) 그 픽셀이 이깁니다. 차이는 `patches.json`에 이유 "Aseprite에서 손질"로 덧붙습니다. 04나 그 앞 단계를 "다시" 하면 `04-touch` 폴더가 통째로 `04-touch/_attempt-<n>/`으로 옮겨지므로 거기서 고친 것은 새 그림에 들어가지 않습니다.
4. `base.png`는 `base.aseprite`에서 내보냅니다. Aseprite CLI가 없으면 PNG로 만들고 검사에 그렇게 적습니다.

## 검사

- 팔레트 밖 색 0개
- 2px 외곽선 0곳
- 외톨이 점 0개
- 외곽선 빈 곳 0곳
- 고친 칸은 모두 `patches.json`에 있음

다른 에이전트가 1배·4배, 밝은·어두운 배경에서 검토합니다 (그림 생성 없음). 검토 체크에 적을 것:

- 꼭 남길 디테일이 1배에서 보이고, 주변 색과 구분되나(대비).
- 01에서 고른 원본과 02 변환 후보를 비교했을 때 눈 모양·발톱·분리된 팔다리가 유지되나. 손실된 특징은 복원했나.
- 설정 시트와 비교해 넓은 명암 덩어리·재질별 하이라이트·얼굴의 대비가 1배에서 읽히나. 잘게 흩어진 털·주름·반짝임은 줄였나. 수치 검사와 그림 품질을 따로 평가했나.

꼭 남길 디테일:

- one continuous soft molten orange-red body, limbless, with no detached particles
- three to five broad charcoal obsidian crust plates fused into the body, cool and dark against the hot body
- a few thick connected hot yellow-orange cracks and one glowing inner core
- two large warm bright pale-yellow eyes with dark pupils on the right-facing front
- compact dome silhouette with a wide flat base

장비:

- (없음)

결과: `04-touch/base.png`, `04-touch/base.aseprite`. 다 되면 `needs_review`로 쓰고 멈춥니다.
