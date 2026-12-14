import { useState } from 'react'
import screens from './screens/screens.json'

export type ScreenName = keyof typeof screens

/** A chosen button says so in words; the word keeps its place when not chosen, so nothing moves (W77: no color-only state). */
export function Mark({ on, word }: { on: boolean; word: string }) {
  return <span className="guide-mark" aria-hidden="true" style={{ visibility: on ? 'visible' : 'hidden' }}>{word}</span>
}

/** Marker coordinates come from the controls in the captured Electron window. */
export function Screen({ name, description }: { name: ScreenName; description: string }) {
  const [focus, setFocus] = useState<number | null>(null)
  const screen = screens[name]
  const point = focus === null ? null : screen.points[focus]
  const width = point ? Math.min(screen.width, Math.max(600, point.width + 120)) : screen.width
  const height = point ? Math.min(screen.height, Math.max(330, point.height + 90)) : screen.height
  const x = point ? Math.max(0, Math.min(screen.width - width, point.x + point.width / 2 - width / 2)) : 0
  const y = point ? Math.max(0, Math.min(screen.height - height, point.y + point.height / 2 - height / 2)) : 0
  return <figure className="guide-screen">
    <div className="guide-screen-bar"><span>실제 앱 화면 · 예제 데이터</span><button type="button" onClick={() => setFocus(null)} disabled={focus === null}>전체 화면</button></div>
    <svg role="img" aria-label={description} viewBox={`${x} ${y} ${width} ${height}`}>
      <image href={new URL(`./screens/${name}.png`, import.meta.url).href} width={screen.width} height={screen.height} />
      {screen.points.map((p, index) => {
        const badgeX = Math.max(17, Math.min(screen.width - 17, p.x + 9))
        const badgeY = Math.max(17, p.y - 20)
        return <g key={p.label} opacity={focus === null || focus === index ? 1 : 0.25}>
        <rect x={p.x - 4} y={p.y - 4} width={p.width + 8} height={p.height + 8} rx="6" fill="#91dfbd" fillOpacity=".08" stroke="#91dfbd" strokeWidth="2" />
        {focus === null && <>
          <circle cx={badgeX} cy={badgeY} r="16" fill="#91dfbd" stroke="#102c22" strokeWidth="2" />
          <text x={badgeX} y={badgeY + 6} textAnchor="middle" fontSize="18" fontWeight="700" fill="#102c22">{index + 1}</text>
        </>}
      </g>})}
    </svg>
    <figcaption className="guide-pins" aria-label="화면에서 짚어 보기">
      {screen.points.map((p, index) => <button key={p.label} type="button" aria-pressed={focus === index} onClick={() => setFocus(focus === index ? null : index)}>
        <span>{index + 1}</span>{p.label}<Mark on={focus === index} word="확대" /></button>)}
    </figcaption>
  </figure>
}

export interface WalkStep { title: string; screen: ScreenName; action: string; result: string }

export function Walkthrough({ steps }: { steps: WalkStep[] }) {
  const [index, setIndex] = useState(0)
  const step = steps[index]
  return <section className="guide-walk" aria-label="화면 따라 하기">
    <div className="guide-walk-tabs" role="group" aria-label="따라 하기 단계">
      {steps.map((item, n) => <button type="button" key={item.title} aria-pressed={n === index} onClick={() => setIndex(n)}><span>{n + 1}</span>{item.title}<Mark on={n === index} word="보는 중" /></button>)}
    </div>
    <Screen key={step.title} name={step.screen} description={`${step.title}: ${step.action}`} />
    <div className="guide-action" aria-live="polite"><b>{step.action}</b><span>→ {step.result}</span></div>
    <div className="guide-walk-footer"><button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>← 이전</button><span>{index + 1} / {steps.length}</span><button type="button" disabled={index === steps.length - 1} onClick={() => setIndex(index + 1)}>다음 →</button></div>
  </section>
}

/** 직접 실행하기: the diagram distinguishes copying, executing and reviewing. */
export function HandoffDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 230" role="img" aria-label="에셋 화면의 직접 실행하기에서 지시를 복사해 Codex나 Claude 대화에서 실행한 뒤, 할 일이나 에셋 화면에서 결과를 보고 확정하거나 다시 요청합니다.">
    <path d="M226 97H270M490 97H534" className="guide-arrow" /><path d="m261 90 9 7-9 7m264-14 9 7-9 7" className="guide-arrow" />
    <rect x="8" y="22" width="218" height="154" rx="12" className="guide-drawing-window" />
    <text x="26" y="47" className="guide-svg-muted">WORKBENCH · 에셋 화면</text>
    <rect x="27" y="64" width="49" height="55" rx="5" fill="#3b4145" /><path d="M39 108 49 80 62 108M44 97H58" stroke="#91dfbd" fill="none" strokeWidth="3" />
    <path d="M89 74H199M89 88H188M89 102H169" stroke="#626a70" strokeWidth="5" />
    <rect x="26" y="132" width="181" height="27" rx="6" fill="#91dfbd" /><text x="116" y="151" textAnchor="middle" fill="#102c22" fontSize="13">지시 복사</text>
    <rect x="270" y="22" width="220" height="154" rx="12" className="guide-drawing-window" />
    <text x="287" y="47" className="guide-svg-muted">CODEX / CLAUDE · 대화</text>
    <path d="M289 62H469V112H323L307 124V112H289Z" fill="#2c433a" />
    <text x="304" y="84" className="guide-svg-main">붙여 넣고 실행 요청</text><path d="M305 97H448" stroke="#91dfbd" strokeWidth="3" />
    <circle cx="303" cy="143" r="5" fill="#91dfbd" /><text x="317" y="148" className="guide-svg-muted">에이전트가 작업</text>
    <rect x="534" y="22" width="218" height="154" rx="12" className="guide-drawing-window" />
    <text x="551" y="47" className="guide-svg-muted">WORKBENCH · 할 일</text>
    <rect x="552" y="62" width="62" height="58" rx="5" fill="#30383d" /><path d="m570 92 10 10 19-23" stroke="#91dfbd" fill="none" strokeWidth="4" />
    <text x="626" y="88" className="guide-svg-main">결과 확인</text><text x="626" y="109" className="guide-svg-muted">후보·그림·부위</text>
    <rect x="552" y="132" width="181" height="27" rx="6" fill="#30383d" /><text x="642" y="151" textAnchor="middle" className="guide-svg-main">확정 · 다시 요청</text>
    <text x="117" y="207" textAnchor="middle" className="guide-svg-muted">복사만 하면 아직 대기</text><text x="643" y="207" textAnchor="middle" className="guide-svg-muted">확인 지점마다 반복</text>
  </svg></figure>
}

export function SkillDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 238" role="img" aria-label="저장한 충격파 이펙트를 스킬의 맞는 순간에 연결하고, 스킬 화면에서 공격자와 피격자로 맞혀 보며 타격감을 비교합니다. 이펙트 하나를 여러 스킬이 참조할 수 있습니다.">
    <rect x="8" y="12" width="185" height="202" rx="12" className="guide-drawing-window" /><text x="26" y="41" className="guide-svg-main">이펙트</text>
    <ellipse cx="100" cy="100" rx="51" ry="25" fill="none" stroke="#ffb16b" strokeWidth="6" /><ellipse cx="100" cy="100" rx="39" ry="17" fill="none" stroke="#ffb16b" strokeWidth="2" opacity=".5" />
    <text x="100" y="163" textAnchor="middle" className="guide-svg-main">충격파 고리</text><text x="100" y="187" textAnchor="middle" className="guide-svg-muted">모양·색·퍼지는 시간</text>
    <path d="M193 103H231m-9-7 9 7-9 7M507 103H547m-9-7 9 7-9 7" className="guide-arrow" />
    <rect x="232" y="12" width="275" height="202" rx="12" className="guide-drawing-window" /><text x="250" y="41" className="guide-svg-main">스킬 · 물기</text>
    <path d="M250 110H487" stroke="#66717a" strokeWidth="3" /><rect x="251" y="100" width="83" height="20" fill="#46566c" /><rect x="334" y="100" width="61" height="20" fill="#91dfbd" /><rect x="395" y="100" width="92" height="20" fill="#595164" />
    <path d="M364 71V134" stroke="#ffb16b" strokeWidth="3" /><circle cx="364" cy="74" r="10" fill="none" stroke="#ffb16b" strokeWidth="3" />
    <text x="292" y="148" textAnchor="middle" className="guide-svg-muted">준비</text><text x="364" y="148" textAnchor="middle" className="guide-svg-main">맞음</text><text x="445" y="148" textAnchor="middle" className="guide-svg-muted">회복</text>
    <text x="369" y="187" textAnchor="middle" className="guide-svg-muted">동작 + 타격 시점 + 이펙트</text>
    <rect x="548" y="12" width="204" height="202" rx="12" className="guide-drawing-window" /><text x="566" y="41" className="guide-svg-main">맞혀 보기</text>
    <path d="M565 134H734" stroke="#66717a" strokeWidth="2" /><circle cx="599" cy="84" r="10" fill="#91dfbd" /><path d="M599 94V113m0-12 27-12m-27 24-12 20m12-20 12 20" stroke="#91dfbd" strokeWidth="5" />
    <path d="M672 128Q666 84 694 84Q722 84 716 128Z" fill="#c1aacd" /><path d="m647 82-7 13 16 1-7 12m-7-26 16 24" stroke="#ffb16b" strokeWidth="3" fill="none" />
    <text x="650" y="163" textAnchor="middle" className="guide-svg-main">공격자 → 피격자</text><text x="650" y="187" textAnchor="middle" className="guide-svg-muted">재생·전후 비교·의견</text>
  </svg></figure>
}

export function AdoptionDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 166" role="img" aria-label="결과 1과 결과 2를 남긴 채 현재 값과 비교하고 고른 결과를 스킬에 반영합니다. 반영하면 스킬 파일이 바로 바뀌고, 대상 스킬이 없는 실험은 새 스킬로 저장합니다.">
    <rect x="8" y="32" width="122" height="91" rx="10" className="guide-drawing-window" /><text x="69" y="64" textAnchor="middle" className="guide-svg-main">결과 1</text><text x="69" y="92" textAnchor="middle" className="guide-svg-muted">이전 결과 보존</text>
    <path d="M130 78H164m-9-7 9 7-9 7M290 78H326m-9-7 9 7-9 7M456 78H493V40H529m-9-7 9 7-9 7M493 78V118H529m-9-7 9 7-9 7" className="guide-arrow" />
    <rect x="165" y="32" width="125" height="91" rx="10" className="guide-drawing-window" /><text x="227" y="64" textAnchor="middle" className="guide-svg-main">결과 2</text><text x="227" y="92" textAnchor="middle" className="guide-svg-muted">다시 요청한 결과</text>
    <rect x="327" y="32" width="129" height="91" rx="10" fill="#2c433a" stroke="#91dfbd" /><path d="m380 57 8 8 16-20" fill="none" stroke="#91dfbd" strokeWidth="3" /><text x="391" y="92" textAnchor="middle" className="guide-svg-main">스킬에 반영</text>
    <rect x="530" y="16" width="221" height="48" rx="8" className="guide-drawing-window" /><text x="640" y="46" textAnchor="middle" className="guide-svg-main">스킬 파일 바로 바뀜</text>
    <rect x="530" y="94" width="221" height="48" rx="8" className="guide-drawing-window" /><text x="640" y="124" textAnchor="middle" className="guide-svg-main">또는 새 스킬로 저장</text>
    <text x="640" y="82" textAnchor="middle" className="guide-svg-muted">원본을 남기려면 먼저 복제</text>
  </svg></figure>
}

export function CombatTimingDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 258" role="img" aria-label="타격 정지는 선택한 캐릭터의 시간을 멈춥니다. 경직은 맞은 대상이 행동할 수 없는 시간, 회복은 공격 동작 뒤 추가 대기입니다. 재사용 대기는 시전부터 별도로 계산합니다. 아래 길이는 이해를 위한 예시입니다.">
    <rect x="8" y="8" width="744" height="242" rx="12" className="guide-drawing-window" />
    <text x="26" y="34" className="guide-svg-main">각 시간의 역할 · 예시</text>
    <path d="M180 61H726" stroke="#66717a" strokeWidth="2" /><path d="M310 52V213" stroke="#ffb16b" strokeDasharray="4 4" />
    <text x="180" y="51" className="guide-svg-muted">시전</text><text x="310" y="51" className="guide-svg-muted">접촉</text><text x="690" y="51" className="guide-svg-muted">시간 →</text>
    <text x="26" y="90" className="guide-svg-main">공격자</text>
    <rect x="180" y="73" width="130" height="24" fill="#46566c" /><rect x="310" y="73" width="48" height="24" fill="#ffb16b" /><rect x="358" y="73" width="108" height="24" fill="#46566c" /><rect x="466" y="73" width="104" height="24" fill="#6d5a83" />
    <text x="245" y="90" textAnchor="middle" className="guide-svg-main">동작</text><text x="334" y="90" textAnchor="middle" fill="#182028" fontSize="12">정지</text><text x="412" y="90" textAnchor="middle" className="guide-svg-main">이어 재생</text><text x="518" y="90" textAnchor="middle" className="guide-svg-main">회복 대기</text>
    <text x="26" y="137" className="guide-svg-main">피격자</text>
    <rect x="310" y="120" width="48" height="24" fill="#ffb16b" /><rect x="358" y="120" width="212" height="24" fill="#496d60" /><rect x="570" y="120" width="156" height="24" fill="#263f34" />
    <text x="334" y="137" textAnchor="middle" fill="#182028" fontSize="12">정지</text><text x="464" y="137" textAnchor="middle" className="guide-svg-main">경직 · 행동 불가</text><text x="648" y="137" textAnchor="middle" className="guide-svg-main">행동 가능</text>
    <text x="26" y="184" className="guide-svg-main">스킬 재사용</text><rect x="180" y="167" width="500" height="24" fill="#37465b" /><rect x="680" y="167" width="46" height="24" fill="#263f34" />
    <text x="430" y="184" textAnchor="middle" className="guide-svg-main">시전부터 재사용 대기 · 타격 정지 중에도 진행</text><text x="703" y="184" textAnchor="middle" className="guide-svg-main">가능</text>
    <text x="26" y="229" className="guide-svg-muted">정지 대상은 선택 가능 · 밀림과 경직은 맞은 순간부터 셈 · 길이는 설정에 따라 달라집니다.</text>
  </svg></figure>
}

export function ConnectionDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 185" role="img" aria-label="Codex나 Claude 대화에 원하는 작업을 쓰면, MCP 연결을 통해 실행 중인 Workbench의 에셋과 실험 화면에 반영됩니다.">
    <rect x="8" y="12" width="240" height="158" rx="12" className="guide-drawing-window" />
    <text x="26" y="38" className="guide-svg-main">Codex · Claude 대화</text>
    <path d="M27 56H229V117H68L50 133V117H27Z" fill="#2c433a" />
    <text x="42" y="81" className="guide-svg-main">충격파를 강하게 만들어줘.</text>
    <text x="42" y="103" className="guide-svg-muted">결과를 앱에서 열어줘.</text>
    <path d="M248 91H290m-9-7 9 7-9 7M467 91H511m-9-7 9 7-9 7" className="guide-arrow" />
    <rect x="291" y="53" width="176" height="77" rx="12" fill="#2c433a" stroke="#547a68" />
    <path d="M316 73h17v24h-17m17-13h23m-14-10v20" fill="none" stroke="#91dfbd" strokeWidth="3" />
    <text x="371" y="87" className="guide-svg-main">MCP 연결</text><text x="379" y="114" textAnchor="middle" className="guide-svg-muted">앱을 조작하는 통로</text>
    <rect x="512" y="12" width="240" height="158" rx="12" className="guide-drawing-window" />
    <text x="530" y="38" className="guide-svg-main">Workbench · 실행 중</text>
    <rect x="530" y="54" width="202" height="79" rx="5" fill="#14191c" /><ellipse cx="630" cy="98" rx="55" ry="22" fill="none" stroke="#ffb16b" strokeWidth="5" />
    <text x="632" y="153" textAnchor="middle" className="guide-svg-muted">스킬 화면 · 시도 재생</text>
  </svg></figure>
}
