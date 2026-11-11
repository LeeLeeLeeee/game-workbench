# 같은 이미지의 픽셀 변환 비교

[원본 · 이전 Sol · Sonnet 5.5 · Opus 5.5 비교](comparison.html) · [생성 이미지 보관함](../index.html)

기존 생성 PNG 세 장의 네 자세씩을 두 Claude 모델이 독립적으로 픽셀로 옮기는 실험이다. 새 이미지를 생성하거나 중간 자세를 추가하지 않는다. 이번 비교에서는 원본의 색과 형태 보존을 우선하므로, 등록된 Base의 11색 팔레트 대신 생성 이미지에서 색을 추출한다. 이전 Sol 결과와 제작 조건이 달라 모델 성능만 분리한 실험은 아니다.

걷기 원본에는 비슷한 지지 다리 자세가 반복된다. 네 컷의 순서 재생은 참고 자세 확인이며 완성된 보행 주기를 뜻하지 않는다. 등록 에셋과 이전 실험은 유지하며 이 결과는 사용자 승인 전 실험 산출물이다.

- `references/`, `inputs.json`: 같은 입력 PNG, 원본 프롬프트, 복사·분할 정보와 해시.
- `sonnet/`, `opus/`: 개별 작업 프롬프트, 실제 Claude 실행 기록, 재현 스크립트, Aseprite와 PNG 내보내기.
- `manager-review.md`: 관리자의 시각 검수와 남은 한계.
- `manager-verification.json`: 저장된 Aseprite를 별도로 다시 열어 내보낸 검사 결과와 이전 파일 보존 검사.
- `manager/contact/`: 원본·이전 결과·두 모델을 모든 자세에서 비교하는 밝은/어두운 배경 이미지.

결과 파일 생성 후 `/tmp/game-workbench-make-venv/bin/python`으로 `verify-exports.py`, `build-comparison.py`, `build-review.py`를 실행하면 검사와 비교 화면을 재생성할 수 있다.
