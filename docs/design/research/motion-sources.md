# 사람·동물 동작 소스, 제어·생성 API, 자연스러움 평가 조사

- 확인 날짜: `2026-12-03`
- 우리 쪽 쓰임: 2D 픽셀 스프라이트를 옆모습 부위 리그(`tools/make/rig2d.py`, `poses.json`의 `rot`·`world`·`move`·`ik`)로 움직인다. 지금은 에이전트가 동작 계획을 손으로 짜고 `motion_check.py`(접지·미끄러짐·무게중심)와 다른 모델의 시각 검토(`clip.py look`)로 확인한다.

## 우리에게 가장 쓸 만한 3개와 이유

1. **Uthana (문장 → BVH 생성 API, 사람 전용)**
   - **이유:** 공식 REST·GraphQL API와 Python/TS SDK가 있고, 문장으로 지시한 사람 동작을 **BVH 파일**로 바로 받는다(초당 약 $0.075–$0.10, 월 구독 없음, 유료 크레딧은 상업 이용 가능). 파이썬 50줄 안팎의 BVH → 2D 옆모습 사영 변환기만 붙이면, 에이전트가 사람 걷기·공격·점프의 `poses.json` 초안을 백지에서 손으로 짜지 않아도 된다.
   - **한계:** 사람·이족 보행 전용이다. 네 발 짐승과 새는 지원하지 않는다.

2. **CMU MoCap Database(사람) + Truebones Zoo(네 발 짐승·새·괴물) 조합**
   - **이유:** 상업용으로 합법적인 **동물(네 발 짐승·새) BVH 소스**는 사실상 거의 없다. 잘 알려진 오픈 학술 데이터셋(AI4Animation 개 모캡, DigiDogs, AMASS, HumanML3D, LaFAN1, 100STYLE, Bandai Namco)은 전부 비상업(NC)이다. 상업 게임에 안전하게 쓸 BVH 기준 동작 라이브러리로는 무료·상업 허용인 **CMU MoCap**(사람)과 로열티 프리 유료 팩인 **Truebones Zoo**(75종 이상 동물·새 BVH/FBX) 조합이 가장 현실적이다. 원본 BVH 파일 자체를 재배포하지 않고, 2D 리그 각도 초안으로 변환해 게임 스프라이트로 구워 내는 용도에 맞다.
   - **한계:** CMU는 20년 넘은 원시 모캡이라 발 미끄러짐·노이즈 정리가 필요하고, Truebones는 팩별 품질 편차가 있어 사전 선별이 필요하다.

3. **Meta Animated Drawings(2D BVH 리타기팅 코드, MIT) + MediaPipe Pose / MMPose(영상 → 2D 관절 추출, Apache 2.0)**
   - **이유:** 3D BVH를 2D 옆모습 뼈대로 옮기는 공식 구현 참고로 **Meta Animated Drawings**(MIT, Python)가 가장 깔끔하다. 또한 동물이나 새처럼 모캡 소스가 없는 동작은 옆모습 참고 영상에서 **MediaPipe Pose**(사람, 무료·Apache 2.0)나 **MMPose**(사람·동물, Apache 2.0, 단 사전 학습 가중치 라이선스 개별 확인 필요)로 2D 관절 좌표를 뽑아 `poses.json` 초안으로 옮기는 우회로가 실용적이다.
   - **평가 쪽 핵심 결론:** **2D·3D 캐릭터 동작이 "자연스러운지" 판정해 주는 전용 상용 평가 API는 이번 조사에서 확인되지 않았다.** 오픈소스 인지 평가 모델(**MotionCritic**, MIT)도 3D SMPL 사람 24관절 60프레임 전용이라 2D 픽셀·동물에는 바로 못 붙인다. 따라서 검증은 **지금의 `motion_check.py`(접지·발 미끄러짐·무게중심·궤적) + 다른 모델 시각 검토(`clip.py look`)를 유지·강화**하는 쪽이 가장 현실적이며, 네 발 짐승까지 물리 보정이 꼭 필요할 때만 **Cascadeur**(Pro 유료, Python API + Quadruped AutoPhysics)를 보조 도구로 검토할 만하다.

---

## 3D 모캡 데이터를 2D 옆모습 리그로 옮기는 전제

- **BVH(텍스트):** 뼈 계층과 프레임별 3D 관절 회전이 들어 있어, 파이썬에서 각 프레임의 3D 관절 좌표를 구한 뒤 옆모습 평면(진행 축 X, 높이 축 Y)으로 투영하면 2D 뼈 각도(`atan2(-dy, dx)`)나 IK 끝점(`ik`)을 바로 뽑아 `poses.json`으로 바꿀 수 있다.
- **FBX(바이너리):** 파이썬 표준 라이브러리만으로 읽기 어려워 Blender 헤드리스 변환 등 중간 단계가 하나 더 붙는다.
- **옆모습 투영의 한계:** 걷기·달리기·점프·앉기·측면 베기처럼 시상면(앞뒤·위아래) 위주 동작은 잘 옮겨진다. 180도 회전, 제자리 팽이 공격, 대각선 휘두르기처럼 깊이 축(Z) 변화가 큰 동작은 투영 시 팔다리가 짧아져 보정이나 `order` 수정이 필요하다.

---

## 1. 소스 제공 (모션 캡처·애니메이션 라이브러리·오픈 데이터셋)

### 1-1. 상업 이용 가능한 소스

| 이름 | 사람/동물 범위 | 제공 형식 | 2D 옆모습 리그 이식 가능성 | 라이선스·상업 이용 | 가격대 | 출처 (확인: 2026-12-03) |
| --- | --- | --- | --- | --- | --- | --- |
| **Adobe Mixamo** | 사람(이족) 전용. 동물 없음 | FBX 중심(웹 수동 다운로드, 공식 API 없음). BVH는 Blender 등으로 변환 필요 | **가능(중간).** FBX → BVH/각도 변환 1단계 필요. 자동화 API가 없어 에이전트 실시간 호출은 불가, 사전 라이브러리 구축용 | 무료 로열티 프리, **상업 게임 가능.** 원본 파일 재배포·에셋팩 재판매·**AI 학습 금지.** 출처 표기 불필요 | 무료 (무료 Adobe 계정 필요) | [Mixamo](https://www.mixamo.com/), [Adobe Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) |
| **CMU Graphics Lab MoCap Database** | 사람 중심(2,600+ 클립). 일부 실험적 동물/크리처 클립 외엔 동물 거의 없음 | BVH(변환판), ASF/AMC, C3D | **가능(높음).** BVH를 파이썬으로 바로 2D 사영 가능. 원시 모캡이라 잡음 정리·프레임 간추리기 필요 | 개방 학술 배포(CC BY 계열·무료 사용), **상업 이용 가능**(원본 데이터 파일 자체 재판매만 금지) | 무료 | [CMU MoCap](http://mocap.cs.cmu.edu/) |
| **Truebones (Zoo / Animated Animal Bundle 등)** | 사람 + **동물(네 발 짐승·새·파충류·괴물 75종+)** | FBX, BVH, iClone, 3ds Max BIP (공식 API 없음) | **가능(높음).** BVH가 포함돼 네 발 짐승·새 뼈대도 2D 사영 가능. 단 뼈 이름·품질이 종마다 달라 매핑 표와 검수 필요 | 유료 구매 시 로열티 프리, **상업 게임 가능.** 원본 파일 재배포·재판매 금지. (무료 프로모션 팩 세부 약관은 팩별 확인 필요) | 대형 동물 번들 정가 약 $99+(Gumroad 상시 할인·쿠폰 잦음), 일부 무료 체험 팩 | [Truebones Gumroad](https://truebones.gumroad.com/) |
| **MoCap Online (Motus Digital)** | 사람(이족) 중심(이동·근접/총기 전투·좀비 등). 동물은 소수(정확한 동물 종 수 **확인 못 함**) | FBX, Unity/Unreal/Blender/BIP, 일부 BVH/USD (공식 API 없음) | **가능(중간).** 게임용으로 루프·정리가 잘 돼 있어 2D 사영 품질이 좋음. FBX 중심이라 변환 단계 필요 | 영구 로열티 프리, **상업 게임 가능.** 원본 파일 재배포 금지 | 팩당 약 $15–$75+, 무료 샘플 팩 있음 | [MoCap Online](https://mocaponline.com/) |
| **ActorCore (Reallusion)** | 사람 중심. 동물(네 발 짐승·새)은 주력 아님 | FBX(엔진별 프리셋, 24/30/60fps). 공식 API **확인 못 함** | **가능(중간).** FBX 변환 단계 필요. 수동 구매·다운로드 구조 | 로열티 프리, **상업 게임 가능.** 원본 FBX 재배포 금지. **AI/ML 학습은 별도 Enterprise 계약 필요** | 클립당 약 $1.50–$12, 팩 최대 ~$200, 구독 약 $29/월(크레딧제), 일부 무료 | [ActorCore](https://actorcore.reallusion.com/) |
| **Rokoko Motion Library** | 사람 중심. 동물 비중 매우 적음(정확한 수 **확인 못 함**) | FBX, BVH, CSV (Rokoko Studio 연동) | **가능(높음).** BVH/CSV 직접 내보내기 가능 | 구매 클립 **상업 게임 가능.** 원본 파일 재배포·재판매 금지 | 클립당 약 $3–$20, 일부 무료 클립 | [Rokoko Motion Library](https://www.rokoko.com/products/motion-library) |

### 1-2. 오픈 학술 데이터셋 (대부분 비상업 — 상업 게임 직접 사용 불가)

| 이름 | 사람/동물 범위 | 제공 형식 | 2D 옆모습 리그 이식 가능성 | 라이선스·상업 이용 | 가격대 | 출처 (확인: 2026-12-03) |
| --- | --- | --- | --- | --- | --- | --- |
| **AMASS / HumanML3D** | 사람 전용 (대규모 통합 모캡 + 문장 라벨) | SMPL 파라미터(3D 관절 회전·위치) | 기술적으로 가능(SMPL 관절 2D 사영). 단 라이선스상 상업 불가 | **비상업 연구 전용(NC).** AMASS(막스플랑크) 약관이 상업 제품·서비스 포함 금지. HumanML3D도 상속 | 무료(연구용) | [AMASS](https://amass.is.tue.mpg.de/), [HumanML3D](https://github.com/EricGuo5513/HumanML3D) |
| **Bandai Namco Research Motion Dataset** | 사람 전용 (다양한 감정·스타일 동작) | BVH + JSON 주석 | 기술적으로 높음(BVH). 단 상업 불가 | 데이터 **CC BY-NC 4.0(상업 금지).** 보조 스크립트만 MIT | 무료(비상업) | [Bandai Namco GitHub](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset) |
| **Ubisoft LaFAN1** | 사람 전용 (이동·회피·장애물 등) | BVH | 기술적으로 높음(BVH). 단 상업 불가 | 데이터 **CC BY-NC-ND 4.0(상업·2차 배포 금지)** | 무료(비상업) | [LaFAN1 GitHub](https://github.com/ubisoft/ubisoft-laforge-animation-dataset) |
| **100STYLE** | 사람 전용 (100가지 스타일 이동) | BVH (Xsens 모캡) | 기술적으로 높음(BVH). 단 상업 불가 | **학술·연구 전용**(상업 제품 투입 불가) | 무료(연구용) | [100STYLE](https://www.ianxmason.com/100style/) |
| **SFU Motion Capture Database** | 사람 전용 (무술·이동·스포츠 등). 동물 없음 | BVH, C3D, FBX | 기술적으로 높음(BVH). 단 상업 불가 | **비상업·학술 연구 전용** | 무료(연구용) | [SFU MoCap](http://mocap.cs.sfu.ca/) |
| **AI4Animation 개 모캡 (Starke et al.)** | **네 발 짐승(개)** 광학 모캡 | BVH + Unity 데이터 | 기술적으로 높음(네 발 옆모습 BVH). 단 상업 불가 | **CC BY-NC 4.0(상업 금지)** — 연구·교육 전용 | 무료(비상업) | [AI4Animation GitHub](https://github.com/sebastianstarke/AI4Animation) |
| **DigiDogs / DogMo / QuadFM** | **네 발 짐승(개·4족 보행)** | DigiDogs: BVH+3D 키포인트 / DogMo: SMAL 3D / QuadFM: 4족 동작 클립+문장 | 기술적으로 가능(특히 DigiDogs BVH). 단 상업 불가 또는 불명확 | DigiDogs·DogMo: **비상업 연구 전용.** QuadFM 상업 허용 여부 **확인 못 함**(학술 공개) | 무료(연구용) | [CVSSP](https://cvssp.org/), [QuadFM GitHub](https://github.com/GaoLii/QuadFM) |
| **Animal-in-Motion / SuperAnimal-Quadruped-80K** | **네 발 짐승 다종(개·말·고양이·소 등)** | 2D/3D 키포인트, 비디오·마스크(BVH 아님) | 2D 키포인트라 옆모습 뼈 각도로 변환 쉬움. 단 원천 데이터셋별 약관 확인 필요 | SuperAnimal 데이터 일부 Modified MIT이나 **사전 학습 가중치(Model Zoo)는 비상업 연구 전용.** Animal-in-Motion 상업 약관 **확인 못 함** | 무료(연구용) | [Animal-in-Motion GitHub](https://github.com/briannlongzhao/Animal-in-Motion), [SuperAnimal HF](https://huggingface.co/mwmathis/DeepLabCutModelZoo-SuperAnimal-Quadruped) |

---

## 2. 동작 제어·생성·리타기팅 (문장·영상 → 동작, 포즈 편집 API)

### 2-1. 상용 서비스·API

| 이름 | 사람/동물 범위 | 제공 형식 | 2D 옆모습 리그 이식 가능성 | 라이선스·상업 이용 | 가격대 | 출처 (확인: 2026-12-03) |
| --- | --- | --- | --- | --- | --- | --- |
| **Uthana** | 사람(이족) 전용. 동물 미지원 | **REST·GraphQL API**, Python/TS SDK. 출력: **BVH, FBX, GLB** (24/30/60fps). 문장→동작, 영상→동작, 리타기팅 | **매우 높음.** 에이전트가 API로 BVH를 받아 바로 2D 옆모습 각도로 사영 가능 | 유료 크레딧 사용 시 **상업 이용 가능**(이용약관 범위 내) | 종량제(구독 없음, 크레딧 만료 없음). Text-to-Motion 3.0 기준 초당 약 $0.075(Mini)–$0.10(Hero), 소액 무료 시작 크레딧 | [Uthana](https://uthana.com/) |
| **Anything World** | 사람 + **네 발 짐승(개·고양이·말 등) + 새(날개 생물)** | **REST API**, Python 패키지(`anything-world`), Unity/Unreal 플러그인. 출력: **FBX, GLB, GLTF** (BVH 직접 출력 **확인 못 함**) | **중간(조건부).** 정적 3D 메쉬를 업로드해 자동 리깅·기본 사이클(걷기·뛰기·점프)을 붙이는 구조라, 3D 더미 메쉬를 넣고 FBX를 받아 뼈만 추출하는 우회가 필요 | Free 티어는 비상업·매출 제한. 유료 티어에서 직접 올린 메쉬 결과물 **상업 이용 가능** | Free $0 / Nano·Micro 약 $30–$60/월 / Pro 약 $250/월 / Enterprise 별도 문의 | [Anything World](https://anything.world/) |
| **Cascadeur** | 사람 + **네 발 짐승(Quadruped AutoPosing·Quick Rigging)** + 커스텀 리그(새 등 수동 리깅 가능) | 데스크톱 앱 + **내장 Python 스크립팅 API**(`csc.fbx` 등). 출력: **FBX, DAE, GLB, USD** (무료판은 `.casc`만) | **높음(오프라인 보조).** 키프레임 몇 개만 잡아도 AutoPhysics가 무게중심·접지·2차 움직임을 보정. Python으로 배치 처리 가능하나 헤드리스 서버 API 여부는 **확인 못 함** | Free는 비상업·FBX 불가. **Indie·Pro는 상업 가능**, 연간 구독 시 영구 폴백 라이선스 제공 | Free $0 / Indie 약 $8/월(연 $99, 매출 $10만 미만) / Pro 약 $33/월(연 $399) 또는 월 $49(Quadruped AutoPosing은 Pro) | [Cascadeur](https://cascadeur.com/) |
| **DeepMotion (Animate 3D / SayMotion)** | 사람(이족) 전용. 동물 전용 솔버 없음 | **REST API**(신청 승인 필요), 웹. 영상→동작 + 문장→동작(SayMotion). 출력: **FBX, BVH, GLB** (물리 시뮬레이션 필터 포함) | **높음(사람).** BVH 출력과 REST API가 있어 옆모습 영상이나 문장에서 바로 변환 가능 | 무료 티어 비상업 평가용. **유료 티어 상업 이용 가능** | 무료 약 60초/월 / 유료 Starter 약 $15/월~ (API 요금 상세는 포털 문의, **확인 못 함**) | [DeepMotion](https://www.deepmotion.com/) |
| **Plask** | 사람(이족·VRM/PMX) 중심. 동물 미지원 | 웹 + API(영상→모캡, 실시간 스트림). 출력: **FBX, BVH, GLB** | **높음(사람).** BVH 출력 지원 | 무료 티어 비상업. **유료 티어 상업 이용 가능** | 무료(일 15초 제한) / 유료 약 $18–$50/월 (API 별도 요금 **확인 못 함**) | [Plask](https://plask.ai/) |
| **Move.ai (Move One / API / Genesis)** | 사람 중심. 동물 미지원 | 앱·**Move API**(영상→3D 모캡). 출력: **FBX, BVH, USD, JSON, CSV** | **높음(사람).** BVH·JSON 출력 가능. 단 촬영 영상 입력이 필요 | 유료 플랜 **상업 이용 가능** | Move One 개인 구독·API 건당 요금·Genesis 엔터프라이즈(정확한 2026년 단가 **확인 못 함**) | [Move.ai](https://www.move.ai/) |
| **Motorica AI** | 사람(이족·로봇) 중심. 동물 주력 아님 | 웹·엔진 플러그인(Godot 포함), **Enterprise 전용 API**. 출력: **FBX**, 루트 경로 JSON (BVH 직접 출력 **확인 못 함**) | **중간(사람).** 발 접지·무게 이동 품질이 높고 학습 데이터 출처가 깨끗하나, API가 Enterprise 전용이라 소규모 팀 접근성이 낮음 | Free/Lite 비상업. **Pro·Enterprise 상업 이용 가능**(윤리적 모캡 데이터 강조) | Free $0 / Pro 약 $30–$50/월 / Enterprise(API 포함) 별도 견적 | [Motorica](https://motorica.com/) |

### 2-2. 오픈소스 생성·리타기팅·2D 관절 추출 도구

| 이름 | 사람/동물 범위 | 제공 형식 | 2D 옆모습 리그 이식 가능성 | 라이선스·상업 이용 | 가격대 | 출처 (확인: 2026-12-03) |
| --- | --- | --- | --- | --- | --- | --- |
| **Meta Animated Drawings** | 사람(이족) 2D 캐릭터 | Python 오픈소스. 입력: **BVH** + 2D 그림 → 출력: 2D 관절 변형·애니메이션 | **매우 높음(직접 참고).** 3D BVH를 2D 캐릭터 뼈대로 리타기팅하는 완성 파이프라인. 우리 `rig2d.py`에 사영·관절 매핑 로직을 참고하기 좋음 | **MIT License** (코드·가중치 모두 **상업 이용 가능**) | 무료(오픈소스) | [AnimatedDrawings GitHub](https://github.com/facebookresearch/AnimatedDrawings) |
| **AnyTop (SIGGRAPH 2025)** | **임의 뼈대(사람·네 발 짐승·새·박쥐·전갈·용 등)** | Python(PyTorch). 입력: 뼈대 구조(rest pose·관절 연결·이름) → 출력: **BVH / `.npy`** | **기술적으로 최고(동물 포함).** 뼈대 위상만 주면 임의 생물 BVH를 생성. 단 **상업용 사전 학습 가중치 사용 불가** | 코드 **MIT License.** 그러나 **사전 학습 가중치·데이터는 Truebones Zoo 기반이라 비상업 연구 전용** | 무료(코드), 상업 쓰려면 자체 데이터로 재학습 필요 | [AnyTop GitHub](https://github.com/Anytop2025/Anytop) |
| **MoMask (CVPR 2024)** | 사람 전용 | Python(PyTorch). 문장→동작, 출력: **BVH**·3D 관절 | **가능(사람).** 로컬 GPU에서 문장→BVH 생성 후 2D 사영 가능. 단 사전 학습 가중치가 HumanML3D(비상업) 기반인지 법적 검토 필요 | 코드 **MIT License.** (단 HumanML3D/AMASS 기반 학습 가중치의 상업적 법적 리스크는 별도 확인 필요) | 무료(로컬 GPU 필요) | [MoMask GitHub](https://github.com/EricGuo5513/momask-codes) |
| **HY-Motion 1.0 (Tencent)** | 사람 전용 | Python(PyTorch, 대형 DiT). 문장→동작, 출력: Mixamo 호환 **BVH / FBX** | 기술적으로 높음(고품질 BVH). **단 한국 지역 제한 주의** | **자체 Community License.** MAU 100만 미만 무료 상업이나 **EU·영국·한국(South Korea) 지역 제외 조항**이 있어 별도 라이선스 문의 필요 | 무료(조건부, 한국 별도 확인 필요) | [HY-Motion GitHub](https://github.com/Tencent-Hunyuan/HY-Motion-1.0) |
| **MediaPipe Pose Landmarker (Google)** | 사람 전용 (33개 랜드마크) | Python SDK. 영상/이미지 → **2D 정규화 좌표 + 3D 월드 좌표(m)** | **매우 높음.** 옆모습 영상에서 2D 관절 좌표와 뼈 각도를 CPU로 즉시 추출해 `poses.json` 초안으로 변환 가능 | **Apache 2.0** (코드·모델 모두 **상업 이용 가능**, 라이선스·저작권 고지 필요) | 무료(로컬 실행) | [MediaPipe Pose](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) |
| **MMPose (OpenMMLab) / DeepLabCut** | 사람 + **네 발 짐승 + 새** (DeepLabCut SuperAnimal-Quadruped / SuperBird 포함) | Python(PyTorch). 영상/이미지 → **2D 관절 키포인트** | **높음(동물 영상 참조).** 옆모습 동물·새 영상에서 2D 다리·날개 각도를 뽑아 `poses.json` 초안 생성 가능 | **MMPose 코드 Apache 2.0**(모델별 가중치·학습 데이터셋 라이선스 개별 확인 필요). **DeepLabCut 코드 LGPLv3**이나 **SuperAnimal 사전 학습 가중치는 비상업 연구 전용** | 무료(로컬 실행) | [MMPose GitHub](https://github.com/open-mmlab/mmpose), [DeepLabCut GitHub](https://github.com/DeepLabCut/DeepLabCut) |

---

## 3. 자연스러움·물리 타당성 평가

조사 결과, **게임 캐릭터 동작 파일을 입력받아 "자연스러움 점수나 물리 오류 목록"을 돌려주는 전용 상용 평가 API/SaaS는 확인되지 않았다.** 현재 선택지는 (a) 물리 기반 편집기의 보정 기능, (b) 학술 오픈소스 평가 모델, (c) 물리 엔진 기반 추적 검증, (d) 자체 기하 규칙 검사 + VLM 시각 검토(우리 현재 방식)의 네 갈래뿐이다.

| 이름 | 사람/동물 범위 | 제공 형식 | 2D 옆모습 리그 적용 가능성 | 라이선스·상업 이용 | 가격대 | 출처 (확인: 2026-12-03) |
| --- | --- | --- | --- | --- | --- | --- |
| **MotionCritic (ICLR 2025)** | **사람 전용.** 네 발 짐승·새 불가 | Python(PyTorch). 입력: 3D SMPL 텐서 `[bs, 60, 25, 3]`(24관절 축-각도 + 루트 XYZ) → 출력: 인지 자연스러움 점수 | **낮음.** 3D SMPL 24관절 60프레임 사람 형식에 고정돼 있어, 4–12프레임 2D 옆모습 픽셀 리그나 동물에는 바로 넣을 수 없음. 3D 생성 초안(Uthana 등)을 2D로 내리기 전 후보 선별 용도로만 제한적 검토 가능 | **MIT License** (코드·가중치 저장소 MIT, 상업 가능. 단 학습 데이터 MotionPercept 원천 제약 세부 **확인 못 함**) | 무료(로컬 GPU) | [MotionCritic GitHub](https://github.com/ou524u/MotionCritic) |
| **Cascadeur AutoPhysics** | 사람 + **네 발 짐승** (+ 커스텀 뼈대) | 데스크톱 앱 + 내장 Python API. 무게중심(COM)·지지점·포물선·관성 자동 계산 및 보정 | **중간(평가보다 보정).** "합격/불합격 점수 API"가 아니라 3D 키프레임을 물리적으로 그럴듯하게 고쳐 주는 도구. 3D 초안을 보정한 뒤 2D로 투영하는 흐름에 쓸 수 있음 | Free 비상업. **Indie/Pro 상업 가능**(Quadruped AutoPosing은 Pro) | Free $0 / Indie 연 $99 / Pro 연 $399 | [Cascadeur](https://cascadeur.com/) |
| **MuJoCo / NVIDIA ProtoMotions** | 사람(휴머노이드) + **네 발 짐승(4족 로봇·생물 모델)** | Python/C++ 물리 시뮬레이터(`mujoco`) + RL 모방 추적 프레임워크(`ProtoMotions`). 접지력·발 미끄러짐·관통·토크·낙하 여부 측정 | **낮음(과잉 설계).** 2D 픽셀 부위 리그마다 3D 질량·관성 모델(URDF/MJCF)과 제어 정책을 만들어야 해 2D 8프레임 스프라이트 제작 대비 구축 비용이 너무 큼 | **Apache 2.0** (코드·MuJoCo 엔진 **상업 이용 가능**, 포함된 제3자 모캡 데이터는 별도 약관) | 무료(오픈소스) | [MuJoCo GitHub](https://github.com/google-deepmind/mujoco), [ProtoMotions GitHub](https://github.com/NVlabs/ProtoMotions) |
| **자체 물리 규칙 + VLM 시각 검토 (현재 `motion_check.py` + `clip.py look`)** | **사람 + 네 발 짐승 + 거미·박쥐 등 모든 커스텀 2D 리그** | 로컬 Python(`motion_check.py`) + VLM 2회 교차 검토(`clip.py look`) | **최고(이미 2D 리그에 밀착).** 발 미끄러짐·접지·무게중심 지지·공중 포물선·앞뒤 가림(`side`)은 학계 물리 평가 지표(Foot Skating, COM over Support)와 본질적으로 같다. 부족한 것은 "평가 API" 자체가 아니라 **초안 동작의 품질(모션 소스 부족)** | 자체 코드 | VLM 호출비만 발생 | 저장소 내 `tools/animate/motion_check.py`, `tools/animate/RUNBOOK.md` |

---

## 우리 파이프라인에 붙일 때의 현실적 정리

1. **가장 큰 병목은 "평가 도구"가 아니라 "초안 소스"다.** 지금 `motion_check.py`가 이미 발 미끄러짐·접지·무게중심·공중 궤적을 숫자로 검사하고 `clip.py look`이 시각적 자연스러움을 본다. 시장에 2D 픽셀·동물에 바로 붙는 상용 자연스러움 평가 API는 없다.
2. **사람 동작은 Uthana API 또는 CMU BVH → 2D 옆모습 사영이 가장 빠르다.** `rig2d.py`가 쓰는 `poses.json`은 프레임별 2D 뼈 각도(`world`/`rot`)와 IK 끝점(`ik`)이라, Meta Animated Drawings처럼 BVH를 옆모습 평면에 투영해 6–12프레임으로 간추리는 파이썬 변환기 하나만 만들면 사람 동작의 초안 품질이 크게 오른다.
3. **네 발 짐승·새는 상업 라이선스가 가장 큰 제약이다.** 오픈 학술 동물 데이터셋과 AnyTop·SuperAnimal 사전 학습 가중치는 대부분 비상업(NC)이다. 상업 안전성이 필요하면 (a) **Truebones Zoo** 유료 BVH를 선별해 2D 기준 동작 템플릿으로 쓰거나, (b) 저작권 문제가 없는 옆모습 동물 영상에서 **MMPose**(상업 허용 가중치 확인)로 2D 관절 각도를 뽑는 길이 가장 현실적이다.
4. **HY-Motion 1.0은 한국 지역 제외 조항을 주의해야 한다.** 품질이 높아도 Community License에 한국(South Korea) 제외 문구가 있어 상업 도구에 기본 포함하면 안 된다.
