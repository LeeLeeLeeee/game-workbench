# Walk stage 1: image-derived key poses

사용자 stage1 지시가 request.json의 최종 8프레임 계약보다 우선한다. 이번 산출물은 96×84 RGB 4키×200ms이며 draft.aseprite와 중간 프레임을 만들지 않는다.

1. source cut 2를 공통 7.75:1 축척으로 환원하고 실제 Aseprite RGB cel에서 손·얼굴·발·꼬리 픽셀을 정리한다. → representative PNG의 1x/4x light/dark 및 부위 5x 비교를 직접 본다.
2. 나머지 source cuts 1/3/4를 같은 축척으로 옮긴다. 3/4의 원본 실루엣을 유지하면서 앞뒤 다리·팔의 명암과 허벅지 교차선을 재해석한다. → 실제 Aseprite export의 원본/변환 전후를 직접 본다.
3. source 컷 순서는 시간 순서가 아니다. 최종 순서 1→4→3→2를 채택한다. → 가까운 다리 접지 / 가까운 다리 지지·먼 다리 들기 / 먼 다리 접지 / 먼 다리 지지·가까운 다리 들기의 정지 키 역할을 대조한다.
4. 별도 Aseprite 프로세스로 재내보내고 RGB/cel/시간/팔레트/여백/원본 해시를 검사한다. → stage1.json과 visual-review.md를 남기고 관리자 검수에서 멈춘다. 재생·발 미끄러짐·끝 연결은 8프레임 단계에서 확인해야 한다.
