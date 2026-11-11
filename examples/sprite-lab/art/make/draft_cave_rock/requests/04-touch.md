# 04 손질 · draft_cave_rock

에셋 폴더: `art/make/draft_cave_rock/`. 결과 폴더: `04-touch/`.
확인: 픽셀 그림
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

확정 전 마지막 픽셀 손질입니다. image_gen으로 다시 그리지 않습니다. 04-touch/hints.json을 보고 patches.json에 {x, y, before, after, reason}을 적어 다시 실행합니다.
명령: `python3 tools/make/touch.py <에셋 폴더>`. 바닥선·크기·팔레트·알파·외곽선을 검사합니다. review/base-{1,4}x-{light,dark}.png는 같은 설정의 프롭을 나란히 둔 원본 비교이고, review/placement.png는 좌표 눈금·타일 격자·기본 기준점과 충돌 상자를 보여줍니다. 출력한 --collision 제안과 placement.png를 보고 단단한 바닥을 고릅니다. 실패는 확정 전에 고칩니다. needs_review로 멈춥니다.
