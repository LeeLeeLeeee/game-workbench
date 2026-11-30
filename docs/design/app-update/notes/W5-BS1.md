# Wave 5 구현 B · S1 캐릭터 기준 키

맵에서 캐릭터가 너무 크게 보였다. 캐릭터는 게임의 칸 크기와 상관없이 사람 64px, 소인 48px, 거인 96px 템플릿에서 시작했다. [템플릿](../../../../app/src/shared/maker/templates.ts#L75)

게임 설정의 ‘캐릭터 기준 키’에 칸 가로의 몇 배인지 0.25 단위로 정할 수 있다. 사람을 기준으로 소인은 0.75배, 거인은 1.5배에 맞추고 가장 가까운 짝수 픽셀로 반올림한다. 사람 기준 키는 12–113.75px 범위로 제한했다. 이 범위에서 소인 뼈가 옆모습에서 점 하나로 겹치지 않고 거인 그림은 256px 캔버스에 들어간다. 제작 화면에서 새 뼈대와 등록 캐릭터 하나를 발밑에 맞춰 같은 배율로 비교할 수 있다. 기준 키와 두 그림의 키는 글자로 표시한다.

32px 칸에 1.5배를 지정하면 사람 48px, 소인 36px, 거인 72px로 시작한다. 16px 칸에 3배를 지정해도 사람은 48px다. 기준 키를 비워 둔 게임에서는 옆모습과 쿼터뷰의 뼈대·참조 PNG·요청 파일이 변경 전과 바이트까지 같았다. 개별 뼈대는 편집할 수 있고 기존 초안과 등록 파일은 보존한다. [사람 48px 참조](W5-BS1-exp/human-48.png) · [소인 36px 참조](W5-BS1-exp/small-36.png)

## 시험

| 명령 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| `cd app && npx vitest run tests/unit/maker-character-height.test.ts tests/unit/maker-templates.test.ts tests/unit/maker-quarter-characters.test.ts` | 66 | 0 | 0 |
| `cd app && npx electron-vite build && npx playwright test tests/e2e/game-production-settings.spec.ts tests/e2e/maker-wall.spec.ts --grep-invert 'gym:'` | 2 | 0 | 0 |
| `cd app && npm run typecheck` | 1 | 0 | 0 |

Electron에서 설정을 다시 열어 저장값과 팔레트를 확인했다. 등록 스프라이트의 첫 프레임은 투명 여백을 제외한 55px로 표시됐다. 소인 초안의 36px 키와 등록 PNG의 바이트도 확인했다.

## 픽셀 변환과 부품 분리

임시 게임 두 개에 옆모습·부품 분리 모드로 제작 요청을 만들었다. `examples/part-lab/art/_archive/goblin_sword/04-touch/base.png`의 캐릭터를 각각 52줄과 40줄로 축소한 뒤 최근접 8배 확대해 01의 입력으로 썼다. 각 복사본을 새 기준 키와 기존 기본 키의 뼈대에 각각 적용했다. 앱이 요청용 참조 그림을 만들었고, 이후 `pixel.py`, `touch.py`, `split.py --propose`, `--joints`, `--recut`을 실행했다. 04에서 외곽선 검사가 실패한 경우에도 임시 시험 데이터에서만 확인 단계를 넘겨 06까지 검사했다.

| 뼈대 | 02 픽셀 | 03 정리 | 04 손질 | 05 관절 | 06 부품 | 06 ±15° 연결 |
| --- | --- | --- | --- | --- | --- | --- |
| 사람 48px | 48px, 9/9 | 5/5 | 15/15 | 5/5 | 15/15 | 11개 중 실패 3, 주의 3 |
| 소인 36px | 36px, 9/9 | 5/5 | 14/15 | 5/5 | 14/15 | 11개 중 실패 4, 주의 4 |
| 사람 64px (기존) | 64px, 9/9 | 5/5 | 14/15 | 5/5 | 15/15 | 11개 중 실패 0, 주의 6 |
| 소인 48px (기존) | 48px, 9/9 | 5/5 | 15/15 | 5/5 | 14/15 | 11개 중 실패 0, 주의 6 |

04와 06에서 Aseprite로 내보낸 그림은 네 번 모두 각 단계의 기준 그림과 0px 차이였다. 36px 소인은 04에서 2px 외곽선이 두 곳 남았고, 06에서 부품을 숨기면 네 곳에 잔조각이 남았다. 기존 48px 소인도 06에서 두 곳에 잔조각이 남았다. 두 축소본에서 ±15° 연결 실패가 늘었다. 사람 48px은 빈 부위 2개, 소인 36px은 3개가 검출됐다. 견본 하나에 대한 결과이며 변환·분리 코드 수정은 S1 범위 밖이다.

## 손댄 파일

- `app/src/main/assets/scan.ts`
- `app/src/main/maker/ipc.ts`
- `app/src/main/maker/usecases.ts`
- `app/src/renderer/assets/home/KindSettings.tsx`
- `app/src/renderer/assets/home/NewAsset.tsx`
- `app/src/renderer/assets/home/home.css`
- `app/src/renderer/assets/maker/StickCanvas.tsx`
- `app/src/renderer/assets/maker/editor/SkeletonEditor.tsx`
- `app/src/renderer/settings/SettingsDialog.tsx`
- `app/src/renderer/settings/settings.css`
- `app/src/shared/contracts/api.ts`
- `app/src/shared/contracts/maker.ts`
- `app/src/shared/maker/files.ts`
- `app/src/shared/maker/kinds.ts`
- `app/src/shared/maker/skeleton3d.ts`
- `app/src/shared/maker/spec.ts`
- `app/src/shared/maker/templates.ts`
- `app/tests/e2e/game-production-settings.spec.ts`
- `app/tests/unit/maker-character-height.test.ts`
- `docs/design/app-update/notes/W5-BS1-exp/human-48.png`
- `docs/design/app-update/notes/W5-BS1-exp/small-36.png`
- `docs/design/app-update/notes/W5-BS1.md`
