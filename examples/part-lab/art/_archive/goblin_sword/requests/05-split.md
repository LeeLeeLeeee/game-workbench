# 05 부위 나누기·저장 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `05-split/`
- 확인: 확정 · 부위 확인 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-rules.md`

## 할 일

`skeleton.json`의 관절에서 04 기준 그림을 부위로 자릅니다. 부위 (뒤 → 앞):

`arm_far_lo`, `arm_far_up`, `foot_far`, `leg_far_lo`, `leg_far_up`, `root`, `torso`, `neck`, `head`, `foot_near`, `leg_near_lo`, `leg_near_up`, `arm_near_up`, `arm_near_lo`, `weapon`

- 관절 둘레의 겹치는 끝과 가려진 곳(몸 뒤 팔·다리)을 채웁니다. 채운 픽셀은 앞 부위 밑에만 둡니다.
- 부위를 뒤에서 앞 순서로 다시 합치면 기준 그림과 0px 차이여야 합니다.
- `goblin_sword.aseprite`에 RGB로, 부위마다 레이어 하나(`<부위>.base`)로 저장합니다.
- 관절이 그림과 맞지 않으면 관절을 옮기지 않고 `failed`로 끝내며 이유를 `message`에 적습니다.

명령: `python3 tools/make/split.py <캐릭터 폴더>`

결과: `05-split/` 부위 그림, `goblin_sword.aseprite`. 다 되면 `needs_review`로 쓰고 멈춥니다.
