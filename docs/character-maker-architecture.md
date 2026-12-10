> 옛 제작기 문서. 지금은 aixel

# 캐릭터 만들기: 코드 설계 (DDD)

> 이 문서는 이전 제작본과 맵·방에서 계속 읽는 파일 형식을 설명합니다. 새 에셋 제작과 동작 제작은 aixel에서 합니다. 현재 방 제작 경로는 [맵 실행 지침](../tools/map/RUNBOOK.md)을 따릅니다.

2026-11-05 · 상태: 초안 3 (살·부위·조립 자세·모델 시트 흐름, 고블린 실제 실행 뒤 고침) · 기획: `docs/character-maker-plan.md` · 위치: 에셋 탭 안

> **제작 과정 정리 (2026-11-17):** 에이전트 지침을 공통 `tools/make/RUNBOOK.md`와 단계별 `tools/make/steps/<단계>.md`로 나누고 `prepare`가 다음 단계의 지침 파일을 알려 줍니다. 캐릭터 요청은 `spec.json`의 `parts`(부위로 움직일 캐릭터, 새 요청 기본 false, 없으면 true)가 true일 때만 05-joints·06-parts가 있고, 아니면 픽셀 그림 확정이 마지막입니다. 모든 종류는 `styleRef`로 같은 게임의 등록 에셋을 그림체 참고로 고르며 앱이 그 확정 그림을 `style-ref.png`로 복사합니다. 01은 끝내기 전에 후보마다 02를 미리 돌려 `<후보>.preview.json`을 남기고, 실패한 단계는 `cause`(design·size·tool)와 `diagnosis`를 기록합니다. 02가 실패하면 다른 후보를 다시 고를 수 있고, `pixel.py`가 02 통과 뒤 03을 이어서 실행합니다. 04의 독립 하위 에이전트 검토는 자체 검토 목록으로, 앱이 실행한 에이전트의 heartbeat는 복사한 명령으로 실행할 때만으로 바꿨습니다. 옛 `05-split` 요청과 8방향 요청 파일(`requests/directions.md`, `requests/directions/*.png`)은 없앴습니다(4-1·4-2·5절).

> **P7 검토 수정 (2026-11-05):** 배치 명령은 기존 지형을 보존하며 프롭 교체·제거와 칸 수정을 명시적으로 적용하고, 잘못된 인수는 시작 전에 거절합니다. 손상된 배치는 지난 시도에 보관하고 색상표에서 복구합니다. 쿼터뷰는 단색 배경을 제외한 마름모 테두리로 찾고 수동 영역을 받습니다. 순수 타일 평균색·참조 띠를 요청에 붙이며 여러 칸 프롭은 전체 바닥 영역의 경계 상자에 기준점을 맞춥니다. 큰 맵의 배율·내부 스크롤·연속 칠하기와 화면 문구·에셋 복구 안내를 보강했습니다. 보내지 않은 맵 수정과 타일 표시는 상태 시각이 아닌 단계·시도·결과에 묶습니다(4-9·5·6절).

> **P7 맵 (2026-11-05):** 맵을 켜고 이름·8–128칸 크기·완성 타일셋/프롭·분위기를 정합니다. 디자인 → 한 칸 한 픽셀의 팔레트 색상표 → 배치 초안의 세 내부 단계만 쓰며 03·04와 스프라이트 정리는 건너뜁니다. 선택한 타일셋의 재질 합집합에 가까운 색으로 칸을 분류하고, 에이전트가 디자인을 보고 프롭 좌표를 정합니다. 실제 타일·프롭으로 미리보기를 그리되 16장은 P6의 반 칸 이동 dual-grid, 47장은 칸별 마스크, 쿼터뷰는 같은 마름모 기하를 지킵니다. 이어 줄 재질 쌍이나 세 재질 접점에 필요한 타일이 없으면 색 블록으로 남겨 알립니다. 앱은 디자인 옆 초안·확대한 색상표·칸 칠하기·프롭 이동·부분 수정 요청·확정을 제공하고 입력 및 선택 에셋 해시를 지킵니다. 받는 것은 그림과 Godot용 배치 초안이며 엔진 배치는 사용자의 일입니다(4-9·5·6절).

> **P6 검토 수정 (2026-11-05):** 첫 조립에서 모든 공유 경계의 픽셀을 합집합으로 묶어 다수색으로 보정하고, 바뀐 좌표·색·수와 검토 덧그림을 남깁니다. 이후 손질에는 정확한 이웃 검사를 유지하며 이웃만 실패하면 사용자가 짧은 이유로 확정할 수 있습니다. 재질 색으로 꼭짓점·변을 검사해 단색 견본을 막습니다. 16장은 반 칸 이동한 별도 레이어의 dual-grid, 47장은 Godot 칸별 지형 칠하기용으로 안내합니다. 쿼터뷰 홀수 크기는 거절하고, 02는 표준 캔버스에서 참조 견본 영역을 찾아 복원합니다. 설정의 주요 선택·요청 참조·보이는 연결 값·큰 시트·아래 타일 선택·저장 실패 안내·재질 재선택을 보강하고 오래된 아래 그림·수정 표시와 문서의 참조 생성·파일 비교 주장을 고쳤습니다(4-8·5·6절).

> **P6 타일셋 (2026-11-05):** 타일셋을 종류 등록표에 연결하고 위·아래 재질(완성 재질 또는 말로 설명), 16·47장, 생성 당시 게임 크기·시점을 저장합니다. 한 규칙 표로 섬 참조·마스크·타일 순서를 만들며, 완성 재질의 첫 타일과 팔레트를 요청에 붙입니다. 02–04는 견본 전체 격자를 보존하고 쿼터뷰는 마름모 면만 불투명하게 채웁니다. 새 `05-tileset`은 마스크별 조각·Godot 연결 비트 정보·조립 섬·Aseprite를 만들고 가능한 모든 이웃의 경계 픽셀을 검사합니다. 앱은 큰 섬·타일 모음을 전환하며 실패 경계와 키보드·클릭 수정 요청을 보여 줍니다. 확정 조건은 위 검토 수정과 4-8절을 따르며, 마무리 수정은 작업 타일만 이어받고 확정한 픽셀 그림을 보존합니다. 합성 조립·이웃·순서·화면 회귀 검사를 추가했습니다(4-8·5·6절).

> **P5 검토 수정 (2026-11-05):** 재질 이음새 기준을 내부 차이의 75백분위로 바꾸고 실패·주의 및 복사한 경계 주의를 더했습니다. 이음새만 실패하면 사용자 이유로 확정하며 다른 실패는 막습니다. 02는 알려진 두 칸 격자·대표 디테일과 명시적 자르기 위치를 쓰고 03은 질감을 보존합니다. 변형은 타일 크기에 맞는 내부 무늬와 최소 차이를 요구합니다. 05 작업본 실패는 마무리만 다시 요청하고 확정한 04 실패만 픽셀 그림으로 돌아가며, 실제 크기·색·빈 칸 문제를 실패 안내에 표시합니다. 확정·이유·재요청 정책은 단계 등록표에 모았습니다. 반복 방향에 맞는 큰 그림·변형 섞기·넓은 경계 클릭·구별되는 초점과 그림 바깥 표시를 제공하며, 진입 문서와 도구·화면 회귀 검사를 보강했습니다(4-5·4-7·5·6절).

> **P5 재질 (2026-11-05):** 재질을 종류 등록표에 연결했습니다. 게임의 한 칸 크기·시점을 생성 당시 값으로 저장하고 반복 방향·변형 수를 정합니다. 요청은 두 칸 크기의 평평하고 고르게 밝은 무늬이며 외곽선·투명 여백·뼈대를 쓰지 않습니다. 02는 타일을 골라 자르고 03·04는 외곽선 규칙을 건너뜁니다. 새 `05-material`은 가장자리 색 차이 점수·같은 가장자리의 변형·3×3 검토 그림과 `tiles.png`·`material.json`을 만듭니다. 앱은 큰 반복 보기와 변형 나란히 보기를 전환하고, 실패한 이음새를 표시해 다시 요청하거나 검사 통과 뒤 확정합니다. 끌기 대신 이음새 클릭·방향키·Enter/Space로 조작하며, 다시 요청은 확정한 픽셀 그림을 보존합니다. 설정·계약·합성 타일·화면 회귀 검사를 추가했습니다(4-7·5·6절).

> **P4 검토 수정 (2026-11-05):** 새 프롭은 생성 당시 시점을 저장하고 쿼터뷰의 실제 2:1 바닥 크기로 캔버스를 잡습니다. 옛 프롭의 직사각 크기는 유지합니다. 마무리는 실제 그림 영역에 맞춰 시작해 큰 프롭의 손잡이 다섯 개를 모두 보여 주고, 손잡이는 배율과 관계없이 반지름 6px입니다. 좌표 눈금·아래쪽 불투명 영역 제안·필드별 앱 출처를 더하고 잘못된 위치 정보는 내보내지 않습니다. 크기 화면을 두 열로 줄였으며, 공통 기준은 입력 열 안에서, 제작의 실행 패널은 그림 옆에서 스크롤해 결정 저장 뒤에도 페이지 높이를 유지합니다. 설정·기준·큰 그림·결정 뒤 화면과 도구 회귀 검사를 늘렸습니다(4–6절).

> **P4 프롭 (2026-11-05):** 프롭을 종류 등록표에 연결했습니다. 처음 화면에서 차지하는 칸·위쪽 여유·그림자를 정하고, 새 에셋에서 게임 시점 옆의 한 칸 크기를 저장합니다(옛 게임은 16px). 요청은 시점별 바닥·마름모 참조 프레임을 쓰며, 02는 그림을 바닥에 맞춥니다. 새 `05-prop`은 PNG·단일 레이어 Aseprite·`prop.json`과 타일 격자 검토 그림을 만듭니다. 앱은 바닥 기준점과 부딪히는 영역을 끌기·방향키로 고쳐 부분 `fix`를 보내며, 마무리 다시 요청은 확정한 픽셀 그림을 보존합니다. 공용 fixture·단위·도구·화면 회귀 검사를 추가했습니다(4-6·5·6절).

> **P3 검토 수정 (2026-11-05):** 아이템 마무리·완성은 큰 그림 하나에서 배율·바탕을 바꾸며, 1440×960의 페이지 높이와 다시 요청 실제 클릭을 e2e로 검사합니다. 사용 가능한 종류는 `ASSET_KINDS.ready`에서 타입을 만들고 설정·파서·요청·단계·최종 보기 등록을 강제합니다. 02는 잡티를 먼저 지우고 줄 고르기로 작은 디테일을 지키며, 04는 크기·빈 그림·여백 검사에 실패하면 확정을 막습니다. 잡는 점은 04·05의 좌표 검토 그림을 보고 고르고, 앱에서 보낸 좌표만 명령줄보다 우선합니다. 손에 들지 않는 아이템에는 잡는 점 조작이 없습니다. 실행 전 시점 변경은 요청을 오래된 것으로 표시합니다. 에셋 목록은 완성된 행에도 종류를 표시합니다. 공용 아이템 fixture와 회귀 검사를 더했습니다(4-5·5·6절).

> **P3 에셋 종류·아이템 (2026-11-05):** `spec.json`은 종류별 합집합이며 `kind`가 없는 옛 파일은 캐릭터입니다. 설정 화면·내부 단계·사용자 단계·요청문·01 프롬프트·최종 보기를 각각 종류 등록표로 고릅니다. 아이템은 크기(16·24·32·48px)와 손에 드는지 정하고, 디자인 → 픽셀 그림 → 마무리 → 완성으로 진행합니다. 뼈대 없이 게임 시점과 공통 그림체·팔레트·격자 문단으로 요청하며, 02는 그림을 1px 여백 안에 가운데 놓습니다. 새 `05-item`은 루트 PNG·단일 레이어 Aseprite·`item.json`과 밝고 어두운 검토 그림을 만듭니다. 마무리 화면은 1·2·4배와 잡는 점을 보여 주며, 끌기·방향키 수정은 `fix.grip` 결정으로 보내고 확정한 픽셀 그림은 바꾸지 않습니다. 캐릭터의 새 6단계와 옛 5단계는 그대로 읽습니다(1·2·4–6절).

> **P2b 검토 수정 (2026-11-05):** 연결 검사는 관절 너비에 비례한 큰 틈·실제 분리·반대편 배정을 `fail`, 작은 외곽선 틈을 `warning`(주의)으로 나눕니다. 고블린·무기 고블린·단위 fixture 복사본의 실패는 각각 4→0, 2→0, 6→0개이며 잘못 자른 합성 부위는 실패합니다. 실패는 수정하거나 앱에서 이유를 적어야 확정되고 주의는 막지 않습니다. 부위 화면은 기본 보기 세 개와 다른 그림 선택으로 가로 스크롤을 없애고, 연결 그림 확대·한국어 겹침 순서·부위 단독 확대·완성 범례를 제공합니다. 검사 문구가 줄어 사라지지 않고 수정 제안은 보내기 칸으로 초점을 옮깁니다. heartbeat는 그림을 다시 읽거나 일시정지를 풀지 않으며, 움직임 줄이기 상태에서도 사용자가 재생할 수 있습니다(4–6절).

> **디자인은 초안 (2026-11-18):** 그림 모델은 칸 크기와 픽셀 디테일을 지키지 못하므로(생쥐 2·3, 바위 골렘에서 1.4–2배 촘촘), 캐릭터·아이템의 01은 같은 대상의 서로 다른 안 3개를 한 장(`sheet-v<n>.png`, 3열)에 받아 `design_sheet.py --sheet`로 잘라 후보 3개(`design-v1..3.main.png`)를 만듭니다(`variantCanvas`: 한 열에 맞춘 배율). 01은 형태·비율·실루엣·색 배치·꼭 남길 디테일만 고르고 촘촘함은 참고만 합니다. 03은 같은 재질 안의 2칸 이하 조각(대각선으로 이은 선은 한 조각)을 둘레 색으로 흡수하며 외곽선·꼭 남길 색·드문 강조색은 건드리지 않습니다. 04는 "적은 칸만"이 아니라 실루엣·키·색 배치는 지키고 덩어리·얼굴·강조를 목표 크기로 다시 칠하며(칸 수 제한 없음, 모두 patches.json에 기록), 부서진 그림이라고 디자인을 다시 받으라고 하지 않습니다. 프롭·재질·타일셋·맵은 참조 틀이나 타일 반복 때문에 한 장 한 대상 그대로입니다.

> **부위 화면 다시 짜기 (2026-11-18):** 부위는 같은 에셋으로 자세를 잡은 뒤 그 그림으로 이미지를 다시 요청하는 데 주로 쓰므로, 회전 품질이 아니라 "칸이 맞는 부위에 들어갔고 가려진 곳이 채워졌는가"를 봅니다. 화면은 큰 그림 하나(부위 색·원래 색)와 부위 목록이며, 목록이나 그림에 마우스를 올린 부위가 밝게(나머지 25%) 보이고 외곽선·관절 점·가려진 채움 빗금이 붙습니다. 누르면 고정되고 "이 부위로 칸 옮기기"가 칠하기를 엽니다. 그림은 관절 화면과 같은 확대(휠, 마우스 위치 기준)·이동(끌기)·두 번 눌러 맞춤을 쓰며(`stageCamera.ts`), 움직이지 않고 뗀 누름만 고정으로 칩니다. 부위가 너무 잘게 나뉘었으면 상단의 "관절"을 눌러 확정한 관절을 다시 열고 "조각 합치기"(관절은 남기고 조각만 합침, 점선 뼈 = 위 조각에 붙음, 조각 수 표시)를 보낼 수 있습니다. 부위 하나씩·겹침 순서·전체 회전·레이어 목록은 없앴고, 기본 자세 변환과 관절별 회전 그림은 자세히의 "회전 점검 (참고)"에 둡니다. 확정은 합친 그림·Aseprite 그림이 원본과 다를 때만 막고(`confirmChecks: recompose, aseprite`, `status.py` `gateChecks` 같음), 연결 실패의 "그대로 확정할 이유"는 없앴습니다. `split.py`의 `joints`·`misassigned`·`tinyParts`·`boneOnPart`·`stand`는 `ok: true`와 `severity: warning|pass`인 알림입니다. 아래 P2b 기록은 그때의 설계입니다.

> **P2b 부위·관절 품질 확인 (2026-11-05):** 새 `06-parts`와 옛 `05-split`은 움직이는 부위를 관절 둘레로 ±15° 돌려 틈·분리를 검사하고, 재질별 작은 배정 의심 칸과 겹침 순서를 검토 그림으로 남깁니다. 정지 상태 재조합만 맞아서는 통과하지 않습니다. 제작 화면은 같은 큰 그림 안에서 부위 색 지도·가려진 곳을 포함한 단독 보기·느린 움직임을 전환합니다. 연결 실패 점과 목록은 해당 검사 그림을 열고, 배정 의심은 한 번 눌러 칸 수정 요청에 채웁니다. 저장·실행은 여전히 사용자가 따로 합니다. 부위가 있는 관절 화면에도 같은 움직임을 보여 주고, 움직임 줄이기 설정에서는 멈춥니다. 옛 검사·누락 그림은 읽을 수 있는 만큼 표시하며 PNG가 없으면 부위 JSON에서 복원합니다(4–6절).

> **P2a 검토 수정 (2026-11-05):** 관절을 다시 요청하거나 옮겨 보내면 뒤의 부위도 보관하고 대기로 돌립니다. 다시 자르고 확정하기 전에는 완성으로 보이지 않습니다. 관절 손잡이는 손목·발목의 IK 끝과 말단 끝을 포함하고, 이어진 좌표를 함께 옮깁니다. 보내지 않은 이동은 되돌리거나 다시 요청해야 확정할 수 있습니다. 넓은 제작 화면은 그림 옆에 검사·수정·자세히를 두고 창과 실제 그림 영역에 맞춰 크기를 줄입니다. 칸 칠하기에는 지우기·초기화와 보기 전환이 있습니다. 새 회귀 e2e는 실제 검사 문구와 열린 수정 칸의 화면 높이도 검사하지만, 이 수정 환경에서는 Electron 실행이 막혀 실제 화면 통과 여부는 별도 실행으로 확인해야 합니다(4–6절).

> **P2a 관절·부위 분리 (2026-11-05):** 새 요청은 `01-design` → `02-pixel` → `03-clean` → `04-touch`(픽셀 그림 확정) → `05-joints`(관절 확정) → `06-parts`(부위 확정)입니다. 앱과 도구는 매니페스트의 단계 목록을 읽고, 옛 `05-split` 캐릭터는 함께 확인하던 흐름을 유지합니다. 관절 끌기와 부위 칸 칠하기는 `fix` 결정으로만 저장합니다. `prepare`는 관절 수정이면 관절과 뒤의 부위를, 부위 수정이면 부위만 다시 준비하며 관절 맞춤과 칸 배정을 이어받습니다. 새 관절·부위 단계는 확정한 픽셀 그림을 바꾸지 않습니다. 제작 화면은 큰 그림 하나와 보기 전환을 두고, 수정 칸은 "다시 요청" 안에서 엽니다. 연결 검사·색 지도·실제 부위별 보기·움직임은 P2b 범위입니다(4–6절).

> **P1 검토 수정 (2026-11-05):** 요청의 오래된 기준은 다시 저장하도록 안내하고, 제작 상단의 "실행 방법 보기"는 두 도구의 실행 패널로 초점을 옮깁니다. 만드는 중 목록도 제작 화면과 같은 사용자 단계·상태·색을 씁니다. 결과 아래에 자동 검사 요약과 검토 의견을 보여 주고 내부 번호·경로는 자세히에 둡니다. 다시 요청 대상은 새 시도에서 초기화하며, 픽셀 변환 실패는 디자인 다시 요청으로 돌아갑니다. 새 `pending` 기록은 3분간 작업 중으로 보고, 긴 작업은 `status.py heartbeat`로 시각만 갱신합니다. 공통 RUNBOOK의 사용자 안내와 자체 검토 대안도 두 도구에 맞췄습니다(4-3·4-4·5·6절).

> **P1 제작 흐름 변경 (2026-11-05):** 요청은 "요청 저장"으로 파일만 쓰고 에이전트를 실행하지 않습니다. 요청·제작 화면의 "실행하기"에서 Claude Code(`/make <char>`) 또는 Codex 명령을 복사합니다. "4 진행"은 "4 제작"으로 바뀌고, 디자인 → 픽셀 그림 → 관절·부위 → 완성의 사용자 단계, 상태 배지, "지금 할 일" 한 줄을 보여 줍니다. 관절·부위는 아직 기존 `05-split` 하나이며, 파일 형식과 확정·다시·고르기 결정은 그대로입니다. 20분 넘게 갱신되지 않은 작업은 "멈춘 것 같음"입니다. 에이전트 공통 절차는 `tools/make/RUNBOOK.md`, 진입은 Claude 스킬과 루트 `AGENTS.md`로 나눴습니다(4-3·4-4·5절).

> **범위 변경 (2026-11-03, 사용자: "동작은 우선 없어도 될 듯"):** 동작(핵심 자세, 동작 만들기, 프레임 손질, 재생 확인)은 이번 범위에서 뺍니다. 단계는 01 디자인 → 02 픽셀로 옮기기 → 03 자동 정리 → 04 손질(✅ 확정 1: 기준 그림) → 05 부위 나누기·저장(✅ 확정 2: 부위 확인) 다섯 개입니다. 기준에 동작 목록이 없고, 템플릿에 기본 동작이 없고, 뼈대에 이펙트(`fx`) 슬롯이 없습니다. 아래 본문은 이 범위로 고쳤습니다.
>
> **뼈대 변경 (2026-11-03, 사용자: "뼈대를 3d로 수정할 수 있는 구조", "사용자가 움직일 수 있게 하는 구조. 아예 뼈대를 custom 할 수 있는 구조"):** 뼈대는 이제 "템플릿 + 수치"에서 계산하지 않습니다. 사용자가 3D로 고치는 뼈 나무를 그대로 저장합니다. 템플릿은 처음 뼈대를 만들어 주는 것뿐이고, 체형 슬라이더는 지금 뼈대에 쓰는 도구입니다. 에이전트가 읽는 `skeleton.json`과 막대 인형은 이 3D 뼈대를 옆에서 본 그림(옆 투영)입니다. 동작은 여전히 범위 밖입니다. 이미 짠 코드 중 뼈대 부분만 다시 합니다(7절).
>
> **고블린 실행 뒤 변경 (2026-11-04, 사용자: "3d 제어하기 너무 빡센디", "인간의 경우 어깨나 골반은 서로 연결되어야", "어느정도 투명한 살은 붙여야", "tpose 그 역할", "디테일과 크기 이런 거는 aseprite로 잡아야", "너무 잘게 쪼갠 거 같기도"):** 뼈마다 살 두께(`radius`)와 붙을 부위(`partOf`)가 생겼습니다. 두 발 템플릿에 어깨·엉덩이 뼈(`shoulder_*`, `hip_*`)가 생겨 팔다리가 척추에 이어지고, 목은 머리에, 골반·어깨·엉덩이는 몸통에 붙어 부위가 15개에서 13개로 줄었습니다. 템플릿의 기본 자세는 **조립 자세**(옆에서 볼 때 팔다리를 벌려 몸통과 겹치지 않게 한 자세)이고, 01은 이 자세의 모델 시트를 그립니다. 그 그림이 기준이고, 02는 image_gen으로 다시 그리지 않고 줄 고르기로 크기를 맞추며, 디테일은 04의 Aseprite 파일에서 맞춥니다. 3D 화면은 관절을 직접 끌어 고치고 반투명 살을 보여 줍니다. 05는 뼈마다 자른 뒤 부위로 합치고, 에이전트가 옮긴 칸을 `edits.json`에 남겨 다시 잘라도 지킵니다. 단계마다 입력 파일 해시를 적어, 끝난 단계의 입력이 바뀌면 멈춥니다(5-2).
>
> **새 에셋: 시점과 종류 (2026-11-05, 사용자: "철, 천 … 맵, 아이템, 맵 구성품 … 에셋 메뉴에 별도로 존재하고 각각의 타입에 맞는 프로세스", "게임 시점도 … 2d, 2.5d 등 여러 시점"):** "새 캐릭터"가 "새 에셋"이 됐습니다. 먼저 이 게임의 시점(옆모습 · 탑다운 · 쿼터뷰, 게임 하나에 하나, `art/make/_game.json`, 없으면 옆모습)과 만들 종류(캐릭터 · 아이템 · 프롭 · 재질 · 타일셋 · 맵)를 고르고, 캐릭터를 고르면 지금까지의 뼈대 고르기로 갑니다. 이 메모 당시 다른 종류는 "다음에 만듭니다"로 꺼져 있었습니다. P3에서 아이템을 켰으며 현재 흐름은 위 P3 메모와 4-5절을 따릅니다. 종류별 단계와 순서는 `docs/asset-kinds-plan.md`에 있습니다.

> **기준 화면은 고르기로 (2026-11-05, 사용자: "빛 방향은 뭐하러 고르지? 팔레트 색상은 색상 선택하는 방식으로, 파일도 파일 선택하는 걸로. 최대한 유저 손이 덜 가게"):** 빛 방향 고르기를 화면에서 뺐습니다. 값은 `spec.json`에 그대로 두고 처음 값('왼쪽 위')을 씁니다: 한 게임의 캐릭터는 빛이 같아야 하므로 캐릭터마다 고를 일이 아닙니다. 팔레트 색은 글자로 적지 않고 색 칸을 눌러 색상 선택기로 바꾸고(앱 안의 선택기 `ColorPopover`가 그 칸 8px 아래에 왼쪽을 맞춰 뜨고, 오른쪽에 자리가 없으면 오른쪽을 맞춰 왼쪽으로 펼침. 창 크기가 바뀌면 다시 맞춤. 채도·밝기 네모는 마우스용이고, 키보드와 화면 읽기용으로 색상·채도·밝기 막대가 따로 있으며 처음 초점은 색상 막대. #rrggbb 칸. 바꾸면 바로 적용됨. Esc는 닫고 초점을 그 칸으로 돌려주고, 바깥을 누르거나 Tab으로 나가면 닫고 초점은 간 곳에 둠. 다른 팔레트 파일을 고르면 열린 선택기도 새 색으로 다시 시작. 색 추가는 팔레트에 아직 없는 회색(50%부터)을 넣고, 같은 색이 두 칸이면 "저장할 때 하나로 합칩니다"라고 알림. 2026-11-05 사용자: "색추가 누르면 좌측 상단에 색상 팔레트가 떠버림" — `<input type="color">`는 macOS에서 시스템 색상 창을 화면 왼쪽 위에 띄워서 바꿈), ×(색 칸에 마우스를 올리면 보이고 눌림, 터치 화면은 늘 보임)로 빼고, "색 추가"로 아직 없는 회색 칸을 더하면 그 선택기가 바로 열립니다. 같은 색은 한 번만 저장하고 2–64색은 서로 다른 색으로 셉니다. 팔레트 파일은 경로를 적지 않고 "파일 고르기"(앱 창에 붙은 파일 창, .gpl·.hex·.txt, 게임의 `palettes/`가 있으면 거기서, 없으면 게임 폴더에서 시작)로 고르면 색을 바로 읽습니다. 게임 폴더 밖 파일은 `palettes/`에 복사해 씁니다: 같은 파일이 이미 그 이름이나 번호 붙은 이름(`-2`, `-3` …)으로 있으면 그것을 쓰고(복사 안 함), 아니면 비어 있는 첫 이름에 복사합니다(폴더나 링크가 있는 이름은 건너뜀). 고른 파일의 이름과 확장자로 형식을 정하고(링크면 링크 이름), 64색이 넘거나 색이 없으면 복사하지 않고 거절합니다. `palettes/`가 게임 밖으로 가는 링크면 복사하지 않습니다. 고른 경로는 그대로 저장합니다(공백으로 시작하는 이름도). 저장이 거절된 입력(예: 1색)이 있으면 "요청 만들기"가 꺼지고, 누르면 진행 중인 저장까지 끝난 뒤 성공했을 때만 넘어갑니다. 붙여 넣은 글에서 색을 읽던 `parseColors`는 쓰는 곳이 없어져 지웠습니다.

> **자세 모음 · 내 자세 · 8방향 요청 (2026-11-05, 사용자: "자세 기능을 좀 더 디벨롭 하면 좋을 것 같음. 각 뼈대에 자세 같은 것들", "프롬프트 뽑아낼 때 8방향 뽑는 기능"; 고른 것: 기준 그림 자세 고르기, 뼈대 종류마다 자세 모음 + 내 자세 저장, 요청문만 8방향):** 자세 모드의 "자세 고르기" 메뉴에 뼈대 종류마다 자세 모음(두 발: 조립 자세 · 서 있기 · 걷기 · 달리기 · 공격 · 웅크리기, 네 발: 조립 자세 · 서 있기 · 걷기 · 달리기)과 "내 자세"(이름 붙여 저장한 자세, 같은 종류 뼈대에 씀)가 있습니다. 고른 자세가 기준 그림(01)의 자세이고, 01 프롬프트가 그 자세를 이름으로 말합니다(조립 자세가 아니면 부위를 나눌 때(새 06·옛 05) 가려진 곳이 늘 수 있다고 알림). 요청 단계에는 파이프라인과 따로 "8방향"이 생겨, 3D 뼈대를 8방향에서 본 참조 그림과 방향마다 프롬프트를 씁니다(`requests/directions.md`, `requests/directions/<방향>.png`). `/make`는 이것을 돌리지 않습니다.

> **3D 한 화면 + 앞·옆·뒤 미리보기 (2026-11-05, 사용자: "image_gen에 붙는 그림도 3d 그래픽처럼 보이는 게 나을 것 같은데 상하좌우로", "지금 너무 세로로 뭐가 많아", 고친 뒤 "3d 제어는 한 화면이고 앞옆위는 2d 미리보기가 나와야 하는 거임 [자유] | [앞/옆/뒤] … 앞옆뒤는 세로로 배치"):** 뼈대 화면은 [3D 화면 하나(3/4에서 시작, 여기서만 고침)] | [앞 · 옆 · 뒤 2D 미리보기를 세로로] | [오른쪽 탭]입니다. 처음엔 3D를 네 칸(옆 · 앞 / 위 · 자유)으로 나눴는데, 사용자가 3D 조작은 한 화면이고 나머지는 미리보기라고 바로잡았습니다(위가 아니라 뒤: 배치를 적은 두 번 다 "앞/옆/뒤"). 옆 미리보기가 곧 image_gen 그림 쪽입니다. 오른쪽은 세로로 쌓던 것을 탭(뼈 목록 · 선택한 뼈 · 체형 · 확인)으로 바꿔 1440×960 창에서 페이지가 스크롤되지 않습니다. 사용자가 고른 대로 image_gen에 실제로 보내는 그림(`skeleton-ref.png`, 칸이 보이는 평평한 그림)은 그대로이고, 확인 탭에서 봅니다.

> **무기 따로 붙이기 (2026-11-05, 사용자: "무기는 별도로 빼고 붙이는 느낌으로 가야할 듯. 색상도 달라야 하고"):** 사람·소인·거인 템플릿에 무기 뼈가 늘 붙어 있어서, 3D 화면에서 앞쪽 손에 선이 하나 더 보였습니다. 이제 템플릿에는 무기가 없고(부위 12개), 뼈대 도구의 "무기 붙이기" 단추로 앞쪽 손에 붙입니다(부위 13개). 같은 단추가 "무기 떼기"로 바뀌어 다시 뗄 수 있고, 둘 다 되돌리기가 됩니다. 무기는 몸과 다른 색입니다: 3D 화면에서는 하늘색, 옆 그림과 `skeleton-ref.png`에서는 파란 선이고, 01 프롬프트가 "파란 선 = 가까운 손의 무기"라고 적습니다. 이미 무기가 있는 저장된 뼈대는 그대로 읽힙니다.

이 문서는 "캐릭터 만들기"를 앱 코드로 어떻게 나눌지 정합니다. 화면 디자인은 캔버스에서 먼저 확인받고, 이 문서의 7절 순서대로 만듭니다.

## 0. 요약

- **뼈대는 저장하는 3D 묶음입니다.** 뼈마다 머리(관절)·꼬리 좌표가 있는 뼈 나무와, 그 위에 얹는 기준 자세를 `spec.json` 안에 저장합니다. 사용자는 관절을 옮기고, 뼈를 더하고 지우고, 이름을 바꾸고, 뼈를 돌려 자세를 잡습니다. 템플릿(사람·소인·거인·네발 동물·빈 뼈대)은 시작 뼈대를 만드는 함수입니다.
- **계산은 한곳에 모읍니다.** 뼈대 편집, 옆 투영, 기준 검사, 요청문 만들기, 진행 상태 해석은 Electron도 파일도 모르는 순수 TypeScript(`app/src/shared/maker/`)입니다. 화면(관절을 끌면 바로 옆 그림이 바뀜)과 메인 프로세스(파일 쓰기)가 같은 코드를 씁니다.
- **3D 화면은 보여 주기만 합니다.** three.js는 화면 파일 하나만 가져옵니다. 그 파일은 "이 관절을 여기로" 같은 요청을 도메인 함수에 넘기고, 돌아온 뼈대를 다시 그립니다.
- **캐릭터의 뼈대 약속은 그대로입니다.** 에이전트는 `skeleton.json`(`rig2d.py` 형식의 2D 뼈대)과 `skeleton-ref.png`를 봅니다. 3D는 앱 안의 일이며, 아이템·프롭·재질·타일셋·맵에는 이 두 파일이 없습니다.
- **파일이 곧 약속입니다.** 앱과 에이전트는 `<game>/art/make/<char>/`의 파일로만 이야기합니다. 파일마다 쓰는 쪽이 하나뿐입니다.
- **저장과 실행은 별개입니다.** 앱은 요청과 결정을 저장하고, 사용자가 실행해야 다음 제작을 합니다. 2026-11-14부터 “실행”은 앱이 설치된 `claude`/`codex` CLI를 자식 프로세스로 띄우는 것(`main/agents/`, 같은 지시·폴더로 만든 인수 배열)이고, 복사한 명령으로 직접 실행해도 됩니다. 확정·고르기·다시 요청 뒤에도 같은 방식으로 이어서 실행합니다.
- **기획에서 바꾼 것 하나:** 확정·다시 기록을 `status.json`에 넣지 않고 `decisions.json`으로 뺍니다. 두 프로그램이 한 파일을 각각 읽고-고치고-쓰면, 한쪽이 쓴 내용을 다른 쪽이 덮어써서 잃을 수 있기 때문입니다. 원자적 쓰기(임시 파일 → 이름 바꾸기)는 파일이 반쯤 써지는 것은 막지만 이 덮어쓰기는 막지 못합니다.
- **넣지 않는 것:** 이벤트 저장(event sourcing), 명령/조회 버스(CQRS), DI 컨테이너, 도메인 이벤트 객체, 되돌리기(undo) 기록. 화면은 "파일이 바뀌었다" 신호를 받고 다시 읽으면 충분합니다.

## 1. 낱말과 경계

### 1-1. DDD 낱말 (이 문서에서 쓰는 뜻)

- **경계(bounded context):** 한 낱말이 늘 같은 뜻으로 쓰이는 코드 구역입니다.
- **공용어(ubiquitous language):** 사용자와 코드가 같은 이름을 쓰는 것입니다. 화면의 "뼈대"는 코드에서도 `Skeleton`입니다.
- **값 객체(value object):** 내용이 같으면 같은 것으로 보는 값입니다. 고치지 않고 새로 만듭니다(예: 좌표 하나).
- **엔티티(entity):** 내용이 바뀌어도 이름표(id)로 같은 것을 가리키는 것입니다(예: "04 단계", 뼈 하나).
- **애그리거트(aggregate):** 함께 바뀌어야 하는 묶음입니다. 바꿀 때는 정해 둔 함수를 거치고, 그 함수가 규칙(불변식)을 지킵니다. 보통 파일 하나와 짝입니다(뼈대는 예외: 1-4).
- **불변식(invariant):** 그 묶음이 언제나 지키는 규칙입니다(예: 뼈 이름은 겹치지 않음).
- **저장소(repository):** 애그리거트를 파일에서 읽고 쓰는 부분입니다.
- **유스케이스(use case):** 사용자가 누르는 버튼 하나에 해당하는 일입니다(예: "요청 저장").

3D 낱말:

- **머리(head)·꼬리(tail):** 뼈의 두 끝입니다. 머리가 관절이고, 뼈는 머리를 중심으로 돕니다.
- **이어짐(connected):** 뼈의 머리가 부모 뼈의 꼬리에 붙어 있다는 표시입니다(팔꿈치처럼).
- **쪽(side):** 옆 그림에서 보는 사람에게 가까운 쪽 `near`, 먼 쪽 `far`, 가운데 `center`입니다.
- **사원수(quaternion):** 3D 회전 하나를 숫자 넷 `[x, y, z, w]`로 적는 방법입니다. 각도 셋보다 돌리는 순서 문제가 없습니다.
- **직교 투영(orthographic projection):** 멀고 가까움에 따라 크기가 바뀌지 않게, 옆에서 똑바로 본 그림입니다.
- **옆 투영:** 자세를 적용한 3D 뼈대를 옆에서 직교 투영한 2D 뼈대입니다. image_gen과 에이전트는 이것만 봅니다.

### 1-2. 경계

이 기능은 **경계 하나("만들기", `maker`)** 안에 모듈 넷을 둡니다. 네 모듈을 따로 경계로 나눌 만큼 낱말 뜻이 갈리지 않습니다. 이웃 경계는 둘입니다.

```text
          [에셋 검사 (기존 assets)]
                   ▲ (나중: 동작이 생기면 게임용 줄을 characterDir에 써서 기존 목록에 나타남)
                   │
[만들기 maker] ── 뼈대 → 기준 → 요청 → 제작 ──(파일 약속)──▶ [Claude Code / Codex]
                                           ◀── status.json, 단계 폴더 ──
```

- **에이전트:** 앱 밖입니다. 서로의 코드를 모르고 4절의 파일 형식만 압니다. 3D 뼈대는 모르고 옆 투영(`skeleton.json`)만 압니다.
- **에셋 검사:** 결과물(`<characterDir>/<char>/<motion>.png`)은 기존 에셋 탭이 그대로 검사합니다. 만들기 쪽은 에셋 검사 코드를 부르지 않습니다.

### 1-3. 공용어

| 화면 낱말 | 코드 이름 | 종류 | 저장 |
|---|---|---|---|
| 뼈대 템플릿 (사람·소인·거인·네발 동물·빈 뼈대) | `TemplateId`, `generateSkeleton` | 참고 데이터 + 만드는 함수 | 코드 안 상수 |
| 뼈대 (3D 뼈 나무 + 기준 자세) | `Skeleton` | **애그리거트** | `spec.json`의 `skeleton` |
| 뼈 | `Bone` (`head`, `tail`, `side`, `group`, `radius`, `partOf`) | 엔티티 (id = 이름) | 위와 같음 |
| 살 (뼈 둘레의 반투명 두께) | `Bone.radius` | 값 | 위와 같음 |
| 부위 (뼈 여럿이 한 조각, 목 → 머리) | `Bone.partOf`, `Slot.bones` | 값 | 위와 같음, `skeleton.json`의 `part`·`bones` |
| 몸 종류 (두 발, 네발, 자유) | `BodyKind` | 값 | 위와 같음 |
| 기준 자세 | `Pose` (뼈 이름 → 회전) | 값 객체 | 위와 같음 |
| 자세 모음 (조립 자세, 서 있기, 걷기, 달리기, 공격, 웅크리기) | `PosePreset`, `POSE_PRESETS`, `applyPosePreset`, `matchingPosePreset` | 값 | 계산해서 `pose`에 씀 |
| 내 자세 (이름 붙여 저장한 자세) | `PoseFile` | 값 객체 | `_presets/poses/pose_<hash>.json` |
| 8방향 요청 | `DIRECTIONS`, `directionPrompt`, `turnedSkeleton` | 값 | `requests/directions.md`, `requests/directions/<방향>.png` |
| 체형 (키, 머리 크기, 팔 …) | `BodySlider` | 값, 계산 결과 (편집 도구) | 저장 안 함 |
| 구조 / 자세 (편집 모드) | `EditMode` | 화면 상태 | 저장 안 함 |
| 옆 투영 (image_gen·에이전트가 보는 2D 뼈대) | `SideSkeleton` (`SideBone`, `IkChain`, `Slot`) | 값 객체, 계산 결과 | `skeleton.json` |
| 참조 그림 (살 + 뼈 + 관절) | `ReferenceFigure` (`referencePixels`) | 값 객체 | `skeleton-ref.png` |
| 내 뼈대 (저장한 3D 뼈대 전체) | `SkeletonPreset` | 값 객체 | `_presets/<name>.json` |
| 종류·종류별 설정 | `AssetKind`와 종류별 설정 타입 | 값 | `spec.json`의 `kind`와 종류별 키(`item`, `prop`, `material`, `tileset`, `wall`, `map`) |
| 기준 | `SpecFile` (종류별 명세의 합집합) | **애그리거트** | `spec.json` |
| 사용자 단계 | `StageId`, `MakerStage`, `KIND_USER_STAGES` | 계산 결과 + 대응표 | 저장 안 함. 사용자 단계와 내부 단계의 대응은 4-4절 |
| 내부 단계 | `StepId`, `StepDef`, `KIND_STEPS` | 참고 데이터 | `requests/manifest.json`의 순서. 일반 맵은 3단계, 방 편집기에서 시작한 맵은 `05-map`만 있음 |
| 확인 지점 | `gate` (`StepDef`의 속성) | 값 | – |
| 요청문, 요청 묶음 | `StepRequest`, `RequestSet` | 값 객체, 계산 결과 | `requests/` |
| 만들기 작업 | `MakeJob` | **애그리거트** (두 파일을 합쳐 읽음) | `status.json` + `decisions.json` |
| 단계 상태 | `StepRecord` | 엔티티 (id = `StepId`) | `status.json` |
| 확정 / 다시 / 고르기 / 위치·칸 수정 | `Decision` (`confirm`/`redo`/`pick`/`fix`) | 엔티티 (id = `d1`, `d2` …) | `decisions.json` |
| 게임에 넣은 기록 (같은 이름의 다른 등록 에셋과 구분) | `registerMake`, `registeredFromMake` | 제작 ID, 등록 ID, 게임 기준 `dir`, 성공 세대, 파일별 해시 | 미완료 작업을 먼저 확인한 뒤 `registered-v2.json`과 게임 폴더의 `.workbench-registration`을 확인. 기존 `registered.json`은 v1 호환용. [등록 기록](design/registration/ownership.md#31-기록-위치와-판독-순서) |

파일 상태: 대기 `pending`, 진행 중 `running`, 확인 필요 `needs_review`, 완료 `done`, 실패 `failed`. 화면 배지는 이 상태와 저장·결정·시각을 합쳐 계산합니다(4-4).

### 1-4. 애그리거트와 불변식

TypeScript에서는 클래스를 쓰지 않습니다. 읽기 전용 객체(`Readonly`)와, 그것을 받아 새 값 또는 문제 목록을 돌려주는 함수로 씁니다. 바꾸는 함수는 모두 같은 꼴입니다. 거절하면 받은 값은 그대로이고 문제 목록만 돌아옵니다.

```ts
export interface Problem { field: string; message: string }   // message는 화면에 그대로 보이는 한국어
export type Result<T> = { ok: true; value: T } | { ok: false; problems: Problem[] }
```

**`Skeleton` (뼈대)** — 3D 뼈 나무와 기준 자세입니다. 바꾸는 길은 아래 함수뿐이고, 모두 `(skeleton, …) → Result<Skeleton>` 꼴입니다(`shared/maker/skeleton3d.ts`).

| 함수 | 하는 일 |
|---|---|
| `moveJoint(sk, bone, end, to, symmetric)` | 관절(`head` 또는 `tail`) 하나를 3D로 옮김. 그 관절에 이어진 뼈 끝도 같이 옮김. `symmetric`이면 거울 짝 관절을 `[x, y, −z]`로 옮김 |
| `addBone(sk, parent, name?)` | 자식 뼈를 부모 꼬리에 이어 붙임 |
| `removeBone(sk, bone)` | 뼈를 지우고 자식은 그 부모에 다시 붙임 |
| `renameBone(sk, bone, name)` | 이름을 바꾸고 자식의 `parent`, 자세의 키도 바꿈 |
| `setBoneMeta(sk, bone, { group?, side?, connected?, radius?, partOf? })` | 묶음, 쪽, 이어짐, 살 두께, 붙을 부위를 바꿈 |
| `setParent(sk, bone, parent)` | 뼈(와 그 아래)를 다른 뼈에 매닮. 머리는 그대로, 이어짐은 끔 |
| `mirrorChain(sk, bone)` | 가까운 쪽(`near`) 사슬을 먼 쪽으로 복사(z 뒤집기, 무기는 빼고) |
| `attachWeapon(sk)` / `detachWeapon(sk)` | 앞쪽 손에 `weapon` 뼈를 붙임 / 무기 묶음 뼈를 그 아래와 함께 뗌 (3-4) |
| `rotateBone(sk, bone, q)` / `resetPose(sk, bone \| null)` | 기준 자세에서 뼈를 머리 둘레로 돌림 / 뼈 하나 또는 모두 되돌림 |
| `applyPosePreset(sk, preset)` | 자세 전체를 그 몸 종류의 자세 모음 하나로 바꾸고(없는 자세면 거절), 가장 낮은 발이 다시 땅에 닿게 전체를 위아래로 옮김 (3-5) |
| `matchingPosePreset(sk)` / `applySavedPose(sk, body, pose)` | 지금 자세에 가장 가까운 자세 모음(뼈마다 25° 안, 없으면 null) / 내 자세를 같은 이름 뼈에 씀(다른 몸 종류, 맞는 뼈가 없으면 거절) |
| `aimBone(sk, bone, target)` | 뼈 꼬리가 `target`을 가리키게 돌림(길이 그대로, 자손이 따라 돔) |
| `reachTo(sk, lowerBone, target)` | 두 뼈 사슬(부모 + `lowerBone`)을 돌려 `lowerBone` 꼬리가 `target`에 닿게 함(닿는 데까지). 가운데 관절은 지금 굽은 쪽 |
| `scaleHeight(sk, factor)` | 키: 원점(골반 아래 땅) 둘레로 전체 크기와 살 두께를 바꿈 |
| `scaleGroup(sk, slider, factor)` | 체형: 그 슬라이더가 가리키는 뼈들의 길이만 바꿈. `flesh`(살)는 모든 뼈의 살 두께 |
| `validateSkeleton(sk)` | 아래 불변식과 옆 투영 검사(3-7절)를 한 번에 돌려 줌 |

| 불변식 | 지키는 함수 |
|---|---|
| 뼈 이름은 `^[a-z][a-z0-9_]*$`(1–32자)이고 겹치지 않음 | `addBone`, `renameBone`, `mirrorChain`, `parseSpec` |
| 맨 위 뼈(`parent: null`)는 하나. 부모가 자식보다 먼저 나옴(그래서 고리가 생길 수 없음) | `addBone`, `removeBone`(맨 위 뼈는 지우지 않음), `setParent`(자기 아래 뼈는 부모로 거절, 사슬을 새 부모 바로 뒤로 옮김), `parseSpec` |
| 모든 뼈 길이(머리–꼬리 거리) ≥ 1px | `moveJoint`, `addBone`, `scaleHeight`, `scaleGroup` |
| 뼈는 64개 이하 | `addBone`, `mirrorChain` |
| `connected`인 뼈의 머리 = 부모의 꼬리 | `moveJoint`(붙은 쪽을 같이 옮김), `setBoneMeta`(켜면 머리를 부모 꼬리로 붙임), `removeBone`(새 부모 꼬리와 다르면 끔) |
| 자세는 있는 뼈 이름에만 있고, 회전은 길이 1인 사원수 | `rotateBone`, `resetPose`, `renameBone`, `removeBone` |
| 살 두께 `radius`는 0–64px | `setBoneMeta`, `scaleHeight`, `scaleGroup`, `parseSpec` |
| `partOf`는 자기 자신이 아닌 있는 뼈이고, 그 뼈의 `partOf`는 null(한 단계만 붙음) | `setBoneMeta`, `renameBone`(이름을 따라 바꿈), `removeBone`(지운 뼈에 붙었던 뼈는 null), `mirrorChain`(복사한 사슬 안의 짝으로), `parseSpec` |
| 좌표는 소수 둘째 자리, 회전은 여섯째 자리까지 맞춤. 같은 편집 → 같은 JSON | 모든 편집 함수(`vec3.ts`의 `round2`, `roundQuat`) |

`validateSkeleton`은 문제를 세 갈래로 돌려줍니다. 불변식이 깨지면 `broken`(저장 거절), 옆 투영이 그림으로 쓸 수 없으면 `notReady`(뼈대 화면의 "다음", 단계 줄의 "2 기준"·"3 요청", "요청 저장"을 막음), 알려 주기만 하면 `warnings`입니다. 편집 중에는 캔버스 밖으로 잠깐 나가도 저장되도록, 투영 검사는 저장을 막지 않습니다.

**`CharacterSpec` (기준)** — 뼈대와 사용자가 정한 기준을 한 파일(`spec.json`)에 둡니다.

뼈대는 따로 파일을 만들지 않고 `spec.json` 안(`skeleton`)에 넣습니다. 둘 다 앱만 쓰므로 "한 파일 한 쓰는 쪽" 규칙은 어느 쪽이든 지켜지는데, 같이 두면 보낼 때 찍는 `specSha256` 하나가 뼈대 변경까지 잡아 manifest 형식을 바꾸지 않아도 되고, "격자가 캔버스를 따라감" 규칙도 파일 하나 쓰기로 끝나기 때문입니다. 그래서 뼈대는 자기 규칙을 자기 함수로 지키는 애그리거트이지만 저장은 기준 파일 안에서 하고, `CharacterSpec`은 `replaceSkeleton`으로만 뼈대를 바꿉니다.

**`ItemSpec` (아이템 기준)** — 공통 기준에 `kind: 'item'`, `item: { size, held }`를 둡니다. `size`는 16·24·32·48 중 하나, `held`는 참·거짓입니다. 기본 격자는 크기×크기이며, `replaceItem`은 격자가 옛 기본값일 때만 새 크기를 따라 바꿉니다. 사용자가 따로 고친 격자는 유지합니다. `SPEC_PARSERS`가 종류별 파일을 검사하며, `kind` 누락은 캐릭터로 읽고 누락 상태를 보존합니다. 새 캐릭터만 명시적인 `kind: 'character'`를 씁니다.

| 불변식 | 지키는 함수 |
|---|---|
| 에셋 이름은 `^[a-z][a-z0-9_]{1,31}$` (종류가 달라도 폴더 이름이 겹치지 않음) | `newSpec` |
| 뼈대에 `broken`이 없음 | `newSpec`, `replaceSkeleton`, `parseSpec` |
| 격자가 옛 캔버스와 같았으면(기본값) 뼈대를 바꿀 때 새 캔버스를 따라감 | `replaceSkeleton` |
| 팔레트 2–64색, 모두 `#rrggbb`, 격자 칸 16–256 | `setCriteria` |
| 요청 저장 전 필수: 설명 한 줄 이상, 팔레트 있음. 캐릭터만 뼈대에 `notReady`가 없어야 함 | `sendProblems` (요청 저장 버튼을 막음) |
| 에이전트가 시작한 뒤(`status.json`이 생긴 뒤)에는 크기·뼈대·기준을 바꾸지 않음 | 유스케이스 `saveSpec` (두 애그리거트에 걸친 규칙이라 유스케이스가 지킴) |

**`SideSkeleton` (옆 투영, 계산 결과)** — 애그리거트가 아니라 `projectSide(skeleton)`의 결과입니다. 이 함수가 지키는 것:

- 같은 입력이면 같은 출력입니다. 난수, 시각이 없고, 픽셀은 `roundHalfUp`으로만 맞춥니다.
- 부모가 자식보다 먼저 나옵니다(`rig2d.py` 규칙). 뼈 이름은 3D 뼈대와 같습니다.
- 슬롯은 먼 쪽이 먼저(뒤), 가까운 쪽이 나중(앞)입니다.
- IK 사슬의 두 뼈는 이어진 부모-자식이고, `end`는 아래 뼈 꼬리의 픽셀입니다.

**`MakeJob` (만들기 작업)** — `status.json`(에이전트가 씀)과 `decisions.json`(앱이 씀)을 합쳐 읽은 것입니다. 앱이 바꿀 수 있는 것은 결정 추가뿐입니다.

| 불변식 | 지키는 함수 |
|---|---|
| 확정(`confirm`)은 확인 지점 단계이고 상태가 `needs_review`이며 입력 변경 검사가 실패하지 않았을 때만. 새 관절·부위 단계는 앞 단계도 모두 끝나야 함 | `confirmGate` |
| 다시(`redo`)는 이유가 비어 있지 않음(앞뒤 공백 제거 후 1–200자), 상태가 `needs_review`/`done`/`failed`일 때만 | `requestRedo` |
| 뼈대 고치기(2026-11-22): 시작 뒤 뼈대를 바꾸면 첫 단계(디자인)의 `redo`에 `skeletonChange.specSha256`(새 `spec.json` 지문)을 싣습니다. 캐릭터만, 시작한 뒤에만, 작업 중인 단계·처리 안 된 결정이 없을 때만. 이유는 선택(비면 "뼈대를 고쳤습니다."). 앱은 먼저 `spec.json`·`skeleton.json`·`skeleton-ref.png`·요청을 새로 쓰고, `status.py`는 이 결정이 처리되기 전까지만 바뀐 요청(manifest)을 받아들여 디자인부터 다시 합니다. 그 앞의 관절 추가·삭제(`bones`)는 새 뼈대에 다시 적용하지 않습니다 | `skeletonChangeRefusal`, `requestSkeletonChange`, 유스케이스 `changeSkeleton` |
| 고르기(`pick`)는 그 단계가 내놓은 후보 중 하나 | `pickCandidate` |
| 위치·칸 수정(`fix`)은 새 관절·부위·아이템·프롭·재질·타일셋 마무리·맵 배치 초안 단계의 `needs_review`에서만. 좌표는 캔버스 안 정수이며, 관절·IK 끝·말단 끝·부위 이름이 실제로 있어야 함. 자료는 `joints`, `cells`·`part`, `grip`, `anchor`·`collision`, `edges`, `tiles`, 맵의 `terrain`·`props` 중 해당 단계의 필드만 허용. 재질의 `edges`는 선택한 반복 방향의 경계 이름만, 타일셋의 `tiles`는 경계 방식의 실제 인덱스만 허용. `grip`은 손에 드는 아이템만 허용. 이유는 생략 가능하고 적으면 공백 제거 후 200자 이하 | `requestFix`, 유스케이스의 `fixProblem` |
| 작업 전체에 아직 처리되지 않은 결정은 하나뿐 (새 결정은 거절. 먼저 에이전트를 이어서 실행해야 함). 에이전트는 쌓인 결정을 id 순서로 다시 따져 보지 않고 처리하므로, 02 다시 + 04 확정 같은 묶음을 막음 | 네 함수 공통 |
| 결정은 지우거나 고치지 않고 덧붙이기만 함. id는 `d` + (지금까지 수 + 1) | `appendDecision` |
| 에이전트가 단계 순서를 어기면 화면에 "기록이 이상합니다"를 보이고 버튼을 막음. 다시 요청 횟수에 따른 예외는 없음 | `mergeJob` |

## 2. 층과 폴더

### 2-1. 네 층

- **도메인:** 위 규칙과 계산. 순수 TS. `electron`, `node:*`, `react`, `pngjs`, `three`를 가져오지 않습니다. 3D 계산은 작은 벡터·사원수 함수(`vec3.ts`)로 합니다. 화면과 메인이 함께 씁니다.
- **애플리케이션:** 버튼 하나 = 함수 하나. 파일을 읽고 → 도메인 함수를 부르고 → 파일을 씁니다. 파일 읽기·쓰기는 `MakeStore` 인터페이스로만 합니다.
- **인프라:** 실제 파일 읽기·쓰기, PNG 만들기, 파일 지켜보기.
- **표현:** IPC 핸들러와 React 화면. 3D 화면(three.js)도 여기입니다.

### 2-2. 폴더

```text
app/src/
  shared/maker/                 도메인 (순수 TS, 화면·메인 공용)
    result.ts                   Problem, Result
    vec3.ts                     Vec3, Quat: add, sub, scale, length, lerp, quatFromAxisAngle, quatFromEulerDeg,
                                eulerDegFromQuat, quatConj, quatMul, quatNormalize, quatBetween, rotate, cross,
                                normalize, round2, roundQuat, roundHalfUp
    skeleton3d.ts               Skeleton, Bone, Pose, BodySlider, PosePreset: moveJoint, addBone, removeBone,
                                renameBone, setBoneMeta, setParent, mirrorChain, rotateBone, resetPose,
                                applyPosePreset, aimBone, reachTo, scaleHeight, scaleGroup, bodySliders,
                                defaultRadius, withBoneDefaults, validateSkeleton
    templates.ts                TemplateId, 카탈로그 5종(빈 뼈대 포함), generateSkeleton(id) → Skeleton
    projection.ts               SideSkeleton, SideBone, IkChain, Slot: worldTurns, posedBones, projectSide(skeleton),
                                groundGap, partNames (skeleton3d가 이 파일을 쓰고, 이 파일은 skeleton3d의 타입만 씀)
    stickFigure.ts              referencePixels(side) → {width, height, pixels} (참조 그림, 3-6의 7), REF_COLORS
    kinds.ts                    AssetKind, ASSET_KINDS, ItemSize, CameraView, _game.json
    spec.ts                     CharacterSpec, ItemSpec, newSpec, replaceSkeleton, replaceItem, setCriteria, sendProblems
    steps.ts                    KIND_STEPS (캐릭터 6·아이템 5), LEGACY_STEPS (옛 캐릭터 5), 확인 지점, 결과 폴더
    requests.ts                 buildRequests(spec, side, steps?, cameraView?) → RequestSet, 종류별 요청·01 프롬프트 등록표
    job.ts                      MakeJob, mergeJob, confirmGate, requestRedo, requestFix, pickCandidate, nextHint
    stages.ts                   사용자 단계 ↔ 내부 단계 대응, makerStages(job, now), currentStage, stageTask, 상태 문구
    review.ts                   관절 맞춤 읽기·선 계산, 칸 칠하기 보간, 수정 좌표·부위 검사
    partReview.ts               부위 순서·색, rig/checks 읽기, 관절 중심 회전과 부모를 따르는 부위 변환
    files.ts                    4절의 파일 형식(interface)과 parse*/to* 함수 (unknown → 형식 또는 Problem)
  main/maker/
    usecases.ts                 애플리케이션: createCharacter, saveSkeleton, saveItem, saveCriteria, previewRequests,
                                sendToAgent, confirmGate, requestRedo, requestFix, pickCandidate, readProgress,
                                getMake, listMakes, listPresets, savePreset
    store.ts                    인프라: MakeStore를 파일로 구현 (workbench.ts의 writeJsonAtomic 사용)
    stickFigurePng.ts           인프라: 픽셀 목록 → PNG (pngjs, 흰 바탕)
    palette.ts                  인프라: readPaletteFile(gamePath, file) — 팔레트 파일 읽기, importPaletteFile(gamePath, picked)
                                — 파일 창에서 고른 파일(게임 폴더 밖이면 palettes/에 복사) 읽기
    ipc.ts                      표현: registerMakerIpc — 실제 store를 만들어 유스케이스에 넘김
    commands.ts                 Claude Code·Codex 실행 명령 (경로를 셸 인자 하나씩 인용)
  main/watch.ts                 (기존) 대상에 art/make 추가, scope 'maker'
  shared/ipc.ts, shared/types.ts, preload/index.ts   (기존) maker* 메서드와 'maker' scope
  renderer/assets/home/         표현: 에셋 메뉴 화면 (2026-11-15부터 옛 단계 탭 화면 대신)
    AssetsMenu.tsx              에셋 목록 → 새 에셋 · 에셋 한 장 · 등록 에셋 전환
    AssetsHome.tsx              에셋 목록: 내 차례·작업 중·멈춤·작성 중 구획, 이름 검색, 종류 칩
    NewAsset.tsx                새 에셋 한 화면: 종류·이름·설명·몸의 뼈대(템플릿 카드 + 내 뼈대)·종류별 값·그림체와 색,
                                여러 개 한꺼번에, 요청문 보기, 만들기 시작(요청 저장 + 실행). 초안은 이어서 만들기
    DetailSettings.tsx          자세히 정하기(접힘): 종류별 설정 편집기, 기준 전체, 게임 시점·한 칸 크기.
                                편집기와 기준의 저장은 한 줄로 돌고, 만들기 시작·요청문 보기는 그 저장이 끝난 뒤에 진행
    AssetPage.tsx               에셋 한 장: 단계 알약, 지금 상태(실행 상자), Progress, 확정 전이면 자세히 정하기
  renderer/assets/maker/        표현: 제작 부품 (에셋 메뉴 화면이 씀)
    kindScreens.tsx             KIND_SCREENS: 첫 탭·설정 화면·기준 왼쪽 사실·준비 검사·목록 요약
    ItemSetup.tsx               아이템 이름·크기·손에 드는지, 1 크기 화면
    SkeletonEditor.tsx          뼈대 편집 화면: 모드(구조·자세), 3D 화면 + 앞·옆·뒤 미리보기, 오른쪽 탭(뼈 목록, 고른 뼈의 숫자 칸,
                                체형 슬라이더, 확인: 문제 목록과 옆 그림). skeleton3d 함수를 직접 부르고, 손을 뗄 때 저장
    SkeletonViewport.tsx        3D 화면, 또는 미리보기 한 칸(preview). three를 가져오는 유일한 파일 (3-8절)
    StickCanvas.tsx             참조 그림 캔버스 (옆 그림, 카드 미리보기, 흰 바탕)
    CriteriaForm.tsx            기준
    KindPicker.tsx              게임 시점·한 칸 크기 (자세히 정하기 안)
    MakerActions.tsx            에셋 관리: Aseprite, 이름 변경, 삭제(에이전트가 작업·대기 중이면 거절), 파일 위치
    RequestPreview.tsx          단계별 요청문 + 요청 저장·다시 저장 + 두 실행 명령
    RunPanel.tsx                공용 실행하기 패널과 복사 버튼 (Claude Code / Codex)
    Progress.tsx                사용자 단계·상태·지금 할 일, 큰 결과 그림, 확정·다시·고르기, 자세히
    ReviewCanvas.tsx            기준 그림 위 관절 끌기·방향키 이동, 부위 칸 칠하기 (화면 상태만 바꿈)
    PartReview.tsx              레이어·부위 JSON 읽기, 부위를 밝게 보여 주는 큰 그림, 부위 목록·배정 의심, 자세히의 회전 점검
    stageCamera.ts              관절·부위 그림의 확대(휠)·이동(끌기)·맞춤 카메라
    FinalOutput.tsx             FINAL_OUTPUTS: 캐릭터 최종 보기 / 아이템 1·2·4배 밝고 어두운 보기·잡는 점
    maker.css
```

에셋 메뉴(`AssetsMenu.tsx`)는 에셋 목록에서 새 에셋, 만드는 중인 에셋 한 장(`AssetPage`), 등록 에셋(`AssetsTab.tsx`)으로 갑니다. 요청을 아직 보내지 않은 초안은 새 에셋 화면에서 이어서 만듭니다. 기존 화면 부품(`renderer/ui`)을 그대로 씁니다.

**의존성:** `app/package.json`에 `three` `0.187.0`과 `@types/three` `0.187.0`을 다른 것처럼 정확한 버전으로 더합니다. `react`처럼 화면 묶음에 들어가는 것이므로 `devDependencies`에 둡니다. 컨트롤은 `three/addons/controls/OrbitControls.js`, `three/addons/controls/TransformControls.js`에서 가져옵니다.

**IPC 바뀌는 것 (메서드 이름은 그대로):**

```ts
makerCreate(gameId, char, start: SpecStart)          // template | preset | { kind: 'item'; item: ItemSettings } | { kind: 'prop'; prop: PropSettings }
makerSaveSkeleton(gameId, char, skeleton: Skeleton)  // 뼈대 전체. 메인이 parse + validateSkeleton(broken)으로 다시 확인
makerSaveItem(gameId, char, item: ItemSettings)       // 옛 호환 진입
makerSaveSetup(gameId, char, setup: AssetSetup)      // 종류에 맞는 설정만 저장
makerSaveGameSettings(gameId, view: CameraView, tileSize?: number): Result<void> // 게임 시점·선택 칸 크기
makerSavePreset(gameId, { name, label, skeleton })   // 3D 뼈대 전체
makerPresets(gameId): PresetView[]                   // { name, label, body, skeleton, problems }
MakerView.spec: SpecFile                              // kind로 좁혀 읽는 합집합
MakerView.skeleton: SideSkeleton | null              // 캐릭터 옆 투영. 아이템·프롭·재질·타일셋·맵은 null, 3D는 캐릭터 spec.skeleton
MakerView.command: string                            // 기존 Claude Code 명령, 호환 유지
MakerView.runCommands: { claude: string; codex: string }
                                                     // makerGet의 IPC 핸들러가 채움. 유스케이스는 저장소 경로를 모름
makerFix(gameId, char, step, edits: FixEdits, reason: string): Result<void>
                                                     // 관절 위치·부위 칸·아이템 잡는 점·프롭 위치/영역 수정 결정만 추가
makerJson(gameId, char, relPath): unknown              // 캐릭터 폴더 안 .json만 읽음. 경로·실제 링크 목적지 검사, 실패 시 null

// MakeStore.readPalette는 게임 폴더 안의 .gpl(이름이 transparent인 줄은 뺌) 또는 #rrggbb 글 파일을 읽음.
// 기준의 팔레트 파일을 이렇게 읽을 수 없으면 요청 저장이 막힘.
// 이때 "팔레트 파일(<경로>): … 경로를 고치거나 비웁니다."라고 안내함.

makerPickPalette(gameId): { ok: true; file; colors; copied } | { ok: false; message } | null
                                                     // 파일 창(.gpl, .hex, .txt). null = 취소. file은 게임 폴더 기준 경로
                                                     // (밖에서 고르면 palettes/<이름>: 새로 복사했으면 copied: true,
                                                     //  같은 파일이 이미 있어 그것을 쓰면 false)
addGame(): { game: GameView } | { problem: string } | null   // null = 취소. project.godot 없는 폴더는
                                                     // problem 'Godot 게임 폴더가 아닙니다 (project.godot 없음).'
```

### 2-3. 의존 방향

```text
renderer/assets/maker ──▶ shared/maker ◀── main/maker/usecases ◀── main/maker/ipc
   │ (SkeletonViewport만)        ▲                    ▲                    │
   ▼                             └──── main/maker/store, stickFigurePng ◀──┘ (ipc.ts가 조립)
 three
```

- `shared/maker/*`는 `shared/maker/*`만 가져옵니다. 단위 테스트 하나가 이 폴더의 `import` 줄을 읽어 확인합니다.
- `three`(와 `three/addons/*`)는 `renderer/assets/maker/SkeletonViewport.tsx`만 가져옵니다. 같은 테스트가 `app/src` 전체에서 확인합니다.
- `usecases.ts`는 `shared/maker`와 자기 파일 안의 `MakeStore` 인터페이스만 압니다. `electron`, `node:fs`를 가져오지 않습니다.
- `store.ts`는 도메인의 파일 형식과 `node:fs`, `workbench.ts`를 씁니다.
- 화면은 `main/`을 가져오지 않습니다(지금과 같음). 메인과는 `window.wb`로만 이야기합니다.

`MakeStore` 인터페이스를 두는 이유는 한 줄입니다: 유스케이스 테스트가 디스크 없이 "앱이 앱 쪽 파일만 썼는가"를 기록해 확인할 수 있어서입니다. 구현은 파일 하나뿐입니다. P2a에서는 결과의 관절·부위 정보를 읽는 `readJson`을 더합니다.

```ts
// main/maker/usecases.ts
export interface MakeStore {
  listChars(): string[]
  readSpec(char: string): SpecFile | null
  writeSpec(char: string, spec: SpecFile): void
  specSha256(char: string): string
  writeSkeleton(char: string, skeleton: SkeletonFile, ref: ReferenceFigure, scale: number): void
  readManifest(char: string): ManifestFile | null
  writeRequests(char: string, manifest: ManifestFile, markdown: Record<string, string>): void
  readStatus(char: string): StatusFile | null       // 없으면 null, 형식이 틀리면 Problem을 던짐
  readDecisions(char: string): DecisionsFile
  writeDecisions(char: string, file: DecisionsFile): void
  listPresets(): PresetFile[]
  writePreset(preset: PresetFile): void
  readImage(char: string, relPath: string): string | null  // data URL (기존 에셋 탭과 같은 방식)
  readJson(char: string, relPath: string): unknown  // .json만, 폴더 밖·밖으로 향하는 링크 거절
}
```

## 3. 뼈대

### 3-1. 좌표

- 단위는 목표 픽셀(그림의 논리 픽셀 한 칸 = 1)입니다.
- 원점은 골반 아래 땅입니다. `+x`는 앞(옆 그림에서 캐릭터가 보는 오른쪽), `+y`는 위, `+z`는 보는 사람 쪽(가까운 쪽)입니다. 땅은 `y = 0`입니다.
- 뼈는 부모가 먼저 나오고, 머리(관절, 도는 점)와 꼬리 좌표를 가집니다. 저장하는 좌표는 "구조" 좌표(자세를 적용하기 전)입니다.

### 3-2. 템플릿은 시작 뼈대를 만드는 함수

```ts
export type TemplateId = 'human' | 'small' | 'giant' | 'quadruped' | 'empty'
export type BodyKind = 'biped' | 'quadruped' | 'custom'
export interface TemplateCard { id: TemplateId; label: string; line: string; body: BodyKind }
export function generateSkeleton(id: TemplateId): Skeleton
```

- 템플릿은 뼈대를 한 번 만들고 끝입니다. 템플릿 id와 비율은 저장하지 않습니다(`from.template`은 "어디서 시작했나" 표시용). 그래서 템플릿 숫자를 나중에 고쳐도 이미 만든 캐릭터는 바뀌지 않습니다.
- 사람·소인·거인은 같은 두 발 생성 함수에 아래 비율만 다르게 넣습니다. 네발 동물은 네발 생성 함수를 씁니다. 빈 뼈대는 뼈 하나입니다.
- 만든 뼈대의 기준 자세는 **조립 자세**(3-5)입니다. 옆 그림에서 가까운 쪽과 먼 쪽 팔다리가 벌어져 몸통과 겹치지 않습니다. 살 두께는 아래 묶음별 기본값입니다.
- 모든 템플릿이 만든 뼈대는 `validateSkeleton`에서 문제가 하나도 없어야 합니다(테스트).

**두 발 비율 (키 대비, 생성할 때 한 번만 씀):**

| 값 | 뜻 | 사람 | 소인 | 거인 |
|---|---|---|---|---|
| `height` | 키(px) | 64 | 48 | 96 |
| `head` | 머리 높이 | 0.14 | 0.30 | 0.11 |
| `neck` | 목 | 0.04 | 0.02 | 0.03 |
| `torso` | 몸통(엉덩이–어깨) | 0.35 | 0.38 | 0.37 |
| `thighShare` | 다리 중 허벅지 몫 | 0.52 | 0.5 | 0.52 |
| `shoulder` | 어깨 폭 | 0.24 | 0.26 | 0.34 |
| `hip` | 엉덩이 폭 | 0.16 | 0.18 | 0.20 |
| `upperArm`, `foreArm` | 위팔, 아래팔 | 0.17, 0.15 | 0.20, 0.18 | 0.20, 0.18 |
| `foot` | 발 길이 | 0.10 | 0.12 | 0.10 |

다리 길이는 나머지(1 − 머리 − 목 − 몸통)이고, 발목은 땅에서 발 길이의 40% 위입니다. 어깨 반폭 `sw = roundHalfUp(shoulder × 키 / 2)`, 엉덩이 반폭 `hw = roundHalfUp(hip × 키 / 2)`입니다.

**두 발 뼈 (`body: 'biped'`):**

| 뼈 | 부모 | 이어짐 | 묶음 | 쪽 | 부위 (`partOf`) | 머리 → 꼬리 |
|---|---|---|---|---|---|---|
| `root` | – | – | `torso` | center | `torso` | 엉덩이 가운데 `(0, 엉덩이, 0)` → 위로 키의 10% (골반. 살 0: 몸통 살이 엉덩이 관절에서 끝나 허벅지가 그 아래로 나옴) |
| `torso` | `root` | ✓ | `torso` | center | – | → 어깨 높이 `(0, 어깨, 0)` |
| `neck` | `torso` | ✓ | `neck` | center | `head` | → 머리 아래 |
| `head` | `neck` | ✓ | `head` | center | – | → 정수리 `(0, 키, 0)` |
| `shoulder_far`, `shoulder_near` | `torso` | ✓ | `torso` | far, near | `torso` | 어깨 높이의 척추 `(0, 어깨, 0)` → 어깨 끝 `(0, 어깨, −sw)` / `+sw`. 살 0 |
| `arm_<쪽>_up`, `arm_<쪽>_lo` | `shoulder_<쪽>`, `arm_<쪽>_up` | ✓, ✓ | `arm` | 쪽 | – | 어깨 끝 → 팔꿈치 → 손목 |
| (`weapon`) | `arm_near_lo` | ✓ | `weapon` | near | – | 템플릿에는 없음. "무기 붙이기"(`attachWeapon`, 3-4)가 붙임: 손목 → 앞으로 키의 10%, z = 손 + 2 (손보다 조금 앞). 살 0 |
| `hip_far`, `hip_near` | `root` | – | `torso` | far, near | `torso` | 엉덩이 가운데 `(0, 엉덩이, 0)` → 엉덩이 끝 `(0, 엉덩이, −hw)` / `+hw`. 살 0 |
| `leg_<쪽>_up`, `leg_<쪽>_lo`, `foot_<쪽>` | `hip_<쪽>`, 앞 뼈, 앞 뼈 | ✓, ✓, ✓ | `leg`, `leg`, `foot` | 쪽 | – | 엉덩이 끝 → 무릎 → 발목 → 발끝 `(발 길이, 0, ∓hw)` |

먼 쪽(`far`)은 z가 −, 가까운 쪽(`near`)은 +입니다. 이름은 `examples/part-lab/skel/sk_sword/rig.json`과 같고, `sword` 대신 `weapon`, 그리고 `neck`과 어깨·엉덩이 뼈가 더해집니다. 어깨·엉덩이 뼈(띠뼈)는 팔다리를 척추에 잇는 뼈입니다. 옆에서 보면 z 방향이라 길이가 0이지만, 몸통에 붙으므로(`partOf`) 괜찮습니다(3-7). 어깨는 몸통 꼬리에 이어지고, 엉덩이는 골반 머리에서 나오므로 이어짐이 아닙니다.

부위는 12개입니다: `head`(+ `neck`), `torso`(+ `root`, 어깨·엉덩이 넷), `arm_far_up`, `arm_far_lo`, `arm_near_up`, `arm_near_lo`, `leg_far_up`, `leg_far_lo`, `leg_near_up`, `leg_near_lo`, `foot_far`, `foot_near`. 무기를 붙이면 `weapon`이 더해져 13개입니다.

**살 기본값 (`defaultRadius`, 반두께 px):** 자세를 적용한 키 `H`에 대해 목 0.035 H, 몸통 0.10 H, 팔 0.03 H, 다리 0.04 H, 발 0.025 H, 꼬리 0.02 H, 기타 0.02 H, 무기 0, 머리는 머리 뼈 길이의 0.45. 어깨·엉덩이 뼈와 두 발 템플릿의 골반(`root`)은 0. `radius`와 `partOf`가 없는 옛 파일은 읽을 때 이 기본값과 `partOf: null`을 받습니다(그래서 옛 파일은 부위 15개 그대로).

**네발 비율:** 몸길이 `L` 56px, 어깨 높이 `S` 36px, 앞다리 0.7 S, 뒷다리 0.7 S, 목 0.35 S(40° 위로), 머리 0.3 S, 꼬리 0.4 S(뒤로 30° 아래, 세 토막). 다리 반폭 `a = max(1, roundHalfUp(S × 0.15))`.

**네발 뼈 (`body: 'quadruped'`):** `root`(엉덩이 `(0, 뒷다리, 0)` → 등 가운데) → `spine`(→ 가슴 `(L, 앞다리, 0)`) → `chest`(→ 어깨 꼭대기 `(L, S, 0)`) → `neck` → `head`(→ 코), 모두 이어짐·center, 묶음은 `torso`, `torso`, `torso`, `neck`, `head`. `tail_1..3`(부모 `root`, 그다음은 이어짐, 묶음 `tail`). 앞 어깨 `shoulder_<쪽>`(부모 `chest`, `(L, 앞다리, 0)` → z `±a`)와 뒤 엉덩이 `hip_<쪽>`(부모 `root`, `(0, 뒷다리, 0)` → z `±a`)는 이어짐이 아니고 살 0입니다. 앞다리 `fl_<쪽>_up` → `fl_<쪽>_lo` → `fl_<쪽>_foot`(부모 `shoulder_<쪽>`, 이어짐), 뒷다리 `hl_<쪽>_thigh` → `hl_<쪽>_shin` → `hl_<쪽>_meta` → `hl_<쪽>_foot`(부모 `hip_<쪽>`, 이어짐). 몸통 부위는 `spine`이고 `root`, `chest`, 어깨·엉덩이 넷이 거기 붙습니다. `neck`은 `head`에 붙습니다. 다리 뼈 묶음은 `leg`, 마지막 마디는 `foot`. 앞다리 팔꿈치는 1px 뒤로, 뒷다리 무릎은 앞으로(뒷다리의 15%), 발목은 뒤로 굽혀 둡니다. 이 굽힘으로 IK 방향이 정해집니다(3-6).

**빈 뼈대 (`body: 'custom'`):** `root` 하나, `(0, 0, 0)` → `(0, 16, 0)`, 묶음 `torso`, center.

### 3-3. 체형: 지금 뼈대에 쓰는 도구

체형 슬라이더는 저장하지 않습니다. 지금 뼈대를 재서 값을 보여 주고, 바꾸면 뼈대를 그만큼 늘이거나 줄입니다.

```ts
export interface BodySlider {
  key: string          // 'height', 'head', 'arm', 'front_leg' …
  label: string        // '팔'
  bones: string[]      // 길이를 바꿀 뼈 (키는 빈 목록 = 전체)
  value: number        // 지금 길이(px): 그 뼈들 중 가장 긴 사슬의 길이 합. 키는 맨 위 관절 높이
}
export function bodySliders(sk: Skeleton): BodySlider[]
```

- **키** (`scaleHeight`): 모든 좌표를 원점(골반 아래 땅) 둘레로 같은 배율로 바꿉니다. 땅에 닿은 발은 그대로 땅에 있습니다. 자세 회전은 그대로입니다.
- **키**는 살 두께도 같은 배율로 바꿉니다.
- **살** (`flesh`): 모든 뼈의 살 두께를 같은 배율로 바꿉니다. 값은 가장 두꺼운 살이고, 살이 있는 뼈가 있을 때만 맨 끝에 보입니다. 머리 크기 슬라이더는 머리·목 살도 같이 바꿉니다.
- **묶음별 길이** (`scaleGroup`): 두 발은 머리 크기(`head`), 목(`neck`), 몸통(`torso`, 어깨·엉덩이 뼈는 폭이라 빠짐), 팔(`arm`), 다리(`leg`), 발(`foot`). 네발은 몸길이(`torso`), 목, 머리 크기, 다리 앞, 다리 뒤, 꼬리(`tail`). 빈 뼈대나 직접 더한 뼈도 묶음으로 슬라이더에 들어갑니다(뼈가 있는 묶음만 보임).
- 네발의 앞다리·뒷다리 구분: 다리 사슬이 매달린 관절의 x가 몸통 묶음 관절들의 x 범위 가운데보다 앞이면 앞다리, 아니면 뒷다리입니다.
- 늘이는 방법: 뼈 하나를 배율 `k`로 바꾸면 꼬리가 뼈 방향으로 움직이고(머리는 그대로), 이어진 자손은 꼬리가 움직인 만큼 통째로 따라 옮깁니다. 이어지지 않은 자식(어깨, 엉덩이)은 부모 뼈 위 어디쯤 붙어 있는지(0 = 머리, 1 = 꼬리)만큼 따라 옮깁니다. 같은 슬라이더의 뼈는 부모 먼저 처리합니다.
- 다시 땅에 세우기: 바꾸기 전에 발 묶음 관절이 땅(`y = 0`)에 닿아 있었으면, 바꾼 뒤 가장 낮은 발 관절이 다시 `y = 0`이 되게 전체를 위아래로 옮깁니다. 다리를 줄이면 몸 전체가 내려옵니다.
- 슬라이더 범위는 편집 화면을 열 때 값의 50–200%이고, 옆의 숫자 칸에는 아무 px나 적을 수 있습니다. 배율 = 새 값 ÷ 지금 값.

### 3-4. 구조 편집

구조 모드에서는 기준 자세를 끄고(회전 없이) 구조 좌표를 보여 주고 고칩니다.

- **관절 옮기기** (`moveJoint`): 3D 화면에서 관절을 끌거나(화면 평면 위로), 화살표 키(1px), 숫자 칸으로 옮깁니다. 관절 하나만 옮기고 자손 전체는 옮기지 않습니다(뼈 길이가 바뀜). 꼬리를 옮기면 그 꼬리에 이어진 자식들의 머리도 같이 옮깁니다. 이어진 뼈의 머리를 옮기면 부모 꼬리와, 그 꼬리에 이어진 다른 자식 머리도 같이 옮깁니다. 화면은 1px 단위로 맞춥니다.
- **대칭 편집** (켜고 끄는 단추, 구조 모드에만 있고 켠 채로 시작. 2026-11-05: 자세에서는 뺐습니다. 옆 그림 평면(z축) 둘레 회전은 거울로 뒤집어도 같은 회전이라, 가까운 손을 앞으로 끌면 먼 팔도 앞으로 와 조립 자세의 벌림이 없어지기 때문): 켜면 거울 짝 관절도 `[x, y, −z]`로 옮깁니다. 거울 짝 = 이름의 `near`와 `far` 낱말을 바꾼 뼈입니다(`arm_near_lo` ↔ `arm_far_lo`). 짝이 없으면 하나만 옮깁니다.
- **부모 바꾸기** (`setParent`): 선택한 뼈 칸의 "부모 바꾸기"를 누른 뒤 뼈 목록이나 3D 화면에서 새 부모를 누릅니다. 뼈와 그 아래 사슬을 새 부모 바로 뒤로 옮기고(부모 먼저 규칙), 머리는 그대로 두고 이어짐을 끕니다. 자기 자신이나 자기 아래 뼈는 부모가 될 수 없고, 맨 위 뼈는 부모를 바꿀 수 없습니다.
- **뼈 더하기** (`addBone`): 고른 뼈의 꼬리에 이어진 자식을 만듭니다. 꼬리는 부모 방향으로 부모 길이의 절반(최소 4px)만큼, 이름은 `bone_<n>`(겹치지 않는 가장 작은 수), 묶음과 쪽은 부모를 따릅니다. 살은 묶음 기본값, `partOf`는 null.
- **살 두께·조각** (`setBoneMeta`의 `radius`, `partOf`): 고른 뼈 칸의 "살 두께 px"와 "조각"(따로 / `<뼈>`에 합침). 대칭 편집이면 짝 뼈도 같이 바꿉니다. 다른 뼈가 이 뼈에 붙어 있으면 조각을 바꿀 수 없습니다(한 단계만 붙음).
- **뼈 지우기** (`removeBone`): 자식들은 지운 뼈의 부모에 붙습니다. 자식 머리 위치는 그대로이고, 새 부모 꼬리와 같은 자리가 아니면 `connected`를 끕니다. 맨 위 뼈는 지울 수 없습니다("맨 위 뼈는 지울 수 없습니다").
- **이름 바꾸기** (`renameBone`), **묶음·쪽 바꾸기** (`setBoneMeta`): 이어짐을 켜면 머리를 부모 꼬리로 붙입니다.
- **무기 붙이기 / 떼기** (`attachWeapon`, `detachWeapon`, 2026-11-05): 뼈대 도구 줄의 단추 하나로, 구조·자세 두 모드에 다 있습니다(되돌리기 앞). 무기가 없으면 "무기 붙이기", 있으면 "무기 떼기"입니다. 붙이기는 앞쪽 손(가까운 쪽 팔 묶음 뼈 중 아래 어디에도(사이에 다른 묶음 뼈가 있어도) 팔 뼈가 없는 첫 뼈)의 꼬리에 `weapon` 뼈를 이어 붙입니다. 길이는 앞으로 키(구조의 맨 위 관절 − 맨 아래 관절)의 10%, 적어도 4px(키가 0인 납작한 뼈대도 옆에서 보이게), z는 손 + 2, 살 0, 자기 부위. 팔이 지금 어떻게 돌아가 있든 세계 각도 −30°(앞아래)를 가리키게 자기 회전을 정하고, 발을 땅에 다시 세웁니다. 조립 자세의 템플릿에 붙이면 예전 템플릿의 무기와 같습니다(사람 64px에서 길이 6.71). 무기가 이미 있으면("무기가 이미 있습니다."), 앞쪽 손이 없으면(네발, 빈 뼈대: "무기를 쥘 앞쪽 손(팔)이 없습니다."), `weapon` 이름을 다른 뼈가 쓰거나 뼈가 64개면 거절합니다. 이때 단추는 꺼지고 그 문구를 보여 줍니다. 떼기는 무기 묶음 뼈를 그 아래 뼈와 함께 지우고, 거기 붙어 있던 뼈의 `partOf`는 null, 그 자세 회전도 지웁니다. 붙이면 무기 끝을 고르고, 떼면서 고른 뼈가 사라지면 그 위로 올라가 남는 첫 뼈를 고릅니다. 둘 다 "부모 바꾸기" 고르기를 끝냅니다. 붙인 뒤 생긴 무기 슬라이더의 범위는 처음 나타날 때 값으로 정합니다.
- **거울 복사** (`mirrorChain`): 가까운 쪽 뼈 하나와 그 자손을 먼 쪽으로 복사합니다. 사슬 아래의 무기 묶음 뼈(와 그 아래)는 복사하지 않습니다(칼은 한 손에). 이름은 `near` 낱말을 `far`로 바꾸고(없으면 끝에 `_far`), z를 뒤집고, 쪽을 `far`로 바꿉니다. 같은 이름의 먼 쪽 뼈가 있으면 그 사슬을 통째로 바꿉니다. 사슬 맨 위의 부모는 부모가 center면 같은 부모, 가까운 쪽이면 그 거울 짝입니다.

### 3-5. 자세 (기준 자세)

- 자세 모드에서는 뼈를 머리 둘레로 돌립니다(`rotateBone`). 길이는 그대로이고 자손이 따라 돕니다. 회전은 부모의 회전 위에 더해집니다(부모가 돌면 자식도 같이 돌고, 그 위에 자기 회전).
- **끌어서 자세 잡기:** 뼈 끝을 끌면 뼈가 그쪽을 가리킵니다(`aimBone`). 손목이나 발목(팔다리 사슬의 끝)을 끌면 위팔·아래팔(허벅지·정강이)이 함께 돌아 손이 거기 닿습니다(`reachTo`, 두 뼈 IK, 지금 굽은 쪽 유지. 가운데 관절이 머리→끝 선에서 0.5px 안이면 곧은 것으로 보고 기본 쪽: 팔꿈치는 뒤, 무릎은 앞. `posedBones`가 0.01px로 반올림해서 생기는 흔들림을 따르지 않음). Shift를 누르고 끌면 아래 뼈만 돕니다. 맨 위 뼈(골반)의 끝은 고르기만 합니다(끌면 다리까지 몸 전체가 넘어감).
- **자세 편집은 땅에 다시 세웁니다** (2026-11-05): `rotateBone`, `resetPose`, `aimBone`, `reachTo`, `applyPosePreset` 모두 끝에 가장 낮은 발(발이 없으면 가장 낮은 관절)이 `y = 0`이 되게 구조 전체를 위아래로 옮깁니다. 발목을 땅 아래로 끌면 몸이 올라가고, 골반을 돌려도 발이 땅에 남습니다.
- **조립 자세** (`applyPosePreset(sk, 'assembly')`, 템플릿의 기본 자세, "조립 자세" 단추): 옆에서 +x를 보는 캐릭터를 z축(옆 그림 평면) 둘레로 돌립니다. 위팔은 가까운 쪽 +35°(손이 앞으로), 먼 쪽 −30°(뒤로)를 최소로 하되, 팔꿈치가 척추에서 1.1 × (몸통 살 + 팔 살)만큼 나오도록 더 벌립니다(살에서 계산, 팔이 그보다 짧으면 90°. 비율이라 키를 바꿔도 같은 각도: 사람 58°, 소인·거인 46°). 아래팔은 두 쪽 다 앞으로 굽힙니다(가까운 쪽 +15°, 먼 쪽 +10°. 2026-11-05: 먼 쪽을 −10°로 두면 팔꿈치가 무릎처럼 꺾여 `ik.arm_far.bend`가 +1이 됐음). 가까운 다리 +15°(앞), 먼 다리 −15°(뒤)를 최소로 하되 무릎이 척추에서 1.25 × 다리 살만큼 나오도록 더 벌립니다(2026-11-05: 15°로는 소인의 두 무릎 살이 겹쳤음. 비율이라 키를 바꿔도 같은 각도), 발은 반대로 돌려 바닥에 평평하게, 무기는 세계 각도 −30°(앞아래, 몸에서 멀리). 그 뒤 가장 낮은 발이 `y = 0`이 되게 전체를 옮깁니다. 네발은 다리 첫 마디만 ±15°입니다. 옆에서 팔꿈치부터 아래(아래팔, 손), 무릎부터 아래(정강이, 발), 무기는 몸통 살 밖에 있고(테스트), 팔 IK는 모두 `bend` −1, 다리는 +1입니다(테스트). 위팔은 어깨(척추)에서 시작하므로 어깨 쪽은 몸통 살과 겹칩니다.
- **서 있기** (`applyPosePreset(sk, 'rest')`): 회전 없음(서서 팔을 내림). `skeleton.json`의 `rest`가 이 자세입니다(3-6).
- **자세 모음** (2026-11-05, 자세 모드의 "자세 고르기" 메뉴): 두 발은 조립 자세 · 서 있기 · 걷기 · 달리기 · 공격 · 웅크리기, 네 발은 조립 자세 · 서 있기 · 걷기 · 달리기, 자유 뼈대는 조립 자세 · 서 있기입니다. 조립 자세와 같은 방식(z축 회전, 뼈 묶음과 사슬 자리로 뼈를 찾음. 사슬 자리는 몸통까지 올라가며 같은 묶음 뼈만 세므로 팔 사이에 다른 묶음 뼈가 끼어도 아래팔을 찾음)으로 위팔 · 아래팔 · 허벅지 · 정강이(네 발은 앞다리 · 뒷다리) · 몸통(골반 위 뼈, −는 앞으로 기울임) · 목에 각도를 주고, 발은 평평하게, 무기는 세계 각도(공격 110°, 나머지 −30°)로 둡니다. 걷기: 가까운 다리 앞 +25°·먼 다리 −20°, 팔은 다리와 반대, 정강이를 조금 굽힘. 달리기: 다리 +50°/−35°, 정강이 −70°/−60°, 팔꿈치 80°, 몸통 −12°. 공격: 가까운 팔을 머리 위로 150°, 무기 110°(위로), 다리는 앞뒤로 벌림. 웅크리기: 허벅지 80°/60°, 정강이 −120°/−110°, 몸통 −25°. 어느 자세든 땅에 다시 세웁니다. 그 뼈대의 비율로는 발이 아닌 관절이 땅 아래로 내려가면(예: 팔을 두 배로 늘인 거인의 웅크리기) 자세를 쓰지 않고 "이 뼈대로는 ‘웅크리기’ 자세에서 땅 아래로 내려가는 관절이 있습니다: …"라고 거절합니다(보낼 수 없는 뼈대를 만들지 않음). 메뉴는 지금 자세가 내 자세나 자세 모음과 똑같을 때만 그 이름을 보입니다(그래서 같은 이름을 다시 고르면 늘 다시 적용됨. 두 자세가 똑같은 뼈대, 예를 들어 뿌리 하나뿐인 뼈대의 조립 자세와 서 있기에서는 마지막에 고른 이름을 지킴). 아니면 "직접 바꾼 자세"이고, 뼈마다 25° 안에 드는 자세 모음이 있으면 "(걷기에 가까움)"처럼 붙입니다(`matchingPosePreset`). 01 프롬프트는 똑같은 자세 모음이면 그 이름으로(조립 자세일 때만 "팔다리가 몸통과 떨어져 보인다"고 약속), 가까운 자세 모음뿐이면 "a pose close to …"로 말하고 그림대로 그리게 합니다(손으로 조금 고친 자세, 옛 규칙으로 저장한 캐릭터: fixture 고블린은 오늘 조립 자세와 20° 차이라 "조립 자세에 가까운 자세"). 자세 이름은 몸 종류에 따라 다릅니다(네 발의 서 있기는 "standing still on all four feet", 달리기는 "a galloping stride"). 내 자세는 01 프롬프트에서 "its own pose"입니다.
- **내 자세** (`savePose`, "내 자세로 저장"): 자세 모드에서 이름(1–40자)을 적어 지금 `pose`를 `_presets/poses/pose_<몸 종류:이름의 FNV-1a 8자리>.json`에 씁니다. 같은 이름·같은 몸 종류면 그 파일을 덮어쓰고, 다른 자세가 이미 그 파일 이름을 쓰면 `_2`, `_3`…을 붙입니다. 회전은 길이 1(±1e-3)인 사원수만 받습니다(`[0, 0, 0, 0]` 거절). 같은 몸 종류의 뼈대에서만 메뉴에 보이고, 고르면 `applySavedPose`가 같은 이름 뼈의 회전만 쓰고 땅에 다시 세웁니다.
- 조립 자세가 아닌 자세를 고르면 안내 줄에 "조립 자세가 아니면 팔다리가 몸통과 겹쳐 05에서 부위를 나누기 어려울 수 있습니다."가 붙습니다.
- `resetPose(sk, bone)`는 뼈 하나, `resetPose(sk, null)`은 모두 되돌립니다.
- 숫자 칸은 각도 셋("x 축", "y 축", "z 축", 도 단위)이고 `quatFromEulerDeg`로 사원수로 바꾸며, `eulerDegFromQuat`로 다시 읽습니다. 어느 축이 비틀기인지는 뼈 방향에 따라 다르므로(아래로 늘어진 팔은 x가 벌리기, y가 비틀기) 축 이름만 씁니다. 3D 화면의 회전 손잡이는 1° 단위로 맞춥니다.
- `worldTurns(sk)`는 뼈마다 세계 회전(부모 회전 · 자기 회전)이고, `posedBones`와 3D 화면의 회전 손잡이가 같이 씁니다. 둘 다 `projection.ts`에 있습니다(skeleton3d ↔ projection 고리를 끊음).
- `posedBones(sk)`는 자세를 적용한 머리·꼬리 좌표를 부모 먼저 계산합니다. 옆 투영, 참조 그림, 3D 화면(자세 모드)이 모두 이것을 씁니다.
- **8방향** (`turnedSkeleton(sk, yaw)`, `DIRECTIONS`): 자세를 적용한 뼈대를 맨 위 뼈의 관절(골반)을 지나는 세로축 둘레로 돌린 뼈대(자세 없음)를 옆 투영해 참조 그림을 만듭니다(뼈대 전체를 옮겨도 같은 그림. 뼈 범위의 가운데를 쓰면 한쪽으로 뻗은 무기가 가운데를 옮겨 옆 그림에서도 머리가 먼 쪽이 됨). yaw 0 = 오른쪽(옆 그림), −45 오른쪽 아래, −90 아래(앞모습), −135 왼쪽 아래, 180 왼쪽, 135 왼쪽 위, 90 위(뒷모습), 45 오른쪽 위. 돌린 뒤 그 관절에서 잰 깊이로 쪽을 다시 정해(z > 0.5 가까운 쪽, < −0.5 먼 쪽, 나머지 가운데) 등지는 쪽이 어둡게 그려집니다. 01과 8방향 프롬프트의 발 줄과 키는 틀(격자)의 좌표입니다: 격자가 참조 그림과 같으면 그대로, 다르면 아래 여백은 같게, 키는 틀 줄 수 비율로 줄입니다(84×72 참조에 48×48 틀이면 46행, 약 37px). 프롬프트(`directionPrompt`)는 01과 같은 틀·대상·디테일·팔레트 문단에, "Image 2 = 01에서 고른 디자인을 그 방향으로 다시 그림"(VIEW)과 "Image 1 = 그 방향으로 돌린 뼈대"(POSE)를 넣습니다. 보낼 때 앱이 그림 8장(01과 같은 배율)과 `requests/directions.md`를 쓰고, 요청 화면의 "8방향" 줄에서 그림과 프롬프트를 봅니다.
- 이 자세가 image_gen 참조 그림의 자세이고, 05 부위 나누기와 나중 동작의 시작 자세(`rig2d.py`의 setup pose)입니다. 보낼 때 투영해 `skeleton.json`의 관절 픽셀로 굳힙니다. 회전 값 자체는 에이전트에게 가지 않습니다.

### 3-6. 옆 투영 (`projectSide`)

1. `posedBones`로 자세를 적용합니다.
2. **크기:** `H = max(1, ceil(가장 높은 관절 y))`, 여백 `m = roundHalfUp(H × 0.25)`(위: 무기·머리카락·둥근 머리 자리). 캔버스 폭 `W = max(16, ceil4(max(관절 x 폭 + 2m, H × 1.5)))`, 높이 `max(16, ceil4(H + m + 2))`. `ground_y` = 캔버스 높이 − 2. `ceil4` = 4의 배수로 올림. 사람 기본 뼈대는 옛 코드와 같은 96 × 84가 나옵니다.
3. **픽셀:** 화면 x = `roundHalfUp(x + cx)`, 화면 y = `ground_y − roundHalfUp(y)`. `cx`는 관절 x 범위가 캔버스 가운데 오도록 `roundHalfUp(W / 2 − (최소 x + 최대 x) / 2)`. z는 그리는 순서에만 씁니다.
4. **뼈:** 저장 순서(부모 먼저) 그대로 `{name, parent, pivot, radius, part}`. `pivot` = 머리 픽셀, `radius` = 살 두께(파일에는 정수 px), `part` = `partOf ?? name`. 꼬리 픽셀(`end`)은 참조 그림과 IK에만 쓰고 저장하지 않습니다. 띠뼈는 `pivot`이 부모와 같은 픽셀일 수 있습니다.
5. **슬롯(뒤 → 앞):** 부위마다 하나, 곧 `partOf`가 null인 뼈마다 하나입니다. `name = bone = part = 뼈 이름`, `bones` = 그 뼈와 거기 붙은 뼈(저장 순서). 05는 뼈마다 자른 뒤 `bones`대로 합칩니다. 깊이 = 머리·꼬리 z의 평균을 정수로 반올림한 값, 작은 것(먼 쪽)부터. 깊이가 같으면 먼 쪽(`far`)이거나 다리·발·꼬리 묶음인 뼈가 먼저이고 그 안에서는 자식이 먼저(부모가 관절을 덮음), 나머지는 그 뒤에 부모 먼저입니다. 두 발 기본 뼈대는 `arm_far_lo`, `arm_far_up`, `foot_far`, `leg_far_lo`, `leg_far_up`, `torso`, `head`, `foot_near`, `leg_near_lo`, `leg_near_up`, `arm_near_up`, `arm_near_lo` 순서가 되고, 무기를 붙이면 맨 끝에 `weapon`이 옵니다.
6. **IK:** `arm`이나 `leg` 묶음 뼈가 이어진 같은 묶음 뼈로 이어지는 줄에서, 줄의 첫 두 뼈가 사슬 하나입니다(첫 뼈의 부모는 다른 묶음). 이름은 두 뼈 이름의 공통 앞부분에서 끝 `_`를 뗀 것(`leg_far_up` + `leg_far_lo` → `leg_far`, `hl_far_thigh` + `hl_far_shin` → `hl_far`), 공통 부분이 없거나 겹치면 위 뼈 이름입니다. `end` = 아래 뼈 꼬리 픽셀. `bend`는 옆 그림에서 가운데 관절이 위 뼈 머리 → `end` 선의 어느 쪽에 있는지로 정합니다(`rig2d.py`의 뜻: 1 = + 각도 쪽, 오른쪽을 보는 그림에서 앞으로 굽은 무릎). 곧게 펴져 있으면 팔 −1, 다리 1. 그래서 두 발은 `leg_far`, `leg_near`, `arm_far`, `arm_near`, 네발은 `fl_*`, `hl_*`(`thigh` + `shin`; `meta`는 동작 때 `world` 각도로 둠)가 나옵니다. 옛 코드에 없던 `arm_far`가 생깁니다.
7. **쉬는 자세** (`rest`): 자세 없이(서 있기) 같은 캔버스, 같은 `cx`에 가장 낮은 발이 바닥선에 오게 투영한 것입니다. `pivots` = 뼈마다 머리 픽셀, `ends` = IK 사슬마다 아래 뼈 꼬리 픽셀. 05의 서 있는 자세 미리보기가 뼈를 이 각도로 돌립니다.
8. **참조 그림** (`referencePixels`, `skeleton-ref.png`와 화면의 옆 그림): 흰 바탕(`#ffffff`). 살이 있는 뼈마다 투영한 선분에서 살 두께 안의 모든 픽셀(캡슐)을 칠하는데, 먼 쪽은 `#8c8c8c`로 먼저, 가까운 쪽·가운데는 `#c8c8c8`로 그 위에. 그 위에 뼈 선 `#202020`, 무기 묶음 뼈의 선만 파란색 `#2a6fdb`이고 다른 뼈 선 위에 맨 나중에 그립니다(가려지지 않게). 이어지지 않은 뼈의 부모 꼬리 → 자기 머리 선은 뼈 색입니다(무기도: 파란 것은 무기 자체뿐). 관절 점 `#d02020`(무기 관절도 빨강). 머리 캡슐은 양 끝을 살 두께만큼 줄여 목과 정수리 사이에 두고, 살은 바닥선 아래로 그리지 않습니다. `skeleton-ref.png`는 01 프롬프트의 배율로 씁니다(5-2의 8). 01 프롬프트가 이 표시(살 = 몸 두께, 선 = 뼈, 빨간 점 = 관절)를 설명하고 그리지 말라고 적습니다. 무기가 있으면 "파란 선은 가까운 손의 무기이니 그 선을 따라 몸 밖으로 들게 그린다"는 문장이 더해지고, 없으면 무기·파란색 말이 없습니다. 손은 뼈대에서 정합니다: 무기 뼈가 모두 먼 쪽이면 "far hand", 아니면 "near hand". 04 요청의 "무기를 어느 손에 들었나 (요청: 가까운/먼 손)" 검토 줄도 무기가 있을 때만 나오고, 05의 부위 수는 뼈대에서 셉니다.

### 3-7. 검사 (`validateSkeleton`)

문구는 화면에 그대로 보입니다. `broken`은 저장을 거절하고, `notReady`는 "다음"과 요청 저장을 막고, `warnings`는 보이기만 합니다.

| 갈래 | 검사 | 문구 |
|---|---|---|
| broken | 이름 꼴 | `뼈 이름은 영어 소문자로 시작하고 소문자·숫자·밑줄만 씁니다: <이름>` |
| broken | 이름 겹침 | `같은 이름의 뼈가 있습니다: <이름>` |
| broken | 맨 위 뼈 하나 | `맨 위 뼈(부모 없는 뼈)는 하나여야 합니다.` |
| broken | 부모 먼저, 고리 없음 | `<이름>의 부모 <부모>가 없거나 뒤에 있습니다.` |
| broken | 길이 ≥ 1px | `<이름> 뼈가 너무 짧습니다(1px 이상).` |
| broken | 64개 이하 | `뼈는 64개까지입니다.` |
| broken | 이어짐 | `<이름>은 부모 끝에 붙어 있어야 합니다.` |
| broken | 살 두께 0–64px | `<이름> 살 두께는 0–64px입니다.` |
| broken | 자기 부위에 붙음 | `<이름>은 자기 부위에 붙을 수 없습니다.` |
| broken | 붙을 뼈가 없음 | `<이름>이 붙을 뼈 <대상>가 없습니다.` |
| broken | 붙을 뼈가 또 다른 부위에 붙음 | `<대상>은 다른 부위에 붙어 있어서 <이름>이 붙을 수 없습니다.` |
| notReady | 옆 투영 캔버스 ≤ 256 × 256 | `옆 그림이 256px 캔버스를 넘습니다. 키를 줄이거나 뼈를 모읍니다.` |
| notReady | 자기 부위인 뼈가 옆에서 점(머리와 꼬리가 같은 픽셀)이 아님. 붙은 뼈(띠뼈)는 괜찮음 | `옆에서 보면 점으로 보이는 뼈가 있습니다: <이름들>` |
| notReady | 땅 아래 관절 없음 (모든 `y ≥ 0`) | `땅 아래로 내려간 관절이 있습니다: <이름>` |
| notReady | 두 발·네발: 발 묶음 관절 하나 이상이 땅(투영 후 `y = 0`)에 닿음 | `땅에 닿은 발이 없습니다.` |
| warnings | 자유 뼈대이거나 발 묶음 뼈가 없음: 위와 같은 땅 검사 | `땅에 닿은 발이 없습니다(자유 뼈대라 보낼 수는 있음).` |

캔버스 안에 들어가는지는 2단계 크기 규칙이 늘 지키므로, 따로 보는 것은 256 상한뿐입니다.

### 3-8. 3D 화면 (`SkeletonViewport.tsx`, 표현만)

2026-11-04 사용자가 "3d 제어하기 너무 빡센디"라고 해서, 축 손잡이를 잡는 대신 관절을 직접 끄는 방식으로 바꿨습니다.

- three.js 장면: 땅 격자(`y = 0`, 8px마다 선), "앞" 화살표(`+x`), 뼈는 머리 → 꼬리 막대(어깨·엉덩이 뼈도 그려 팔다리가 척추에 이어져 보임), 관절은 작은 공(가까운 쪽 밝게, 먼 쪽 흐리게, 고른 뼈 강조). 무기 묶음 뼈와 그 끝 관절은 하늘색(`0x6aa8ff`)이고, 무기가 붙은 손 관절은 팔 색 그대로입니다. 고르거나 가리키면 다른 뼈는 흰색, 무기는 옅은 하늘색(`0xcfe3ff`)이라 고른 동안에도 무기로 보입니다. 살은 반투명 캡슐(불투명도 0.22, 가까운 쪽이 밝음)이고 3D 칸 아래의 "살 보기" 단추로 3D 화면과 미리보기를 함께 끕니다(처음엔 켜짐).
- **3D 화면과 미리보기 (2026-11-05):** 편집 화면은 이 칸을 넷 띄웁니다. 하나는 **3D 화면**(편집. 3/4에서 시작, 왼쪽 위에 보기 단추 **옆**(+z에서 봄, image_gen 그림과 같은 방향)·**앞**(+x)·**위**(+y)·**3/4**·**자유**, 그 아래에 키보드로도 누를 수 있는 "자유 보기 돌리기" 단추 넷(15°씩. 좁은 화면에서 보기 단추와 겹치지 않게 한 줄 아래), 오른쪽 아래에 "3/4 · 돌림 −35° · 기울임 19°" 같은 표시. 빈 곳을 끌거나 돌리기 단추를 누르면 자유 보기). 나머지 셋은 그 오른쪽에 세로로 놓인 **2D 미리보기**(`preview` = `front`, `side`, `back`, 위에서 아래로 앞 · 옆 · 뒤, 정사각 칸)입니다. 미리보기는 같은 직교 카메라 그림이지만 돌리기·확대·고르기·끌기가 없고(카메라 손잡이를 캔버스에 잇지 않아 포인터·터치를 받지 않음. 언마운트 때는 손잡이 그림만 버림. `role="img"`, 이름 "옆에서 본 미리보기, image_gen"), 옆 미리보기 이름표에 "image_gen"(구조 모드에서 자세가 있으면 "서 있는 자세")이 붙습니다. 뒤는 −x에서 봅니다. 뼈대가 크게 바뀌면(키) 칸마다 다시 맞추는데, 어느 칸에서든(슬라이더 포함) 끄는 동안에는 어느 칸도 다시 맞추지 않고(`drafting`), 자유 보기는 돌린 방향과 확대를 지킨 채 가운데만 다시 맞춥니다. 칸 이름은 "3D 뼈대, 3/4 보기. 고른 뼈 arm_near_lo. 화살표 키로 1px씩 옮깁니다."입니다.
- 고르기: 화면에서 14px 안의 가장 가까운 관절, 없으면 7px 안의 뼈. 가리키면 관절이 커지고 커서가 바뀝니다.
- 끌기: 구조 모드는 관절을 화면 평면 위로 옮김(`onMoveJoint`, 대칭 편집 적용, 1px 맞춤). 자세 모드는 뼈 끝을 끌면 그 뼈가 가리키고(`aimBone`), 손목·발목을 끌면 팔다리 전체가 따라옴(`reachTo`, Shift면 아래 뼈만). 끌기 한 번이 되돌리기 한 칸입니다.
- 화살표 키: 고른 관절을 화면 축으로 1px씩 옮깁니다(옆 보기에서 → 는 앞).
- "정밀 축"(처음엔 꺼짐, 3D 칸 아래)을 켜면 3D 화면에 옛 손잡이가 나옵니다: 구조는 TransformControls 옮기기(1px), 자세는 고른 뼈 머리에 돌리기(1°).
- 이 파일은 뼈대를 갖지 않습니다. props로 받은 뼈대를 그리고, 끌면 `onMoveJoint(bone, end, to)`, `onAim(bone, to, reach)`, `onRotate(bone, q)`, `onSelect(bone, end)`, 손을 떼면 `onCommit()`을 부릅니다. 편집 화면(`SkeletonEditor`)이 도메인 함수를 불러 새 뼈대를 만들고 다시 넘깁니다. 저장은 `onCommit`에서 합니다. 고르기·손잡이 계산(`jointHandles`, `nearestPick`, `axisStep`, `fleshSegments`)은 `helpers.ts`에 있어 단위 테스트를 합니다.
- 언마운트할 때 renderer, geometry, material을 모두 버립니다(dispose).
- WebGL을 못 열면 이 칸에 "3D 화면을 열 수 없습니다"를 보입니다. 뼈 목록, 숫자 칸, 옆 그림으로 계속 고칠 수 있습니다.
- 오른쪽은 탭 넷입니다: **뼈 목록**, **선택한 뼈**(처음 탭. 숫자 칸), **체형**(슬라이더), **확인**(문제 목록, 고칠 것이 있으면 탭 이름에 개수, image_gen에 실제로 보내는 2D 그림 = `projectSide` + `referencePixels`를 정수 배율 픽셀로(흰 바탕), 보낼 파일 요약, "내 뼈대로 저장"). 한 번에 한 탭만 보이고 긴 탭은 안에서 스크롤해, 1440×960 창에서 페이지가 스크롤되지 않습니다. 3D 칸과 탭의 높이는 편집 칸 위에서 창 아래까지, 3D 칸 아래 안내 줄(재서 넣음, 두 줄까지 보이고 전체 글은 title)을 뺀 높이(440–900px)를 그릴 때마다 재서 정합니다. 그래서 위의 단추 설명 글(예: 꺼진 "기준 정하기"의 이유)이 늘어도 페이지가 스크롤되지 않습니다. 뼈를 지워 "삭제"가 꺼질 때 초점은 뼈 목록 탭이면 새로 고른 줄로, 아니면 열린 탭 단추로 갑니다. 편집 칸 폭이 800px보다 좁으면(1280px 창) 탭이 3D 칸 아래로 내려갑니다.

### 3-9. 기본 동작 (이번 범위 밖)

동작은 이번 범위에서 뺐습니다. 아래 표는 나중에 동작을 넣을 때의 기본값 메모이며, 지금 코드에는 넣지 않습니다.

| 템플릿 | 동작 (프레임 × ms) |
|---|---|
| 사람, 소인 | idle 4 × 250, walk 8 × 100, attack 6 × 80 |
| 거인 | idle 4 × 300, walk 8 × 130, attack 6 × 110 (무거운 타이밍) |
| 네발 동물 | idle 4 × 250, walk 8 × 110, run 6 × 70, attack 6 × 80 |

### 3-10. 내 뼈대

"뼈대로 저장"은 지금 3D 뼈대 전체(뼈, 기준 자세, 몸 종류)를 `_presets/<name>.json`에 씁니다. 프리셋을 고르면 `newSpec`이 그 뼈대를 그대로 복사해 시작합니다(`from.preset` = 프리셋 이름). 템플릿 범위가 없으므로 "범위 밖 수치"는 없어졌습니다. 대신 읽은 프리셋이 `broken`이면 카드에 문제를 보이고 고를 수 없게 합니다(그래서 저장소는 형식만 맞으면 목록에 넣고, `broken` 검사는 유스케이스가 함). 편집 화면은 캐릭터 이름으로 저장하므로, 같은 이름이 있으면 새로 덮어씁니다.

### 3-11. 그림체 · 컨셉

기준 화면은 4개 계열을 먼저 고르고 그 안의 3개 프리셋을 비교하는 구조입니다.

| 계열 | 프리셋 |
|---|---|
| 클래식 게임풍 | 초기 콘솔 · 16비트 RPG · 아케이드 |
| 만화·캐릭터풍 | 둥근 카툰 · 셀 애니 · 그래픽 포스터 |
| 간결한 픽셀풍 | 아이콘 미니멀 · 클린 픽셀 · 소프트 픽셀 |
| 재질·입체풍 | 미니어처 · 픽셀 페인터리 · 거친 레트로 |

선택은 `criteria.artStyle`에 저장합니다. 기준에서는 썸네일로 그림체 프리셋만 고릅니다. 세부 조정과 추천 조합 UI는 두지 않으며, 픽셀 단위 수정은 생성 후 04 손질에서 진행합니다. 옛 파일의 `criteria.artStyleOverrides`는 호환성을 위해 읽되 생성 요청에는 사용하지 않습니다. 새 그림체를 선택하면 이 이전 조정값을 비웁니다. Aseprite용 별도 손질 요청 입력 화면은 아직 없습니다.

공통 함수 `resolveArtStyle`이 프리셋을 해석하고, `artStylePrompt`가 화면 미리보기와 01 디자인·8방향 요청문의 `STYLE CONCEPT:` 문단을 만듭니다. 프리셋의 표현 지시는 항목별로 한 번씩 쓰며, 8방향에서는 승인한 Image 2의 그림체를 유지하도록 명시합니다. ‘스타일 지정 안 함’이나 필드가 없는 옛 파일은 문단을 추가하지 않습니다. 이전 `cute-sd`, `toon`, `dark-fantasy` ID도 읽으며, 파일을 자동 변환하지 않습니다.

컨셉은 그리는 방식에만 적용합니다. 뼈대 비율·자세·격자·팔레트·조명·외곽선과 캐릭터 설명·장비·필수 디테일이 우선입니다. SD는 뼈대, 휴대용 게임기 색감은 팔레트 설정으로 이동하는 링크를 두고 선택값을 자동 변경하지 않습니다. 거친 질감도 연결된 마모 흔적으로 표현하며 디더링을 사용하지 않습니다.

썸네일은 같은 여행자·자세·색 구성을 요청한 정적 비교용 예시입니다. 생성 요청의 캐릭터 참조 그림으로 붙이지 않습니다. ‘예시 이미지 확대’는 고해상도 예시의 전신·얼굴·옷 부분을 보여주며, 실제 논리 격자를 검증한 스프라이트로 안내하지 않습니다. 원본 PNG와 정확한 생성 프롬프트·기록은 `app/src/renderer/assets/maker/art-styles/`에 함께 둡니다. 에이전트가 시작하면 프리셋·관련 설정 이동도 기존 기준과 함께 잠깁니다.

## 4. 파일 약속 (나 방식)

### 4-1. 폴더와 쓰는 쪽

```text
<game>/art/make/
  _game.json                    앱   (시점: side, top-down, quarter; 선택 tileSize 8–64, 없으면 16)
  _presets/<name>.json           앱   (3D 뼈대 전체)
  _presets/poses/pose_<hash>.json 앱  (내 자세: 몸 종류 + 뼈마다 회전)
  <char>/
    spec.json                    앱   (kind + 공통 기준 + 캐릭터 skeleton, 아이템 item, 프롭 prop)
    skeleton.json                앱   (캐릭터만, 보낼 때: 옆 투영, rig2d.py 형식)
    skeleton-ref.png             앱   (캐릭터만, 보낼 때: 참조 그림)
    prop-ref.png                 앱   (프롭만, 보낼 때: 칸·바닥선·시점별 마름모 프레임)
    style-ref.png                앱   (spec.styleRef가 있을 때, 보낼 때: 그 등록 에셋의 확정 그림. 없으면 지움)
    requests/manifest.json       앱
    requests/NN-<단계>.md         앱
    decisions.json               앱   ← 기획 3절과 다름 (0절 이유)
    status.json                  에이전트
    registered-v2.json           앱 (등록에 성공한 세대와 파일별 소유권, 기존 registered.json은 v1)
    01-design/ … 04-touch/       에이전트 (04 확정 전에는 사용자도 Aseprite에서 손질)
    01-design/<후보>.preview.json 에이전트 (후보마다 02 미리보기, 상태와 02-pixel/은 그대로)
    <단계>/human-check.json      에이전트 (캐릭터 01·04·05-joints·06에서 사람이 볼 그림과 위치)
    <단계>/diagnosis.md          에이전트 (실패 진단, status.json의 diagnosis가 가리킴)
    05-joints/fit.json           에이전트 (관절 맞춤, review/joints-8x.png)
    06-parts/                   에이전트 (rig.json, edits.json, parts/, layers/, review/, recompose.png, checks.json, draw/ 가려진 곳 그리기)
    06-parts/<char>.aseprite     에이전트 (부위 레이어)
    05-item/                    아이템만: grip.json, checks.json, review/icon-{1,4}x-{light,dark}.png
    05-prop/                    프롭만: placement.json, checks.json, review/placement-{1,4}x-{light,dark}.png
    <char>.png, <char>.aseprite  아이템·프롭: 1배 그림, base 레이어 하나인 RGB Aseprite
    item.json                   아이템만: { size, grip: [x, y] | null }
    prop.json                   프롭만: { footprint, tileSize, anchor, collision }
    05-material/review/          재질만: 이음새·반복·변형 검토 그림
    05-wall/                     벽 세트만: seams.json, review/room.png
    walls.png, walls-low.png     벽 세트만: 높은 벽·낮은 벽 시트
    wall.json, walls.aseprite    벽 세트만: 배치 정보·제작 편집본
    05-map/placement.json        맵만: 작업 중인 배치 (방 편집기에서 시작하면 매니페스트도 05-map만 포함)
    05-map/pictures/             맵만: 방에서 쓰는 그림
    map.json, map-ground.png     맵만: 배치 정보·바닥 그림
    map-preview.png              맵만: 프롭 등이 합쳐진 미리보기
```

앱은 게임의 등록 에셋 폴더에 `.workbench-registration` 표식을 두어 제작 폴더의 v2 기록과 연결합니다. [파일별 설치 계약](design/registration/ownership.md#21-종류별-출력-계약-1판)

앱과 에이전트 사이의 spec·manifest·status·decisions와 뼈대·프리셋 JSON에는 `version: 1`이 있습니다. 읽는 쪽은 모르는 버전이면 읽지 않고 "이 앱보다 새 형식입니다"를 보입니다. 단계별 검사·맞춤 자료와 최종 `item.json`·`prop.json`은 각 도구의 형식을 씁니다. JSON 쓰기는 원자적입니다(앱은 `writeJsonAtomic`, 에이전트는 임시 파일 + `os.replace`). 키는 카멜 표기이고, `skeleton.json`만 `rig2d.py`를 따라 `ground_y`를 씁니다. P3·P4는 기존 파일을 변환하거나 버전을 올리지 않습니다.

### 4-2. 형식

```ts
export type StepId = '01-design' | '02-pixel' | '03-clean' | '04-touch' | '05-joints' | '06-parts' | '07-directions' | '05-item' | '06-poses' | '05-prop' | '05-material' | '05-tileset' | '05-wall' | '05-map'
export type StepState = 'pending' | 'running' | 'needs_review' | 'done' | 'failed'
type Point = [number, number]

/** 3D 좌표(대상 픽셀). 원점 = 골반 아래 땅, +x 앞(옆 그림의 오른쪽), +y 위, +z 보는 사람 쪽. 소수 둘째 자리까지 */
export type Vec3 = [number, number, number]
/** 사원수 [x, y, z, w], 길이 1, 소수 여섯째 자리까지 */
export type Quat = [number, number, number, number]
export type BoneSide = 'near' | 'far' | 'center'
export type BoneGroup = 'head' | 'neck' | 'torso' | 'arm' | 'leg' | 'foot' | 'tail' | 'weapon' | 'other'
export type BodyKind = 'biped' | 'quadruped' | 'custom'

/** 저장하는 3D 뼈대. spec.json의 skeleton, _presets/<name>.json의 skeleton. 앱만 씀 (메인의 saveSkeleton, savePreset) */
export interface SkeletonData {
  body: BodyKind                                   // 템플릿이 정함. 땅 검사와 체형 슬라이더, 01 요청 문장에 씀
  from: { template: TemplateId; preset: string | null }   // 어디서 시작했나. 목록 표시용, 계산에 쓰지 않음
  bones: BoneData[]                                // 부모 먼저
  pose: Record<string, Quat>                       // 기준 자세: 뼈 이름 → 머리 둘레 회전(부모 회전 위에 더함). 없는 뼈 = 회전 없음
}
export interface BoneData {
  name: string                                     // ^[a-z][a-z0-9_]*$, 1–32자, 겹치지 않음
  parent: string | null                            // 맨 위 뼈 하나만 null
  head: Vec3                                       // 관절 = 도는 점 (구조 좌표, 자세 전)
  tail: Vec3
  connected: boolean                               // true면 head = 부모 tail
  side: BoneSide
  group: BoneGroup
  radius: number                                   // 살 반두께 px(대상 크기), 0 = 없음, 0–64. 없는 옛 파일 = 묶음 기본값(3-2)
  partOf: string | null                            // 이 뼈의 픽셀이 들어갈 다른 뼈(그 뼈의 partOf는 null). null = 자기 부위. 없으면 null
}

/** spec.json — 앱만 씀 */
export interface SpecBase {
  version: 1
  char: string
  createdAt: string                        // ISO
  styleRef?: string | null                 // 그림체 참고: 같은 게임 등록 에셋 이름. 누락·null은 없음 (2026-11-17)
  criteria: {
    grid: { cols: number; rows: number }   // 논리 픽셀 칸 수. 캐릭터·아이템은 기본값, 프롭은 계산한 캔버스, 재질은 tileSize×2 정사각 고정. 맵은 타일 칸 수
    palette: { file: string | null; colors: string[] }   // file: 게임 폴더 기준 .gpl, colors: 실제 색
    light: 'top-left' | 'top' | 'top-right'
    outline: 'darkest' | 'hue-dark' | 'none'
    artStyle?: ArtStyleId | null             // shared/maker/artStyles.ts의 12종 + 이전 3개 ID. 누락/null은 지정 안 함
    artStyleOverrides?: ArtStyleOverrides     // 옛 파일 호환용: 생성 요청에는 사용하지 않음
    description: string
    equipment: string[]                    // '오른손 녹슨 칼', …
    mustKeep: { text: string; color: string | null }[]   // 꼭 남길 디테일과 그 팔레트 색(null = 없음). 옛 파일의 문자열은 { text, color: null }로 읽음.
                                           // 캐릭터는 이 목록을 저장할 때 팔레트 색 하나 이상이 필요, 팔레트에 없는 색은 요청 저장을 막음 (2026-11-18)
  }
}

export interface CharacterSpecFile extends SpecBase {
  kind?: 'character'                       // 누락은 옛 캐릭터, 새 파일은 명시
  parts?: boolean                          // 부위로 움직일 캐릭터: true면 05-joints·06-parts. 누락은 true(옛 요청), 새 요청 기본 false
  view?: 'side' | 'three-quarter'          // 01 디자인의 보는 방향. 누락은 옆모습, 부위로 움직일 캐릭터는 늘 옆모습 (2026-11-18)
  skeleton: SkeletonData
}
export interface ItemSettings { size: 16 | 24 | 32 | 48; held: boolean }
export interface ItemSpecFile extends SpecBase { kind: 'item'; item: ItemSettings }
export interface PropSettings {
  footprint: Point                         // 가로·세로 각 1–8칸
  tileSize: number                          // 생성 당시 게임 한 칸 크기 8–64px
  heightAllowance: number                   // 바닥 영역 위에 추가할 높이 0–8칸
  shadow: boolean
  view?: 'side' | 'top-down' | 'quarter'    // 생성 당시 시점. 없으면 옛 직사각 크기 유지
}
export interface CollisionBox { x: number; y: number; width: number; height: number }
export interface PropFix { anchor?: Point; collision?: CollisionBox } // 하나 이상, 다른 필드는 거절
export interface PropSpecFile extends SpecBase { kind: 'prop'; prop: PropSettings }
export interface MaterialSettings {
  tileSize: number                          // 생성 당시 게임 한 칸 크기 8–64px
  repeat: 'horizontal' | 'vertical' | 'both'
  variants: number                          // 정수 1–4
  view?: 'side' | 'top-down' | 'quarter'    // 생성 당시 시점. 누락은 side
}
export type MaterialEdge = 'left' | 'right' | 'top' | 'bottom'
export interface MaterialFix { edges: MaterialEdge[] } // 반복 방향의 중복 없는 가장자리, 하나 이상
export interface MaterialSpecFile extends SpecBase { kind: 'material'; material: MaterialSettings }
export interface MapSettings {
  size: Point                              // 가로·세로 각 8–128칸
  tileSize: number                          // 생성 당시 게임 한 칸 크기 8–64px, quarter는 짝수
  view: 'side' | 'top-down' | 'quarter'
  tilesets: string[]                        // 같은 게임의 완성 타일셋 이름, 빈 목록 허용
  props: string[]                           // 같은 게임의 완성 프롭 이름, 빈 목록 허용
  description: string                       // 분위기·설명, 최대 2000자
}
export interface MapSpecFile extends SpecBase { kind: 'map'; map: MapSettings }
export interface WallSpecFile extends SpecBase { kind: 'wall'; wall: WallSettings }
// 타일셋은 4-8절, 맵은 4-9절, 벽 세트는 4-10절.
export type SpecFile = CharacterSpecFile | ItemSpecFile | PropSpecFile | MaterialSpecFile | TilesetSpecFile | WallSpecFile | MapSpecFile
export interface GameMakeFile { version: 1; view: 'side' | 'top-down' | 'quarter'; tileSize?: number }

/** skeleton.json — 앱만 씀(보낼 때 projectSide로 만듦). rig2d.py rig.json의 뼈대 부분과 키·뜻이 같음. 에이전트가 읽음 */
export interface SkeletonFile {
  version: 1
  char: string
  body: BodyKind                           // 옛 template 대신
  canvas: Point                            // [w, h]
  ground_y: number
  height: number                           // 맨 위 관절의 땅 위 높이(px) = projectSide의 height. 01 프롬프트가 말하는 키, 02가 검사하는 키
  bones: {                                 // 부모 먼저
    name: string
    parent: string | null
    pivot: Point                           // 기준(조립) 자세의 관절 픽셀. 띠뼈는 부모와 같은 픽셀일 수 있음
    radius: number                         // 살 반두께, 정수 px
    part: string                           // 이 뼈의 픽셀이 들어갈 부위 = partOf ?? name
    side?: 'near' | 'far' | 'center'       // 뼈의 쪽(Bone.side). 도구는 이 값을 먼저 읽고, 없으면 이름(`_far` 등)으로 짐작
    group?: BoneGroup                      // 뼈의 묶음(Bone.group: head·neck·torso·arm·leg·foot·tail·weapon·other)
                                           // side·group은 2026-11-22부터 씀. 그 전 파일에는 없고, 없어도 읽힘
  }[]
  ik: Record<string, { bones: [string, string]; end: Point; bend: 1 | -1 }>
  slots: { name: string; bone: string; part: string | null; bones: string[] }[]
                                           // 부위마다 하나, 뒤 → 앞. bones = 그 부위를 이루는 뼈. partOf가 있는 뼈는 슬롯이 없음
  rest: { pivots: Record<string, Point>; ends: Record<string, Point> }
                                           // 자세 없는 옆 모습(같은 캔버스, 발은 ground_y): 뼈 → 관절, IK 사슬 → 끝
}

/** _presets/<name>.json — 앱만 씀 */
export interface PresetFile {
  version: 1
  name: string                             // 캐릭터 이름과 같은 규칙
  label: string                            // '키 큰 고블린'
  skeleton: SkeletonData                   // 옛 { template, params } 대신
}

/** requests/manifest.json — 앱만 씀. 에이전트가 가장 먼저 읽음 */
export interface ManifestFile {
  version: 1
  char: string
  createdAt: string
  specSha256: string                       // 보낼 때의 spec.json 지문 (뼈대도 이 안에 있으므로 함께 잡힘)
  steps: { id: StepId; file: string; gate: boolean; outDir: string }[]
}

/** decisions.json — 앱만 씀. 덧붙이기만 함 */
export interface DecisionsFile {
  version: 1
  char: string
  decisions: Decision[]
}
export interface Decision {
  id: string                               // 'd1', 'd2' …
  step: StepId
  kind: 'confirm' | 'redo' | 'pick' | 'fix'
  reason: string | null                    // redo는 필수, fix는 선택(빈 이유는 null)
  choice: string | null                    // pick일 때 후보 경로(캐릭터 폴더 기준)
  at: string
  edits?: FixEdits                         // fix만: 관절 위치·한 부위에 배정할 칸·아이템 잡는 점·프롭 위치/영역
  skeletonChange?: { specSha256: string }  // 첫 단계 redo만(뼈대 고치기, 2026-11-22): 앱이 다시 쓴 spec.json의 지문
}
export type FixEdits = { joints: Record<string, Point>; bones?: BoneOp[] } | { cells: Point[]; part: string } | { grip: Point } | PropFix | MaterialFix
// 관절 단계에서 추가·삭제한 관절(2026-11-18), 적은 순서대로. 앱이 요청의 옆모습에 차례로 적용해 skeleton.json을 다시 쓰고
// (spec.json은 보낸 그대로), 화면도 같은 결과를 씀. 추가한 관절은 자기 부위가 되어 부모 부위 바로 앞에 그려짐. 지운 관절의
// 자식은 그 부모에 붙고, 그 관절을 지나는 IK는 끝나며, 다른 뼈가 없는 부위는 없어짐. pivot·end는 뼈대 좌표이고 그림 위
// 위치는 같은 fix의 joints에 들어감(새 관절과 새로 생긴 끝은 항상). join(2026-11-18, 조각 합치기): name 뼈가 든 조각 전체가
// 붙어 있는 조각 into에 합쳐지고 관절은 모두 남음(into null = 그 뼈만 다시 자기 조각). 바뀌는 것은 06이 자르는 슬롯뿐.
// 부위가 확인 대기(또는 실패)인 동안에는 확정한 관절에도 이 fix를 보낼 수 있음(관절로 돌아가기): prepare가 관절·부위를 함께
// 새 시도로 돌리고 지금 fit.json을 이어받음.
export type BoneOp = { op: 'add'; name: string; parent: string; pivot: Point; end: Point } | { op: 'remove'; name: string }
  | { op: 'join'; name: string; into: string | null }
// 부위 고치기(2026-11-18): 06 fix의 { moves: [{ part, cells }] }는 여러 부위의 칸 옮기기를 한 결정에 담음(옛 { cells, part }도 읽음).
// 앱이 저장 뒤 status.py prepare → start → split.py --recut → finish needs_review를 직접 돌려 몇 초 안에 다시 자름(main/maker/partEdits.ts).

/** status.json — 에이전트만 씀 */
export interface StatusFile {
  version: 1
  char: string
  manifestSha256: string                   // 어떤 요청 묶음으로 돌았는지
  updatedAt: string
  steps: Record<string, StepRecord>         // 매니페스트에 있는 단계만: 부위로 움직일 캐릭터 6, 그 밖의 캐릭터 4, 아이템·프롭·재질·타일셋 5, 맵 3
}
export interface StepRecord {
  state: StepState
  attempt: number                          // 1부터. redo/fix마다 +1
  startedAt: string | null
  endedAt: string | null
  handled: string[]                        // 이 단계가 처리한 결정 id
  outputs: { file: string; label: string }[]      // 캐릭터 폴더 기준 경로
  candidates: string[]                     // 01처럼 고를 것이 있을 때
  checks: { id: string; ok: boolean; detail: string }[]
  message: string | null                   // 실패 이유, 사용자에게 할 말
  inputs?: { [file: string]: string }      // finish가 적은 입력 파일(캐릭터 폴더 기준) → sha256 (5-2의 13)
  cause?: 'design' | 'size' | 'tool'       // failed만: design → 디자인 다시 요청, size·tool → 같은 단계(02는 같은 후보로) 다시. 누락은 단계 기본값
  diagnosis?: string                       // failed만: 에이전트의 진단 .md(캐릭터 폴더 기준)
}

/** 01-design/<후보>.preview.json — 에이전트(pixel.py --preview)만 씀. 후보마다 02를 미리 해 본 결과 */
export interface CandidatePreview {
  version: 1
  ok: boolean
  height: number | null                    // 놓은 그림의 키. 키가 없는 종류는 null
  targetHeight: number | null
  block: [number, number] | null           // 찾은 격자 한 칸의 원본 크기(px)
  fits: boolean                            // 크기 검사(키·캔버스·fits)가 모두 맞음
  problems: string[]                       // 한국어 문장
}
```

- `FixEdits.joints`의 키는 뼈 이름(회전 중심), `<IK 이름>.end`(손목·발목), `<뼈 이름>.tip`(자식도 IK 끝도 없는 뼈의 끝)입니다. 앞 형식은 기존 수정 결정과 호환됩니다. 알 수 없는 키나 다른 필드가 섞인 자료는 거절합니다. 에이전트가 쓴 `fit.json`의 유한한 소수 좌표는 Python과 똑같이 소수점을 버려 읽지만 앱의 새 수정 좌표는 정수여야 합니다.
- `FixEdits.grip`은 `05-item`의 손에 드는 아이템에서만 허용합니다. 왼쪽 위가 `[0, 0]`이며 두 정수는 각각 0 이상 `size` 미만입니다. 실루엣 밖의 점도 허용하여 손에 붙일 간격을 표현할 수 있습니다. 손에 들지 않으면 최종 잡는 점은 항상 `null`입니다.
- `FixEdits.anchor`·`collision`은 프롭의 `05-prop`에서만 허용합니다. 좌표·범위·부분 수정 이어받기는 4-6절을 따릅니다.
- `FixEdits.edges`는 재질의 `05-material`에서만 허용합니다. 반복 방향에 포함되는 가장자리를 하나 이상 보내며 중복·다른 필드 혼합을 거절합니다(4-7절).
- **누가 언제 쓰나:** 3D 뼈대는 편집 화면에서 손을 뗄 때(`onCommit`) `makerSaveSkeleton` → 유스케이스 `saveSkeleton` → `replaceSkeleton` → `spec.json`. `skeleton.json`과 `skeleton-ref.png`는 "요청 저장" 때만 `projectSide(spec.skeleton)`에서 만들어 씁니다. 에이전트는 `spec.json`의 뼈대를 읽지 않습니다. 기존 `makerSend`·`sendToAgent` 이름은 유지하지만 이 동작은 파일 저장만 하며 `status.json`을 만들거나 에이전트를 실행하지 않습니다.
- `skeleton.json` → `rig.json`: 05가 관절을 그림에 맞추고(`05-joints/fit.json` = `{pivots, ends, tips}`) 사용자 확정을 받습니다. 06은 그 파일과 `06-parts/edits.json`의 칸 배정을 적용하고 `tips`, `edits`, `symbols`, `base`, `parts/`를 만듭니다. 결과는 그대로 `rig2d.py render`가 읽습니다(`radius`, `part`, 슬롯 `bones`, `tips`, `edits`는 그리기에 쓰지 않고, `rest`는 서 있는 자세 미리보기(`rig2d.toward`)만 씀). 뼈 이름·부모·IK 사슬·슬롯은 고치지 않습니다. 관절·부위를 한 단계에서 하던 옛 `05-split` 매니페스트는 2026-11-17부터 지원하지 않으며 `prepare`가 멈춥니다.
- 원래 좌표가 겹치는 길이 0의 어깨·엉덩이와 그 하나뿐인 자식은 같은 관절로 취급합니다. IK 아래뼈의 자식 회전 중심이 원래 IK 끝과 같으면 그 회전 중심과 IK 끝도 함께 옮깁니다. 화면의 미리보기와 `status.py`의 맞춤 저장이 같은 연결 규칙을 씁니다.
- 새 관절·부위 단계와 다시 요청은 확정한 `04-touch/base.*`를 쓰거나 내보내지 않습니다. 다시 합친 그림은 항상 `base.png`와 비교합니다. 원본이 바뀌었으면 픽셀 그림을 앱에서 다시 요청하도록 멈춥니다.
- 원본과 확대 검토 그림은 단계 폴더에 둡니다. 앱은 한 번에 그림 하나만 읽어 확대하고 밝은·어두운 배경을 전환합니다.

### 4-3. 앱이 진행을 아는 방법

1. `watch.ts`의 대상에 `<game>/art/make`를 더하고 scope는 `'maker'`입니다. 이 폴더에서는 `.json` 변화만 신호로 봅니다(그림이 수십 장 써질 때마다 다시 읽지 않도록. 에이전트는 그림을 다 쓴 뒤 `status.json`을 씀).
2. 기존 200ms 묶음 뒤에 `EVENTS.changed { gameId, scope: 'maker' }`를 보냅니다.
3. 화면은 열려 있는 에셋의 `makerGet`을 다시 부릅니다. 메인은 `readProgress` → `mergeJob(manifest, status, decisions, now, kind)` → 화면용 값을 돌려줍니다. 요청 저장 전의 단계는 `kind`의 기본 목록을 쓰며, 저장 뒤에는 매니페스트를 따릅니다.

`mergeJob`은 내부 단계마다 상태, 결과, 검사, 아직 처리되지 않은 결정(`waiting`), 행동 가능 여부를 줍니다. 제작 화면의 배지와 다음 할 일은 이 결과를 `makerStages(job, now)`·`stageTask`에 넘겨 계산합니다. 기존 `nextHint`는 호환을 위해 남깁니다. 저장 뒤 에이전트가 시작하기 전에 `spec.json`이 바뀌어 sha256이 manifest의 `specSha256`과 다르면 `getMake`가 `stale`을 켭니다. 기준·요청·제작 화면은 이때 같은 `job.hint`를 보여 줍니다. 캐릭터는 "저장한 뒤 뼈대나 기준이 바뀌었습니다. 요청을 다시 저장하세요.", 아이템은 "저장한 뒤 크기나 기준이 바뀌었습니다. 요청을 다시 저장하세요."입니다. 아이템 시점이 달라졌으면 "시점이 바뀌었습니다. 요청을 다시 저장하세요."를 우선합니다. 요청 화면은 가장 중요한 버튼 "다시 저장"을, 제작 화면은 "요청 다시 저장"을 보여 주며 두 화면 모두 실행 명령을 숨깁니다.

편집 중 자기가 쓴 `spec.json` 때문에 신호가 와도, 편집 화면은 끌고 있는 동안 다시 읽은 뼈대로 덮어쓰지 않습니다(손을 뗀 뒤에만 받아들임).

### 4-4. 요청 저장·실행과 제작 화면 (P1·P2a·P2b·P3)

요청 화면의 "요청 저장"·"다시 저장"은 같은 파일 쓰기입니다. 저장 뒤 아직 `status.json`이 없고 기준이 바뀌지 않았으면 안내 줄은 "요청을 저장했습니다. 아직 아무도 실행하지 않았습니다. 아래 둘 중 한 곳에서 실행하세요."입니다. 아래 "실행하기" 패널에는 "Claude Code 명령 복사"와 "Codex 명령 복사" 버튼이 나란히 있고, 명령 원문은 각각 "자세히"에 둡니다. 도구 이름을 버튼에 그대로 쓰고 복사 결과는 별도의 `role="status"`로 알립니다. "제작 보기"는 보조 이동 버튼입니다. 제작이 시작된 뒤 요청 화면은 제작 화면에서 확인하라고 안내합니다. 8방향은 "따로 쓰는 요청입니다. 기본 제작에는 들어가지 않습니다."로 설명합니다.

- Claude Code: `/make <char>` (`command`와 `runCommands.claude`는 같음).
- Codex: `codex exec -s workspace-write -C '<repo>' --add-dir '<absolute char dir>' '<prompt>'`. 메인은 `app.getAppPath()`의 부모를 저장소로 씁니다. 프롬프트는 `tools/make/RUNBOOK.md`를 읽고 해당 캐릭터 폴더의 제작을 이어서 하며 확인 지점에서 멈추라고 합니다. 게임 폴더가 저장소 밖이어도 되도록 절대 경로와 `--add-dir`를 넣습니다. 모든 가변 인자는 작은따옴표로 인용하고 경로 안 작은따옴표도 이스케이프합니다. 명령은 한 줄이며 앱은 실행하지 않습니다.

대응표는 순수 공용 코드 `shared/maker/stages.ts`의 `KIND_USER_STAGES`에 두고, 안내 문장의 목적격 조사도 각 단계의 `objectParticle`에 둡니다. 파일 버전은 1을 유지하고 매니페스트가 새 캐릭터 6단계·옛 캐릭터/아이템/프롭/재질/타일셋 5단계·맵 3단계 중 하나를 정합니다. 옛 파일을 자동 변환하지 않습니다. 작업 모델·요청문 빌더·도구는 실제 매니페스트의 순서와 확인 지점을 씁니다(새 요청 기본값은 `KIND_STEPS`).

| 사용자 단계 | 내부 단계 |
|---|---|
| 디자인 | `01-design` |
| 픽셀 그림 | `02-pixel`, `03-clean`, `04-touch` |
| 관절 | `05-joints` |
| 부위 | `06-parts` |
| 관절·부위 (옛 요청만) | `05-split` |
| 마무리 (아이템·프롭·재질·타일셋·벽 세트) | `05-item`, `05-prop`, `05-material`, `05-tileset`, `05-wall` 중 종류에 맞는 단계 |
| 칸 색상표 (맵) | `02-pixel`만, 스프라이트 정리·손질 없음 |
| 배치 초안 (맵) | `05-map` |
| 완성 | 모든 내부 단계가 `done`일 때 |

가장 앞의 미처리 결정을 우선하고, 없으면 처음으로 끝나지 않은 내부 단계를 현재 단계로 삼습니다. 이전 단계는 완료, 뒤 단계는 흐린 대기입니다. 따라서 끝난 단계에 다시 요청하면 그 단계에 "실행 기다림 · 에이전트 차례"가 표시됩니다.

| 배지 | 조건 |
|---|---|
| 실행 기다림 · 실행 전 | 요청이 저장됐고 `status.json`은 없음 |
| 실행 기다림 · 에이전트 차례 | 확정·고르기·다시·위치/칸 수정 요청이 아직 처리되지 않았거나, 시작 기록이 있고 현재 `pending` 기록이 3분 넘게 갱신되지 않음 |
| 실행 기다림 · 게임에 넣기 전 | 마지막 확정을 기록했고 게임에 넣기가 남음 |
| 작업 중 | 현재 단계가 `running`, 또는 미처리 결정 없이 현재 단계가 `pending`이고 `updatedAt`이 3분 이내 |
| 멈춤 · 응답 없음 | `running`이고 `now - status.updatedAt > 20분` (정확히 20분은 작업 중) |
| 내 차례 | 현재 단계가 `needs_review` |
| 완료 | 해당 단계가 끝남. 제작의 완성 단계는 모든 내부 단계가 끝나면 열림 |
| 멈춤 · 실패 | 현재 단계가 `failed`. 이유를 결과 아래에 함께 표시 |
| 대기 | 요청 저장 전 또는 뒤 단계 |

시각 `now`는 순수 함수 인자로 받습니다. 화면은 `pending` 또는 `running`이 남아 있을 때 1분마다 시각을 갱신해 파일 변화가 없어도 유예 종료·멈춤을 감지합니다. 오랫동안 응답이 없으면 기존 에이전트가 멈췄는지 먼저 확인하도록 안내합니다.

실행을 기다릴 때는 "실행" 버튼을 보여 줍니다. 자동 이어서 실행이 꺼져 있으면 "실행을 눌러 다음 단계를 시작하세요"라고 안내합니다. 결정을 저장한 뒤에는 저장한 내용도 알립니다. 작업 지시 복사는 "직접 실행하기"에 있습니다.

마지막 검토에서 "확정하고 게임에 넣기"를 누르면 앱이 마지막 확정을 기록한 뒤 등록합니다. 등록에 실패하면 남아 있는 확정 기록으로 "게임에 넣기"를 다시 시도할 수 있습니다.

만드는 중 목록도 `currentStage(makerStages(job, now))`와 같은 상태 이름·`STAGE_TIERS` 색을 씁니다. 종류와 설정을 앞에 붙여 "캐릭터 · 소인 · 관절·부위 · 내 차례", "아이템 · 32px · 마무리 · 내 차례"로 표시합니다. 제작 단계의 배지 색은 작업 중이 `review`, 내 차례가 `attention`, 실행 기다림과 멈춤이 `stopped`입니다. 목록의 저장 전·기록 이상 안내는 별도로 남기며 내부 단계별 배지(`MakerView.stepBadges`)는 없앱니다.

"4 제작" 맨 위에는 "지금 할 일" 한 줄과 가장 중요한 버튼 하나를 둡니다. 실행을 기다리는 단계는 "실행"을, 검토 단계는 그 단계의 확정 버튼을 보여 줍니다. 마지막 확인은 "확정하고 게임에 넣기"를 누릅니다. 실패한 단계에서는 "다시 요청"으로 이유 칸에 초점을 옮깁니다. 픽셀 변환(02) 실패는 "디자인 다시 요청"으로 디자인을 선택하고 이유 칸에 초점을 옮깁니다. 이때 기본 다시 요청 대상도 디자인입니다. 다른 단계의 결과를 보고 있으면 "결과 확인"으로 현재 확인할 단계로 먼저 돌아와야 확정할 수 있습니다. 디자인 후보는 보기 전환으로 한 장씩 보여 주고 "이 그림으로"로 고릅니다. 작업 중에는 상단 버튼이 없습니다.

폭 1100px 이상에서 공통 기준·요청·제작 화면은 실제 시작 위치부터 창 아래 여백까지의 높이에 맞춥니다. 기준은 왼쪽 미리보기와 아래 주 행동을 고정하고 오른쪽 입력 열 안에서만 스크롤합니다. 요청의 실행 패널은 오른쪽에, 제작의 실행 패널·확정 이유·오류는 검사·수정과 같은 오른쪽 열 안에 둡니다. 후보 선택·확정·다시 요청을 저장한 뒤에도 그림을 아래로 밀지 않습니다. 1440×960에서 종류별 기준과 결정 저장 뒤 제작 화면의 페이지 스크롤 없음을 e2e로 검사합니다.

캐릭터 결과는 보기 전환 아래 큰 그림 하나만 보여 줍니다. 관절은 "관절 · 픽셀 그림"을 전환하며 저장 전 이동 좌표를 유지합니다. 첫 관절 확정 전에는 아직 부위를 자르지 않았으므로 관절 그림으로 확인합니다. 부위와 완성은 "부위 색 · 원래 색" 두 단추(합친 그림이 원본과 다르면 "합친 그림 · 확정한 원본", 칸을 칠하는 중이면 "수정할 칸 표시"가 붙음)와 오른쪽 부위 목록을 씁니다. 단추가 하나뿐인 줄은 숨깁니다. 부위 자료가 없는 옛 요청은 저장된 검토 그림을 한 줄의 단추로 씁니다. 폭 1100px 이상에서는 그림 왼쪽, 검사·수정·자세히 오른쪽(300px)의 두 열입니다. 닫힌 자세히는 작게 접고, 그림 영역은 창 높이에 따라 240–332px로 맞춥니다. 관절·칠하기·부위 그림은 `ResizeObserver`로 읽은 실제 내용 영역과 높이 340px 한도에 맞추며 기본 배율은 최대 8배의 정수입니다. 검사 문구는 줄어 사라지지 않으며, 긴 목록과 수정 입력은 오른쪽 안에서 스크롤합니다. 수정 제안은 요청 상자를 보이게 스크롤하고 부위 선택에 초점을 둡니다. 1440×960에서 색 지도·칠하기의 그림·주 행동·보내기 단추, 검사 문구 높이·보기 선택 너비·페이지 높이를 e2e로 검사합니다. 이 환경은 Electron 실행이 막혀 실제 화면 검증은 별도 실행이 필요합니다.

부위 색 지도는 `rig.json` 슬롯의 뒤→앞 순서를 지키고, 각 레이어 위에 순서별 고정 색을 65% 덮어 원래 명암도 남깁니다. 색은 황금각 색상과 8개씩 달라지는 명도(64·45·80%)를 씁니다. 밝힌 부위(마우스를 올린 부위, 없으면 고정한 부위)는 원래 색으로 맨 위에 다시 그리고, 둘레 8칸 외곽선·관절 점·뒤 부위에 가려진 칸의 빗금(`hiddenCells`)을 더하며 나머지는 25%로 흐립니다. 그림 위 마우스는 그 칸의 맨 앞 부위(`topLayer`)를 고르고 이름을 옆에 띄웁니다. 레이어 PNG가 없으면 `parts/<부위>.json`의 `at`·`rows`와 rig의 `symbols`로 복원하고, 둘 다 없으면 해당 목록 단추를 끄고 누락을 알립니다. 부위 읽기는 부위·완성에서만 켜고, 부위 단계의 시도·종료 시각·상태·결과·검사가 바뀔 때 갱신합니다. 새 자료를 읽는 동안 이전 그림을 유지하고 heartbeat의 `updatedAt`만으로는 다시 읽지 않습니다.

연결 검사(±각도 회전의 틈·분리)는 알림이며 자세히의 "회전 점검 (참고)"에서 관절을 고르면 그 움직임 그림을 봅니다. 확정을 막지 않고 이유도 묻지 않습니다. 배정 의심 칸은 늘 켜 두면 무엇인지 알 수 없어, 그 의심 항목이나 칸이 든 부위에 마우스를 올렸을 때만 자홍색으로 보입니다. 이때 칸이 든 부위는 노란 테두리, 제안 부위는 하늘색 테두리로 함께 보이고, 목록에는 "의심 n칸"으로 붙습니다. "○○ 부위로 고치기"는 P2a의 칠하기에 칸·대상을 채우고 요청 상자를 열며 실제 결정 저장은 보내기 때만 합니다. 검사 항목의 존재 여부를 따로 읽어 옛 파일에는 "연결 검사 기록이 없습니다"·"아직 배정 검사 기록이 없습니다"를 안내합니다. 없는 결과를 통과로 해석하지 않습니다.

관절 화면은 기준 그림 위에 맞춘 관절과 뼈 선을 그립니다. 내 확인 차례에는 회전 중심·IK 끝·말단 끝을 끌거나 초점이 있는 점에서 방향키로 1칸씩 옮기고 선택한 뒤부터 논리 좌표를 봅니다. 같은 자리에 겹친 길이 0의 띠뼈는 손잡이를 중복하지 않고, 손잡이 이름은 어깨·엉덩이·손목·발목 등 한국어로 표시합니다. 끌기 시작점의 차이를 유지해 처음 움직일 때 튀지 않습니다. 보내지 않은 이동이 있으면 "옮긴 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요."와 함께 확정을 막고 "관절 되돌리기"를 제공합니다. 같은 단계를 다시 눌러도 편집과 확정 차단을 유지합니다. "다시 요청"의 이유는 선택 사항이며 "이 위치로 다시 요청"으로 `fix`를 저장하면 미전송 이동을 비웁니다. 읽기 전용 설명은 "저장된 관절 위치입니다."입니다. 부위는 처음에 아무것도 고르지 않고, 실제 부위 목록에서 고른 뒤 불투명 칸만 클릭·끌기(또는 방향키·Enter)로 칠합니다. 지우기·Shift와 "모두 지우기"로 되돌리고, 보기 전환을 해도 칠한 칸을 유지합니다. "이 칸들을 ○○ 부위로 다시 요청"은 칸·부위와 선택 이유를 저장하며 부위를 고르지 않으면 꺼져 있습니다. 수정 칸을 열 때 선택 사항인 이유로 초점을 자동 이동하지 않고, 다른 이유 초점 이동에도 `preventScroll`을 씁니다. 확정·수정 모두 에이전트가 이어서 실행해야 처리됩니다.

그림 옆(좁은 창에서는 아래)에 자동 검사 요약(검토 체크 제외한 총수·실패 수·사용자 검사 이름), 검토 의견 한 줄과 "저장한 결정"을 둡니다. 수정·다시 요청 칸은 처음에는 닫혀 있고 "다시 요청" 단추로 그 자리에서 엽니다. 실패 이유·검토 의견·결과 캡션의 내부 단계 번호와 파일 이름은 사용자 단계 이름·"결과 파일"로 바꿔 표시하고 원문은 자세히에 둡니다. 옛 요청의 맨 번호 05도 그 요청의 단계 목록을 보고 "관절·부위"로 바꿉니다. 다시 요청 설명은 "픽셀 그림 중 손질부터 다시 합니다"처럼 사용자 단계와 세부 작업을 함께 적습니다. 자세히의 "여기서 다시 요청"도 유지하되 저장 성공, 현재 단계·시도·캐릭터 변경 때 대상을 초기화해 지난 선택이 새 시도에 남지 않습니다.

내부 단계 번호, 파일 이름·위치, 단계별 이전/현재 결과와 전체 검사 목록, 레이어 이름은 "자세히" 안에 둡니다. 닫힌 동안에는 본문을 마운트하지 않아 숨은 그림을 IPC로 읽지 않습니다. 합친 그림 비교 요약은 선택한 그림 아래입니다.

### 4-5. 종류 등록표와 아이템 (P3)

종류별 분기는 아래 등록표에 모읍니다. P5–P7은 각 표에 새 종류를 등록하고 그 종류의 처음 화면·마무리 도구를 더합니다. 공통 기준·요청·제작 화면과 결정 저장은 그대로 씁니다. `ReadyAssetKind`는 `ASSET_KINDS` 중 `ready: true`에서 유도하며 각 표는 이 종류 전체를 요구하는 `Record` 또는 종류별 매핑 타입입니다. 종류마다 다른 spec·설정·화면 인자는 해당 키의 타입으로 받습니다. `kindOf`가 종류 없는 옛 spec을 캐릭터로 읽습니다. TypeScript와 Python 등록표의 누락도 같은 사용 가능 종류 목록과 대조합니다.

| 관심사 | 등록표 |
|---|---|
| 종류·사용 가능 여부·크기·게임 시점 | `kinds.ts`: `ASSET_KINDS`, `ITEM_SIZES`, `CameraView`, `DEFAULT_TILE_SIZE` |
| spec 읽기 | `files.ts`: `SPEC_PARSERS` (kind가 없으면 캐릭터) |
| spec 생성·종류별 설명·잠금·요청 검사 | `spec.ts`: `SPEC_STARTERS`, `SPEC_FACTS` |
| 처음 화면·탭 이름·기준 왼쪽 정보 | `kindScreens.tsx`: `KIND_SCREENS` |
| 설정 저장·수정 검사 | `usecases.ts`: `SETUP_SAVERS`, `FIX_PROBLEMS` |
| 내부 단계·읽을 수 있는 옛 순서·수정·확정·실패 안내 | `steps.ts`: `KIND_STEPS`, `SUPPORTED_STEP_ORDERS`, `StepDef.fix`·`fixLabel`·`unsentMessage`·`localRedo`·`confirmChecks`·`confirmReason`·`failureRedo`·`reviewTask`; Python `status.py`: `KIND_STEPS`, `STEP_RULES`의 `gateChecks`·`kindGates`·`reasonCheck`·`pictureChecks`·검토 문구 |
| 사용자 단계 | `stages.ts`: `KIND_USER_STAGES` |
| 단계 요청·01 프롬프트 | `requests.ts`: `REQUEST_BUILDERS`, `DESIGN_PROMPTS` |
| 요청 저장 때 쓰는 참조 파일·시점 기록 | `usecases.ts`: `REQUEST_REFERENCES`, `CAMERA_REQUESTS` |
| 마지막 결과 화면·바탕 전환 여부 | `FinalOutput.tsx`: `FINAL_OUTPUTS`, `OUTPUT_BACKDROPS` |

생성은 `createAsset`으로 들어오고 설정 저장은 공통 `makerSaveSetup` IPC와 종류별 설정 합집합으로 보냅니다. 옛 `createCharacter`·설정 IPC·템플릿 시작 인자는 호환 진입으로 남깁니다. `MakeJob.kind`로 사용자 단계를 고르며 단계 id 순서를 대조해 종류를 추측하지 않습니다. 수정 가능 여부·이동 안내·다시 요청 범위는 단계 자료에서 읽고, 최종 보기는 공통 `FixEdits`와 변경 콜백을 받습니다. 수정 위치는 종류별 `FIX_PROBLEMS`에서 검사하며 아이템은 캐릭터의 뼈·부위 인자를 받지 않습니다. 관절 연결·칸 칠하기의 실제 계산과 화면은 캐릭터 전용으로 유지합니다. Python도 변환·검토·비교 키를 종류별 함수로 나누고, 단계별 수정·보관·앞 단계 확인·이어받기는 `STEP_RULES`에서 정합니다.

아이템은 **1 크기 · 2 기준 · 3 요청 · 4 제작**입니다. 크기 화면에서 이름, 정사각형 크기(16·24·32·48px), 손에 드는 물건인지를 정합니다. 처음은 32px·손에 들지 않음입니다. 기준 왼쪽은 뼈대 대신 크기·1px 여백·손에 드는지 보여 주며 장비 입력은 숨깁니다. 기본 격자는 크기×크기이고 사용자가 직접 바꾼 격자는 크기를 바꿔도 유지합니다. 크기 저장이 끝난 뒤 다음 화면으로 이동하며, 제작이 시작되면 설정을 잠급니다.

아이템 기준은 공통 그림체 목록을 간단한 선택기로 보여 주며 캐릭터의 뼈대 이동 링크·8방향 안내를 쓰지 않습니다. 디테일 예시는 물건에 맞추고 요청 화면에는 뼈대 없이도 팔레트를 보여 줍니다. 종류별 화면을 읽는 동안 캐릭터 화면을 먼저 표시하지 않습니다. 왼쪽 목록 제목은 **에셋**이며 기존 접근성 이름 `캐릭터 목록`은 유지합니다. 완성된 행은 `art/make/<이름>/spec.json`에서 종류를 읽고, 없거나 읽을 수 없으면 기존 캐릭터로 표시합니다.

아이템 내부 단계는 `01-design`(후보 선택) → `02-pixel` → `03-clean` → `04-touch`(픽셀 그림 확정) → `05-item`(마무리 확정)입니다. 사용자에게는 **디자인 → 픽셀 그림 → 마무리 → 완성**으로 보입니다. 캐릭터의 새 6단계·옛 5단계는 유지합니다.

01은 `frameLine`·대상·필수 디테일·팔레트 문장과 공통 `artStylePrompt`를 재사용합니다. 캐릭터와 같은 4–16배 정수 배율 규칙을 적용하고, 물건 하나를 가운데 놓고 논리 격자 바깥 한 칸을 투명하게 남기도록 요청합니다. `_game.json`의 옆모습은 횡스크롤 줍기 아이콘의 옆/45° 모습, 탑다운은 위에서 본 3/4, 쿼터뷰는 2:1 아이소메트릭입니다. 아이템은 뼈대·8방향 요청이나 참조 그림을 저장하지 않으며 `directions`는 `null`입니다. 별도 프레임 PNG도 만들지 않습니다. `gen.sh`는 참조 파일이 있을 때만 붙입니다.

요청 매니페스트의 선택 필드 `view`에 아이템 시점을 저장합니다. 실행 전 `_game.json`의 시점과 달라지면 앱과 `prepare`가 요청 다시 저장을 안내합니다. 이미 시작한 요청은 원래 시점으로 이어가며, 옛 매니페스트에 `view`가 없으면 옆모습으로 읽습니다. 캐릭터는 시점에 따라 요청문을 바꾸지 않으므로 기존 동작을 유지합니다.

02는 1–2px 잡티를 먼저 지우고 불투명 영역을 자릅니다. 크면 캐릭터와 같은 줄 고르기(`shrink`)를 긴 축에 적용하고 가로가 길면 전치합니다. 작은 색 디테일·외곽선 비용을 계산하고 큰 그림은 여러 차례 줄여 1px 여백 안에 맞춘 뒤 가운데 놓습니다. 작은 그림을 키우지 않습니다. 축소하며 모든 칸이 사라지면 디자인 재요청으로 안내합니다. 키 검사 대신 비어 있지 않고 여백 안에 들어가는지 검사합니다. 03은 원래 뼈대에 의존하지 않아 그대로 씁니다. 04 비교 그림은 같은 게임·같은 크기의 다른 아이템만 나란히 놓고, 없으면 단독으로 만듭니다. 04의 `fits`가 정해진 정사각 크기·빈 그림·1px 여백을 검사하며 실패하면 앱과 `prepare`가 확정을 막습니다. 실패 설명에는 실제 크기나 닿은 가장자리를 적습니다.

`item.py`는 확정한 `04-touch/base.png`를 읽어 루트에 `<이름>.png`, `item.json`(`{size, grip}`), `base` 레이어 하나인 `<이름>.aseprite`를 만듭니다. Aseprite CLI가 없거나 내보낸 픽셀이 원본과 다르면 실패입니다. `05-item/review/`에는 밝은·어두운 바탕의 1·4배 그림을 둡니다. 크기와 여백, 팔레트, 이진 투명도, 외곽선 빈칸, 잡는 점, Aseprite 일치를 검사합니다. 외곽선 자동 검사는 기존 03·04와 같은 가장 어두운 색 규칙이고, 색 외곽선의 색별 연결은 04의 직접 검토에 맡깁니다.

손에 드는 물건의 첫 잡는 점은 에이전트가 `04-touch/review/grip.png`의 좌표 눈금과 그림을 보고 `item.py --grip X Y`로 정합니다. `05-item/review/grip.png`에는 선택한 점을 표시해 다시 검증합니다. 앱 마무리·완성은 큰 그림 하나에 1·2·4배 선택과 공통 밝은·어두운 바탕 전환을 둡니다. 내 확인 차례에는 그 그림의 점을 끌거나 방향키로 옮깁니다. 보내지 않은 이동이 있으면 확정을 막으며 되돌릴 수 있습니다. "이 잡는 점으로 다시 요청"은 P2a의 `fix`로 저장합니다. `prepare`는 지난 마무리와 루트 최종 파일을 보관하고 `fix`일 때만 `05-item/grip.json`에 `{grip, source: "app"}`을 씁니다. `item.py`는 이 파일을 만들지 않고 앱 출처만 매 실행에서 명령줄보다 우선하며, 다른 `--grip`을 무시하면 경고합니다. 이유만 적은 다시 요청은 좌표 파일을 이어받지 않아 새 점을 고를 수 있습니다. 04와 앞 단계는 그대로 둡니다. 손에 들지 않는 물건에는 잡는 점 조작·선택 이유 문구가 없고 이유를 적어야 다시 요청할 수 있습니다. 다시 만들기·확정 모두 입력 해시와 확정한 Aseprite 그림의 변경 여부를 검사합니다. 05의 그림 검사(`fits`·`palette`·`alpha`·`outlineGaps`)가 실패하면 마무리 대신 픽셀 그림을 다시 요청하도록 안내합니다. 내보내기 오류는 짧은 문장으로 표시하고 `item.json`은 "아이템 정보"로 부릅니다. 마무리 확인 지점에서는 에이전트가 멈춥니다.

### 4-6. 프롭 (P4)

프롭도 **1 크기 · 2 기준 · 3 요청 · 4 제작**이며, `ASSET_KINDS.ready`와 P3의 모든 등록표에 연결합니다. 이름, 차지하는 칸(가로·세로 정수 1–8), 위쪽 여유(정수 0–8칸), 그림자 유무를 정합니다. 처음 값은 1×1칸·위쪽 2칸·그림자 없음입니다. 크기 입력은 짧은 행으로 모으고 미리보기는 옆에 두어 1440×960에서 페이지가 스크롤되지 않습니다. 새 에셋의 게임 시점 옆에서 한 칸 크기(정수 8–64px)를 실제로 바꿨을 때만 `_game.json.tileSize`에 저장합니다. 잘못된 한 칸 크기가 캐릭터·아이템 선택을 막지 않습니다. 필드가 없는 옛 게임은 16px이고, 시점만 저장하는 옛 호출과 모르는 기존 필드를 보존합니다. 새 프롭은 생성 당시의 한 칸 크기와 시점을 `spec.prop.tileSize`·`view`에 복사하며, 게임 값을 바꿔도 기존 프롭은 유지합니다. 시작 전에는 "게임의 한 칸 크기로 맞추기"로 현재 게임 크기를 가져올 수 있습니다. 시점은 설정 저장으로 바꾸지 않습니다.

캔버스와 기준 격자는 사용자가 따로 바꾸지 못합니다. 옆모습·탑다운과 `prop.view`가 없는 옛 프롭은 `W = w × tile`, `H = (h + allowance) × tile`로 유지합니다(최대 512×1024px). 새 쿼터뷰는 `W = ceil((w+h) × tile/2)`, `H = ceil((w+h) × tile/4 + allowance × tile)`입니다. 바닥 마름모는 `unit = tile/2`로 그려 가로 `(w+h) × tile/2`, 세로 `(w+h) × tile/4`의 실제 2:1 크기를 유지합니다. 소수 좌표를 포함하는 바닥 경계 상자는 바깥쪽 정수로 반올림해 `(0, allowance × tile, W, H − allowance × tile)`로 둡니다. 옛 프롭의 마름모 안내는 종전 직사각 영역에 맞춘 모양으로 유지합니다. 잘못된 입력의 크기 요약은 "—"이며, 논리 격자 면적이 98,304px을 넘으면 그림 생성이 크기를 맞추지 못할 수 있다고 알립니다. 크기를 몰래 제한하지 않습니다. 공통 기준의 설명·꼭 남길 디테일·팔레트·그림체·외곽선을 쓰고 장비·뼈대·8방향 요청은 쓰지 않습니다. 내부 단계는 01 → 02 → 03 → 04(픽셀 그림 확정) → `05-prop`(마무리 확정), 사용자 단계는 디자인 → 픽셀 그림 → 마무리 → 완성입니다. 시작 뒤 설정을 잠급니다.

01은 프롭 하나와 투명 배경을 요청합니다. 옆모습은 아래 바닥선에 서며, 탑다운은 위에서 본 3/4와 지면의 바닥 영역, 쿼터뷰는 2:1 아이소메트릭과 마름모 바닥을 씁니다. 그림자가 있으면 별도 `SHADOW:` 문장에서 바닥 영역 안의 작고 경계가 또렷한 그림자를 요청합니다. 위쪽 여유가 0이면 여유 높이 문장은 생략합니다. `shared/maker/prop.ts`의 순수 `propReference`가 회색 타일 격자·파란 바닥 테두리/마름모·빨간 아래 바닥선을 만들고, 기존 PNG 작성기로 4–16배 정수 확대해 `prop-ref.png`에 저장합니다. 표시를 결과에 복사하지 않도록 프롬프트에 적습니다. `gen.sh`는 이 파일을 먼저 붙이고, Codex는 RUNBOOK대로 직접 붙입니다. 저장된 `prop.view`를 요청·참조·실행 전 검사에 함께 쓰며, 이 필드가 없는 옛 프롭만 게임 시점 변경 때 요청 재저장을 요구합니다.

02는 뼈대 없이 격자·팔레트·잡티를 정리하고, 크면 기존 줄 고르기로 긴 축부터 줄입니다. 작은 그림은 키우지 않습니다. 가로 중앙에 놓고 불투명 영역의 마지막 줄을 `H−1`에 맞춰 바닥에 세웁니다. 위·양옆은 1px 이상 비우고 아래는 바닥 접촉을 요구합니다. 03은 공용 정리이고, 04의 `fits`는 캔버스·빈 그림·위/양옆 여백·바닥 접촉을 검사합니다. 실패하면 실제/필요 크기·빈 그림·닿은 가장자리 이름·바닥 미접촉을 구별해 알리고 확정을 막습니다. `04-touch/review/base-{1,4}x-{light,dark}.png`는 같은 게임의 footprint·tileSize·heightAllowance·저장된 view가 같은 프롭만 나란히 놓은 일반 비교 그림입니다. 타일 격자나 좌표는 없으며, 에이전트는 별도 `04-touch/review/placement.png`의 좌표 눈금·타일 격자·파란 바닥·기본 기준점·상자를 보고 위치를 정합니다. 격자는 그림 위에 약 35%로 덮습니다. 시점·그림자·실제 바닥 모양은 04에서 직접 검토합니다.

`prop.py`는 확정한 `04-touch/base.png`를 읽고 루트 `<이름>.png`, `base` 레이어 하나인 RGB `<이름>.aseprite`, `prop.json`을 만듭니다. JSON은 `{ footprint: [w, h], tileSize, anchor: [x, y], collision: {x, y, width, height} }` 네 필드입니다. 좌표는 왼쪽 위를 `[0,0]`으로 하는 **정수 픽셀 경계**이며 오른쪽·아래 경계도 포함합니다. 기본 기준점은 `[floor(W/2), H]`, 기본 충돌 상자는 바닥 영역 전체(쿼터뷰는 마름모의 정수 경계 상자)입니다. 에이전트가 `--anchor X Y --collision X Y W H`로 실제 단단한 밑부분에 맞춥니다. 04와 05는 바닥 안의 맨 아래 세 줄에서 완전 불투명한 칸의 경계 상자를 `--collision` 제안으로 출력하되 자동 적용하지 않습니다. 기준점은 캔버스 안, 상자는 바닥 영역 안에 있어야 하고 너비·높이는 1 이상입니다. 두 값이 모두 유효할 때만 JSON을 쓰며, 잘못된 실행이면 이전 루트 JSON도 지웁니다. PNG는 남기고 앱에서 이동 조작 없이 보여 줍니다. `05-prop/review/placement-{1,4}x-{light,dark}.png` 네 장은 좌표 눈금·그림 위 타일 격자·파란 바닥·초록 상자·분홍 기준점을 표시합니다. 캔버스와 바닥 접촉, 팔레트, 이진 투명도, 외곽선 빈칸, 기준점·상자 범위와 Aseprite 내보내기 픽셀 일치를 검사합니다. Aseprite CLI가 없으면 완료할 수 없습니다.

앱 마무리·완성은 같은 그림 위에 35% 타일 격자·기준점·상자를 보여 주며 1·2·4배·맞춤과 밝은·어두운 바탕을 전환합니다. 시작 배율은 `ResizeObserver`로 읽은 실제 내용 영역 안에 그림과 여백이 모두 들어가는 가장 큰 1·2·4배이고, 1배도 크면 맞춤입니다. 확인 대기에는 기준점 하나와 상자 모서리 넷을 끌거나 방향키로 1px씩 옮깁니다. 손잡이는 항상 화면 반지름 6px이고 기준점을 마지막에 그려 겹친 모서리보다 위에 둡니다. 각 손잡이는 현재 좌표를 알리며 아래 요약은 영역의 왼쪽·위·크기를 구별합니다. 이동 범위를 제한하고 모서리가 서로 넘어가지 않게 합니다. 보내지 않은 변경은 확정을 막고 되돌릴 수 있습니다. 다시 요청은 변경한 필드만 `{anchor?, collision?}`로 보내며 적어도 하나가 있어야 합니다. 완료 보기에는 이동 조작이 없습니다. 05의 그림 검사가 실패하면 04를 다시 요청하도록 안내합니다.

`prepare`는 위치 수정 때 지난 `05-prop`과 루트 최종 세 파일을 보관하고, 앱에서 보낸 필드만 `05-prop/placement.json`에 `{anchor?, collision?, source: {anchor?: "app", collision?: "app"}}`으로 이어받습니다. 앱 출처 필드만 `prop.py`의 명령줄보다 우선하고 나머지 필드는 명령줄 또는 기본값으로 다시 고릅니다. 다른 필드를 다음에 고치면 앞서 보낸 사용자 필드도 유지합니다. 이유만 적은 다시 요청도 사용자 필드를 보존하고 에이전트 필드는 다시 판단하게 합니다. 옛 `source: "app"`은 그 파일에 있는 필드 모두 앱 출처로 읽고 새 형식으로 이어받습니다. 04와 앞 단계는 바꾸지 않습니다. 입력 해시와 확정한 Aseprite 그림의 변경 검사도 아이템과 같습니다. 에이전트는 마무리 확인에서 멈춥니다.

### 4-7. 재질 (P5)

재질은 **1 크기 · 2 기준 · 3 요청 · 4 제작**이며, 디자인 → 픽셀 그림 → 마무리 → 완성으로 진행합니다. `material.ts`는 설정·반복 방향·이음새 이름·수정·결과 파서를 모읍니다. `MaterialSetup.tsx`에서 이름, 읽기 전용 한 칸 크기, 반복 방향(가로·세로·모두), 변형 수(1–4종)를 정합니다. 기본값은 모두·1종입니다. 한 칸 크기는 생성 당시 `_game.json.tileSize`(8–64px, 누락 16)를 복사하며 시점도 함께 저장합니다. 이후 게임 설정이 바뀌거나 반복 방향·변형 수를 저장해도 이 두 스냅숏은 유지합니다. 만들기 시작 뒤 설정은 잠깁니다. 기준 격자는 항상 `(tileSize × 2)²`이며 외곽선은 없음, 장비는 빈 목록으로 고정합니다.

01은 전체가 불투명한 이음매 없는 무늬 견본을 요청합니다. 평평하고 고르게 밝게, 팔레트·그림체·반복 방향을 지키며 외곽선·그림자·투명 여백·참조 표시를 넣지 않습니다. 옆모습은 벽이나 지면의 면, 탑다운은 위에서 본 바닥, 쿼터뷰는 아이소메트릭 타일 윗면의 무늬를 **직사각 UV로 펼친 모습**입니다. 쿼터뷰도 실제 PNG는 빈 곳 없는 사각형이어야 사방으로 이어집니다. 뼈대·바닥 참조·8방향 요청은 만들지 않습니다. `requests.ts`의 재질 전용 그림체 문장은 선택한 스타일의 특성을 무늬에 적용하며 뼈대·자세·의상 지시를 쓰지 않고 의도적인 알갱이를 허용합니다. 저장 시점은 재질 스냅숏을 따릅니다.

02는 인물 배치·크기 줄이기·투명 여백 없이 타일 자체를 캔버스로 씁니다. 한 타일 또는 변형 수만큼 가로로 놓인 논리 픽셀 줄이면 그대로 쓰고, 확대 견본은 `detect_grid` 없이 알려진 `(tileSize × 2)²` 격자의 블록 대표색으로 복원합니다. 정사각 비율 허용 오차는 5%, 칸 안 대표색 일치율은 85% 이상이며 미달하면 `grid` 검사에 이유를 남겨 실패합니다. 팔레트 복원 뒤 모든 타일 창 중 내부 대비가 견본 대비의 절반 이상인 후보를 남기고 최대 이음새 점수가 가장 낮은 창을 고릅니다. 같은 점수면 견본 대비와 가까운 창을 고릅니다. `pixel.py --offset X Y`는 복원된 논리 격자의 왼쪽 위 좌표로 선택을 덮어씁니다. 투명 견본은 거절합니다. 03은 팔레트 매핑만 하여 02의 질감 알갱이를 보존하고 03·04는 옛 외곽선 값과 관계없이 외곽선 규칙을 건너뜁니다. 04의 `fits`는 실제/허용 크기를 알리고 `alpha`는 빈 칸 없이 완전 불투명한지 검사합니다. 크기·팔레트·불투명이 실패하면 앱과 Python 모두 확정을 막습니다. 비교 키에는 타일 크기·반복 방향·변형 수·시점을 포함합니다.

`material_tile.py`는 기존 팔레트 분류용 `material.py`와 별개입니다. 확정한 04를 읽어 `05-material/tiles.png` 작업본과 루트 `tiles.png`·`material.json`을 만듭니다. 한 타일이면 변형마다 타일 크기에 비례한 내부 무늬 두 덩어리를 재질의 팔레트로 바꿔 초안을 만듭니다. 덩어리 한 변은 `max(2, ceil(tileSize / 8))`, 대체색 RGB 거리의 제곱은 24² 이상입니다. 가로 변형 줄이나 이어받은 작업본은 그대로 쓰며 에이전트가 Aseprite에서 의도적인 무늬로 다듬습니다. 변형 쌍마다 테두리를 제외한 내부의 `max(4, ceil((tileSize−2)² × 0.015))`칸 이상에서 RGB 채널 차이가 8 이상이어야 합니다. 미달하면 `variants`를 주의·실패 상태로 두고 "변형이 거의 같습니다"로 확정을 막습니다. 선택한 반복 축의 가장자리 픽셀만 첫 변형과 바이트 단위로 같아야 합니다.

이음새 검사는 요청한 반복 축만 봅니다. 각 경계에서 마주 보는 RGB의 평균 절대 차이 `difference`를 구하고 같은 축의 내부 인접 줄 차이의 **75백분위**를 `inside`로 둡니다. 허용값은 `max(8, inside × 1.5 + 4)`, 점수는 `difference / threshold`입니다. 1을 넘으면 `fail`, 0.8을 넘으면 `warning`입니다. 내부 인접 줄 차이의 평균이 4 이상인데 감싼 경계 차이가 1 이하면 복사한 줄일 수 있어 "가장자리 줄이 겹쳐 보일 수 있습니다" 주의입니다. 같은 연결을 재는 왼쪽·오른쪽, 위쪽·아래쪽 점수는 각각 같습니다. `material.json`은 `{version: 1, tileSize, repeat, variants, seams}`이며 `seams`는 변형별 `{edge, difference, inside, threshold, score, ok, severity?, detail?}[]`입니다. 새 선택 필드가 없는 옛 v1도 읽습니다. 3×3 반복의 4배 그림과 이음새·변형 검토 자료는 `05-material/review/`에 둡니다. 등록 결과에는 루트 `tiles.png`와 `material.json`을 넣으며 검토 자료는 제작 폴더에서 봅니다.

05는 확정한 04의 크기·팔레트·불투명 결과를 별도 `confirmedPicture` 검사로 남깁니다. 이 검사 실패만 픽셀 그림으로 돌아갑니다. 04는 유효하고 작업본의 크기·팔레트·불투명이 실패하면 `failed`로 두고 "마무리 다시 요청"을 제공합니다. 이음새·가장자리 일치·변형 실패는 `needs_review`로 남깁니다. **이음새만 실패하면 공백 제거 후 1–200자 사용자 이유로 확정**하며 옛 severity 없는 이음새 실패도 같은 규칙입니다. 이음새 주의는 이유가 필요 없고 크기·팔레트·불투명·변형·가장자리 실패는 계속 막습니다. 이 정책과 지금 할 일·실패 재요청 대상은 `StepDef`·`STEP_RULES`에서 읽습니다.

`MaterialOutput.tsx`는 반복 방향에 맞는 큰 그림(모두 3×3, 가로 3×1, 세로 1×3), 변형 섞기, 나란히 보기를 전환합니다. 변형 선택은 반복 보기의 여러 변형에서만 나타나며 불투명 타일에 바탕 전환은 없습니다. 중앙 타일의 가장자리 띠 전체를 클릭·Enter/Space로 표시하고 방향키로 다른 경계에 초점을 옮깁니다. 색 표시는 그림 바깥에 있어 이음새 픽셀을 덮지 않으며 실패는 붉은색·주의는 주황색·선택은 노란색, 초점은 흰 점선입니다. 한국어 이름·좌표·검사 상태·선택을 읽으며 표시 지우기도 제공합니다. 조작 안내는 반복 보기에서만, 점수는 자세히 안에서 보여 줍니다. 읽기 전용 크기는 일반 입력과 구별하며 `alpha`는 "빈 칸 없음"으로 표시합니다. 그림과 표시 지우기·옆 경고를 포함해 1440×960의 설정·기준·요청·검토·결정 저장 뒤·완성 페이지 높이를 검사합니다. 완성에는 이음새 수정 조작이 없습니다.

`fix.edges`는 반복 축의 가장자리만 허용하며 어떤 변형에서 발견했든 같은 경계를 유지하는 모든 변형을 검토합니다. `prepare`는 수정과 이유만 적은 다시 요청 모두 지난 05·루트 두 결과를 `_attempt-<n>/`에 보관하고 작업 `tiles.png`·`edits.json`을 이어받습니다. 새 경계 표시는 `{edges, source: "app"}`로 이전 표시를 바꿉니다. 표시를 자동으로 칠하지 않으므로 에이전트가 작업본을 고친 뒤 다시 검사합니다. 04 입력 해시·확정 Aseprite 변경 검사를 유지하며 확정한 픽셀 그림과 앞 단계는 바꾸지 않습니다. 에이전트는 마무리 확인에서 멈춥니다.

### 4-8. 타일셋 (P6)

타일셋도 **1 크기 · 2 기준 · 3 요청 · 4 제작**, 디자인 → 픽셀 그림 → 마무리 → 완성입니다. `tileset.ts`에 설정·참조·기하·수정·결과 파서를 모으고, TS와 Python은 `app/src/shared/maker/tilesetRules.json` 한 표의 마스크·방향·섬·Godot 연결 이름을 읽습니다. `TilesetSetup.tsx`는 이름·한 칸 크기·경계 구성(16장/47장)을 위에, 위·아래 재질을 두 열로 놓아 주요 선택을 스크롤 없이 보여 줍니다. 16장은 반 칸 이동한 별도 레이어용, 47장은 Godot에서 칸마다 지형을 칠할 때 고른다는 한 줄 안내를 둡니다. 게임 한 칸 크기(정수 8–64px, 누락 16)와 시점을 생성 당시 `spec.tileset.tileSize`·`view`에 저장하고 이후 설정 저장에서도 유지합니다. 쿼터뷰 타일셋은 짝수만 허용하며 게임 시점 옆의 한 칸 크기를 짝수로 바꾸도록 안내합니다. 기존 홀수 쿼터뷰 파일은 화면에서 읽되 새 요청·설정 저장·도구 실행은 막습니다. 짝수 게임 크기로 새 타일셋을 만들어야 합니다. 이 제한은 프롭·재질에는 적용하지 않습니다. 기준 격자는 섬 캔버스에서 유도하고 외곽선 없음·장비 빈 목록으로 고정합니다.

재질은 `{source: "words", description}` 또는 `{source: "asset", name}`입니다. 말로 쓴 설명은 각각 1–200자이며 앞뒤 공백을 뺀 같은 설명이나 같은 완성 재질을 양쪽에 고를 수 없습니다. `makerMaterials` IPC는 같은 게임의 `kind: material`, 마지막 단계가 `done`, 유효한 `material.json`·팔레트·PNG를 가진 재질만 읽습니다. 고르는 목록은 같은 한 칸 크기로 좁힙니다. P5의 가로 변형 줄 `tiles.png`에서 **첫 tileSize×tileSize 타일만** 잘라 데이터 URL로 보내며, 선택한 재질의 색을 타일셋 팔레트에 합칩니다(공통 64색 제한 유지). 합친 색이 넘으면 재질이나 팔레트의 색을 줄이도록 안내합니다. 요청을 저장할 때도 재질 완성·크기·색을 다시 검사합니다. 삭제·다시 제작·크기 변경으로 쓸 수 없어진 재질은 이름과 원인을 설정·요청 화면에 알리고 다른 완성 재질을 고르거나 말로 설명하도록 안내합니다. `upper-ref.png`·`lower-ref.png`는 선택한 쪽만 저장하며 01의 참조로 붙입니다. 요청 화면에도 섬 참조·선택한 재질 그림을 보여 줍니다. 실행 전에 재질을 말로 설명하는 방식으로 바꾸고 요청을 다시 저장하면 이전 쪽 참조는 지웁니다.

01은 모든 경계 모양이 있는 **섬 견본 한 장**을 정사각형 또는 표준 가로·세로 캔버스에 요청합니다. 참조 프레임의 견본 영역을 뚜렷이 구분하고 바깥 여백은 투명하게 비웁니다. 위 재질 섬을 아래 재질 위에 놓으며 뼈대·8방향·인물·외곽선·그림자는 쓰지 않습니다. 앱의 `tilesetReference`가 중립색 격자 참조 `tileset-ref.png`를 만듭니다. Python은 같은 표의 기하·마스크·배치를 읽으며 참조 PNG를 만들지는 않습니다. 프롬프트는 파란색이 위 재질, 회색이 아래 재질, 검은색이 격자임을 명시하고 이 표시를 결과에 그리지 않도록 합니다. 옆모습은 지면의 표면과 그 경계만, 탑다운은 평평한 바닥, 쿼터뷰는 실제 마름모 타일입니다. 14×14 참조 표는 16장에서 꼭짓점 격자여서 13×13타일, 47장에서 셀 격자여서 14×14타일이 됩니다. 필요한 모든 마스크가 적어도 한 번 나옵니다. 후보 한 장은 “견본을 확인하고 고르세요”로 안내합니다.

사각 타일은 `w=h=tileSize`, 짝수 크기의 쿼터뷰는 `w=tileSize`, `h=tileSize/2`입니다. 쿼터뷰 셀 `(x,y)`의 왼쪽 위는 `round((x−y+rows−1)×w/2), round((x+y)×h/2)`이고 캔버스는 `ceil((cols+rows)×w/2), ceil((cols+rows)×h/2)`입니다. 마름모는 픽셀 중심의 정규화 맨해튼 거리가 1 이하인 칸만 씁니다. 논리 캔버스에 맞춘 참조 배율은 `floor(sqrt(1572864/면적))`을 1–16으로 자릅니다. 큰 섬이므로 캐릭터의 최소 4배 규칙을 적용하지 않습니다. 이 참조 배율이나 타일의 2:1 비율을 생성 PNG 전체의 크기·비율로 요구하지 않습니다.

02는 알려진 **섬 견본 영역**을 찾아 전체 논리 캔버스로 복원합니다. 투명 영역 또는 비율이 다른 불투명 캔버스의 단색 테두리를 배경으로 보고 경계 상자를 구하며, 쿼터뷰 마름모 끝에서 빠진 한 논리 열은 알려진 면으로 복원합니다. 영역 비율 오차 10%·칸 대표색 일치율 85%를 요구하고 알려진 격자의 블록 대표색으로 줄입니다. 1024×1024·1536×1024·1024×1536 등 표준 캔버스를 허용하며, 한 타일만 고르거나 인물 줄 고르기를 하지 않습니다. 빈 그림·작은 견본·비율·흐린 격자·빈 칸·반투명 칸 실패에는 원인과 참조 면·배경·칸을 고치는 방법을 적어 디자인 재요청으로 보냅니다. 03은 팔레트 매핑만 합니다. 04는 전체 캔버스·팔레트·이진 투명도를 검사하고, 사각형 면은 모두 불투명, 쿼터뷰는 조립된 마름모 영역만 불투명해야 확정됩니다. 화면의 `fits`는 “크기”, `alpha`는 “투명 칸”입니다. 비교 키는 경계 방식·크기·시점을 포함합니다.

**마스크·시트 순서와 Godot 4 매핑**

- 16장: 네 꼭짓점 `NW=1, NE=2, SE=4, SW=8`, 0–15 오름차순입니다. 마스크 0은 아래 재질, 15는 위 재질입니다. **dual-grid 세트**이며 데이터 칸 네 개의 꼭짓점 조합으로 그림을 골라 **반 칸 이동한 별도 레이어**에 그립니다. Godot의 기본 칸별 terrain 칠하기는 이 세트를 만들지 않습니다. 연결 이름의 `MATCH_CORNERS` 표시는 꼭짓점 대응 정보이지 기본 칠하기 지원이라는 뜻이 아닙니다.
- 47장: `N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128`. 대각선은 양옆 직교 비트가 모두 있을 때만 남기고, 정규화한 47개 값을 오름차순으로 둡니다. **Godot에서 칸마다 terrain을 칠할 때는 이 세트**를 고르며 `MATCH_CORNERS_AND_SIDES`를 씁니다. 마스크 0도 고립된 **위 재질**이므로 순수 아래 재질은 별도 `lower.png`(검사·수정 인덱스 −1)입니다.
- 시트는 8열이며 `index → [index % 8, floor(index / 8)]`입니다. 각 마스크가 참조 섬에 처음 나오는 행 우선 위치를 잘라 씁니다. Godot에 고정된 시트 순서가 있다는 뜻이 아니며 `tileset.json`의 좌표·마스크·연결 이름으로 등록합니다. 자동 `.tres` 가져오기는 이 범위에 없습니다.

| 용도·비트 순서 | 사각 시점의 연결 이름 | 쿼터뷰의 연결 이름 |
|---|---|---|
| 16장 별도 dual-grid 레이어: NW, NE, SE, SW | TOP_LEFT_CORNER, TOP_RIGHT_CORNER, BOTTOM_RIGHT_CORNER, BOTTOM_LEFT_CORNER | TOP_CORNER, RIGHT_CORNER, BOTTOM_CORNER, LEFT_CORNER |
| 47장 칸별 terrain 칠하기: N, NE, E, SE, S, SW, W, NW | TOP_SIDE, TOP_RIGHT_CORNER, RIGHT_SIDE, BOTTOM_RIGHT_CORNER, BOTTOM_SIDE, BOTTOM_LEFT_CORNER, LEFT_SIDE, TOP_LEFT_CORNER | TOP_RIGHT_SIDE, RIGHT_CORNER, BOTTOM_RIGHT_SIDE, BOTTOM_CORNER, BOTTOM_LEFT_SIDE, LEFT_CORNER, TOP_LEFT_SIDE, TOP_CORNER |

메타데이터 `godot`은 `terrain: 0`, `emptyTerrain: -1`이며 비트가 켜진 자리는 위 terrain 0, 꺼진 자리는 빈 terrain −1입니다. 16장 마스크 0과 47장 `lower.png`는 아래 재질 바탕입니다. 사각 시점은 `shape: SQUARE, layout: STACKED`, 쿼터뷰는 `ISOMETRIC, DIAMOND_DOWN`입니다. `usage`는 16장 `dual-grid`, 47장 `per-cell-terrain`이고 `layerOffset`은 각각 그림 좌표의 `[-tileWidth/2, -tileHeight/2]`, `[0, 0]`입니다. 16장은 데이터 칸 네 개로 마스크를 계산하는 별도 로직이 필요합니다. 47장은 위 terrain을 아래 바탕에 칠합니다. 출처: [Godot TileSet의 모드·연결·배치](https://docs.godotengine.org/en/latest/classes/class_tileset.html), [Godot 4.5 시점별 유효 연결 비트](https://github.com/godotengine/godot/blob/4.5/scene/resources/2d/tile_set.cpp), [빈 terrain −1](https://github.com/godotengine/godot-docs/blob/master/tutorials/2d/using_tilesets.rst).

`tileset.py`는 확정한 `04-touch/base.png`를 잘라 처음 작업본을 만들 때 공유 경계의 모든 픽셀 쌍을 union-find로 묶고 각 집합의 최다 RGBA 팔레트 색으로 맞춥니다. 동률은 처음 나온 색을 고릅니다. 경계 픽셀만 바꾸며, `05-tileset/harmonize.json`과 메타데이터의 `harmonized`에 `{version: 1, changedPixels, pixels: [{tile, x, y, before, after}]}`를 남깁니다. `review/harmonized.png`는 바뀐 칸을 자홍색으로 표시한 검토 섬이며 앱에서 켜고 끄며 수를 확인합니다. 기존 작업본을 다시 실행하면 자동 보정하지 않아 에이전트의 손질을 검사할 수 있습니다.

작업 `05-tileset/tiles.png`·`lower.png`, 루트 `tiles.png`·`lower.png`·`tileset.json`·`tiles.aseprite`, `05-tileset/review/island.png`를 만듭니다. Aseprite는 시트 한 레이어이며 CLI로 다시 내보내 **RGBA 픽셀 배열(pixel arrays)**이 같은지 검사합니다. 메타데이터 v1은 `{layout, tileSize, view, tileWidth, tileHeight, columns: 8, tiles: [{index, bitmask, atlas: [x,y], source: [x,y]}], pairs, mismatches, godot, lower, harmonized}`입니다. 옛 결과의 `harmonized` 생략은 허용합니다. `lower`는 47장에서 `"lower.png"`, 16장에서 `null`입니다(보조 PNG는 둘 다 저장). 16장의 아래 그림은 매 실행마다 현재 작업 0번에서 다시 만들고, 47장은 독립된 아래 타일을 유지합니다. 사용하지 않는 시트 마지막 칸은 투명합니다.

`masks`는 완성 재질 첫 타일의 색(말로 설명한 쪽은 확정 견본의 순수 위·아래 타일 색)으로 픽셀을 가장 가까운 위·아래 재질에 분류합니다. 같은 색 집합은 구별할 수 없어 실패합니다. 16장은 꼭짓점 보간, 47장은 꼭짓점·변 영역을 마스크와 비교하며 별도 아래 바탕도 아래 재질인지 검사합니다. 보정 가능한 경계와 모호한 전이 띠를 빼고 아홉 영역을 각각 검사하며, 어느 영역이든 예상과 다른 픽셀이 40%를 넘으면 실패합니다. 단색·틀린 꼭짓점·틀린 변 견본을 막고 질감의 일부 색 혼합은 허용합니다.

이웃 검사는 원래 꼭짓점/셀 배치를 열거해 **실제로 붙을 수 있는 모든 순서 있는 쌍**을 구합니다. 오른쪽·아래쪽 합계가 16장은 128쌍, 47장은 392쌍이며 순수 아래 타일도 포함합니다. 사각은 맞닿는 끝줄 RGBA를 정확히 비교합니다. 쿼터뷰는 네 배치 홀짝에서 겹치거나 상하좌우로 닿는 모든 마름모 계단 픽셀 쌍을 합쳐 비교합니다. 재질의 허용 오차 점수와 달리 한 칸이라도 다르면 실패입니다. `mismatches`는 `{a, b, direction: "right"|"bottom", pixels}`이며 `pixels`는 색이 다른 픽셀 **쌍** 수입니다. 모든 쌍을 보고하므로 검토 섬에 없는 조합도 자세히 목록에 남습니다.

마무리는 `confirmedPicture`, `fits`, `alpha`, `palette`, `masks`, `neighbours`, `aseprite`를 검사합니다. **이웃만 실패하면** 사용자가 공백 제거 후 1–200자 이유를 적어 확정할 수 있으며 앱·`status.py`가 같은 조건을 지킵니다. 다른 실패는 막습니다. Aseprite만 실패하면 편집 파일 저장을 다시 요청하도록 안내하고 타일을 표시하라는 지시는 숨깁니다. 저장 검사는 성공·실패별 문구를 쓰며 도구는 검사 실패 시 종료 코드 1을 반환합니다. 확정한 견본 실패는 픽셀 그림 재요청, 작업 시트·아래 타일 실패는 마무리 재요청으로 구분합니다. `prepare`는 지난 05와 루트 결과 네 개를 보관하고 작업 PNG 둘·보정 기록·검토 덧그림을 이어받습니다. `fix.tiles`는 중복 없는 0부터 시작하는 실제 타일 인덱스 목록이며 47장의 아래 바탕은 −1입니다. `{tiles, source: "app"}`으로 새 표시를 저장하고 이유만 적은 `redo`에서는 지난 표시를 지웁니다. 에이전트가 작업 PNG를 Aseprite에서 고쳐 내보낸 뒤 도구를 다시 돌립니다. 16장의 아래 바탕은 작업 0번을 고칩니다. 04·앞 단계는 바꾸지 않으며 확인 지점에서 멈춥니다.

`TilesetOutput.tsx`는 큰 조립 섬을 기본으로 보여 주고 타일 모음과 전환합니다. 섬에 나타난 실패 경계는 붉은 선, 시트의 실패 타일은 붉은 테두리, 수정 선택은 노란색, 키보드 초점은 흰 점선입니다. 검토 시트는 16장 4열, 47장 8열로 확대하며 47장의 아래 바탕도 보여 주고 선택할 수 있습니다(내보내는 시트는 모두 8열). 타일을 클릭·Enter/Space로 표시하고 방향키로 초점을 옮기며, 위·아래 끝에서는 같은 열을 유지합니다. 호버·초점의 타일 번호·좌표·10진/2진 연결값을 페이지의 출력 줄에 표시하고 화면 읽기에도 알립니다. 표시를 보내기 전에는 확정이 막히고 표시 지우기를 제공합니다. 내부 경로·전체 실패 쌍은 자세히 안에 있습니다. 완성에서는 수정 표시를 할 수 없습니다. 1440×960에서 설정·기준·요청·제작 상태·검토·다시 요청·완성의 페이지 스크롤이 없도록 그림은 남은 높이에 맞추고 패널 내부를 스크롤합니다.

### 4-9. 맵 (P7)

일반 맵 제작은 **1 구성 · 2 기준 · 3 요청 · 4 제작**을 거치며 사용자 단계는 **디자인 → 칸 색상표 → 배치 초안 → 완성**입니다. 방 편집기에서 만든 맵의 매니페스트는 `05-map`만 담습니다. 방 편집기의 배치를 `05-map/placement.json`으로 읽어 바로 배치 초안부터 시작합니다. 아래 01·02의 그림과 지형 분류 절차는 일반 맵 제작에 해당합니다. `map.ts`에 설정·수정·결과 파서와 좌표 변환을 모읍니다. `MapSetup.tsx`는 이름·가로/세로 각각 8–128칸·완성 타일셋/프롭 선택·최대 2000자 설명을 받습니다. 선택은 모두 비어도 됩니다. 게임의 한 칸 크기(8–64px)·시점을 생성 당시 `spec.map.tileSize`·`view`에 저장하며 쿼터뷰 홀수 크기는 거절합니다. 기준 격자는 맵 칸 수이고 외곽선 없음·장비 빈 목록으로 고정합니다. 설명은 설정과 공통 기준 양쪽에서 2000자 이내의 같은 값을 편집하며 기준 저장도 설정 값을 함께 갱신합니다. 화면을 오가거나 크기를 바꿔도 새 설명을 유지합니다. 구성의 타일셋·프롭 목록은 나란히 두어 프롭과 맵 설명을 페이지 스크롤 없이 볼 수 있습니다.

`makerMapAssets` IPC는 같은 게임의 완성 타일셋·프롭 중 spec·마무리 상태·메타데이터·실제 PNG 치수가 유효한 것만 보냅니다. 설정 목록은 같은 크기·시점으로 좁히고 요청 저장 때도 다시 검사합니다. 옛 프롭의 누락 시점은 옆모습입니다. 타일셋은 P6의 `tiles.png`·`lower.png`·정렬된 마스크 메타데이터를, 프롭은 최종 이름 PNG·`prop.json`의 anchor/충돌 상자를 읽습니다. 프롭 충돌 상자는 미리보기의 이동 경계나 엔진 충돌을 만들지 않습니다. 시작한 맵의 선택은 잠깁니다. 다시 만드는 선택 에셋은 이름과 함께 다시 완성한 뒤 요청하라고 안내합니다. 삭제된 에셋은 이름과 진행 불가 사유를 보이고 같은 이름으로 다시 만들어 완성하거나 새 맵을 만들도록 안내합니다.

01은 게임 카메라의 전체 맵 개념도 두 후보를 요청합니다. 칸 배치·선택한 재질과 프롭의 설명·분위기·공통 그림체·팔레트를 쓰며 뼈대나 인물 프레임은 붙이지 않습니다. 선택 타일셋의 순수 위/아래 타일에서 완전 불투명 RGB 평균을 구해 재질별 대표 hex 색을 나열하고 팔레트에 합칩니다. 평균의 .5는 Python과 같은 짝수 반올림이며 같은 재질은 선택 순서의 첫 타일셋이 기준입니다. P6의 참조 저장 경로를 재사용해 재질별 순수 타일 한 장을 이은 `terrain-ref.png`를 붙입니다. 색이 하나뿐이면 구성 초안은 저장하되 요청은 기존의 두 색 이상 기준을 만족해야 합니다. 사각 시점은 격자 전체를 불투명하게, 쿼터뷰는 2:1 마름모 영역을 불투명하고 바깥은 투명하게 그립니다. `pixel.py`의 맵 분기는 02에서 **한 칸당 한 픽셀인 W×H 팔레트 색상표**로 줄입니다. 사각은 면적 평균, 쿼터뷰는 P6와 공유하는 투명 여백·단색 테두리 배경 탐지를 쓰며 가장 넓은 불투명 줄들의 좌우 끝과 중간 높이로 2:1 마름모를 찾습니다. 위로 나온 기둥·지붕은 위치를 옮기지 않으며 흐린 테두리에 6px 허용치를 둡니다. 칸 안쪽 16점 중 배경·투명 점은 제외하고 거의 모두 배경이면 빈 영역으로 실패합니다. 비단색 불투명 배경·잘못된 비율·내부 빈 영역은 원인과 `pixel.py --box X Y W H` 해결 방법을 알립니다. 수동 상자는 원본 컨셉 픽셀 좌표이며 사각 시점의 면적 평균은 바꾸지 않습니다. 각 색은 가장 가까운 팔레트 RGB로 바꿉니다. 이 작은 불투명 PNG는 스프라이트가 아니며 줄 고르기·외곽선·잡티 정리·Aseprite 손질을 하지 않습니다. 일반 맵 매니페스트는 `01-design → 02-pixel → 05-map`입니다. 03·04를 두면 지형 칸을 잡티로 지우거나 스프라이트 크기로 바꾸므로 건너뜁니다.

`map.py`는 `map_geometry.py`의 분류·기하·미리보기를 씁니다. 선택 타일셋들이 공유하는 재질은 `asset:<이름>` 또는 앞뒤 공백을 뺀 `words:<설명>`으로 합쳐 한 지형 종류로 봅니다. 재질 출처와 관계없이 완성 타일셋의 순수 위/아래 타일에서 불투명 RGB 평균을 구합니다. 이후 원본 재질을 바꿔도 선택한 타일셋의 분류색은 유지됩니다. 같은 재질·재질 쌍은 먼저 고른 에셋이 기준입니다. 색상표 각 칸을 이 합집합의 가장 가까운 RGB에 분류하며 동률은 등록 순서입니다. 타일셋이 없으면 팔레트 색을 `색 1`, `색 2` 등의 지형 종류로 쓰며 옛 hex 이름도 화면에서 같은 이름과 색 견본으로 보입니다. 에이전트는 고른 디자인을 직접 보고 `--prop NAME X Y`를 반복해 0부터 시작하는 정수 칸 위치를 정합니다(최대 1024개). 첫 실행에는 `--prop` 또는 `--no-props`가 반드시 필요합니다. 작업 배치가 있으면 옵션 없는 실행은 유지하고, `--prop`는 프롭 전체 목록만 교체하며 `--no-props`는 모두 지웁니다. `--terrain X Y TERRAIN`은 id 또는 정확한 지형 이름으로 해당 칸만 고치며 반복할 수 있습니다. 이름·좌표·지형 인수는 prepare/start 전에 모두 검사하여 잘못된 명령이 상태를 바꾸지 않습니다. 실행마다 추가·제거·유지한 프롭 수와 바꾼 칸 수를 한국어 출력과 단계 메시지에 남깁니다. JSON 파싱 오류는 원문이나 traceback 없이 한국어로 감쌉니다. 도구는 그림에서 물건을 자동 인식했다고 주장하지 않습니다.

등록기는 `map.json` v1·v2·v3를 읽습니다. v1의 파일은 `map.json`과 `map-preview.png`입니다. 새로 저장한 맵은 바닥만 그린 `map-ground.png`도 포함합니다. 높이 정보가 있는 맵은 v3, 그 밖은 v2로 저장합니다. v2·v3에서 사용하는 방 그림은 `05-map/pictures/`에서 게임 등록 폴더의 `pictures/`로 들어갑니다. 기본 JSON 필드는 `size`, `tileSize`, `terrain`, `props`이며 `view`, `terrains`, `missingTilesets`, `junctions`, `preview`로 화면을 복원합니다. 새 등록과 변경 등록은 v2·v3의 바닥 그림·미리보기 크기와 사용하는 방 그림까지 검사합니다. `terrain[y][x]`는 **칸 데이터**입니다. 47장은 P6의 gated 8이웃 blob 마스크로 그 칸의 위 재질 타일을 고릅니다. 16장은 꼭짓점 둘레의 네 데이터 칸으로 `NW=1, NE=2, SE=4, SW=8`을 계산하여 반 칸 이동한 별도 타일 레이어에 그립니다. 두 방식 모두 실제 경계의 재질 쌍에 맞는 타일셋을 고릅니다. 선택한 타일셋에서 같은 쌍을 찾지 못하면 해당 경계를 색 블록으로 남기고 **이어 줄 타일셋 없음** 목록을 자세히에 보입니다. 타일셋을 고르지 않은 맵에는 그 목록 대신 “타일셋 없이 색 블록으로 그립니다.” 한 줄을 보입니다. 세 재질 이상이 만나는 꼭짓점과, 47장 한 칸에 두 아래 재질이 함께 필요한 얇은 띠도 색 블록으로 남겨 접점 수를 알립니다. 임의로 다른 쌍의 경계를 그리지 않습니다.

`terrains`의 항목에는 사용자가 방 편집에서 붙인 지형 이름 `label`(앞뒤 공백 없는 1–20자)이 있을 수 있습니다. 화면은 `label`을 먼저 보이고, 없으면 색 지형은 「색 N」, 그 밖은 `name`을 보입니다. 맵 만들기 단계가 쓰는 `name`은 바꾸지 않으며, 방을 다시 만들거나 앱에서 저장해도 `pass`·`draw`와 함께 `label`을 남깁니다.

쿼터뷰는 P6의 `w=tileSize, h=tileSize/2`·픽셀 중심 마름모·좌표 half-up 반올림·캔버스 올림을 그대로 씁니다. 16장 꼭짓점 레이어의 반 칸 이동도 같은 투영을 적용합니다. 프롭의 `(x,y)`는 `prop.json`의 `footprint: [w,h]`가 차지하는 영역의 첫 칸입니다. `(x,y)`부터 `(x+w-1,y+h-1)`까지 정확히 w×h칸 전체를 투영한 경계 상자의 아래 가운데에 저장된 `anchor`를 맞춥니다. 쿼터뷰의 비정사각 영역도 경계 상자 기준이며 아래 꼭짓점과 다릅니다. 위쪽 여유는 칸 수에 더하지 않습니다. 전체 바닥의 뒤쪽 경계를 기준으로 옆/탑다운은 y+h, 쿼터뷰는 x+y+w+h 순서로 겹칩니다. 캔버스를 늘려 위로 솟거나 바깥으로 뻗는 프롭을 자르지 않으며 `preview.origin`은 칸 그림의 이동량입니다. 실제 그림이 없는 지형은 색 블록이고 프롭을 고르지 않으면 프롭이 없습니다.

`MapOutput.tsx`는 넓은 한 그림에서 배치 보기·컨셉·칸 색상표를 전환하고 1·2·4배·맞춤을 제공합니다. 스테이지 안에서 양방향으로 스크롤하여 128×96칸 맵의 끝 칸도 편집합니다. 프롭 점은 배율과 관계없이 반지름 6px이며 SVG의 바깥 여백은 화면의 10px입니다. 칸 끌기는 마지막 칸부터 현재 칸까지 순수 `mapLine`의 Bresenham 선을 채워 빠른 이동에도 빈 칸을 남기지 않습니다. 방향키·Enter/Space로도 칠하고, 프롭 점은 끌기의 마지막 칸·방향키로 옮깁니다. 한국어 이름·현재 칸 좌표를 읽고 상태 줄로 알립니다. 보내지 않은 수정은 되돌릴 수 있고 확정을 막습니다. `fix`는 `{terrain: [{x,y,terrain}], props: [{index,x,y}]}`의 부분 변경이며 중복·없는 재질/프롭·범위 밖 좌표를 양쪽에서 거절합니다. 일반 맵에서 `prepare`는 지난 05와 루트 결과(`map.json`, `map-ground.png`, `map-preview.png`)를 보관하고 전체 배치를 `05-map/placement.json`으로 이어받아 새 수정을 합칩니다. 일반 다시 요청도 칠한 칸과 옮긴 프롭을 유지하며 에이전트가 위 명령으로 이유에 맞춰 바꿉니다. 배치 파일을 읽을 수 없거나 현재 크기·지형 id·프롭 이름·좌표가 잘못됐으면 지난 시도에 보관하고 이어받지 않습니다. prepare JSON의 notes에 “이전 배치 파일을 읽을 수 없어 칸 색상표에서 다시 만듭니다.”를 한 번 남기고 02에서 복구합니다. 02 색상표는 바꾸지 않습니다. 보내지 않은 수정은 `reviewEditKey`의 단계 id·시도·종료 시각·결과 목록으로 구분하여 heartbeat·검사 갱신에는 유지하고 결과가 달라지면 버립니다. P6의 보내지 않은 타일 표시도 같은 규칙을 씁니다.

일반 맵의 02는 색상표의 크기·팔레트·불투명 검사를, 05는 크기·지형·프롭·선택 자원·미리보기 검사를 모두 통과해야 합니다. 일반 맵의 입력 해시는 02와 선택 타일셋/프롭의 spec·상태·메타데이터·PNG를 포함하여 확인 도중 바뀐 자원도 막습니다. inputs 검사 실패의 지금 할 일은 다시 요청하면 바뀐 에셋으로 다시 만든다고 안내합니다. 단계·실패 문구·다시 요청 대상은 맵 전용 등록표를 쓰며 fits는 “크기”입니다. 요청 화면의 Godot 초안 안내는 자세히 밖에 두며 모든 종류의 펼친 요청은 자체 상자 안에서 스크롤합니다. clean/touch는 맵이면 폴더 생성·상태 변경 없이 거절합니다. 확인 지점에서는 멈추고 앱에서 볼 그림과 검사 결과를 안내합니다. 설정·기준·요청·모든 제작 상태·검토·완성은 1440×960에서 페이지 스크롤 없이 그림과 내부 스크롤 패널로 맞춥니다. 방 편집기의 **Godot 장면 만들기**는 앱의 메인 프로세스에서 `generated/rooms/<이름>/<번호>/room.tscn`과 장면이 읽는 맵·바닥·방 그림을 씁니다. 개발자는 이 확인용 장면을 Godot에서 열고 사용할 곳에 직접 연결합니다. 게임에 등록한 맵의 파일은 [등록 출력 계약](design/registration/ownership.md#21-종류별-출력-계약-1판)을 따릅니다.

### 4-10. 벽 세트

벽 세트(`kind: 'wall'`)는 `01-design`부터 `04-touch`까지 거친 뒤 `05-wall`을 진행합니다. `wall.py`가 확정한 `04-touch/base.png`에서 높은 조각을 잘라 `walls.png`에 놓고, 윗면과 밑단을 살린 낮은 조각을 `walls-low.png`에 씁니다. 제작 루트에는 두 PNG와 `wall.json`, 편집본 `walls.aseprite`를 둡니다. 등록에는 두 PNG와 `wall.json`이 들어가며 등록 화면의 Aseprite 버튼은 PNG를 엽니다.

확인 차례에는 `05-wall/review/room.png`에서 높은 뒤벽과 낮은 앞벽의 이음과 인물 가림을 확인합니다. `05-wall/seams.json`은 조각 번호와 어긋난 픽셀 좌표를 기록합니다. [aixel 벽 세트 묶음 규격](design/ai-asset-tool/export-bundle-spec.md#v2-재질-타일셋-벽-세트)

## 5. 에이전트 쪽: 공통 RUNBOOK

### 5-1. 위치

- `tools/make/RUNBOOK.md`: 에이전트 공통 절차(폴더 찾기·prepare·Aseprite 사전 검사·생성 기록·하지 않는 것·끝낼 때). 단계마다 할 일은 `tools/make/steps/<단계>.md`(01-design, 02-pixel(03 포함), 04-touch, 05-item, 05-prop, 05-material, 05-tileset, 05-wall, 05-map, 05-joints, 06-parts) 한 곳에 두며 `prepare`가 다음 단계의 지침 파일을 출력합니다.
- `.claude/skills/make/SKILL.md`: frontmatter 구조를 유지한 캐릭터·아이템·프롭·재질·타일셋·맵 공용 Claude Code 진입. `/make <char>`로 부르고 RUNBOOK을 따릅니다. `gen.sh`는 메인 세션에서만, 하위 에이전트에서 부르지 않는다는 주의가 남아 있습니다.
- 저장소 루트 `AGENTS.md`의 "에셋 제작 (art/make)": Codex 진입. 실행 명령에 받은 절대 에셋 폴더와 RUNBOOK을 따릅니다.
- `tools/make/`: Python. `status.py`(읽기·원자적 쓰기, 결정 적용, 입력 해시), 단계별 스크립트 `pixel.py`(02, 통과하면 03까지. `--preview`는 후보 미리보기), `clean.py`(03), `touch.py`(04), `item.py`(아이템 05 마무리), `prop.py`(프롭 05 마무리), `prop_geometry.py`(설정·좌표 범위), `prop_preview.py`(타일·기준점·상자 검토 그림), `material_tile.py`(재질 05 이음새·변형·저장), `material_geometry.py`(재질 설정·수정·크기 검사), `tileset.py`(타일셋 05 조립·전 이웃 검사·시트·Aseprite), `tileset_geometry.py`(공유 표·마스크·섬·좌표·수정 검사), `wall.py`(높고 낮은 벽 조각·이음 검토·저장), `map.py`(맵 05 배치 초안·저장), `map_geometry.py`(칸 분류·마름모·실제 타일/프롭 미리보기), `split.py`(캐릭터 05 관절 제안·그림, 06 자르기·저장), 공용 `item_preview.py`(좌표 눈금과 잡는 점), `material.py`(팔레트 `.gpl` 색 이름의 `.` 앞부분 = 재질. 이름이 없거나 재질을 묶지 않으면(색마다 다른 이름, 예 `#14121a`·`night`, 또는 모두 같은 이름) 색상·밝기로 나눔), `rig2d.py`, `gen.sh`(image_gen 한 번).
- `tools/make/tests/`: 앱과 같은 fixture 폴더(6절)를 읽는 계약 테스트.

### 5-2. 지켜야 할 것

1. **읽는 순서:** `manifest.json` → `spec.json`(캐릭터만 `skeleton.json`도 읽음) → `status.json`(없으면 매니페스트 순서대로 `pending`을 만듦) → `decisions.json`. 단계 목록은 종류 등록표의 전체 순서(부위로 움직일 캐릭터 6·그 밖의 캐릭터 4·아이템 5·프롭 5·재질 5·타일셋 5·벽 세트 5·일반 맵 3·방 편집기 맵 1)여야 하고 진행 기록의 단계와 같아야 합니다. 앱과 Python 모두 빈 목록·중복·역순·중간 생략·새/옛 혼합을 거절합니다. `spec.json`의 지문이 `manifest.specSha256`과 다르면 아무것도 하지 않고 멈춥니다("앱에서 요청 다시 저장"). 진행 기록의 `manifestSha256`이 지금 요청과 다르면 멈추되, 처리하지 않은 첫 단계 `redo`의 `skeletonChange.specSha256`이 요청의 `specSha256`과 같으면(뼈대 고치기) 새 요청을 받아들이고 그 `redo`로 디자인부터 다시 합니다.
2. **결정 처리:** 처리하지 않은 결정을 id 순서로 처리하고 그 단계 `handled`에 id를 넣습니다.
   - `confirm` → 확인 대기인 그 단계 `done`. 새 관절·부위·아이템·프롭·재질·타일셋 마무리는 앞 단계가 모두 끝나고 입력 해시·기준 Aseprite가 바뀌지 않았을 때만 처리합니다. 실패한 입력 검사, 아이템·프롭 04의 `fits` 검사, 부위의 `recompose`·`aseprite` 검사는 확정을 막습니다. 재질 04는 `fits`·`palette`·`alpha`를 요구하며 Python도 같은 검사를 확인합니다. 타일셋 04는 전체 캔버스의 `fits`·`palette`·`alpha`, 05는 4-8절의 일곱 검사를 요구하며 이웃만 실패하면 공백 제거 후 1–200자 사용자 이유로 확정합니다. 재질 05는 이음새 외 검사가 모두 통과해야 하고, 이음새만 실패하면 같은 길이의 사용자 이유로 확정합니다(옛 severity 없는 이음새 실패 포함). 새 연결 검사 `severity: fail`도 같은 길이의 사용자 이유를 요구하며 주의와 severity가 없는 옛 연결 검사는 추가 이유를 요구하지 않습니다. 맵 05는 기준 색상표·선택 에셋 해시와 모든 검사가 통과해야 확정되며 Aseprite를 요구하지 않습니다. 확정 조건과 이유 입력 문구는 단계 등록표에서 읽습니다.
   - `pick` → 고른 후보를 그 단계 결과로 두고 `done`.
   - `redo` → 그 단계 `pending`, `attempt + 1`, 이유를 반영해 다시 돌림. 뒤 단계도 모두 `pending`으로 돌립니다. 새 05-joints는 뒤의 06-parts도 무효화하며 06-parts 자체를 다시 하면 06만 초기화합니다. 이전 결과는 `<단계>/_attempt-<n>/`에 보관하고, 관절·부위 다시 요청에서는 05의 `fit.json`과 06의 `edits.json`을 각 새 시도로 이어받습니다. 이미 `pending`인 뒤 단계는 시도 번호를 올리지 않습니다.
   - `fix` → 새 05-joints·06-parts·05-item·05-prop·05-material·05-tileset·05-map을 `redo`와 같은 범위로 다시 준비합니다. 관절 좌표는 이어받은 `fit.json`의 `pivots`·`ends`·`tips`에 연결 규칙과 함께 적용하고, 부위 칸은 이어받은 `edits.json` 끝에 추가합니다. 아이템 잡는 점은 `05-item/grip.json`에 `source: "app"`과 함께 적용하고(이유만 적은 다시 요청에서는 이어받지 않음), 루트 최종 PNG·Aseprite·item.json도 이전 시도로 보관합니다. 프롭은 `05-prop/placement.json`에 부분 수정과 이전 위치를 합쳐 이어받고 최종 PNG·Aseprite·prop.json도 보관합니다(4-6절). 재질은 작업 PNG·경계 표시를 이어받고 새 `fix`의 표시로 바꾸며 루트 tiles.png·material.json도 보관합니다(4-7절). 타일셋도 작업 PNG 둘·보정 기록·검토 덧그림을 이어받고 새 `fix`의 표시로 바꾸며, 이유만 적은 `redo`에서는 표시를 지웁니다. 루트 네 결과를 보관합니다(4-8절). 맵은 배치 전체를 이어받아 새 칸/프롭 부분 수정을 합치고 루트 `map.json`·`map-ground.png`·`map-preview.png`를 보관하며 기존 02 색상표는 유지합니다(4-9절). 자료의 필드·좌표·이름은 보관 이동 전에 검사합니다. `prepare` JSON의 `fixes`는 이번 호출에서 새로 적용한 결정 중 다음 단계의 것만 알립니다. 이미 적용한 칸 요청을 중복 추가하지 않습니다. 관절을 그림에 더 잘 맞게 붙여야 하면 요청 위치를 기준으로 판단하고 달라진 이유를 검토 체크에 남깁니다.
3. **순서:** 앞 단계가 `done`인 첫 `pending` 단계부터 하나씩. `running`으로 남은 단계는 끊긴 것으로 보고 다시 합니다.
4. **멈춤:** 매니페스트의 확인 지점(04, 부위로 움직일 캐릭터의 05·06, 후보가 2장 이상인 01, 타일셋은 견본 한 장인 01도 포함)은 `needs_review`로 쓰고 멈추며 사용자에게 앱에서 확정하거나 고르라고 안내합니다. `failed`면 `message`를 쓰고 멈춥니다. 다른 단계는 이어서 갑니다. `status.py`의 멈춤 문구는 내부 번호 대신 사용자 단계 이름을 쓰고, 확정 뒤 이어지는 방식(앱 설정에 따라 저절로, 또는 '실행'이나 복사한 명령으로)을 단정하지 않습니다. 마지막 확인 지점에는 확정 뒤 앱에서 등록을 진행한다고 안내합니다. 등록 확인이 열리면 사용자가 경로와 동작을 승인합니다.
5. **쓰기:** 상태를 바꿀 때마다 `status.json`을 원자적으로 쓰고 `updatedAt`을 갱신합니다. 단계 결과 그림을 먼저 다 쓰고 상태를 마지막에 씁니다. 복사한 명령으로 직접 실행할 때만 긴 생성·손질·검토 중 5–10분마다 `python3 tools/make/status.py heartbeat D`를 부릅니다. 앱이 실행한 에이전트는 살아 있는 동안 멈춘 것으로 보이지 않으므로(`makerStages`의 `agent`) 필요 없습니다. `heartbeat`는 `updatedAt`만 바꾸며 단계·결정·결과는 그대로입니다. 작업 중 `prepare`를 heartbeat로 쓰지 않습니다(`running`을 끊긴 작업으로 되돌림).
6. **건드리지 않음:** `spec.json`, `skeleton.json`, `skeleton-ref.png`, `prop-ref.png`, `tileset-ref.png`, `upper-ref.png`, `lower-ref.png`, `_game.json`, `requests/`, `decisions.json`, `_presets/`.
7. **저장소 규칙:** `docs/asset-rules.md`를 따릅니다. Claude Code는 메인 세션에서만 `tools/make/gen.sh`를 부릅니다(하위 에이전트에서는 금지). Codex는 자신의 내장 `image_gen`에 `design-v<n>.prompt.txt` 전문과 참조 그림을 넣고 PNG를 저장합니다(재질은 완전 불투명, 타일셋·맵은 사각 면 전체·쿼터뷰 마름모 영역이 불투명, 나머지는 투명 바탕). 같은 `<name>.json` 기록(`asset`, 정수 `version`, `tool: "codex built-in image_gen"`, 전문 `prompt`, 절대 경로 `references`, 실제 경과 정수 `seconds`, 원본 경로 또는 null `codexSource`, PNG 이름 또는 null `raw`)을 UTF-8·들여쓰기 2칸·마지막 줄바꿈으로 남깁니다. 생성 실패도 기록하고 단계를 실패로 끝냅니다. 04는 하위 에이전트에 검토를 맡기지 않고(앱이 실행한 에이전트는 띄울 수 없음) `tools/make/steps/04-touch.md`의 자체 검토 목록으로 새 검토 차례를 직접 진행하며 자체 검토였음을 체크에 남깁니다.
8. **캐릭터 모델 시트와 크기 (2026-11-04, 고블린 실제 실행에서 나옴, 사용자: "image_gen으로 디테일 잡는 건 빡셀 듯"):** image_gen은 말한 칸 크기("8x")는 지키지만 그림은 늘 약 1.57MP를 채웁니다(84줄을 요청했는데 120줄로 그림). 그래서 01 프롬프트와 `skeleton-ref.png`의 배율은 `round(sqrt(1572864 / (칸 × 줄)))`을 4–16으로 자른 값입니다(84×72는 16, 128×108은 11). 16을 넘기지 않는 것은 02의 격자 찾기가 17px 이상 칸을 작은 그림에서 반 칸 두 개로 읽기 때문입니다(20px은 어떤 그림에서도). 그보다 작은 캔버스는 요청보다 크게 그려지고 02의 줄 고르기가 줄입니다. 01은 조립 자세의 **모델 시트**(팔다리가 몸통과 떨어진 옆모습, 무기는 가까운 손에 몸 밖으로)를 그리고, 이 그림이 기준입니다. image_gen에 크기나 디테일을 다시 맡기지 않습니다(옛 02 다시 그리기와 `--source`는 없앰). **2026-11-18:** 01은 확대도·색상표 없는 본체 한 장(후보 = `design-v<n>.png`, `--box` 추출 없음, 옛 `.main.png` 후보는 그대로 읽음)이고, 배율은 실제 출력 캔버스 1536×1024·1024×1536·1024×1024 중 가장 큰 정수 `floor(min(W/칸, H/줄))`(같으면 가로, 최대 64, 112×60은 1536×1024에 13배)이며 프롬프트에 캔버스와 프레임 크기를 적습니다. `skeleton-ref.png`·`prop-ref.png`도 이 배율입니다.
   - 02: 격자 → 팔레트(회색에 가까운 칸은 채도가 높은 색으로 보내지 않음) → 키와 비율 보정 → 놓기. 캐릭터 격자는 4–64px 주기와 강한 기본 주기를 함께 비교하며 목표 키는 약한 동점 보정에만 씁니다. 작은 축소는 DP로 이웃하지 않는 줄을 골라 제거하고, 60% 넘는 큰 축소는 영역 대표색, 작은 원본은 최근접 확대로 처리합니다. 격자 대비가 약하거나 밀도·키가 다르다는 이유만으로 디자인 재생성을 요구하지 않습니다. `grid.json`·`recovered.png`·`resample.json`과 영역/최근접 후보의 1배·4배 그림을 남겨 원본 및 `mustKeep`과 비교합니다. 폭이 넘치면 비율을 유지하며 캔버스 안의 후보를 만들되, 기존 키 허용 범위(기준의 85%–기준+2px)는 바꾸지 않습니다. 키 기준과 캔버스를 함께 만족하지 못하면 후보와 실제 치수를 보존하고 실패(`cause: size`, 픽셀 그림 다시 요청으로 이어짐)로 표시합니다. 빈 디자인·불투명 배경 등 입력 오류는 원인을 별도로 안내합니다. 재질·타일셋의 고정 격자 검사는 그대로 둡니다.
   - 03: 잡티는 같은 재질 안에서만, 대각선으로 닿은 칸도 한 조각으로 봅니다. 마지막 규칙으로 바깥 외곽선 빈 곳을 닫습니다(바깥쪽에 칠하고, 그러면 키가 바뀌거나 두 조각이 붙으면 안쪽 칸을 칠함).
   - 재질 종류의 02는 알려진 두 칸 격자 복원·타일 선택만 하고, 03은 팔레트 매핑 외에 질감 알갱이를 지우거나 외곽선을 만들지 않습니다(4-7절).
9. **같은 결과가 나오는 단계는 실패하지 않습니다:** `pixel.py`가 02 통과 뒤 03을 이어서 실행하고 03을 따로 기록합니다(`clean.py`도 따로 돌릴 수 있음). 03은 다시 돌려도 같은 그림이므로, 남은 2px 외곽선, 외톨이 점, 외곽선 빈 곳은 칸 좌표와 함께 04로 넘깁니다. 04 검사(`touch.py`)에서 0이어야 합니다.
10. **관절 맞춤 뒤 부위 자르기:** `split.py --propose`가 `05-joints/fit.json` 초안을 쓰고 `--joints`가 기준 그림 위 관절을 8배로 그립니다. 에이전트가 `{pivots, ends, tips}`를 조정하고 `needs_review`로 끝냅니다. 사용자 확정 전에는 06을 자르지 않습니다. 06은 확정한 관절로 뼈마다 자른 뒤 슬롯 `bones`대로 합칩니다. 겹치면 앞 부위가 이기고 외곽선은 감싼 칠을 따르며, 가려진 곳은 제 부위 색으로 채우되 무기 밑은 채우지 않습니다. 잘못 배정된 칸은 `06-parts/edits.json`(`{"part", "cells"}` 또는 `{"part", "box", "from"}`)에 적어 다시 잘라도 지킵니다. `recompose`, `joints`, `misassigned`, `crumbs`, `tinyParts`, `boneOnPart`, `stand`, `aseprite` 검사와 검토 그림·부위 레이어는 모두 06 아래에 둡니다.

    `part_checks.py`는 움직이는 슬롯의 자식 레이어만 부모와 따로 ±`QUALITY_LIMITS.angle`(15°) 최근접 회전해 같은 순서로 재조합합니다. 루트와 같은 부위의 내부 뼈는 제외합니다. 관절의 뼈 방향 ±1.5칸에 있는 자식 단면 너비를 `w`로 재고, 없으면 `max(1, 2×radius+1)`을 씁니다. 검사 반경은 `ceil(w/2)+1`을 3–12칸으로 제한하고 부모의 2칸 이웃 안에서 정지 때 채워졌으나 비는 `gap`과, 그중 정지 때 상하좌우도 채워졌던 `interiorGap`을 셉니다. 같은 자세에서 `gap ≥ max(4, ceil(0.65w))`이고 `interiorGap ≥ max(2, ceil(0.2w))`여야 큰 틈 실패입니다. 작은 외곽선 손실은 주의입니다.

    분리는 정지와 두 회전에서 모두 검사합니다. 최근접 회전으로 끊어진 1px 칼날을 합치기 위해 자식 마스크를 1칸 확장해 조각을 찾되 원래 칸만 셉니다. 부모 원본과 겹치거나 8방향으로 닿는 원래 칸이 하나라도 있으면 붙은 조각입니다. 분리 칸이 `max(2, ceil(0.5w))`보다 많거나 부위 전체가 떨어졌으면 실패합니다. 명시된 뼈 끝이 있고 칸의 90% 이상이 중심 뒤 `max(2, w/2)`보다 멀며 앞 1칸 너머에는 없으면 반대편 배정 실패입니다. 회전 후 부위가 전부 그림 밖으로 사라지거나 관절이 그림 밖이어도 실패입니다. 빈 선택 부위는 주의입니다. `severity`는 `pass`·`warning`·`fail`이고 `ok`는 실패일 때만 false입니다. 따라서 정상 캐릭터도 작은 틈을 숨기지 않고 확정할 수 있습니다. 복사본 교정에서 고블린 12관절(실패 4→0, 주의 8), 무기 고블린 14관절(2→0, 주의 11), 단위 fixture 12관절(6→0, 주의 7)을 확인했고, 너비 21칸 합성 이음은 틈 14·내부 12칸으로 실패합니다.

    `checks.json`의 `joints` 항목은 전체 `severity`·`angle`과 관절별 `width`·`radius`·`limits`·`wrongSide`·`present`·`restDetached`·`gap`·`detached`·`poses`·`image`를 남깁니다. 각 자세는 `angle`·`gap`·`interiorGap`·`detached`·`present`·`gapCells`·`detachedCells`를 기록합니다. `review/motion-<joint>.png`는 중심 주변 최대 25×25칸을 8배로 확대해 정지·음수·양수 각도를 숫자로 붙입니다. 틈은 자홍색, 분리 칸은 붉은색이며 앱에서 방향별 수치를 한국어로 보여 줍니다.

    배정 의심은 `material.py`의 팔레트 재질 이름으로 찾습니다. 보이는 부위의 외곽선·알 수 없는 재질·가려진 채움을 제외하고, 그 부위에서 20% 이하인 재질의 8칸 이하 연결 조각이 2칸 이웃의 다른 부위에서는 50% 이상이면 제안합니다. 후보가 여럿이면 닿는 칸 수, 앞 부위 순으로 고릅니다. `misassigned` 항목에 `parts: {부위: 칸 수}`와 `suspects: [{part, suggestedPart, material, cells}]`를 쓰고 의심 칸이 있으면 실패로 표시해 사람이 검토합니다. 자홍색 `review/misassigned-4x.png`와 부위 영역만 자른 뒤→앞 번호의 3열 `review/order.png`도 만듭니다. 앱의 겹침 순서는 같은 레이어를 한국어 이름과 번호가 붙은 격자로 그립니다. 교정 상수는 `QUALITY_LIMITS`에 모으며 RUNBOOK에 단위·해석을 적습니다. status는 선택 사항인 `severity`도 보존하고 나머지 추가 필드는 검사 파일에서 읽으므로 옛 검사와 함께 쓸 수 있습니다.
**Aseprite 실행 사전 검사:** 실행 가능한 `prepare` 결과를 받은 뒤 제작 전에 `python3 tools/make/aseprite_io.py check D`로 실제 PNG → Aseprite → PNG 왕복을 확인합니다(맵 제외). Workbench가 살아 있으면 `art/make/.aseprite-bridge/host.json`의 세션·주기 갱신으로 연결하고 앱이 고정된 `build`·`export`만 실행합니다. 에이전트가 실행 파일·Lua·출력 경로를 지정하지 못하며 요청 폴더의 일반 파일·치수·팔레트를 검사합니다. 앱 연결이 없으면 로컬 CLI를 쓰되 macOS AppKit 초기화 중 abort가 나면 Workbench를 켜고 같은 검사를 재시도합니다. 샌드박스 권한을 완화하지 않습니다. 결과는 임시 파일에서 성공한 뒤 원자적으로 교체하므로 저장 실패가 기존 Aseprite를 손상하지 않습니다. exit/signal·stdout·stderr는 브리지 `result.json`, 04의 `aseprite-error.json`에 남습니다. 명령에 인터넷이 없는 실행(Codex의 쓰기 가능 샌드박스, `CODEX_SANDBOX_NETWORK_DISABLED=1`)에서는 다른 모델 판단(`tools/make/model_review.py`)도 같은 연결로 보내고, 앱이 정해진 읽기 전용 판단 명령(Codex `-s read-only`, Claude `Read`만)을 설정의 계정으로 실행해 답을 돌려줍니다(2026-11-24). 앱은 브리지 요청 폴더를 성공한 것은 10분, 실패한 것은 7일, 결과가 없는 것은 하루 뒤 지우고, 감시는 `request.json`만 합니다(쌓인 폴더의 파일을 모두 열어 두다 Aseprite를 띄우지 못함, 2026-11-24). 저장 실패 복구는 기존 02·03을 보존하고 해당 저장만 다시 실행하며 사용자 확정·다시 요청 결정을 대행하지 않습니다.

11. **04는 Aseprite 파일에서:** 손질하는 곳은 `04-touch/base.aseprite`(RGB, 레이어 하나 `base`)이고 `touch.py`가 03 + `patches.json`으로 만든 뒤 `base.png`를 내보냅니다. 확정 전 사용자가 고치면(`touch.json`의 해시와 다름) 그 픽셀이 이기고 차이가 이유 "Aseprite에서 손질"로 패치에 덧붙습니다. CLI가 없으면 PNG로 만들고 검사에 적습니다. `hints.json`을 먼저 보고 리뷰 그림과 대조합니다. 새 요청은 04 확정 뒤 `base.*`를 잠그며, 05·06 실행과 다시 요청은 이를 바꾸지 않습니다. 이후 Aseprite 편집이 감지되면 픽셀 그림을 다시 요청하도록 멈춥니다. 04나 그 앞 단계를 다시 하면 04 전체를 보관하므로 이전 손질은 새 시도에 들어가지 않습니다.
12. **다시 요청은 앱에서 먼저:** 실패·확인 대기·완료 단계의 일반 다시 요청은 이유가 필요합니다. 관절 이동·칸 배정 수정은 이유가 없어도 됩니다. `prepare`가 결정을 처리해야 `pending`과 새 시도가 됩니다. 에이전트는 끝난 단계의 결과를 임의로 덮지 않습니다. 새 05의 다시 요청·수정은 06도 자동으로 대기로 돌리므로, 관절 재확정 뒤 새로 자른 부위를 다시 확정해야 완성입니다. 결정 저장 직후에도 앱은 뒤 단계와 완성을 대기로 표시합니다.
13. **입력 해시:** `finish`가 입력 sha256을 적습니다(02: 고른 디자인, 03: `02-pixel/pixel.png`, 04: `03-clean/clean.png`, 캐릭터 05: `04-touch/base.png`·`skeleton.json`, 06: 두 파일 + `05-joints/fit.json`, 아이템·프롭·재질·타일셋·벽 세트 05: `04-touch/base.png`, 일반 맵 05: `02-pixel/pixel.png`·`02-pixel/terrain.json`과 선택한 타일셋/프롭의 설정·완성 상태·PNG·메타데이터). 확정 후 `base.aseprite` 해시가 달라도 05·06 입력 변경으로 봅니다. 끝났거나 확인 대기인 단계 입력이 바뀌면 `prepare`는 사용자 단계 이름으로 다시 요청을 안내하고, 내부 원인은 그 단계 `inputs` 검사에 둡니다. 새 05·06의 확정 결정 처리도 현재 입력을 다시 검사해 오래된 결과 확정을 막습니다. `StepRecord.inputs`는 옛 파일 호환을 위해 선택 필드입니다.

## 6. 테스트

### 6-1. 단위 (vitest, `app/tests/unit/maker-*.test.ts`)

| 대상 | 확인하는 것 |
|---|---|
| `vec3.ts` | 축 둘레 90° 회전, 회전 둘의 곱 = 차례로 돌린 것, `quatFromEulerDeg`의 축 순서, `round2`·`roundQuat`·`roundHalfUp`(2.5 → 3, −2.5 → −2) |
| `generateSkeleton` | 5종 결과가 고정 스냅숏과 같음, 같은 id 두 번 → 같은 JSON 문자열, `validateSkeleton`에 문제 0개, 두 발 뼈 이름 목록(띠뼈 포함, 무기 없음)과 부위 12개(무기를 붙이면 13개), 어깨·엉덩이 z 부호(`far` −, `near` +), 발끝 `y = 0`, 조립 자세에서 손·무릎·발목·붙인 무기가 몸통 살 밖 |
| `moveJoint` | 꼬리를 옮기면 이어진 자식 머리가 따라옴, 이어진 머리를 옮기면 부모 꼬리가 따라옴, 자손 나머지는 그대로, 대칭이면 짝이 `[x, y, −z]`, 길이가 1px 아래면 거절 |
| `addBone`, `removeBone` | 새 뼈는 부모 꼬리에 이어지고 이름이 `bone_<n>`, 65번째는 거절 / 자식이 할아버지에 붙고 `connected`가 맞게 꺼짐, 자세 키가 지워짐, 맨 위 뼈 거절 |
| `renameBone`, `setBoneMeta` | 자식 `parent`와 자세 키가 함께 바뀜, 겹치는 이름·틀린 꼴 거절 / 이어짐을 켜면 머리가 부모 꼬리로 붙음 |
| `mirrorChain` | `arm_near_*` → `arm_far_*`, z 뒤집힘, 쪽 `far`, 있던 먼 쪽 사슬을 바꿈, `near` 낱말 없으면 `_far`, 무기는 복사하지 않음 |
| `attachWeapon`, `detachWeapon` | 서 있기 자세에서 앞쪽 손 끝에 붙는 좌표, 조립 자세·서 있기·팔을 돌린 자세(세 축 모두)에서 세계 각도 −30°, 손목 뼈를 사이에 둔 손, 짧은 뼈대에서 4px, 발이 땅에 남음, 조립 자세 템플릿에 붙이면 예전 템플릿의 무기, 두 번째 무기·네발·빈 뼈대·겹치는 이름·64개 거절 / 뼈·그 아래·자세·`partOf`가 지워짐, 없으면 거절, 붙였다 떼면 처음과 같음 |
| `setParent` | 새 부모 바로 뒤로 사슬이 옮겨짐, 머리 그대로·이어짐 꺼짐, 자기 아래 뼈·맨 위 뼈 거절 |
| `rotateBone`, `resetPose` | 길이 그대로, 머리 그대로, 자손이 같이 돔, 부모 회전 위에 자식 회전이 더해짐 / 하나·모두 되돌림 |
| `applyPosePreset`, `aimBone`, `reachTo` | 조립 자세 각도와 땅에 다시 섬, 서 있기 = 빈 자세 / 꼬리가 목표를 가리키고 길이 그대로 / 사슬 끝이 목표에 닿고 굽은 쪽 유지, 닿지 않는 목표는 쭉 뻗음 |
| `radius`, `partOf` | 옛 파일은 묶음 기본값·null로 읽힘, 0–64 밖 거절, 자기·없는 뼈·두 단계 붙음 거절, 이름 바꾸기·지우기·거울 복사가 `partOf`를 따라 고침, 살 슬라이더와 키가 살을 바꿈 |
| `scaleHeight`, `scaleGroup` | 원점 고정, 발이 땅에 남음 / 그 슬라이더 뼈 길이만 바뀜, 이어진 자손이 따라옴, 어깨가 몸통 끝을 따라옴, 다시 땅에 섬, 직접 더한 뼈도 묶음으로 바뀜, 네발 앞·뒷다리 구분 |
| `validateSkeleton` | 3-7 표의 줄마다: 깨진 뼈대를 만들어 그 문구가 그 갈래로 나옴, 자유 뼈대는 땅 검사가 경고 |
| `projectSide` | 같은 입력 두 번 → 같은 JSON 문자열, 사람 기본 캔버스 96 × 84, 슬롯이 부위마다 하나이고 3-6의 두 발 순서, 슬롯 `bones`, `rest`(자세 없는 관절, 발이 바닥선), IK 이름과 `bend`(두 발 4개, 네발 4개), 자세를 돌리면 `pivot`이 바뀜, 256 넘으면 `notReady` |
| `referencePixels` | 흰 바탕 위 살 캡슐(먼 쪽 먼저), 뼈 선, 관절 점의 색, 파란 `weapon` 색은 무기 선(이어지지 않으면 손에서 오는 선 포함)에만, 머리 살이 정수리를 넘지 않음, 바닥선 아래 픽셀 없음, 픽셀이 한 번씩·정렬됨 |
| `newSpec`, `replaceSkeleton`, `setCriteria`, `sendProblems` | 템플릿·프리셋·빈 뼈대에서 시작, 기본 격자가 캔버스를 따라감·바꾼 격자는 그대로, `broken` 뼈대 거절, `notReady`면 요청 저장 막힘, 이름·팔레트 규칙 |
| `buildRequests` | 새 단계 6개와 확인 지점 04·05·06, 옛 단계 목록으로 만든 요청은 기존 fixture와 글자까지 같음, 01 모델 시트 프롬프트에 배율(~1.57MP)·키·격자·팔레트·`asset-rules.md` 1-1 문단·참조 그림 설명이 들어감, `body`별 자세 문장과 비조립 자세의 부위 단계 안내(새 06·옛 05), 02에 다시 그리기 없음, 01의 파란 선 문장과 04의 무기 든 손 줄은 무기가 있을 때만, 04에 `base.aseprite`·`hints.json`, 05에 `--propose`·관절 확인·기준 그림 잠금, 06에 뼈대에서 센 부위 수(fixture 13개, 무기를 떼면 12개)·확정한 관절·`edits.json` 보존 |
| `mergeJob`, `confirmGate`, `requestRedo`, `requestFix`, `pickCandidate` | 새·옛 manifest 단계와 상태 일치, `running` 확정·입력 불일치·이유 없는 일반 다시 요청·미처리 결정 중 새 결정 거절, 재시도 뒤에도 순서 검사 유지, 관절 다시 요청·수정 때 뒤 부위와 완성은 대기, 관절 재확정 뒤 부위 재제작·확정 전에는 완성 거절, 앞 단계 미완료 시 수정 거절 |
| `makerStages`, `stageTask` | 새 단계 6개와 옛 5개 대응표를 각각 순서대로 한 번씩 포함, 관절·부위 분리와 옛 통합 단계, 수정 요청의 에이전트 차례, 저장 전·실행 전, 후보·확정·다시 결정의 저장 이유, 모든 단계·중간 단계 `pending`의 3분 경계, 작업 중, 주입한 시각의 정확히 20분/20분 초과, 실패 이유 없음의 대체 문구, 픽셀 변환 실패의 디자인 재요청, 관절·부위 조사, 마지막 확정 처리 전·후 완료 구분 |
| `checkSummary`, `userMessage`, `gateName` | 검토 체크를 뺀 검사 개수·통과 요약, 검토·실패 문구의 내부 번호·파일 경로 숨김, 옛 캐릭터의 bare 05는 관절·부위로 안내, 어깨·엉덩이·손목·발목 이름, 사용자 단계 이름의 확정 버튼 |
| `review.ts`, JSON·그림 읽기 | 관절·IK 끝·말단 끝 손잡이와 이어진 좌표·선 동시 이동, 겹친 띠뼈 손잡이 제외, 소수 fit 좌표의 정수 변환, 실제 영역과 높이 340px에 맞춘 배율, 정수 칸 경계·범위 제한·연속 칠하기, 수정 자료의 정확한 필드·이름·캔버스 범위, JSON 확장자와 깨진 내용 검사, JSON·그림 모두 절대 경로·상위 경로·폴더 밖 링크 거절 및 폴더 안 링크 허용 |
| `partReview.ts` | 중심 회전·역회전·거리 보존, 슬롯 순서와 중복 제외, 그룹 뼈의 부모 찾기, 뒤에 그리는 자식의 부모 추종, 루트 고정·고리 방어, 고정 색·구별되는 색, 옛 rig·검사와 잘못된 경로·좌표 처리 |
| `rowStatus` | 만드는 중 목록이 제작과 같은 사용자 단계·상태·색 구분을 쓰고 내부 단계 번호를 표시하지 않음 |
| `makeRunCommands` | Claude 명령 호환, 저장소·외부 캐릭터 절대 경로, 공백·따옴표·셸 특수문자가 인자 경계를 바꾸지 않음, 명령의 저장소에 실제 RUNBOOK이 있음 (명령 실행 없이 셸 인자만 검사) |
| 아이템 (`maker-items.test.ts`) | 종류 없는 옛 spec, 종류별 필드·네 크기 검사, 기본 격자와 직접 바꾼 격자 보존, 세 시점의 01·공통 그림체·배율·팔레트·외곽선 문장, 아이템 5단계·사용자 단계·마지막 확인, 뼈대 없는 요청 저장, 잡는 점 정수·범위·손에 드는지 검사, `fix` 결정과 기준 그림 보존, 모든 사용 가능 종류의 등록표, 공통 설정 저장·시작 후 잠금, 시점 변경·옛 시점 호환, 프레임 검사 실패 확정 차단·그림 단계 다시 요청 |
| 프롭 | 공용 oak_tree fixture, 설정·게임 칸 크기 호환·시점 스냅숏·파생 격자·좌표 경계·TS/Python 기본값과 직사각·홀수 타일 2:1 마름모 일치, 요청·종류 등록·설정 잠금·부분 fix 범위·04 입력 보존 |
| 재질 (`maker-materials.test.ts`) | 타일 크기·반복 방향·변형 수 파싱, 생성 당시 크기/시점과 읽기 전용 기준, 세 시점의 두 칸 크기 01·재질 전용 그림체·알갱이 보존, 뼈대/참조 없는 요청·종류 등록·설정 잠금, 경계 수정·결정 저장·04 보존, 04 하드 검사·05 이유 확정 경계와 저장·작업본/확정본 실패 경로, 새/옛 출력 JSON 파싱·Python 계약 일치 |
| 맵 (`maker-maps.test.ts`) | 8–128칸·짝수 쿼터뷰·시점/크기 스냅숏·읽기 전용 격자, 세 단계·전체 맵 요청·그림체·팔레트·Godot 초안 안내, 완성 타일셋/프롭의 유효성·PNG·선택 목록, 부분 수정·좌표·지형/프롭 이름·결정 저장·색상표 보존, 결과 파싱·TS/Python 사각/마름모 좌표 일치, Bresenham 연속 칠하기·상태 갱신과 결과 변경의 수정 키, 바뀐 입력의 할 일·종류별 실패 이름, 순수 타일 평균색·팔레트 병합·참조 띠 |
| 의존 방향 | `shared/maker/*.ts`의 `import`가 `./`만 가리킴, 타입만 가져오는 것을 빼면 `shared/maker` 안에 고리가 없음, `app/src`에서 `three`를 가져오는 파일은 `SkeletonViewport.tsx` 딱 하나 |

맵 도구 회귀는 손상된 배치 5종·명시적 프롭 교체/제거·지형 id/이름 수정·인수 오류의 상태 불변, 세 캔버스·밝고 어두운 배경·위로 나온 기둥·흐린 마름모·수동 상자, 1×1/2×1/2×2/3×2 프롭의 세 시점과 clean/touch 거절을 검사합니다. 화면 회귀는 구성 필드 노출·모든 종류의 펼친 요청·Godot 안내·빠른 한 줄 칠하기·배율과 12px 프롭 점·큰 맵 끝 칸·이유만 적은 다시 요청을 다룹니다.

### 6-2. 계약 (같은 fixture를 앱과 에이전트가 읽음)

아이템은 실제 `sendToAgent`로 만든 `fixtures/maker/iron_sword/`의 spec·빈 decisions·5단계 요청·시점 매니페스트를 공유합니다. vitest가 재생성한 파일을 바이트 단위로 대조하고 Python도 같은 파일을 읽습니다. 뼈대·8방향 파일이 없음을 양쪽에서 검사합니다.

`app/tests/unit/fixtures/maker/goblin_sword/`에 `spec.json`, `skeleton.json`, `requests/manifest.json`, `decisions.json`, 그리고 상태별 `status.*.json`(처음, 01 고르기 대기, 확정 1 대기, 04 실패, 다시 처리 후, 끝)을 둡니다. `spec.json`은 소인 템플릿 뼈대에 키 56px을 주고 무기를 붙인 것이고(무기 붙이기가 생기기 전에 저장해서 무기 뼈가 이미 들어 있음, 그래서 부위 13개), `skeleton.json`·요청 파일·manifest는 옛 05-split 호환 자료로 그대로 읽습니다. 새 요청은 `fixtures/maker/v3.ts`와 e2e 임시 복사본에서 만듭니다.

- vitest: `parse*`가 모두 받아들이고, `version: 2`·필드 누락·깨진 뼈대(`broken`)는 Problem으로 거절합니다. 템플릿 5종 각각에서 만든 `skeleton.json`의 `bones`·`ik`·`slots` 항목 키가 `examples/part-lab/skel/sk_sword/rig.json`의 것과 같습니다.
- Python(`tools/make/tests`): 같은 파일을 읽고, `skeleton.json` + 빈 부위로 `rig2d.load`가 통과합니다. `status.py`가 임시 폴더에 쓴 파일을 기존 생성 상태 fixture와 비교하며 원본 fixture는 쓰지 않습니다. `test_stages.py`는 새·옛 전체 단계 순서와 잘못된 manifest 거절·관절 제안과 8배 검토·확정 뒤 자르기·관절 다시 요청/수정 뒤 부위 대기와 재확정·재제작·최종 확정·맞춤과 칸 보존·연결된 IK 끝과 말단 끝 이동·관절/칸 수정의 잘못된 필드·이름·좌표 거절·이번 호출의 새 수정만 보고·실제 단계의 오류 경로·기준 그림 잠금을 검사합니다. Aseprite 저장은 이 합성 그림 테스트에서 대체하고 기존 통합 테스트가 실제 CLI를 검사합니다. `heartbeat` 함수·CLI는 `updatedAt`만 바꾸며 결정·앱 파일·이전 시도 보관본을 그대로 둡니다. 픽셀 검사는 6–48배의 격자 기본 주기, 큰 축소·작은 원본 확대, 캔버스/키 충돌에서의 후보 보존과 실패, 불규칙 격자의 비교 후보를 검사합니다. Aseprite 검사는 실패 상세·기존 파일 보존·끊긴 호스트를, 앱 검사는 고정 인자·세션·입출력 제한·중복 실행 방지를 확인합니다.
- 유스케이스(메모리 `MakeStore`): `saveSkeleton`이 `broken` 뼈대를 거절하고 `spec.json`만 씀, `sendToAgent`·`confirmGate`·`requestFix`가 앱 쪽 파일만 쓰고 `status.json`은 쓰지 않습니다. 수정은 이름·범위를 검사한 뒤 `decisions.json`에 저장하고 이유를 생략하면 `null`입니다.
- Python(`test_part_checks.py`): 최근접 회전의 실제 RGBA 보존, 가려진 채움의 외곽선 흔들림 주의, 큰 틈 실패, 반대편 배정, 떨어진 조각, 0°·30°·45°·60°의 1px 칼날, 완전히 그림 밖으로 사라지는 부위, 빈 선택 부위, 그룹의 맨 위 뼈가 아닌 슬롯, 검사 각도 변경, 재질 의심과 제외를 검사합니다. 새·옛 통합 검사는 정상 캐릭터의 `joints.ok`를 요구합니다. 단계 검사는 실패 이유 필수·주의 허용·옛 기록 호환을 확인합니다. TypeScript는 실제 SVG 변환을 점 회전과 대조하고 24색의 최소 RGB 거리를 검사하며, 확정 이유 검증·결정 저장도 다룹니다.
- `watch.test.ts`에 한 줄: `art/make/<char>/status.json`이 바뀌면 `scope: 'maker'` 신호가 옵니다.
- Python(`test_item.py`): 뼈대 없는 아이템 매니페스트·단계별 입력, 자르기·축소·가운데 놓기·작은 그림 유지, 기존 자동 정리, 같은 게임·크기만 비교, 최종 PNG·JSON·단일 레이어 저장 호출·검토 그림과 기준 그림 보존을 합성 그림으로 검사합니다. 여백·크기·빈 그림·팔레트·투명도·외곽선·잡는 점·CLI 실패, 수정·다시 요청 뒤 최종 파일 보관과 좌표 우선순위, 입력 변경 후 확정 거절도 검사합니다. 잡티를 지운 뒤 중심 잡기·긴 축 줄 고르기의 1px 디테일·04 프레임 검사와 확정 거절·04/05 잡는 점 좌표 검토 그림·같은 시도 재실행과 이유만 적은 다시 요청의 새 좌표·앱 출처 좌표 우선·손에 들지 않는 수정 거절·실행 전 시점 변경도 검사합니다. `aseprite`가 있으면 실제 CLI로 단일 `base` 레이어와 내보낸 픽셀의 완전 일치도 검사합니다.

프롭 공용 fixture는 `fixtures/maker/oak_tree/`의 spec·결정·5개 요청·매니페스트·합성 디자인입니다. TypeScript와 Python이 같은 파일을 읽고 요청문·지문을 비교합니다. `test_prop.py`는 바닥 배치·축소·불투명 바닥 접촉, 시점·옛 게임 호환, 쿼터뷰 실측 치수와 정수 경계 상자, 검토 그림과 최종 네 필드, 필드별 앱 출처·이유만 적은 다시 요청·옛 출처 호환, 이전 결과 보관·04 불변·확정 차단·Aseprite CLI 저장을 검사합니다. 크기·빈 그림·각 가장자리·바닥 미접촉 실패 문구, 잘못된 위치 JSON 삭제, 그림 위 격자·좌표 눈금·기준점 겹침 순서, 아래 세 줄의 완전 불투명 상자 제안과 기본값 비변경도 검사합니다. `gen.sh` 계약 검사는 프롭 참조 자동 첨부도 검사합니다.

재질 계약은 예제 원본을 바꾸지 않고 oak_tree fixture의 임시 복사본에 재질 spec·매니페스트·합성 타일을 만듭니다. `maker-materials.test.ts`는 생성한 실제 요청을 Python의 `prepare`로 읽고 크기·시점·종류를 대조합니다. `test_material_tile.py`는 이음매 없는 벽돌·짜임·판자·테두리 판·잡음과 위상이 끊긴 벽돌·복사한 경계 fixture로 75백분위·실패·주의를 검사합니다. 위상별 정상 패턴, 확정 이유·하드 검사 차단, 질감 바이트 보존, 확대/비정수 배율 알려진 격자와 실패, 대표 디테일과 자르기 위치, 타일 크기에 비례한 변형·최소 내부 차이·반복 축별 경계, 실제 크기 문구·작업본/확정본 실패 경로를 검사합니다. 기존 한 타일/가로줄·3×3 출력·최종 메타데이터·수정 이어받기·보관·04 입력 잠금도 유지합니다.

타일셋의 `maker-tilesets.test.ts`는 16/47 마스크·정렬·참조 섬 전체 포함·안쪽 모서리, TS/Python 기하·마스크·배치 표 일치(옆·탑다운·짝수 쿼터뷰), 설정 파싱·스냅숏·읽기 전용 격자·팔레트 합치기·첫 재질 타일 첨부·잘못된 결과 거절·요청문·상태·쿼터뷰 홀수 크기 거절·이웃만 실패할 때의 사유 확정·아래 타일 수정 인덱스를 검사합니다. `test_tileset.py`는 합성 그림의 추출·시트·재조립, 독립 이웃 열거와 모든 실제 조합, 비균일 사각 경계·마름모 계단과 홀짝, 변조 실패·확정/작업본 실패 경로·PNG 이어받기·루트 보관·04 불변·전체 격자 복원·질감 보존·Aseprite 저장 호출/픽셀 배열 일치·참조 자동 첨부·5%/25% 질감 보정·8/16/24/32px 쿼터뷰·P5 재질 입력·보정 후 손질·표준 캔버스 영역 복원·실제 마스크 분류·아래 바탕 갱신·다시 요청 표시 초기화를 검사합니다. 생성 래퍼 검사는 실제 생성기 대신 인자만 기록하는 stub을 씁니다.

맵의 `maker-maps.test.ts`와 `test_map.py`는 같은 합성 spec·실제 요청을 Python으로 읽어 세 단계와 뼈대 없음, 사각/마름모 기하를 대조합니다. 설정·기준 설명의 동기화·크기 변경 뒤 보존·2000자 제한도 검사합니다. 합성 색상표의 최근접 분류·동률·재질 합집합·표준 쿼터뷰 역투영·직사각 맵을 검사하고, 색이 다른 실제 16/47 타일로 반 칸 레이어와 칸별 마스크를 확인합니다. 누락된 재질 쌍·세 재질 접점·47장의 좁은 사이 지형은 색 블록으로 남는지, 프롭 기준점·화면 확장·깊이 순서·명시적 빈 배치를 검사합니다. 잘못된 자원·좌표·부분 수정은 보관 전에 거절하고, 수정·이유만 적은 재요청의 배치 보존·02 불변·입력 변경 뒤 확정 차단·전체 완료도 확인합니다. 맵은 Aseprite 없이 이 합성 검사를 실행합니다.

### 6-3. e2e (playwright, `tests/e2e/maker.spec.ts`)

`examples/sprite-lab`의 임시 복사본에서 차례로(serial) 돕니다. 예제에 사용자가 저장한 보기가 있어도 목록에서 시작하도록 복사본의 `art/make/_game.json`만 지웁니다. 실제 에이전트는 돌리지 않습니다. 테스트가 에이전트처럼 `status.json`을 씁니다. 3D 화면을 마우스로 끄는 것은 카메라 맞춤에 따라 흔들리기 쉬우므로, 같은 도메인 함수를 부르는 숫자 칸과 화살표 키로 관절을 옮깁니다.

1. 에셋 탭 → 새 에셋 → 캐릭터 → 소인 → 3D 화면 하나(3/4 보기)와 미리보기 셋(앞·옆·뒤 순서, 옆에 image_gen). 오른쪽으로 돌리면 "자유"가 눌리고 "3/4"를 누르면 돌아옴 → 오른쪽은 "선택한 뼈" 탭(뼈 목록은 숨음) → 1440×960에서 페이지가 스크롤되지 않음 → 확인 탭에 image_gen 그림 → 무기 없음 → 무기 붙이기(`spec.json`에 `weapon`) → 무기 떼기(없어짐) → 되돌리기(다시 생기고 단추가 "무기 떼기") → 뼈 목록 탭에서 `arm_near_lo` → 선택한 뼈 탭에서 꼬리 x 칸을 6 올림 → 옆 그림 픽셀과 `spec.json`이 바뀜 → 3D 화면을 옆 보기로 두고 화살표 → 로 1px 더. `foot_near` 끝을 땅 밑으로 내리면 "기준 정하기"가 꺼지고 이유가 나와도 스크롤되지 않음 → 되돌리기. 체형 탭에서 키를 올리면 옆 그림 캔버스가 커짐(옆 그림은 확인 탭에 있어 숨은 채로 읽음).
2. 새 뼈대는 조립 자세로 저장됨(붙인 무기 포함) → 자세(메뉴가 "조립 자세") → 메뉴에서 서 있기(저장된 자세가 비고 옆 그림이 바뀜) → 걷기 → 내 자세로 저장 "칼 들고 걷기"(`_presets/poses/`에 파일 하나) → 조립 자세 → 메뉴의 내 자세(걷기 자세로 돌아오고 메뉴가 그 이름) → 조립 자세(처음 자세로 돌아옴. 무기 회전은 붙일 때 손의 반올림된 회전에서 계산하므로 1e-6까지 같음) → 자세 모드에도 "무기 떼기" 단추가 있음.
3. 기준: 빛 방향 고르기가 없고 `light`는 'top-left' → 파일 고르기(파일 창은 테스트가 메인에서 답함): 게임 폴더 밖 `part-lab/palettes/squad.gpl`은 `palettes/squad.gpl`로 복사되고 그 색을 읽음 → 취소하면 파일과 색이 그대로 → 게임 안 `palettes/sprite-lab.gpl`은 그 자리에서 24색 → 첫 색 칸을 #ff0000으로 바꾸고, 24번째 색에 마우스를 올려 ×로 빼면 23색(파일 이름은 그대로) → 색 추가(회색, 색상 선택기가 열림) → 다시 고르면 24색 → 요청문 미리보기 → "8방향" 줄(참조 그림 8장, 앞모습 프롬프트) → "요청 저장" → 요청 파일과 원문 명령은 "자세히", 두 도구의 복사 버튼은 기본 화면. Codex 복사는 실제 클립보드에 외부 캐릭터 경로와 RUNBOOK을 담고 상태 알림이 나옴. 기준 변경 후 요청 화면은 재저장을 주 행동으로 보여 주고 실행 패널을 숨김. "다시 저장" 뒤에도 `status.json`은 없음. `skeleton.json` 슬롯 13개(1에서 붙인 무기 포함).
4. 제작 보기 → 디자인 "실행 전", 뒤 단계 "대기" → 모든 단계가 방금 `pending`이면 디자인 "에이전트 작업 중", 4분 전이면 "에이전트 차례" → fixture `status`(픽셀 그림 확정 대기) → "내 확인 차례", 그림 아래 검사 요약과 내부 경로를 숨긴 검토 한 줄 → "픽셀 그림 확정" → `decisions.json`에 `confirm` → "확정했습니다"와 실행 패널. "실행 방법 보기"는 두 도구가 있는 패널로 스크롤·포커스 이동. 이유 없는 다시 요청은 막힘. 기본 화면 전체에 내부 단계 번호·그림/JSON 파일명이 없음.
5. 픽셀 그림의 "자세히"에서 자동 정리부터 다시 요청 → 에이전트가 처리한 새 시도의 손질 확정 대기 → 기본 "다시 요청"은 손질을 대상으로 함. 이전 시도의 자동 정리 선택이 남지 않음.
6. fixture `status`(관절·부위 확정 대기) → 에셋 목록 줄 "캐릭터 · 소인 · 관절·부위 · 내 확인 차례" → 관절·부위 그림 아래 검사 요약·검토 한 줄 → 닫힌 "자세히"에는 레이어가 마운트되지 않음 → 열면 "레이어 13개 (뒤 → 앞)", 첫 줄 `arm_far_lo.base`, 끝 줄 `weapon.base` → 닫으면 레이어가 제거됨. "부위 하나씩" 보기로 바꾸면 부위 모음 그림 하나만 크게 보이고 다른 결과 그림은 함께 쌓이지 않음.
7. 단계 사이 방금 쓴 `pending`도 "에이전트 작업 중", 4분 전이면 "에이전트 차례" → 12분 된 `running`은 "에이전트 작업 중"(실행 패널·확정 없음) → 21분이면 "멈춘 것 같음", 기존 에이전트 확인 안내와 실행 패널 → 손질 실패 이유 → 이유 적기와 다시 요청 → "에이전트 차례".
8. 픽셀 변환 실패 → 내부 번호·경로 없는 실패 이유와 디자인 재요청 안내 → "디자인 다시 요청"이 디자인으로 이동하고 이유 칸에 포커스 → `redo` 결정 대상이 디자인이며 픽셀 그림은 "대기".
9. 디자인 후보 2장 중 하나씩 보기 전환 → "이 그림으로" → `pick` 결정과 "후보를 골랐습니다. 에이전트에게 이어서 하라고 하세요" → 관절·부위 확정 뒤에도 완성은 대기 → 에이전트가 결정을 처리한 `done` 상태에서만 완성 "완료"와 결과 열기.

10. 새 05-joints 확인 대기(자동 검사·검토 의견 있음) → 모든 필요한 관절·끝 손잡이와 겹친 띠뼈 제외 확인 → 중심 밖을 잡아 끌어도 잡은 간격 유지 → 보내지 않은 이동 안내와 확정 차단·같은 단계 재선택에도 유지·처음 위치로 복원 → 관절·픽셀 그림 전환에도 이동 유지 → 화살표 이동 → 발·손목·무기 끝 이동이 이어진 선 끝에도 반영됨 → "다시 요청"을 열어도 이유 칸으로 자동 이동하지 않고 주 그림·보내기 버튼이 화면 안에 있음 → `fix` 좌표·이유 저장, 에이전트 차례에서 저장 전 이동 제거와 "저장된 관절 위치입니다." 확인, 기준 그림 해시 유지.
11. 새 06-parts 확인 대기(자동 검사·검토 의견 있음) → 큰 그림 보기 전환 → "다시 요청"에서 처음에는 부위 미선택·보내기 비활성 → 부위 고르기·마지막 줄까지 보임·투명 칸 제외·연속 칸 칠하기·지우기·모두 지우기 → 보기 전환 뒤에도 칠한 칸 유지 → 해당 부위로 다시 요청 → `fix`의 칸·부위·빈 이유 `null`과 에이전트 차례 확인, 기준 그림 해시 유지. 두 단계는 수정 칸을 열고 칠하는 중에도 1440×960에서 페이지가 스크롤되지 않으며 주 그림·확정·보내기 버튼이 화면 안에 있는지 검사합니다.
12. 모두 끝난 새 캐릭터 → 관절 다시 요청 직후 관절은 에이전트 차례·부위와 완성은 대기 → 에이전트가 두 단계를 새 시도의 대기로 바꿈 → 관절 재확정 전·후에도 부위는 대기 → 새 부위 제작·확정 결정 저장만으로는 완성되지 않음 → 에이전트가 마지막 결정을 처리한 뒤 완성. 픽셀 변환 실패에서 디자인을 다시 요청한 경우 디자인은 에이전트 차례·픽셀 그림은 대기를 유지합니다.
13. 부위 레이어가 있는 새 요청 → 큰 색 지도(합친 그림 = 원본이면 한 줄만) → 목록에 마우스를 올리면 그 부위만 밝게·빗금·관절 점, 떼면 원래대로 → 그림 위 마우스로 맨 앞 부위와 이름, 누르면 고정·다시 누르면 풀림 → 자세히의 회전 점검에서 관절 그림 확인(확정 가능) → 고정한 부위의 "이 부위로 칸 옮기기"와 배정 의심 단추가 칠하기를 엶 → 보내기 전 결정 없음, 보낸 뒤 정확한 칸·부위와 기준 그림 유지. 여러 창 크기에서 가로 스크롤 없음도 확인합니다. 완성에서도 목록을 쓰며 칸 옮기기는 없습니다.
14. 레이어 PNG 하나가 없으면 부위 JSON으로 복원, 둘 다 없는 부위는 목록 비활성 → 새 검사 파일이 없으면 연결·배정 각각 기록 없음 안내 → 관절 화면에는 회전 보기가 없습니다.
15. 합친 그림이 원본과 다름 → 다름 표시·합친 그림/확정한 원본 전환·확정 단추 없음 → 같아지면 연결 실패가 있어도 이유 없이 확정하고 `reason: null`로 저장합니다.
16. 새 에셋 → 쿼터뷰 → 아이템 → 이름·24px·손에 듦 → 기준 왼쪽 크기와 기본 24×24 격자 → 요청 저장. 아이템 5단계·시점 문장이 저장되고 뼈대·8방향 파일·실행 기록은 생기지 않습니다. 실행 전 게임 시점을 옆모습으로 바꾸면 요청·제작 모두 재저장 안내를 보이고 실행 패널을 숨깁니다. 다시 저장하면 시점 문장과 매니페스트가 바뀌고 실행 패널이 돌아옵니다.
17. 아이템 마무리 확인 대기 → 큰 그림 하나에서 1·2·4배와 밝은·어두운 바탕 전환 → 1440×960에서 페이지 스크롤 없음·확정 버튼 위치·다시 요청과 자세히 실제 클릭 → 잡는 점 방향키·끌기 → 확정 비활성 → "이 잡는 점으로 다시 요청" → `decisions.json`의 좌표·에이전트 차례와 확정한 픽셀 그림 보존을 확인합니다. 확정 처리 후 완성 보기의 높이와 조작 없음도 검사합니다.
18. 손에 들지 않는 아이템은 옛 결과에 좌표가 있어도 잡는 점 조작을 보이지 않습니다. 다시 요청은 이유 칸에 초점이 가며 이유가 있어야 저장합니다.
19. 아이템 04의 여백 실패는 확정할 수 없고 자세히에 실패 원인이 보입니다. 05에서 그림 검사가 실패하면 주 동작은 픽셀 그림 다시 요청이며 결정도 04에 저장합니다.

20. 새 에셋 → 한 칸 24px·쿼터뷰 → 프롭 → 이름·2×1칸·위쪽 1칸·그림자 → 고정된 36×42 격자·공통 기준 → 요청 저장. 게임 설정·프롭 시점 스냅숏·5단계 요청·시점별 참조 PNG와 뼈대 파일 없음을 검사합니다. 크기·기준의 페이지 높이와 잘못된 입력의 요약도 확인합니다.
21. 프롭 마무리 → 타일 격자 위 한 그림·1·2·4배와 바탕 전환 → 기준점·네 모서리 방향키/끌기 → 되돌리기·확정 차단 → 부분 `fix`의 정확한 좌표와 04 보존. 결정 처리 뒤 확정과 완료 보기의 이동 조작 없음을 검사합니다. 페이지 높이와 주 행동 위치도 확인합니다.
22. 프롭 04의 바닥 미접촉 실패는 확정할 수 없고 자세히에 원인이 보입니다. 05에서 그림 검사가 실패하면 픽셀 그림 다시 요청으로 04에 결정이 저장됩니다.
23. 큰 프롭 512×1024 → 크기 경고에도 시작 가능·게임 한 칸 크기로 맞추기·기준 입력 열 내부 스크롤 → 마무리의 자동 맞춤과 손잡이 다섯 개 모두 그림 영역 안에 있음. 모든 배율에서 손잡이 지름 12px, 겹친 모서리 위 기준점 끌기, 위치 정보 누락 때도 PNG 유지와 이동 조작 없음을 검사합니다.
24. 캐릭터·아이템·프롭의 기준에서 입력 열을 끝까지 내려도 미리보기·주 행동이 화면 안에 있고 페이지는 스크롤되지 않습니다. 후보 선택·확정·다시 요청을 저장해 실행 패널이 보이는 제작 화면도 같은 높이·그림·주 행동 검사를 거칩니다. 한 칸 크기 오류는 프롭·재질을 막고 캐릭터 생성은 옛 게임에 불필요한 크기 필드를 쓰지 않습니다.

25. 재질 설정에서 게임의 24px·쿼터뷰를 생성 당시 값으로 저장하고 반복 방향 세 가지·변형 수를 고릅니다. 게임 시점을 나중에 바꿔도 기준의 크기·시점과 두 칸 격자는 유지됩니다. 팔레트·설명·5단계 요청과 프롬프트, 참조 그림 없음, 설정·기준·요청·제작의 페이지 높이를 검사합니다.
26. 재질 마무리의 3×3 아홉 그림·그림 바깥 실패 표시, 변형 선택·섞기·나란히 보기, 한국어 경계 이름과 현재 좌표, 방향키·Enter·가장자리 띠 클릭·표시 지우기를 검사합니다. 초점과 선택의 색·선 너비를 구별하며 바탕 전환·불필요한 선택/안내가 없는지, 표시 지우기와 옆 경고가 잘리지 않는지 확인합니다. 경계 `fix`·04 불변, 재검사·확정·완성과 조작 제거, 각 화면의 페이지 높이도 검사합니다.
27. 이음새만 실패한 마무리는 빈 이유로 확정할 수 없고 짧은 이유를 저장하면 확정됩니다. 작업본 실패는 마무리, 확정한 04 실패는 픽셀 그림으로 다시 요청하며 04 그림·기록을 보존합니다. 한 변형의 가로 3×1·세로 1×3에는 선택기가 없고 화면이 페이지 높이 안에 맞습니다.

28. 타일셋 설정에서 완성 재질의 첫 타일·색과 말로 쓴 다른 재질을 고르고 47장·쿼터뷰를 저장합니다. 게임 설정을 나중에 바꿔도 생성 당시 크기·시점·유도 격자·선택 재질 참조와 한 장 요청이 유지되며 설정의 경계 구성·한 칸 크기가 화면 안에 있고 요청의 섬·재질 참조가 보이는지 검사하며, 설정·기준·요청·실행 전/대기의 페이지 높이를 검사합니다.
29. 마무리의 큰 섬·붉은 실패 경계, 타일 모음의 보이는 연결 값·호버·열을 유지하는 방향키·Enter/클릭·한국어 좌표·수정 선택과 47장의 아래 타일 선택, 경계 보정 표시·수를 검사합니다. `fix`의 인덱스와 04 불변, 결정 뒤 에이전트 차례·작업 중·멈춘 것 같음, 재검사·확정·완성의 조작 제거와 각 화면 높이를 검사합니다.
30. 작업본 실패는 마무리, 확정한 견본 실패는 픽셀 그림으로 다시 요청하며 04를 보존합니다. 실패 화면·이유 입력의 높이를 검사합니다. 두 재질을 말로 쓴 16장·옆모습 요청은 지면 표면·경계만 요청하고 재질 참조를 만들지 않습니다. 이웃만 실패하면 빈 이유는 막히고 짧은 이유를 확정 결정에 저장하며 상태는 그대로인지, Aseprite만 실패하면 타일 표시 지시·확정 버튼이 없는지 검사합니다. 쿼터뷰 홀수 크기는 설정에서 거절하고 주요 선택·안내가 화면 안에 있는지도 검사합니다. 실제 화면 검증은 Electron을 시작할 수 있는 환경에서 실행합니다.

31. 맵 설정에서 8–128칸·완성 타일셋/프롭 선택·분위기·선택 없는 쿼터뷰를 저장하고 기준의 읽기 전용 칸 수·양쪽 설명 동기화·팔레트·세 단계 요청과 Godot 초안 안내를 검사합니다. 쿼터뷰 홀수 크기는 거절합니다. 디자인 후보 선택·한 픽셀당 한 칸인 작은 색상표의 확대·배치 보기/컨셉/칸 색상표 전환·1/2/4배와 맞춤·선택 없는 맵의 색 블록 안내를 확인합니다. 칸 방향키/Enter·빠른 한 줄 끌기의 빈틈 없는 칠하기와 프롭 방향키/끌기·배율과 무관한 점 크기·현재 좌표·확정 차단·부분 수정·색상표 보존을 검사합니다. 실패 때 확정 버튼 없음·재제작·작업 중/멈춘 것 같음/실패/완성 상태·완성의 이동 조작 제거도 확인하며 설정·기준·요청의 펼친 자세히·각 제작 보기 모두 1440×960에서 페이지 스크롤이 없는지 검사합니다.

`SkeletonViewport.tsx`는 단위 테스트를 두지 않습니다(WebGL이 필요). 위 1의 스모크가 전부입니다.

## 7. 만드는 순서

각 조각은 사용자가 화면에서 확인할 수 있는 것으로 끝납니다. 화면 디자인은 캔버스의 "새 캐릭터" 줄을 따르고, 동작 관련 부분(기준의 동작 표, 요청 06–08, 재생 확인 화면)은 빼고 확정 2는 "부위 확인"으로 바꿉니다.

### 7-1. 지금 있는 코드 (2026-11-03, 중간에 멈춘 실행)

옛 조각 1–3(도메인, 메인, 화면)은 "템플릿 + 수치" 뼈대로 짜여 있습니다. 다음 실행은 뼈대 부분만 다시 합니다.

| 파일 | 할 일 | 이유 |
|---|---|---|
| `shared/maker/result.ts` | 그대로 | |
| `shared/maker/steps.ts`, `job.ts` | 그대로 | 진행·결정은 바뀌지 않음 |
| `shared/maker/templates.ts` | 바꿈(갈아엎음) | `ParamDef`·범위·`rules` 대신 생성 함수 5종(`generateSkeleton`), `TemplateId`에 `empty` |
| `shared/maker/skeleton.ts` | 없앰 | `deriveSkeleton`·`validateParams`·`clampParams`·배치 함수가 필요 없음. 2D 형식(`Point`, `IkChain`, `Slot`, `roundHalfUp`)은 `projection.ts`, `vec3.ts`로 옮김 |
| `shared/maker/vec3.ts` | 새로 | 3-5, 6-1 |
| `shared/maker/skeleton3d.ts` | 새로 | 1-4의 뼈대 애그리거트와 편집 함수 |
| `shared/maker/projection.ts` | 새로 | 3-6. 옛 `Skeleton`(2D)은 `SideSkeleton`으로 이름을 바꿔 여기 둠 |
| `shared/maker/stickFigure.ts` | 조금 바꿈 | 입력이 `SideSkeleton`, 머리 원은 `head` 묶음 끝 뼈, 픽셀에 `tone` |
| `shared/maker/spec.ts` | 바꿈 | `SpecStart`, `newSpec`(템플릿·프리셋), `tuneSkeleton` → `replaceSkeleton`, `skeletonOf` → `sideOf`(= `projectSide(spec.skeleton)`), `sendProblems`에 `notReady` |
| `shared/maker/files.ts` | 바꿈 | `SpecFile.skeleton`, `SkeletonFile.body`, `PresetFile.skeleton`과 그 parse 검사, `toSkeletonFile(char, side)` |
| `shared/maker/requests.ts` | 조금 바꿈 | 타입 `Skeleton` → `SideSkeleton`, `template !== 'quadruped'` → `body`별 문장(자유: "pose exactly as in the stick figure"). 요청 내용·순서는 그대로 |
| `main/maker/usecases.ts` | 바꿈 | `createCharacter(start)`, `saveSkeleton(skeleton)`, `listPresets`·`savePreset`(3D 뼈대 전체, `clampParams` 없앰), `sendToAgent`·`getMake`가 `projectSide` 사용, `listMakes`의 템플릿 이름은 `from.template` |
| `main/maker/store.ts` | 그대로 | 형식은 `files.ts`를 따름 |
| `main/maker/stickFigurePng.ts` | 조금 바꿈 | `tone: 'far'`를 회색으로 |
| `main/maker/ipc.ts`, `shared/ipc.ts`, `shared/types.ts`, `preload/index.ts` | 조금 바꿈 | 2-2의 IPC 인자·`PresetView`·`MakerView.skeleton` 타입. 채널 이름은 그대로 |
| `renderer/assets/maker/SkeletonPicker.tsx` | 바꿈 | 카드 5장(빈 뼈대), 미리보기는 `generateSkeleton` → `projectSide`, 프리셋 카드의 문제 표시 |
| `renderer/assets/maker/SkeletonTuner.tsx` | 없앰 | `SkeletonEditor.tsx`, `SkeletonViewport.tsx`로 바꾸고, `StickCanvas`·`SkeletonFacts`는 `StickCanvas.tsx`로 옮김 |
| `renderer/assets/maker/MakerPanel.tsx` | 조금 바꿈 | 뼈대 단계에 `SkeletonEditor`, "다음"은 `notReady`가 없을 때만 |
| `renderer/assets/maker/helpers.ts` | 조금 바꿈 | `paramText` 없앰(슬라이더 px 표시로), `partLabel`은 모르는 이름이면 이름 그대로 |
| `renderer/assets/maker/CriteriaForm.tsx`, `RequestPreview.tsx`, `Progress.tsx` | 그대로 | |
| `renderer/assets/maker/maker.css` | 조금 바꿈 | 편집 화면 배치(3D 칸, 옆 그림, 뼈 목록, 슬라이더) |
| `tests/unit/maker-skeleton.test.ts` | 없앰 | `maker-vec3`, `maker-skeleton3d`, `maker-templates`, `maker-projection` 테스트로 나눔 |
| `tests/unit/maker-spec`, `maker-files`, `maker-usecases`, `maker-screens`, `maker-imports` | 바꿈 | 6-1, 6-2 |
| `tests/unit/maker-requests`, `maker-store`, `maker-job` | 그대로(fixture만 다시 만듦) | |
| `tests/unit/fixtures/maker/goblin_sword/` | 다시 만듦 | `spec.json`, `skeleton.json`, `requests/*`. `status.*`·`decisions.json`은 `manifestSha256` 값만 맞춤 |
| `tests/e2e/zz-maker-scratch.spec.ts` | 없앰 | 임시 화면 확인용(파일 첫 줄). 6-3의 `maker.spec.ts`로 대신 |
| `tools/make/*` | 그대로 | `skeleton.json`의 뼈·IK·슬롯 키는 그대로. 계약 테스트만 새 fixture로 다시 돌림 |

### 7-2. 조각

| 조각 | 만드는 것 | 끝나면 보이는 것 |
|---|---|---|
| 1 | 도메인 뼈대: `vec3`, `skeleton3d`, `templates`, `projection`, `stickFigure`, `spec`, `files`, `requests` 고침, 새 fixture, 단위 테스트 | `npm test`가 편집 함수·불변식·투영을 확인. 사람 기본 뼈대의 `skeleton.json`이 `rig2d.load`를 통과 |
| 2 | `main/maker`와 IPC·타입 고침 | 3D 뼈대가 `spec.json`에 저장되고, 요청 저장하면 `skeleton.json`·막대 인형이 약속대로 써짐 |
| 3 | `three` 의존성, `SkeletonViewport`, `SkeletonEditor`, `SkeletonPicker`, e2e | 앱에서 관절을 옮기고 뼈를 돌리면 옆 그림이 바로 바뀜. 요청 저장까지 끝까지 눌러 봄 |
| 4 | `/make` 스킬과 `tools/make`(상태 파일, 02 픽셀로 옮기기, 03 자동 정리, 05 부위 나누기 도구), 01·04·05는 에이전트가 함 | 고블린 하나로 확정 2까지 실제로 돔 |
| 5 | 검토와 고침 | 테스트 통과, 화면 확인 |

## 8. 열린 것

- 기획 3절의 파일 목록에 `decisions.json`, `requests/manifest.json`, `_presets/`를 더해야 합니다(이 문서가 맞으면 기획 문서를 고침).
- `criteria.grid`(격자 칸 수)의 뜻을 "image_gen에 적는 논리 픽셀 칸 수, 기본 = 캔버스"로 읽었습니다. 다르면 이 필드만 바꿉니다.
- `art/make/` 단계 폴더를 git에 넣을지(그림이 많음)는 게임마다 정합니다. 앱은 `.gitignore`를 만들지 않습니다.
- 뼈 묶음에 `neck`을 더했습니다. 정해 둔 묶음 목록에는 없었지만, 체형의 "목" 슬라이더가 가리킬 묶음이 필요해서입니다.
- ~~템플릿의 기준 자세는 비어 있어 옆 그림에서 양쪽 팔다리가 겹칩니다.~~ 2026-11-04: 기본 자세를 조립 자세로 정했습니다(3-5).
- **조립 자세의 위팔 (2026-11-05, 고침):** 위팔 각도를 살에서 계산해 팔꿈치가 몸통 살 밖에 나오게 했고, 두 발 템플릿의 골반 살을 0으로 해 몸통 살이 엉덩이 관절에서 끝나게 했습니다(3-5, 3-2). 위팔의 어깨 쪽은 척추에서 시작하므로 여전히 몸통 살과 겹칩니다. 실제 모델 시트를 보고 더 벌릴지 정합니다.
- ~~먼 팔꿈치: 먼 아래팔 −10°가 팔꿈치를 무릎처럼 꺾음.~~ 2026-11-05: +10°로 고쳤습니다(3-5).
- **05 검사 기준:** 56px 캐릭터의 발은 4줄쯤이라 `tinyParts`(5줄 미만)에 걸릴 수 있고, 허리 천 밑에 숨은 먼 허벅지는 `boneOnPart`(뼈 선의 50% 이상이 제 부위 위)에 걸립니다(실제 고블린 45%). 지금은 스킬이 이유를 검토 체크에 적게 합니다.
- 되돌리기(undo)는 넣지 않았습니다. 자세는 "되돌림" 단추가 있고, 구조 편집을 되돌릴 일이 잦으면 편집 화면 안에서만 지난 뼈대 몇 개를 들고 있는 것으로 충분합니다.
- `three` `0.187.0`이 설치 시점에 받아지는지 조각 3을 시작할 때 확인합니다.
