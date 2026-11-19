# 04 손질 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `04-touch/`
- 확인: 확정 · 기준 그림 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-rules.md`

## 할 일

03 결과의 결함 목록을 만들고 칸 단위로 고칩니다. 바꾼 칸은 `04-touch/patches.json`에 `{x, y, before, after, reason}`으로 남깁니다.
다른 에이전트가 1배·4배, 밝은·어두운 배경에서 검토합니다 (그림 생성 없음).

꼭 남길 디테일:

- orange eyes with a dark pupil
- tusk
- long pointed ears with inner shading
- rivets on the shoulder plates
- belt buckle

장비:

- short sword with a crossguard in the near hand

결과: `04-touch/base.png`. 다 되면 `needs_review`로 쓰고 멈춥니다.
