# Wave 7 C4 리뷰 반영

- 새 스킬과 ‘값 → 기본’에서 투사체와 범위 공격의 판정 반경을 1–120px로 저장합니다. 공격 방식을 바꾸면 새 방식의 기본값을 씁니다. `app/src/renderer/assets/play/SkillFields.tsx:38`, `app/src/shared/playAssets.ts:378`
- 실험 도중 공격 방식을 바꿨으면 적용 전에 충돌 범위를 알립니다. 현재 방식과 판정 상자를 보존하면서 타격 정지처럼 독립적인 항목은 적용합니다. 돌진 스킬의 최소 거리는 두 입력란 모두 1px입니다. `app/src/shared/playAssets.ts:692`, `app/src/main/gym/experiments.ts:455`, `app/src/renderer/skills/SkillSheet.tsx:565`, `app/src/renderer/gym/CombatLab.tsx:25`
- 시험 통과/실패/건너뜀. 단위 56/0/0, 스킬 E2E 5/0/0, 타입 검사 1/0/0. E2E에서 반경 저장, 방식 전환, 돌진 거리 제한, 실험 적용을 확인했습니다.
