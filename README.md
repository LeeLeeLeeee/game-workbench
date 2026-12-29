# game-workbench

**만든 그림으로 방과 스킬을 꾸미고, 바로 Godot에서 해 보는 게임 제작 앱입니다.**

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/preview-still.webp">
  <img src="docs/preview.webp" width="100%" alt="꿀벌이 과자 발판에 올라 사탕을 줍는 게임 장면입니다. 아래는 왼쪽부터 적이 나오는 순서를 정하는 표, 딸기 가게 지붕에 밟는 선을 놓는 화면, 위에서 본 게임 장면입니다.">
</picture>

## 왜 만들었나

그림을 다 만들어도 게임에서 움직여 보기 전에는 크기와 타격감이 맞는지 알 수 없습니다. game-workbench는 그림을 받아 방에 놓고, 공격 범위와 적의 등장을 정한 뒤 버튼 하나로 Godot에서 실행합니다.

## 할 수 있는 일

- **방 편집**: 옆뷰, 쿼터뷰, 탑뷰 방에 지형과 소품, 적, 출입구를 놓고 방끼리 잇습니다.
- **스킬과 이펙트**: 공격 범위, 타격 시점, 밀어내는 힘을 정하고 연습 화면에서 확인합니다.
- **적의 등장과 목표**: 무리마다 나올 적과 쉬는 시간을 정하고, 쓰러뜨리기나 도착 같은 목표를 답니다.
- **Godot에서 확인**: 만든 방을 버튼 하나로 실행해 직접 움직여 봅니다.
- **안전한 가져오기**: 그림을 다시 받아도 게임에서 직접 고친 내용은 지키고, 이전 판을 남깁니다.

## 함께 쓰는 앱

혼자서도 게임을 끝까지 만들 수 있도록 하는 일마다 앱을 나눴습니다. 앱끼리는 서로의 코드를 불러오지 않고, 정해 둔 형식의 파일로 결과를 주고받습니다.

| 앱 | 하는 일 |
|---|---|
| [game-planner](https://github.com/LeeLeeLeeee/game-planner) | 세계관부터 레벨까지 게임을 기획합니다 |
| [aixel](https://github.com/LeeLeeLeeee/aixel) | 픽셀아트 캐릭터, 타일, 이펙트를 만듭니다 |
| [aixel-paint](https://github.com/LeeLeeLeeee/aixel-paint) | 매끈한 2D 캐릭터, 소품, 배경을 그립니다 |
| [aixel-3d](https://github.com/LeeLeeLeeee/aixel-3d) | 3D 모델을 움직여 2D 게임용 그림으로 뽑습니다 |
| **game-workbench** (이 앱) | 그림을 받아 방과 스킬을 만들고 Godot에서 실행합니다 |
| [video-workbench](https://github.com/LeeLeeLeeee/video-workbench) | 게임 그림으로 짧은 영상을 만듭니다 |

## 실행

사용한 기술: Electron, React, TypeScript, Godot(GDScript), Python

```sh
cd app
npm install
npm run dev
```

시험 방법과 저장 형식 같은 자세한 내용은 [개발 문서](docs/development.md)에 있습니다.
