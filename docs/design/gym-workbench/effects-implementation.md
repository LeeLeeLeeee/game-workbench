# 연출 실험 구현 메모

기준: `proposal.html/js/css`, `screenshots/proposal-staging.png`, `claude-effects-implementation-request.md`. 앱 내부 미리보기이며 Godot 화면·판정이 아니다.

## 바꾼 파일

- `app/src/renderer/gym/effects.ts`: 순수 모델. 시간선(타격 정지 삽입, 효과가 끝날 때까지 마지막 자세 유지), 무대 배치(불투명 경계로 접촉·빗나감 거리 계산), 시드 효과(`sceneAt`), 효과 시간 창(`effectWindows`, 타임라인과 그리기가 함께 사용), 타격음 판정(`soundDue`), 기본 배우 선택, 저장 형식(`wb-effects-lab:<game>`, 이전 `wb-effects:<game>` 5개 값은 B로 이어받음).
- `app/src/renderer/gym/effectsDraw.ts`: Canvas 그리기(피격자 번쩍임, 공격자 잔상, 충격파 고리, 접촉 파편, 바닥 먼지, 화면 흔들림·번쩍임, reduced-motion 테두리).
- `app/src/renderer/gym/EffectsLab.tsx`, `effects.css`: 배우·장면 설정 | 큰 무대·재생·프레임 의도·시간 비례 타임라인 | A/B·타격/이펙트/화면/소리·실험 저장. 재생 위치는 React 상태 밖(rAF)에 두고 프레임·이벤트가 바뀔 때만 구독 컴포넌트를 다시 그린다.
- 테스트: `app/tests/unit/effects.test.ts`(재작성), `app/tests/e2e/effects-lab.spec.ts`(신규), `app/tests/e2e/asset-intents.spec.ts`(Gym 왕복 테스트를 새 UI로 갱신).
- `GymTab.tsx`, `GymItemPage`, IPC, 등록 그림·manifest·Aseprite 파일은 바꾸지 않았다.

## 동작

- 공격자(기본: 등록 에셋에서 넘어온 에셋·동작·프레임, 없으면 attack이 있는 캐릭터)와 피격자(다른 에셋, idle → 기준그림 우선)를 각자 실제 프레임 크기로 한 바닥에 세운다. 원본 방향은 오른쪽으로 가정하고 `원본 그림이 왼쪽을 봄`으로 뒤집는다.
- 맞음: 접촉 순간 두 배우 시간 정지, 번쩍임·흔들림·화면 번쩍임은 접촉부터, 밀림·파편·먼지·고리 확대는 정지가 끝난 뒤. 번쩍임·밀림은 피격자, 잔상은 공격자, 파편·고리는 접촉점, 먼지는 피격자 발밑 바닥.
- 빗나감: 공격·잔상만 재생하고 정지·번쩍임·밀림·접촉 효과·타격음은 없다.
- 소리: 기본 꺼짐. 사용자 조작 뒤에만 AudioContext를 연다. 합성 임시음이며 파일·Godot 오디오는 미연결.

## 리뷰 후속 수정

1. 타격음이 0ms(첫 프레임 접촉, 음수 보정이 0으로 고정)일 때 울리지 않던 문제: rAF가 `soundDue`로 판정한다. 한 재생 단계는 [이전 시각, 새 시각)이고 루프가 감기면 [이전 시각, 끝)이다. 단계끼리 겹치지 않아 0ms도 처음과 루프마다 한 번만 울리고, dt=0 첫 틱·일시정지·스크럽·A/B 전환·소리 켜기는 소리를 내지 않는다. 단위 테스트로 0ms·양수·감기는 단계·재개를 확인했다.
2. 타임라인 눈금의 마지막 라벨(예: 1000)이 오른쪽에서 잘리던 문제: 끝 10% 구간의 눈금은 선의 왼쪽에 라벨을 붙인다(`.fx-tick.end`). 눈금 좌표·클릭 시점 계산은 그대로다. E2E가 1440·1100 너비에서 `.fx-tl-body`의 scrollWidth ≤ clientWidth를 확인한다.
3. E2E 마지막 테스트의 `toBeInViewport(재생)` 실패: 앞선 클릭·스크린샷의 자동 스크롤 상태를 다음 검사가 이어받았다. 크기 검사마다 `.fx-lab`와 문서 스크롤을 맨 위로 되돌린 뒤 같은 assertion으로 검사한다.

## 검증

- `npm run typecheck` 통과.
- `vitest run tests/unit/effects.test.ts` 13개 통과. 그 전 단계에서 gym-* 제외 단위 테스트 36파일·770개 통과(후속 수정 뒤에는 다시 돌리지 않음).
- 관리자 최종 재검증: 타입 검사, effects 단위 테스트 13개, `playwright test tests/e2e/effects-lab.spec.ts tests/e2e/asset-intents.spec.ts` 6개 모두 최종 빌드에서 통과.
- 실제 앱에서 공격자·피격자와 프레임 의도를 확인했다. 타임라인 너비는 clientWidth 879 / scrollWidth 879, 런타임 오류 0건. 작업 전 기록한 원본 에셋 183개의 해시도 모두 동일했다.
- 화면: `/tmp/wb-effects-claude/1440-1-before.png`, `1440-2-hitstop.png`, `1440-3-after.png`, `1440-4-recovery.png`, `1440-5-miss.png`, `1440-6-sizes.png`, `1100-2-hitstop.png`, `1100-3-after.png`, `1100-6-sizes.png`, `1100-side-panel.png`. 이 디스플레이에서 창 높이는 960 대신 957까지만 열린다.

## 남은 제한

- Godot 미연결: 이동 경로·접촉 위치·준비/타격/회복 구분은 앱 미리보기 가정이다. 실제 충돌·피해·HP·게임 적용은 없고 `게임 값에 적용`은 비활성이다.
- 실험 저장은 이 앱의 localStorage에만 있다. 게임 파일과 `.workbench`에는 쓰지 않는다.
- 공격자 기본 맞는 프레임은 의도 문구의 `타격`을 찾고, 없으면 가운데 프레임이다. 의도가 없는 knight는 프레임 3(휘두르기 전 자세)이 기본으로 잡혀 사용자가 고쳐야 한다.
