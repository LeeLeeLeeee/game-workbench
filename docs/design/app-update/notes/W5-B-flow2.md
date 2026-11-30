# Wave 5 벽 세트와 캐릭터 기준 키 흐름 수정

수정 전은 실제 확인 담당이 `7f45e34`에서 찍은 화면이다. 수정 후는 Electron에서 32px 쿼터뷰 게임의 시험 복사본을 열어 찍었다. 벽 그림은 양쪽 모두 기존 v4를 썼다. 기준 키 비교에는 시험용으로 등록한 keeper(55px)와 scout(40px)를 넣었다.

| 번호 | 바뀐 동작 | 전 | 후 |
|---|---|---|---|
| 1 | v4를 고르기 전에 02 실패를 알린다. 02가 조각 윤곽만으로 실패하면 손질할 조각의 이름과 **이대로 손질로 넘기기**를 보인다. 배경이나 시트 배치가 틀리면 디자인을 다시 요청할 수 있다. | [02 실패](W5-B-flow2/before/a07-pixel-failed.png) | [후보](W5-B-flow2/after/a04-candidate.png) · [02 실패](W5-B-flow2/after/a07-pixel-failed.png) |
| 2 | 벽 세트와 재질 후보를 원래 그림으로 연다. | [후보](W5-B-flow2/before/a04-candidate.png) | [후보](W5-B-flow2/after/a04-candidate.png) |
| 3 | 자동 실행이 꺼져 있으면 **실행 기다림**과 **실행** 버튼을 먼저 보인다. 명령 복사는 직접 실행 방법에 남겨 뒀다. | [시작](W5-B-flow2/before/a03-started.png) | [시작](W5-B-flow2/after/a03-started.png) |
| 4 | 후보와 02 실패 화면에 `3번 뒤 모서리`처럼 조각 이름을 쓰고, 틀과 어긋난 픽셀을 분홍색으로 표시한다. v4에서는 뒤 모서리 136칸, X 끝 마감 8칸, Y 끝 마감 6칸이 표시됐다. | [02 실패](W5-B-flow2/before/a07-pixel-failed.png) | [02 실패](W5-B-flow2/after/a07-pixel-failed.png) |
| 5 | 04 손질에서 윤곽을 고친 뒤 05와 같은 견본 방을 확정 전에 볼 수 있다. 두 화면 모두 1배·2배·4배로 볼 수 있다. | [04](W5-B-flow2/before/a08-touch-review.png) · [05](W5-B-flow2/before/a10-finish-review.png) | [04](W5-B-flow2/after/a08-touch-review.png) · [05](W5-B-flow2/after/a10-finish-review.png) |
| 6 | 견본을 보다가 Enter를 눌러도 등록 화면에 그대로 머문다. 등록 버튼에 초점을 두면 키보드로도 누를 수 있다. | [마무리](W5-B-flow2/before/a10-finish-review.png) | [마무리](W5-B-flow2/after/a10-finish-review.png) |
| 7 | 벽 세트 만들기에는 `archive_wall`과 `서고 벽`을 예시로 쓴다. 04에서는 조각 사이 줄눈과 윗면 색을 확인하라고 안내한다. | [새 에셋](W5-B-flow2/before/a02-wall-kind.png) · [04](W5-B-flow2/before/a08-touch-review.png) | [새 에셋](W5-B-flow2/after/a02-wall-kind.png) · [04](W5-B-flow2/after/a08-touch-review.png) |
| 8 | 기준 키를 0.25배 간격 목록에서 고른다. 각 항목에 환산한 키를 표시하고, 기본 사람과 등록 캐릭터를 바닥 한 칸과 비교할 수 있다. | [설정](W5-B-flow2/before/b01-settings.png) | [설정](W5-B-flow2/after/b01-settings.png) |
| 9 | 새 캐릭터 화면에서는 뼈대 키를 한 줄로 보인다. 네발 동물 등에는 기준 키가 두 발 캐릭터에 적용된다고 적었다. | [사람](W5-B-flow2/before/b04-new-character.png) · [소인](W5-B-flow2/before/b05-small.png) | [사람](W5-B-flow2/after/b04-new-character.png) · [소인](W5-B-flow2/after/b05-small.png) |
| 10 | 편집을 열기 전에 초안을 만들고 고른 몸을 잠근다고 안내한다. | [편집 직후](W5-B-flow2/before/b06-skeleton-editor.png) | [편집 전](W5-B-flow2/after/b04-new-character.png) |
| 11 | 뼈대 편집에서 게임에 맞는 방향을 안내한다. 쿼터뷰 게임에서는 비스듬히 본 뼈대를 그린다고 적었다. | [편집](W5-B-flow2/before/b06-skeleton-editor.png) | [편집](W5-B-flow2/after/b06-skeleton-editor.png) |
| 12 | 편집기는 체형에서 열리고 **키 확인**을 누르면 키 조절로 이동한다. 나머지 도구는 **더 보기**에서 연다. 같은 자리에 놓인 뼈가 0개면 함께 움직이는 조절 항목을 숨긴다. | [편집](W5-B-flow2/before/b06-skeleton-editor.png) | [편집](W5-B-flow2/after/b06-skeleton-editor.png) · [키 확인](W5-B-flow2/after/b07-skeleton-height.png) |

## 기준 키 리뷰

- P3-1은 8번과 함께 수정했다. 32px 칸에서 기본 사람 64px가 2배, keeper 55px가 약 1.7배임을 설정에서 바로 볼 수 있다. 등록 캐릭터는 목록에서 직접 고른다. [설정](W5-B-flow2/after/b01-settings.png)
- P3-2는 64px보다 작은 키를 고르면 설정과 새 캐릭터 화면에서 06 회전 시 관절 이음이 벌어질 수 있다고 알린다. 06에서는 02 변환 결과에 기록된 픽셀 키를 회전 검사와 함께 표시한다. [소인](W5-B-flow2/after/b05-small.png)
- P3-3은 16px 칸에서 4배를 고른 뒤 칸을 32px로 바꾸면 현재 128px이고 3.5배 이하여야 한다고 두 입력에 보인다. 둘을 함께 쓸 수 있는 값으로 고칠 때 저장한다. [수정 전의 입력 오류](W5-B-flow2/before/b02-height-1_4.png) · [수정 후의 칸 크기 오류](W5-B-flow2/after/b02-height-invalid.png)

## 벽 줄눈 검사

벽 면의 이음 양쪽에서 각각 3px 폭을 읽는다. 위아래 3줄 안의 밝은 픽셀보다 평균 밝기가 32 이상 낮고 두께가 3px 이하인 줄을 찾는다. 이 줄이 세 번 이상 반복되고, 간격 중앙값이 5px 이상이며 간격의 75% 이상이 중앙값에서 1px 이내일 때 양쪽을 비교한다. 양쪽에서 각각 절반 이상의 줄눈 시작이 상대의 ±1px 안에 없으면 그 이음을 표시한다. 기존 색 차이 검사와 모서리 윗면의 어두운 네모 검사도 실행한다.

| 그림 | 표시 이음, 수정 전 | 표시 이음, 수정 후 | 수정 후 윗면 색 / 벽 면 줄눈 / 어두운 네모 |
|---|---:|---:|---:|
| v1 | 16/19 | 16/19 | 16 / 0 / 0 |
| v2 | 0/19 | 0/19 | 0 / 0 / 0 |
| v3 | 6/19 | 6/19 | 6 / 0 / 0 |
| v4 원본 | 0/19 | 0/19 | 0 / 0 / 0 |
| v4 04 손질본 | 0/19 | 0/19 | 0 / 0 / 0 |
| E3 v7 | 2/19 | 2/19 | 2 / 0 / 0 |
| 시험 시트, 줄눈 정렬 | 0/19 | 0/19 | 0 / 0 / 0 |
| 시험 시트, 뒤 모서리만 2px 이동 | 0/19 | 2/19 | 0 / 2 / 0 |
| 시험 시트, 뒤 모서리만 4px 이동 | 0/19 | 2/19 | 0 / 2 / 0 |

v1–v4는 32px, E3 v7은 16px로 같은 벽 변환을 거쳤다. 시험 시트에서 표시된 두 곳은 뒤 모서리가 양옆 조각과 만나는 이음이다. 줄눈을 2px와 4px 내린 두 시험에서 같은 두 곳이 잡혔다. v3와 v4 원본의 조각 윤곽은 별도 검사에서 걸렸고, v4 손질본은 통과했다.

## 시험

- Electron E2E 48개가 통과했다. 벽 세트, 캐릭터, 아이템, 프롭, 재질, 타일셋, 맵의 공통 실행 안내와 최종 등록 흐름을 확인했다. `gym:` 시험은 실행 대상에서 뺐다. 실행 대상에서 실패하거나 건너뛴 항목은 없었다.
- 관련 Vitest 163개와 `test_wall.py` 19개가 통과했다. `npm run typecheck`, Electron 빌드, Godot `test_wall.sh --b8`도 통과했다.
- 전체 제작 Python 시험은 734개 통과, 3개 실패였다. 실패는 이전 B8 시험에서 부모 커밋에서도 재현한 `rock_golem` 기준 시험 세 건이다. 제작 Vitest 전체는 806개 통과, 1개 실패였다. 두 시험에서 건너뛴 항목은 없었다. Vitest에서 실패한 자세 모음은 아래 리뷰 3에서 원인을 확인했다.

## 리뷰 3

- 자세 모음에서 `map`이 넘긴 배열 순번을 S1의 뼈대 생성기가 키로 받았다. 기본 뼈대는 템플릿 이름만 받도록 복원했다. 게임에 기준 키를 지정한 경우에는 별도 함수로 크기를 맞춘다. 같은 `maker-skeleton3d.test.ts`가 S1 직전 `738bd49`에서 78개 통과, `b255f1b`에서 77개 통과·1개 실패, 수정 후 78개 통과였다.
- 02는 제자리에 있고 틀의 1.3배보다 넓은 벽 조각에서 틀 너비만 잘라 04로 넘긴다. 32px 틀의 v4 뒤 모서리는 1.67배로 표시하고 조각을 다시 칠하라고 안내한다. 시험에서는 기존 v4 손질본을 기준으로 패치를 다시 만들어 04 검수부터 게임 등록까지 확인했다.
- 새 에셋의 뼈대 키와 편집기의 **키 확인**은 같은 옆모습 그림의 키를 표시한다. 소인은 두 화면 모두 36px이다.
- 제작 Vitest 808개, `test_wall.py` 21개, Electron E2E 45개가 통과했다. 실패하거나 건너뛴 항목은 없었다. E2E는 `maker.spec.ts`, `maker-wall.spec.ts`, `game-production-settings.spec.ts`에서 `gym:` 시험을 빼고 실행했다. 타입 검사, Electron 빌드, Godot `test_wall.sh --b8`도 통과했다.
- 전체 Vitest는 `b255f1b`에서 1,926개 통과·9개 실패·77개 건너뜀, 수정 후 1,928개 통과·8개 실패·77개 건너뜀이었다. 남은 8건은 `b255f1b`에서도 재현됐다. 그중 1건은 시간 초과였다.
