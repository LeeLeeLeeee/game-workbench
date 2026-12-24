import { useState } from 'react'
import { Button } from '../ui'
import { AdoptionDiagram, CombatTimingDiagram, Mark, Walkthrough, type WalkStep } from './GuideVisuals'
import type { MenuTarget } from './GuideDialog'

const TASKS = [
  { id: 'start', title: '처음 시험', hint: '스킬 선택 · 명중 확인' },
  { id: 'record', title: '직접 조작·맵', hint: '이동 · 발사 · 벽 만들기' },
  { id: 'hit', title: '피격·연타', hint: '방어 · 무적 · 반응' },
  { id: 'save', title: '비교·저장', hint: '에이전트에게 맡기기 · 스킬에 반영' },
  { id: 'godot', title: 'Godot에서 확인', hint: '별도 게임 창 · 기록 대조' }
] as const
type Task = (typeof TASKS)[number]['id']

const WALKS: Record<Task, { lead: string; steps: WalkStep[] }> = {
  start: {
    lead: '예제: Sprite Lab의 용암 주술사 · 공격자, 대상, 스킬이 준비된 장면',
    steps: [
      { title: '시험 화면 열기', screen: 'arena-start', action: '“스킬·이펙트” → “용암탄” → “맵에서 싸워 보기” → “맵 장면 자세히 고치기” → “맵 전투”', result: '가운데 전투 장면 · 오른쪽 탭: 장면, 맵과 장애물, 대상, 시작과 재생' },
      { title: '용암탄 선택', screen: 'arena-start', action: '“용암탄 테스트” → 오른쪽 「장면」 탭의 스킬과 대상 그림 확인', result: '용암탄과 A·B·C 대상 준비 · 다른 게임은 내 스킬, 대상 그림, 공격 방식을 직접 고르기' },
      { title: '맞았는지 확인', screen: 'arena-contact', action: '“기록 재생” → 투사체가 A에 닿는 순간 “일시정지” → HP와 아래 접촉 기록', result: '예제: A의 HP 60 → 48, 접촉 1회 · 판정은 이펙트가 아니라 HP와 “명중 −12” 기록으로' }
    ]
  },
  record: {
    lead: '직접 조작 → 같은 움직임 다시 재생 · 맵 고르기와 막히는 칸 만들기는 따로',
    steps: [
      { title: '직접 움직이고 발사', screen: 'arena-record', action: '“직접 조작해 기록하기” → 장면 한 번 누르기 → WASD·방향키 이동, 마우스 조준, Space 발사', result: '이동·조준·발사 기록 · Space를 누르고 있으면 다시 공격할 수 있을 때마다 발사' },
      { title: '기록 끝내고 재생', screen: 'arena-record', action: '“조작 끝내기 (기록 저장)” → “기록 재생” · “처음”이나 아래 시간 막대로 문제 순간 찾기', result: '15초 뒤 자동으로 끝남 · 다시 기록하면 지금 기록을 바꿈 · 오래 남기려면 “비교·저장”' },
      { title: '벽에 막히는지 확인', screen: 'arena-terrain', action: '오른쪽 「맵과 장애물」 탭의 “지형 칸 편집” 켜기 → 발사 경로의 빈 칸 누르기 → 편집 끄고 처음부터 재생', result: '주황 테두리 칸 = 이동과 투사체를 막는 칸 · HP 그대로이고 “투사체 · 지형에서 소멸”이면 막힘 · 같은 칸을 다시 누르면 지움' }
    ]
  },
  hit: {
    lead: '같은 공격을 일반·방어·무적 대상에게 · 한 번에 한 설정만 바꾸기',
    steps: [
      { title: '폭발과 연타 준비', screen: 'arena-hits', action: '“폭발 · 방어 · 다단히트” → 「장면」 탭의 판정 반경 48, 유지 시간 900ms, 대상당 최대 타수 3, 재타격 간격 240ms 확인', result: '조준 위치의 폭발 범위 안에서 대상마다 최대 3번 접촉' },
      { title: '방어와 무적 비교', screen: 'arena-hits', action: '「대상」 탭에서 B의 피해 감소 75%, C의 무적 시간 600ms → 처음부터 재생 → 약 1100ms에서 멈추기', result: 'HP 60에서 A 36, B 54, C 52 · 예제의 C는 기본 1500ms라 600으로 바꿔야 같은 결과' },
      { title: '맞는 반응 조정', screen: 'combat', action: '“한 번 맞히기” → 「이동과 피격」 탭의 경직·회복·밀림, 「장면」 탭의 피격 동작 연결 바꾸고 재생', result: '피격 동작이 “미연결”이면 원래 그림을 씀' }
    ]
  },
  save: {
    lead: '실험으로 남기기 → 에이전트에게 맡기기 → 실행 → 현재 값과 제안 값 비교 → 스킬에 반영',
    steps: [
      { title: '현재 장면 저장', screen: 'arena-start', action: '시험 조건과 조작 기록을 만든 뒤 오른쪽 위 “실험으로 남기기”', result: '스킬·대상·맵·장애물·조작 기록이 실험으로 저장되고 그 스킬 화면이 열림' },
      { title: '에이전트에게 맡기기', screen: 'refine-request', action: '“에이전트와 다듬기”의 “에이전트에게 맡길 것”에 적기 → “요청” · 자동 실행이 꺼져 있으면 “실행”', result: '예: “맞는 순간이 가볍다. 묵직하게.” · 에이전트가 현재 값을 바탕으로 고친 값을 제안' },
      { title: '같은 조건으로 비교', screen: 'refine-compare', action: '결과가 오면 위 “현재 값”·“제안 값”·“번갈아 보기” → “바뀐 곳”에 달라진 값', result: '저장한 장면과 조작 기록으로 재생 · “맵에서 싸워 보기”도 같은 기록' },
      { title: '반영 또는 다시 요청', screen: 'refine-compare', action: '마음에 들면 “스킬에 반영”(Enter) · 아니면 더 고칠 점 적고 “다시 요청”(R) · 필요 없으면 “제안 버리기”', result: '스킬 파일이 바로 바뀜 · 원래 스킬을 남기려면 먼저 “복제” · 이전 결과는 “결과 1을 현재 값과 비교”로 다시 봄' }
    ]
  },
  godot: {
    lead: '앱의 전투 장면을 Godot 창에서 · 게임 설정의 ‘Godot 실행 파일’ 먼저',
    steps: [
      { title: '게임 창에서 조작', screen: 'arena-godot', action: '맵 전투 머리의 “더 보기” → “Godot에서 해 보기” → WASD·방향키, 마우스 조준, Space 발사, R 초기화', result: '지금 조건의 검사용 장면이 별도 창으로 열림(내 게임 장면과 따로) · 창을 닫으면 돌아옴 · 비교용 조작 기록은 앱의 “직접 조작해 기록하기”로' },
      { title: '앱과 같은 판정인지 확인', screen: 'arena-godot', action: '“Godot에서 기록 검사” → “앱 ↔ Godot 재생 일치”와 세 검사 항목 확인', result: '현재 기록, 벽 충돌, 방어·무적·다단히트의 HP·타수·접촉 시점·위치 대조 · 실패하면 “검사 파일 보기”의 보고서를 AI에게 · 동작 품질은 재생 화면에서 따로' }
    ]
  }
}

function ControlsDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 210" role="img" aria-label="직접 조작 기록을 시작하고 WASD로 이동, 마우스로 조준, Space로 발사한 뒤 기록을 끝내고 재생합니다.">
    <rect x="10" y="14" width="328" height="180" rx="10" className="guide-drawing-window" />
    <path d="M31 151H316M31 59H316M70 38V174M137 38V174M204 38V174M271 38V174" stroke="#343e46" />
    <circle cx="107" cy="109" r="15" fill="#91dfbd" /><text x="107" y="114" textAnchor="middle" fill="#102c22" fontSize="12">나</text>
    <path d="M126 105 244 78m-10-4 10 4-6 9" className="guide-arrow" strokeDasharray="5 4" />
    <circle cx="260" cy="74" r="15" fill="none" stroke="#ffb16b" strokeWidth="2" /><path d="M260 51V97M237 74H283" stroke="#ffb16b" />
    <text x="30" y="40" className="guide-svg-muted">장면을 클릭해 조작에 집중</text>
    <text x="30" y="178" className="guide-svg-muted">WASD / 방향키 · 이동</text>
    <text x="358" y="44" className="guide-svg-main">마우스 · 조준 위치</text>
    <text x="358" y="72" className="guide-svg-main">Space · 길게 눌러 반복 공격</text>
    <rect x="358" y="97" width="122" height="46" rx="7" fill="#2c433a" /><text x="419" y="125" textAnchor="middle" className="guide-svg-main">기록 시작</text>
    <path d="M485 120H502m-8-6 8 6-8 6M630 120H647m-8-6 8 6-8 6" className="guide-arrow" />
    <rect x="508" y="97" width="116" height="46" rx="7" className="guide-drawing-window" /><text x="566" y="125" textAnchor="middle" className="guide-svg-main">기록 끝내기</text>
    <rect x="653" y="97" width="96" height="46" rx="7" className="guide-drawing-window" /><text x="701" y="125" textAnchor="middle" className="guide-svg-main">재생</text>
    <text x="358" y="177" className="guide-svg-muted">다시 기록하면 교체 · 실험으로 남겨야 보관</text>
  </svg></figure>
}

function HitRulesDiagram() {
  const rows = [
    { y: 68, title: 'A · 일반', values: ['−8', '−8', '−8'], hp: 'HP 36', color: '#91dfbd' },
    { y: 121, title: 'B · 방어 75%', values: ['−2', '−2', '−2'], hp: 'HP 54', color: '#ffb16b' },
    { y: 174, title: 'C · 무적 600ms', values: ['무적 · 0', '무적 · 0', '−8'], hp: 'HP 52', color: '#c1aacd' }
  ]
  return <figure className="guide-diagram"><svg viewBox="0 0 760 240" role="img" aria-label="피해량 8로 280, 520, 760ms에 세 번 접촉하는 예입니다. HP 60에서 일반은 36, 75퍼센트 방어는 54, 시작 후 600ms 무적은 첫 두 번 피해 없이 세 번째에만 맞아 52가 됩니다. 무적 접촉도 타수를 사용합니다.">
    <text x="16" y="25" className="guide-svg-muted">예제 · 모두 HP 60, 피해량 8로 시작</text>
    {['280ms', '520ms', '760ms'].map((label, n) => <text key={label} x={262 + n * 156} y="49" textAnchor="middle" className="guide-svg-muted">{label}</text>)}
    {rows.map((row) => <g key={row.title}>
      <text x="16" y={row.y + 24} className="guide-svg-main">{row.title}</text>
      <path d={`M195 ${row.y + 18}H620`} stroke="#434c53" strokeWidth="2" />
      {row.values.map((value, n) => <g key={n}>
        <rect x={211 + n * 156} y={row.y} width="102" height="36" rx="7" fill="#20252a" stroke={row.color} />
        <text x={262 + n * 156} y={row.y + 23} textAnchor="middle" fill={row.color} fontSize="14">{value}</text>
      </g>)}
      <text x="658" y={row.y + 24} fill={row.color} fontSize="15">{row.hp}</text>
    </g>)}
    <text x="16" y="232" className="guide-svg-muted">접촉 3회 ≠ 피해 3회 · 무적 접촉도 최대 타수에 포함 · 무적 시간은 장면 시작부터</text>
  </svg></figure>
}

function FieldHelp() {
  return <details className="guide-details"><summary>공격·피격 설정의 뜻과 조절 순서</summary>
    <table className="guide-table"><tbody>
      <tr><th scope="row">공격 전달 방식</th><td>투사체는 날아가서 닿음, 범위 공격은 조준 위치에 범위 생성, 돌진 공격은 가까운 곳으로 이동해 접촉합니다.</td></tr>
      <tr><th scope="row">판정 반경 · 속도 · 유지 시간</th><td>먼저 반경으로 맞는 범위를 정하고, 투사체 속도로 날아가는 빠르기, 유지 시간으로 남아 있는 시간을 조절하세요. 속도는 투사체에 적용됩니다.</td></tr>
      <tr><th scope="row">최대 타수 · 재타격 간격</th><td>한 번 시전한 공격이 같은 대상에게 접촉할 수 있는 횟수와 그 사이 간격입니다. 더 많이 맞히려면 유지 시간도 충분해야 합니다. 새로 시전하면 타수는 다시 셉니다.</td></tr>
      <tr><th scope="row">투사체 관통</th><td>대상에 맞고도 지나갑니다. 지형·소품의 벽은 통과하지 않습니다.</td></tr>
      <tr><th scope="row">재사용 시간 (ms)</th><td>다시 공격하기까지의 최소 대기입니다. 공격 동작과 회복이 더 길면 그 시간이 끝나야 다음 공격이 가능합니다. 1000ms = 1초입니다.</td></tr>
      <tr><th scope="row">피해량 · 방어 · 무적</th><td>방어는 피해를 비율로 줄이고, 무적은 정한 시간 동안 피해를 0으로 만듭니다. 무적 시간은 장면 시작부터 계산하며 맞은 뒤 시작하는 무적이 아닙니다.</td></tr>
      <tr><th scope="row">밀림 거리 · 대상 저항 (%)</th><td>밀림은 맞은 뒤 이동하는 양, 저항은 그 밀림을 줄이는 비율입니다. 저항은 피해량을 줄이지 않습니다.</td></tr>
      <tr><th scope="row">경직 · 타격 정지</th><td>맵 전투의 경직은 대상의 기본 동작을 잠시 멈춥니다. 타격 정지는 지정한 인물의 이동을 멈추지만 전투 시간과 투사체는 계속 진행합니다. 자세한 피격·사망 동작은 “한 번 맞히기”에서 연결합니다.</td></tr>
    </tbody></table>
  </details>
}

export function GymGuide({ onOpen }: { onOpen?: (target: MenuTarget) => void }) {
  const [task, setTask] = useState<Task>('start')
  const walk = WALKS[task]
  return <div className="guide-gym">
    <p className="guide-lead">맞혀 보기 → 마음에 안 드는 순간 찾기 → 에이전트에게 맡기기 → 현재 값과 제안 값 비교 → 스킬에 반영</p>
    <nav className="guide-gym-tasks" aria-label="타격감 다듬기 작업">{TASKS.map((item, n) =>
      <button key={item.id} type="button" aria-pressed={task === item.id} onClick={() => setTask(item.id)}><b><span>{n + 1}</span>{item.title}<Mark on={task === item.id} word="보는 중" /></b><small>{item.hint}</small></button>
    )}</nav>
    <div className="guide-gym-task" key={task}>
      <p className="guide-lead">{walk.lead}</p>
      <Walkthrough steps={walk.steps} />
      {task === 'start' && <>
        <p className="caption">용암 예제는 Sprite Lab 예제 스킬이 있어야 함 · 누르면 대상 배치·장애물·지금 조작 기록 초기화 · 기록을 남기려면 먼저 “실험으로 남기기”</p>
        {onOpen && <Button onClick={() => onOpen('skills')}>스킬·이펙트 열기</Button>}
        <details className="guide-details"><summary>어느 시험 화면을 써야 하나요?</summary>
          <table className="guide-table"><tbody>
            <tr><th scope="row">스킬 화면 → 맵에서 싸워 보기 → 맵 장면 자세히 고치기</th><td>이동·조준·투사체·범위 공격과 여러 대상의 HP·방어·무적을 시험합니다.</td></tr>
            <tr><th scope="row">스킬 화면 → Godot 검사 → 장면 자세히 고치기</th><td>한 통로에서 돌진·접촉·벽 충돌을 보고 피격·사망 동작과 경직·밀림을 자세히 연결합니다.</td></tr>
            <tr><th scope="row">스킬·이펙트 → 자유 실험</th><td>스킬 파일 없이 타격이 일어난다고 가정하고 이펙트 모양·타이밍·화면 효과를 A/B로 비교합니다. 실제 충돌 시험은 스킬 화면에서 합니다.</td></tr>
            <tr><th scope="row">검사</th><td>「게임 전체」는 크기, 팔레트, 끊긴 문, 새 판, 쓰지 않는 에셋을 그림으로 모아 보이고, 누르면 고칠 화면을 엽니다. 「검사 장면」은 게임에 준비된 검사 장면과 입력을 Godot으로 실행합니다. 장면마다 “에이전트에게 맡기기”로 로직 실험을 맡깁니다. 스킬 화면의 “Godot 검사”와 다릅니다.</td></tr>
          </tbody></table>
        </details>
      </>}
      {task === 'record' && <>
        <ControlsDiagram />
        <details className="guide-details"><summary>맵·소품·대상을 배치하는 방법</summary>
          <table className="guide-table"><tbody>
            <tr><th scope="row">등록 맵</th><td>「맵과 장애물」 탭에서 고릅니다. 현재는 맵의 칸 색상을 평면 격자로 보여줍니다. 타일 그림·쿼터뷰를 그대로 재현하는 화면은 아닙니다. 막히는 칸은 지형 편집으로 지정하세요.</td></tr>
            <tr><th scope="row">충돌 소품</th><td>등록한 소품을 고르면 그림과 충돌 상자가 장면에 들어갑니다. 주황 테두리가 실제 충돌 범위입니다. 현재 소품을 마우스로 옮기는 기능은 없습니다.</td></tr>
            <tr><th scope="row">지형 칸</th><td>편집을 켜고 빈 칸을 눌러 추가·제거합니다. 공격자·대상의 시작 위치에는 놓을 수 없습니다. “장애물 모두 지우기”는 지형 칸과 소품 충돌 상자를 함께 지웁니다.</td></tr>
            <tr><th scope="row">대상 위치와 수</th><td>「대상」 탭에서 각 대상의 X·Y를 바꾸고 “대상 추가”로 최대 8명까지 늘립니다. 공격자의 시작 위치와 재생 길이는 「시작과 재생」 탭에 있습니다. 좌표는 전투장 320×208 기준이며 에셋 그림 크기와 다릅니다.</td></tr>
          </tbody></table>
          <p>범위 공격은 조준한 위치에 바로 생성됩니다. 투사체처럼 벽까지 날아가며 막히는 방식이 아닙니다.</p>
        </details>
      </>}
      {task === 'hit' && <>
        <HitRulesDiagram />
        <FieldHelp />
        <details className="guide-details"><summary>한 번 맞히기에서 보는 타격 정지·경직·회복</summary>
          <CombatTimingDiagram />
          <p>이 그림은 “한 번 맞히기”의 시간 흐름입니다. 맵 전투에서는 타격 정지 중에도 전투 시간과 투사체가 계속 진행합니다.</p>
        </details>
      </>}
      {task === 'save' && <>
        <AdoptionDiagram />
        <div className="guide-checks" aria-label="저장과 반영의 차이"><span><b>현재 기록</b>임시 · 다시 기록하면 교체</span><span><b>실험 저장</b>조건·입력·이전 시도 보관</span><span><b>스킬에 반영</b>고른 결과를 스킬 파일에 바로 씀</span></div>
        <details className="guide-details"><summary>실험을 다시 찾기 · 반영되는 범위</summary>
          <p>결정할 결과는 할 일에 · 스킬의 실험은 그 스킬 화면 “에이전트와 다듬기”에 요청과 결과가 이어서 · 저장 위치 게임 폴더 gym/experiments</p>
          <p>스킬에 반영 = 공격 설정과 이펙트 연결 저장 · 바꾼 이펙트는 별도 에셋으로 만들어 공용 원본은 그대로 · 실험의 대상 배치·HP·조작 기록은 본편에 안 들어감(별도의 게임 개발 작업 필요)</p>
          <p>쓰던 캐릭터 그림이 바뀌어 반영이 막히면 “다시 요청” · 반영은 앱에서 직접</p>
        </details>
      </>}
      {task === 'godot' && <details className="guide-details"><summary>Godot 창이 안 열리거나 검사에 실패한다면</summary>
        <p>게임 설정의 ‘Godot 실행 파일’, 고른 스킬·캐릭터 확인 · 오류 문구와 “검사 파일 보기”의 보고서를 AI에게 함께</p>
        <p>기록 검사는 수치와 판정만 대조 · 손·날개 끊김, 준비·발동·회복의 자연스러움은 재생 화면에서 · Godot 창의 조작은 앱 실험으로 못 가져옴</p>
      </details>}
      <details className="guide-details"><summary>검사에서 버그 메모 남기기</summary>
        <p>“검사” → 장면 → “직접 해 보기” → “시도 N 저장” · 저장한 입력이나 입력 없는 장면은 바로 메모</p>
        <p>입력 줄의 “버그 메모” 또는 “버그 메모 추가” → “입력 기록” → “기대 결과”·“문제” → “메모 저장” · 메모를 고른 채 “에이전트에게 맡기기”를 누르면 메모도 요청에 같이 감 · 자동 실행이 꺼져 있으면 “실행”</p>
        <p>할 일에서 결과 검토 → “검사”에서 R로 다시 검사 → 연결 입력의 최신 검사가 통과하면 “고침 확인” · “고친 버그 다시 확인” = 고침 확인한 메모 장면의 저장 입력 전부 검사 · “다시 실패”면 “안 고침으로 되돌리기”</p>
        <p>입력을 지워도 메모는 남음 · 자동 판정 없는 장면은 고침 확인 안 됨</p>
        {onOpen && <Button onClick={() => onOpen('logic')}>검사 열기</Button>}
      </details>
      <details className="guide-details"><summary>자주 막히는 상황과 다음 행동</summary>
        <div className="guide-troubles">
          <div><b>스킬이 목록에 없음</b><span>에셋 → 캐릭터 → 동작을 키나 거리 띠에 놓아 먼저 만들기 · 위 게임 선택 확인 · 용암 예제는 Sprite Lab 전용</span></div>
          <div><b>Space·방향키가 안 먹음</b><span>“직접 조작해 기록하기” → 장면 한 번 누르기 · 숫자 칸에 커서가 있으면 키가 그 칸에 들어감</span></div>
          <div><b>맞은 것 같은데 HP가 그대로</b><span>“공격·피격 범위 보기” → 아래 접촉 기록 · 벽에서 소멸, 무적, 최대 타수 다 씀 중 무엇인지</span></div>
          <div><b>밀림·반응이 예상과 다름</b><span>대상의 저항과 방어 상태부터 · 자세한 피격 동작은 “한 번 맞히기”에서, 맵 전투의 경직과 따로</span></div>
          <div><b>에이전트 결과가 안 돌아옴</b><span>자동 실행이 꺼져 있으면 “요청” 뒤 “실행”, 또는 “직접 실행하기”의 지시를 AI에게 · 다시 요청한 것도 실행해야 결과가 옴</span></div>
          <div><b>반영했는데 스킬이 그대로</b><span>대상 스킬이 없는 실험은 “새 스킬로 저장” · 실험의 대상 배치는 본편에 안 들어감</span></div>
        </div>
      </details>
    </div>
  </div>
}
