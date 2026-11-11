# Workbench 디자인 전달 자료

- [화면 요구사항](brief.md)
- [Claude Code에 전달한 작업 요청](claude-request.md)
- [디자인 시안](proposal.html)
- [설계 결정과 실제 연동 범위](design-notes.md)
- [에셋 제작·Gym 개선 항목과 이전 작업의 어려움](improvement-backlog.md)

현재 화면의 HTML과 캡처는 실제 Electron 앱에서 추출했다. HTML의 링크 바는 전달용이다. 앱 버튼은 정적 기준 화면에서 작동하지 않는다.

| 기준 화면 | HTML | 캡처 |
| --- | --- | --- |
| 등록 에셋·동작·핵심 자세 | [열기](current-registered.html) | [PNG](screenshots/registered.png) |
| 제작 에셋·새 요청 | [열기](current-maker.html) | [PNG](screenshots/maker.png) |
| 현재 Gym 로직 검증 | [열기](current-logic.html) | [PNG](screenshots/logic.png) |
| Gym 미연결 게임 | [열기](current-unconnected.html) | [PNG](screenshots/unconnected.png) |

저장소 루트에서 로컬로 열기:

```sh
python3 -m http.server 8417 --bind 127.0.0.1 --directory docs/design/gym-workbench
```

브라우저 주소: `http://127.0.0.1:8417/proposal.html`

새 시안은 실제 게임 연결을 구현한 앱이 아니다. 제공된 에셋으로 디자인 상호작용을 시뮬레이션한다. 현재 앱은 변경하지 않는다.
