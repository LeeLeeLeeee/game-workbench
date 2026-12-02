# Wave 14 3차 · 제작과 등록 문서

Wave 14를 합친 `main`의 `0d52ac32`에서 앱과 Python 도구를 읽고 여섯 문서를 맞췄습니다. 코드 변경과 시험 실행은 없습니다.

## 설계와 문서 대조 (D1–D6, 검수 3·4)

- **D1** 일반 맵은 `01-design → 02-pixel → 05-map`, 방 편집기 맵은 `05-map`부터 시작합니다. 두 흐름에서 저장된 매니페스트를 기준으로 삼습니다. [제작 구조](../../../character-maker-architecture.md) · [제작 실행 절차](../../../../tools/make/RUNBOOK.md)
- **D2** 제작 구조와 등록 소유권에서 v1 맵의 미리보기, v2·v3 맵의 바닥 그림과 방 그림, 앱이 별도로 생성하는 `generated/rooms/` 확인 장면의 경로를 맞췄습니다. 게임에서 쓸 장면은 개발자가 연결합니다. [제작 구조](../../../character-maker-architecture.md) · [등록 소유권](../../registration/ownership.md)
- **D3** 제작 가이드와 실행 절차에서 벽 단계 지침의 검토 그림을 안내합니다. 등록 파일은 `walls.png`, `walls-low.png`, `wall.json`입니다. `walls.aseprite`와 이음 검토 그림은 제작 폴더에 둡니다. [제작 가이드](../../../asset-production-guide.md) · [벽 단계 지침](../../../../tools/make/steps/05-wall.md)
- **D4와 검수 3** 등록 관련 문서에서 `registered-v2.json`과 `.workbench-registration` 표식, 기존 `registered.json` 판독, 종류별 파일 설치를 같은 기준으로 설명합니다. 에셋 배치에는 `asset.json`의 `kind`, `displayName`, `motions.<이름>.hurtboxes`를 적었습니다. 게임 시점은 `settings.json`, 저장한 동작 FPS는 `judgments.json`에 있습니다. [에셋 배치](../../../asset-layout.md) · [등록 소유권](../../registration/ownership.md)
- **D5** 제작 가이드의 마무리 문항과 실행 절차에서 중간 확인 뒤에는 앱 설정에 따라 이어 간다고 안내합니다. 마지막 확인에서는 확정 뒤 앱에서 할 등록 동작을 안내합니다. [제작 가이드](../../../asset-production-guide.md) · [제작 실행 절차](../../../../tools/make/RUNBOOK.md)
- **D6** `hold`는 등록 그림을 옮기고, `rig`는 부위로 자세를 만들며 계획에서 디딤과 접촉을 확인합니다. 새로 그린 그림과 대표 자세 검토는 `draw` 절차에 있습니다. 세 방식 모두 앱의 재생 검토에서 멈추고 사용자가 게시합니다. [제작 가이드](../../../asset-production-guide.md) · [동작 실행 절차](../../../../tools/animate/RUNBOOK.md)

## 등록 구현 반영 (C1–C6)

- **C1·C2** 이동한 등록본을 찾고 연결하는 절차, 검색 후 재설치, 동명 에셋에서 새 이름으로 시작하는 방법을 적었습니다. 게임 편집본의 유지·교체와 쓰지 않는 방 그림의 보관 후 삭제는 화면에서 해당 경로를 승인합니다. [2A 구현 기록](W14-fix-2A.md)
- **C3·C4** 기존 동작의 본체와 짝 그림은 경로를 보호합니다. 재질 확인용 그림은 제작 폴더에 둡니다. 등록과 동작 게시, 피격 영역 저장은 같은 등록 잠금을 사용합니다. [1B 구현 기록](W14-fix-1B.md) · [2A 구현 기록](W14-fix-2A.md)
- **C5·C6** 배포 제외 진단에서 근거와 프리셋별 필터를 보는 방법, 공개 경로 검사 전에 기록하는 `probing` 일지와 앱 시작 시 복구 조건을 적었습니다. [2B 구현 기록](W14-fix-2B.md) · [등록 소유권](../../registration/ownership.md)

## 후속 작업

2A 리뷰의 P2-6은 콜론이 든 폴더의 표식을 검사하거나, 검사하지 못한 위치를 표시해 재설치를 보류하는 작업입니다. P3-1은 Python에서도 옛 벽 등록 기록의 허용 경로와 두 해시를 앱과 같은 기준으로 검사하는 작업입니다. [2A 리뷰 반영](W14-fix-2A.md#리뷰-반영)
