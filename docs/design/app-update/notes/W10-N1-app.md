# W10 N1 · 앱의 시트 표시 방식

이펙트 시트 층에서 픽셀과 매끄러움 중 하나를 고르고 그림의 프레임 크기와 게임에 표시될 크기를 함께 볼 수 있다. 그림의 앵커와 프레임 크기는 원본 px로 저장한다. 매끄러운 층은 표시할 때 `resolution`으로 나누고 게임 해상도의 버퍼에서 먼저 그린다.

필드를 생략한 시트는 픽셀·1로 읽고, 다시 저장해도 기존 JSON은 바이트 단위로 같다. 픽셀 시트의 칸당 1024px 제한과 이미 쓰이는 4096px보다 긴 가로 시트를 지원한다. 매끄러운 시트는 한 칸과 전체 PNG 모두 한 변을 4096px로 제한한다. 픽셀 시트의 배치, 반올림, 최근접 그리기 호출은 회귀 시험으로 고정했다.

## 검증

- `npm run typecheck`와 `npx electron-vite build` 통과.
- `npx vitest run tests/unit/play-assets.test.ts tests/unit/play-draw.test.ts tests/unit/effect-bake.test.ts tests/unit/play-addon.test.ts`에서 40건 통과, 실패·건너뜀 0건.
- `npx playwright test tests/e2e/skills.spec.ts --grep 'a sheet shows its game size|an effect opens in the same frame'`에서 2건 통과, 실패·건너뜀 0건. 편집 화면에서 표시 크기와 2.5 저장, 픽셀 기본값 복귀를 확인했다.
- Godot 표 시험 1건 통과, 실패·건너뜀 0건. 애드온 `1f292209` 위에 앱의 표 시험과 `display.ts`를 얹어 432행을 비교했다. 크기 80×40, 160×120과 앵커 좌표를 골라 배율을 곱한 결과를 Godot의 32비트 실수에서 표현할 수 있도록 했다. 설계의 1e-6 기준에서 사각형, 필터, 잘못된 표시 값 거부가 일치했다. 앱 식의 폭에 0.25를 더했을 때는 시험이 실패했다.
- 기존 게임 창 모드 캡처는 애드온 팀원의 N1 검증에서 먹물 서고 23장과 불씨 광부 21장이 기준과 바이트 단위로 일치했다. [애드온 노트](W10-N1-addon.md)

`npm run addon-versions`는 애드온 N1 커밋이 있는 별도 작업 트리에서 실행했다. 앱 커밋에 해시 목록을 담았고, Godot 시험 파일과 애드온은 리드가 해당 브랜치에서 합친다.

## Opus 리뷰 반영

- P2-2. MCP에서 2048px 매끄러운 시트를 읽고 그대로 저장해도 표시 방식과 해상도 2.5가 유지된다. 같은 시트를 픽셀 방식으로 저장하면 프레임 폭 제한으로 거절한다.
- P3-1. 앱 무대에서 72×64 시트를 해상도 2.5로 표시할 때 게임 해상도 버퍼에 28.8×25.6으로 그리는지 확인한다.
- `workbench-mcp.test.ts`와 `play-draw.test.ts`에서 15건 통과, 실패·건너뜀 0건.
