# W26-2c 최종 리뷰 · 화면 손수정 보존

- 대상 `app/w26-2c` `f658cc70`. main `d38569f7`을 포함한 상태로 t10에서 검토했습니다.
- 합치기 전 꼭 고칠 것 1건. 넘길 것 0건.

## 합치기 전 꼭 고칠 것

### 1. 새 관절 시도에 지난 초안이 남습니다

「관절」에서 머리 관절을 옮기고 「픽셀 그림」을 봤다가 돌아오면 같은 시도의 초안이 살아납니다. 관절 화면을 연 채로 `status.json`의 시도 번호와 완료 시각을 갱신하자 화면의 미전송 경고와 보내기 상태는 초기화됐지만, 머리 관절은 원래 x좌표 `41.5` 대신 지난 초안의 `43.5`에 남았습니다. 이때 다른 관절을 옮기면 지난 위치도 다시 요청할 편집에 섞일 수 있습니다.

`Progress`는 새 결과를 먼저 그린 뒤 effect에서 `stepFix`를 비웁니다. 그사이 새 키로 열린 `ReviewCanvas`는 지난 편집을 새 결과의 초기값으로 기억합니다. 나중에 부모가 `stepFix`를 비워도 캔버스의 좌표는 그대로입니다. [Progress.tsx:555](../../../../app/src/renderer/assets/maker/Progress.tsx#L555), [Progress.tsx:1038](../../../../app/src/renderer/assets/maker/Progress.tsx#L1038), [JointsReview.tsx:31](../../../../app/src/renderer/assets/maker/progress/JointsReview.tsx#L31), [ReviewCanvas.tsx:48](../../../../app/src/renderer/assets/maker/ReviewCanvas.tsx#L48), [ReviewCanvas.tsx:75](../../../../app/src/renderer/assets/maker/ReviewCanvas.tsx#L75), [ReviewCanvas.tsx:125](../../../../app/src/renderer/assets/maker/ReviewCanvas.tsx#L125)

초안이 생긴 단계·시도·결과를 값과 함께 기억하고, 현재 결과와 맞을 때만 캔버스에 넘기면 됩니다. 관절 화면을 보고 있는 동안 시도가 바뀌어도 좌표와 미전송 경고가 함께 초기화되는 E2E를 남겨 주세요.

## 넘길 것

없습니다.

## 확인한 동작

- 다른 탭에 둔 초안은 게임·에셋·단계로 구분합니다. 돌아올 때 시도 번호를 비교하고 `canFix`가 거짓이면 초안을 지웁니다. 같은 시도의 관절 초안을 되살리면 미전송 안내가 돌아오고 「확정」이 막힙니다. 되살린 채로 「다시 요청」을 보내면 옮긴 좌표가 결정 파일에 들어갑니다. 부위 편집은 같은 네 칸과 「적용하기」가 돌아오며, 적용 전에는 결정 파일을 쓰지 않습니다. 되살린 칸은 기존 적용 함수가 보내는 `PartMove` 형식으로 변환됩니다. [Progress.tsx:497](../../../../app/src/renderer/assets/maker/Progress.tsx#L497), [Progress.tsx:527](../../../../app/src/renderer/assets/maker/Progress.tsx#L527), [Progress.tsx:590](../../../../app/src/renderer/assets/maker/Progress.tsx#L590), [usePartEdit.ts:84](../../../../app/src/renderer/assets/maker/progress/usePartEdit.ts#L84)
- 저장하지 않은 변경이 없으면 「닫기」나 Esc로 바로 닫힙니다. 변경이 있으면 「편집 계속 / 버리고 닫기」가 뜹니다. Esc를 연달아 눌러도 두 번째 입력은 확인 창만 닫고 편집 내용은 남깁니다. 확인 창을 열기 전과 연 동안, 닫은 뒤에 편집 그림·단추 줄·뒤 화면의 「고칠 곳 표시」 단추 위치가 같았습니다. [DesignMarkup.tsx:87](../../../../app/src/renderer/assets/maker/progress/DesignMarkup.tsx#L87), [DesignMarkup.tsx:149](../../../../app/src/renderer/assets/maker/progress/DesignMarkup.tsx#L149)

## 시험

- `npm run typecheck` 통과. 관련 단위 4파일 66건 통과(`codex-final-progress`, `codex-recheck-progress`, `codex-todo-keyboard`, `maker-review-screens`).
- 기존 E2E 6건 통과. 직렬 제작 시험의 준비 3건, 관절·부위 초안 복원 2건, 표시 창 1건입니다. 첫 실행에서 빠졌던 직렬 시험의 준비 단계를 포함하고 Pillow가 설치된 Python으로 다시 돌렸습니다.
- 임시 E2E에서 표시 창 Esc·자리 확인 1건과 되살린 관절 보내기 1건이 통과했습니다. 관절 시도 변경 재현 1건은 좌표 검사에서 실패했습니다. 직렬 준비 시험은 이 집계에서 뺐습니다.

## 리뷰 뒤 고친 것 (리드 확인)

claude-a가 `app/w26-2c` e59f5447에서 고쳤습니다. `Progress`가 되살린 관절 편집을 결과 판 키(`reviewEditKey`)와 함께 `canvasStart`에 기억하고, 지금 결과 판이 같고 `stepFix`가 그 값 그대로일 때만 `ReviewCanvas`의 처음 값으로 넘깁니다. E2E 「관절: a new attempt while 관절 is open…」은 고치기 전 좌표 검사에서 실패, 뒤 통과. maker.spec 49, 관련 단위 66, typecheck 통과.

리드 앱 확인(복사본 「불씨 광부 24 곡괭이」의 「광부 곡괭이」 무기 자세, 「먹물 서고 24 바뀐 컷」의 `archive_hero_q` 디자인): 잡는 점을 옮기고 「마무리」 탭에 갔다 오면 자리, 미전송 안내, 「옮긴 잡는 점으로 다시 요청」이 그대로였습니다. 고칠 곳 표시는 표시가 없으면 바로 닫히고, 있으면 Esc에 「편집 계속 / 버리고 닫기」를 묻고 창 자리는 그대로였습니다.
