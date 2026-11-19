# 03 자동 정리 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `03-clean/`
- 확인: 없음 (검사를 통과하면 다음 단계로)
- 규칙: `docs/asset-rules.md`

## 할 일

외곽선을 1px로 맞추고, 계단을 정리하고, 한 단계 차이 잡티를 지우고, 강조색을 되살립니다.

명령: `python3 tools/make/clean.py <캐릭터 폴더>`

## 검사

- 2px 외곽선 0곳
- 외톨이 점 0개
- 팔레트 밖 색 0개

결과: `03-clean/clean.png`
