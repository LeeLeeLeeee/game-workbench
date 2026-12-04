# E2E 워커 3개 측정

`main`의 `c3b66f00`에서 `app/e2e-workers`를 만들고 Playwright의 `workers`를 1에서 3으로 바꿨습니다. [playwright.config.ts](../../../../app/playwright.config.ts)

## 실행 결과

`app/`에서 `npm run test:e2e -- --grep-invert "gym:"`를 연달아 실행했습니다. 실제 시간은 앱 빌드와 테스트를 합친 `/usr/bin/time -p`의 `real` 값입니다.

| 워커 | 실행 | 통과 | 실패 | 건너뜀 | 실제 시간 | Playwright 표시 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 3 | 1차 | 368 | 0 | 0 | 8분 29.91초 | 8.5분 |
| 3 | 2차 | 368 | 0 | 0 | 8분 2.48초 | 8.0분 |

리드가 앞서 잰 Playwright 시간은 워커 1개에서 19.4분, 3개에서 8.5분이었습니다. 둘 다 368건이 통과했습니다.

## 오래 걸린 시험

직렬 실행 로그의 368건과 파일 및 시험 제목을 맞춰 비교했습니다. 10초 이상 늘어난 시험을 표에 넣었습니다. 아래 세 시험은 모두 [maker-preview.spec.ts](../../../../app/tests/e2e/maker-preview.spec.ts)에 있습니다.

| 시험 | 워커 1개 | 리드의 워커 3개 | 이번 1차 | 이번 2차 |
| --- | ---: | ---: | ---: | ---: |
| 656행 · Aseprite 저장을 반영하고 손질 범위 밖 변경 표시 | 4.1초 | 2.2분 | 3.0초 | 3.5초 |
| 837행 · 원본 편집본을 덮지 않고 무기 자세 반영 | 4.9초 | 8.4초 | 48.9초 | 8.0초 |
| 950행 · 첫 검사에 걸린 방향을 열고 Aseprite 저장을 반영 | 2.8초 | 2.0분 | 2.6초 | 2.0초 |

이번 1차에서 10초 이상 늘어난 시험은 837행 한 건이었습니다. 2차에는 해당하는 시험이 없었습니다.

## 방향 반영 시험의 대기

950행 시험은 방향 그림 두 장을 준비하면서 Aseprite 저장과 내보내기를 거칩니다. 이후 Aseprite CLI로 위 방향 편집본을 저장하고, 앱에서 저장을 반영해 다시 검사합니다. 방향 준비와 반영에 쓰는 Python 도구는 Aseprite 명령이 실패하면 한 번 다시 시도합니다. 로컬 CLI와 앱을 거치는 CLI 모두 한 명령의 제한 시간이 120초입니다. 앞서 관찰한 2.0분은 한 명령이 제한 시간에 걸리고 재시도에 성공했을 때 나올 수 있는 시간입니다. [directions.py](../../../../tools/make/directions.py), [finalize.py](../../../../tools/make/kinds/finalize.py), [aseprite_io.py](../../../../tools/make/aseprite_io.py), [asepriteBridge.ts](../../../../app/src/main/maker/asepriteBridge.ts)

1차의 무기 자세 시험에서는 `animation-export`가 `output.png`를 쓴 뒤에도 Aseprite 프로세스가 남아 있었습니다. 프로세스 표본에서 메인 스레드는 `AppOSX::finishLaunching`의 macOS 이벤트 루프에서 대기했고, 브리지의 `result.json`은 생기지 않았습니다. 같은 브리지의 일반 내보내기도 Aseprite 프로세스가 끝난 뒤 결과를 기록합니다. 이 프로세스는 첫 실행이 끝날 때도 남아 있어 해당 시험의 임시 폴더가 제거된 것을 확인한 뒤 종료했습니다.

950행은 두 번 모두 3초 안에 통과했습니다. 2차에서는 방향 준비와 반영의 브리지 결과가 바로 기록됐습니다. 리드 실행에서 어느 명령이 지연됐는지는 확인할 수 없어 950행의 대기나 실행 순서를 바꾸지 않았습니다.

## 동시에 쓰는 자원

- 각 시험 파일은 같은 Aseprite 실행 파일과 macOS 세션을 사용합니다. Aseprite의 로그와 브러시 파일을 쓰는 기본 위치도 `~/Library/Application Support/Aseprite`로 같습니다. 실행 중 이 파일들이 갱신되는 것을 확인했습니다.
- `maker-preview`, `maker`, `room-editor`는 같은 시스템 임시 폴더 아래에서 `mkdtempSync`로 각자의 게임 사본과 Electron `WB_USER_DATA`를 씁니다. 2차에서는 방향 시험과 타일셋 시험이 겹칠 때 서로 다른 브리지 경로로 Aseprite를 호출했습니다. 브리지의 요청과 결과는 게임별 `art/make/.aseprite-bridge/<uuid>/`에 저장됩니다.
- Aseprite 브리지는 파일을 읽고 쓰는 방식입니다. Electron 디버깅과 앱의 MCP 서버는 빈 포트를 할당받으며, 1차에서 함께 실행된 Electron 프로세스들의 포트가 서로 다른 것을 확인했습니다. [MCP 브리지](../../../../app/src/main/mcp/bridge.ts)

실행 로그와 프로세스 관찰 기록은 이 머신의 `/tmp/wb-e2e-workers.4EzfwM/`에 있습니다.
