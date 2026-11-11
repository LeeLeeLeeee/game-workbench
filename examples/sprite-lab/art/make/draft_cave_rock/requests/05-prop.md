# 05 프롭 저장 · draft_cave_rock

에셋 폴더: `art/make/draft_cave_rock/`. 결과 폴더: `05-prop/`.
확인: 마무리
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

확정한 04-touch/base.png는 바꾸지 않습니다. 차지하는 칸의 맨 아래 가운데를 기본 기준점으로, 차지하는 칸 전체를 기본 충돌 상자로 씁니다. 단단한 바닥 부분에 맞춰 --anchor X Y, --collision X Y W H로 조정합니다.
명령: `python3 tools/make/prop.py <에셋 폴더>`. 먼저 04-touch/review/placement.png의 좌표 눈금과 출력된 --collision 제안을 확인하세요. 05-prop/placement.json의 source는 항목별입니다. 앱이 보낸 항목만 우선하며 나머지는 CLI 인자로 정합니다. 이유만 보낸 재요청도 앱이 정한 항목은 유지합니다.
결과: `draft_cave_rock.png`, `draft_cave_rock.aseprite` (한 레이어), `prop.json` { footprint: [w,h], tileSize, anchor: [x,y], collision: {x,y,width,height} }, `05-prop/review/`. 좌표는 캔버스 경계 기준이며 맨 아래는 y=24입니다.
밝고 어두운 타일 격자 위 기준점·충돌 상자를 1배·4배로 검토합니다. 그림·기준점·충돌 검사를 통과하면 needs_review로 쓰고 마무리 확정을 기다립니다. 그림 검사 실패는 픽셀 그림 단계로 돌아갑니다.
