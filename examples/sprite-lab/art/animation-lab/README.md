# 애니메이션 이미지 보관함

[이미지 보관함 열기](index.html)에서 현재 원본, 이전 원본, 이전 제작 결과를 구분합니다. 생성 PNG의 SHA-256이 같으면 복사본을 한 장으로 묶어 표시합니다. 이미지 아래에 원본 PNG·요청문·생성 기록 링크가 있습니다.

- 현재 작업: [새 이미지부터 만든 늑대인간 걷기 8프레임](2026-11-08-walk-fresh-20min/preview.html)
- 이전 비교: [Sonnet 5.5 / Opus 5.5](2026-11-08-claude-image-redraw/comparison.html)
- 과거 결과: 보관함 아래의 ‘보관한 제작 결과’를 펼쳐 봅니다.
- 보관 방침: 사용자 선택에 따라 원본과 과거 결과를 모두 유지합니다. 삭제한 파일은 없습니다.
- 실제 경로와 중간 작업은 기존 요청의 참조를 보존하기 위해 유지합니다. 이 목록은 등록 에셋을 변경하지 않습니다.
- 목록 갱신: `python3 examples/sprite-lab/art/animation-lab/build-catalog.py`
- 생성 원본 파일과 복사본 목록: [image-catalog.json](image-catalog.json)
