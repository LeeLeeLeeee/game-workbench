# 아키텍처 리팩터링 진행 기록

WP마다 한 절. 한 일 · 바꾼 파일 · 명세서와 다르게 한 점과 이유 · 테스트 결과 · 커밋 해시.

## WP-1.1 · shared 런타임 순환 제거

- 이름·색상·객체 검사와 `FieldReader`를 `validators.ts`로 옮겼다. `play/types.ts`에 전투 타입과 기본값을 모았다. 기존 모듈 9곳의 공개 이름과 import 경로를 확인했다.
- 명세의 파일 분리에 더해 프레임 계산·공격 상자·공격 방식·이동 함수 다섯 개를 `play/combatPrimitives.ts`로 옮겼다. 이 함수들은 기존 코드에서 런타임에 서로 참조하던 모듈이 함께 쓴다.
- `architecture-cycles.test.ts`에서 `shared`와 `main`의 런타임 순환은 0건이었다. `npm run typecheck`와 관련 단위 테스트 17파일 231건이 통과했다.
