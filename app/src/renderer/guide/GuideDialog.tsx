import { useEffect, useState, type ReactNode } from 'react'
import type { McpInfo, TabId } from '../../shared/types'
import { EXAMPLE_REQUESTS, MCP_NOT_SUPPORTED, MCP_SERVER_NAME, MCP_TOOLS } from '../../shared/mcpCatalog'
import { Button, FloatingPanel, Spinner } from '../ui'
import { ConnectionDiagram, Mark, Screen, SkillDiagram, Walkthrough } from './GuideVisuals'
import { GymGuide } from './GymGuide'
import { TOPICS, type TopicId } from './guideTopics'
import './guide.css'

/** A top menu of the app, or 방 (the asset tab's room list). */
export type MenuTarget = TabId | 'rooms'
/** The app's top menu (App.tsx MENU), opened from 화면 둘러보기. */
const MENU_TABS: readonly [MenuTarget, string][] = [['todo', '할 일'], ['assets', '에셋'], ['rooms', '방'], ['skills', '스킬·이펙트'], ['logic', '검사'], ['cleanup', '정리']]

const time = (iso: string): string => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Copyable({ label, text, prose = false }: { label: string; text: string; prose?: boolean }) {
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('')
  const copy = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(text); setCopied('ok') }
    catch { setCopied('fail') }
  }
  return <div className="guide-copy">
    <div className="guide-copy-head"><span className="fx-lbl">{label}</span>
      <Button onClick={() => void copy()} aria-label={`${label} 복사`}>복사</Button>
      <span className="caption" role="status">{copied === 'ok' ? '복사됨' : copied === 'fail' ? '복사 실패 · 아래 글을 직접 골라 복사' : ''}</span></div>
    <pre className={prose ? 'guide-code guide-prose' : 'guide-code'}>{text}</pre>
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="guide-section"><h4>{title}</h4>{children}</section>
}

function Connection({ info, problem }: { info: McpInfo | null; problem: string }) {
  const [client, setClient] = useState<'claude' | 'codex'>('claude')
  const [example, setExample] = useState(0)
  if (!info) return <p role="status">{problem || <><Spinner />연결 정보를 읽는 중…</>}</p>
  const name = client === 'claude' ? 'Claude Code' : 'Codex'
  return <>
    <p className="guide-lead">AI 대화의 요청(“충격파 만들어줘”, “이 결과를 열어줘”)이 앱에 반영됨 · 처음 한 번 연결(MCP)</p>
    <ConnectionDiagram />
    <Section title="1. AI 고르기 → 연결 명령을 터미널에서 실행">
      <div className="guide-choice" role="group" aria-label="연결할 AI">
        <button type="button" aria-pressed={client === 'claude'} onClick={() => setClient('claude')}>Claude Code<Mark on={client === 'claude'} word="고름" /></button>
        <button type="button" aria-pressed={client === 'codex'} onClick={() => setClient('codex')}>Codex<Mark on={client === 'codex'} word="고름" /></button>
      </div>
      <Copyable key={client} label={`${name} 연결 명령`} text={info.commands[client]} />
      <p className="caption">{name}에 “{MCP_SERVER_NAME}” 이름으로 연결 · 앱을 켠 채 실행</p>
    </Section>
    <Section title="2. AI 대화에 붙여 넣고 연결 확인">
      <Copyable label={EXAMPLE_REQUESTS[0].title} text={EXAMPLE_REQUESTS[0].text} prose />
      <div className="guide-status" aria-label="실제 연결 상태">
        <span className="guide-status-dot" data-ready={info.bridge.state === 'listening'} />
        <div><b>{info.bridge.state === 'listening' ? '앱은 요청 받을 준비됨' : info.bridge.state === 'failed' ? '앱 연결 시작 실패' : '앱 연결 준비 중'}</b>
          <span>{info.lastCall ? `${time(info.lastCall.at)} · ${info.lastCall.tool} · ${info.lastCall.ok ? '성공' : '실패 · 이유는 AI 대화에'}` : 'AI 호출 기록 없음 · 위 요청이 오면 연결 확인'}</span>
          {info.bridge.problem && <span>{info.bridge.problem}</span>}</div>
      </div>
    </Section>
    <Section title="3. 해 보고 싶은 요청 복사">
      <label className="guide-example"><span>예시 요청</span><select className="input" aria-label="예시 요청" value={example} onChange={(event) => setExample(Number(event.target.value))}>
        {EXAMPLE_REQUESTS.slice(1).map((item, n) => <option key={item.title} value={n}>{item.title}</option>)}
      </select></label>
      <Copyable key={example} label={EXAMPLE_REQUESTS[example + 1].title} text={EXAMPLE_REQUESTS[example + 1].text} prose />
    </Section>
    <details className="guide-details"><summary>연결이 안 될 때 · 빌드와 확인 명령</summary>
      <p>앱 켜짐 확인 · 코드나 폴더 위치가 바뀌었으면 빌드 → 연결 명령 다시 실행</p>
      <p>{info.server.built ? 'MCP 서버 파일 있음' : 'MCP 서버 파일 없음 · 아래 「빌드」 먼저'}</p>
      <Copyable label="터미널에서 앱 실행" text={info.commands.start} />
      <Copyable label="빌드" text={info.commands.build} />
      <Copyable label={`${name} 확인`} text={client === 'claude' ? info.commands.claudeCheck : info.commands.codexCheck} />
      <p className="caption">같은 이름이 이미 있으면 claude mcp remove workbench 또는 codex mcp remove workbench 뒤 다시 연결</p>
      <dl className="guide-dl"><dt>서버 파일</dt><dd className="guide-path mono">{info.server.script}</dd><dt>앱 연결 정보</dt><dd className="guide-path mono">{info.discoveryFile}</dd></dl>
      <p className="caption">연결 명령의 --user-data = 앱 연결 정보 파일의 폴더 · 앱을 다시 켜면 AI가 새 연결 정보를 읽음</p>
    </details>
    <details className="guide-details"><summary>AI가 이 앱에서 할 수 있는 일 · {MCP_TOOLS.length}가지</summary>
      <table className="guide-table"><tbody>{MCP_TOOLS.map((tool) => <tr key={tool.name}><th scope="row">{tool.title}<small className="mono">{tool.name}</small></th><td>{tool.summary}</td></tr>)}</tbody></table>
      <ul className="guide-list">{MCP_NOT_SUPPORTED.map((item) => <li key={item}>{item}</li>)}</ul>
    </details>
  </>
}

/**
 * The guide floats over the app (2026-11-17), so its steps can be followed on the real screen. Its own keys stay in it
 * (isolateKeys): the screen's shortcuts never see them.
 */
export function GuideDialog({ onClose, onOpen, request = { topic: 'start' } }: {
  onClose: () => void
  /** Opens one of the app's menus under the guide; left out when no game is open. */
  onOpen?: (target: MenuTarget) => void
  /** Where to open; a new request (전체 가이드 열기 again, maybe from another screen) moves an open guide there. */
  request?: { topic: TopicId }
}) {
  const [topic, setTopic] = useState<TopicId>(request.topic)
  useEffect(() => setTopic(request.topic), [request])
  const [info, setInfo] = useState<McpInfo | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let alive = true
    const load = (): void => {
      window.wb.getMcpInfo().then((next) => { if (alive) { setInfo(next); setProblem('') } }, (error: unknown) => { if (alive) setProblem(error instanceof Error ? error.message : String(error)) })
    }
    load()
    const timer = window.setInterval(load, 2000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])

  /** Opens a menu of the app under the guide; only when a game is open (the menus need one). */
  const open = (tab: MenuTarget, label: string): ReactNode => onOpen ? <Button onClick={() => onOpen(tab)}>{label} 열기</Button> : null
  const content: Record<TopicId, ReactNode> = {
    start: <>
      {onOpen && <div className="guide-open" role="group" aria-label="메뉴 열기">
        {MENU_TABS.map(([tab, label]) => <Button key={tab} onClick={() => onOpen(tab)}>{label} 열기</Button>)}
      </div>}
      <Screen name="library" description="위 메뉴, 게임 선택과 에셋 카드 위치" />
      <div className="guide-routes" aria-label="하고 싶은 작업">
        <button type="button" onClick={() => setTopic('make')}><b>aixel에서 그림 만들기</b><span>aixel에서 게임에 보내기 → 에셋 → aixel에서 가져오기</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('motion')}><b>동작 확인·추가</b><span>에셋 → 캐릭터 카드 → 동작 · 컷이 하는 일</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('skill')}><b>이펙트·공격 조합</b><span>aixel에서 이펙트 만들기 → aixel에서 가져오기 → 캐릭터 무대에서 키에 놓기</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('gym')}><b>타격감 다듬기</b><span>스킬 화면 → 에이전트와 다듬기 → 스킬에 반영</span><span aria-hidden="true">→</span></button>
      </div>
      <p className="caption">게임 없음 → 위 게임 선택의 「게임 추가…」</p>
    </>,
    make: <>
      <p className="guide-lead">aixel에서 만들고 확정 → 게임에 보내기 → 여기서 aixel에서 가져오기 · 캐릭터, 동작, 아이템, 방 재료</p>
      <Walkthrough steps={[
        { title: '게임에 가져오기', screen: 'aixel-import', action: '에셋 → “aixel에서 가져오기” · 처음이면 “aixel 라이브러리 고르기”', result: '에셋 고르기 → 게임 쪽과 aixel 묶음 비교 → 가져오기 · 같은 에셋의 다음 묶음은 원래 등록 위치로, 손수정을 덮어쓰면 확인' }
      ]} />
      {open('assets', '에셋')}
    </>,
    room: <>
      <p className="guide-lead">지도에 방 놓기 → 문에서 문으로 끌어 잇기 → Godot에서 해 보기 · 바뀐 방이 모두 게임에 들어감</p>
      <p>AI로 만드는 방은 방 콘셉트 → 배치 초안을 거쳐 지도에 들어옴</p>
      <Screen name="room-new" description="새 방 만들기" />
      <p>게임에서 방을 열려면 Godot 방 장면에 연결</p>
      <ol>
        <li>스킬 화면 → “Godot 검사” 보기 → ‘실행 애드온 넣기’ → 게임에 <code>addons/workbench_play</code> · 넣었는지는 설정 › 게임 › 게임 연결의 「실행 애드온」 줄</li>
        <li>Godot 방 장면의 <code>Node2D</code>에 <code>addons/workbench_play/map.gd</code> 연결 · 게임 코드의 <code>open()</code>에 <code>map.json</code>이 있는 방 폴더 넘기기 · 이동 코드가 방의 통행 규칙이나 충돌을 쓰게 잇기</li>
        <li>실제 게임에서 방 열기 → 벽·빛·통행 확인 → 확인한 맵 판만 게임 폴더 <code>workbench-map.json</code>에 적기 · 2판과 3판이면 <code>{'{"version":1,"maps":[2,3]}'}</code></li>
      </ol>
      <div className="guide-open">{open('rooms', '방')}{open('skills', '스킬·이펙트')}</div>
    </>,
    motion: <>
      <p className="guide-lead">재생과 함께 볼 것: 컷마다 하는 일, 기준 그림</p>
      <Walkthrough steps={[
        { title: '컷 살펴보기', screen: 'character', action: '에셋 → 캐릭터 카드 → “더 보기” → “그림 살피기” → 왼쪽 동작 → 아래 컷', result: '지금 컷의 의도, 다음 변화, 기준 그림 비교 · 재생과 정지를 번갈아' }
      ]} />
      <div className="guide-checks"><span><b>기준 그림</b> 얼굴·손·몸의 특징 유지</span><span><b>컷이 하는 일</b> 준비 → 행동 → 회복 연결</span><span><b>재생</b> 끊김·누락·반복 연결 확인</span></div>
      <p className="caption">그림 고치기·동작 추가는 aixel에서 · 캐릭터를 열고 「aixel에서 열기」, 또는 「더 보기」 → 「aixel ID 복사」 · aixel로 안 옮긴 캐릭터는 「aixel로 옮기기」 먼저</p>
      {open('assets', '에셋')}
    </>,
    skill: <>
      <p className="guide-lead">이펙트 = 여러 스킬이 다시 쓰는 모양 · 스킬 = 공격 동작 + 맞는 순간 + 이펙트</p>
      <Walkthrough steps={[
        { title: '이펙트 가져오기', screen: 'effect', action: 'aixel에서 이펙트 만들기 → 게임에 보내기 → 에셋 → “aixel에서 가져오기”', result: '“스킬·이펙트” 목록에 나옴 · 모양 고치기는 aixel에서 고쳐 다시 보내기' },
        { title: '스킬에 연결', screen: 'skill', action: '에셋 → 캐릭터 → 동작을 키나 거리 띠에 끌어 놓으면 스킬이 생김 → 그 스킬을 눌러 “스킬 열기” → 시간줄의 “이펙트”를 컷에 끌어 놓고 이펙트 고르기 · 때리는 스킬은 “맞는 때” 막대를 끌어 맞는 컷 정하기', result: '공격 동작의 어느 순간, 어느 위치에 이펙트가 나올지 정해짐' },
        { title: '맞혀 보기', screen: 'skill-preview', action: '“무대”에서 공격자와 피격자 재생 · “맵에서 싸워 보기”는 맵에서 대상에게 쏴 봄', result: '타격 정지·밀림·피해량은 무대와 시간줄에서 끌거나 숫자를 눌러 바로 · 에이전트에게 맡기려면 오른쪽 위 “에이전트” · “무대”는 실제 충돌 계산 아님, 실제 판정은 “Godot 검사”와 “맵에서 싸워 보기”' }
      ]} />
      <Section title="저장한 것들은 이렇게 연결됩니다"><SkillDiagram /></Section>
      <p className="caption">이펙트를 고치면 그 이펙트를 쓰는 스킬이 모두 바뀜 · 이펙트 화면에서 쓰는 스킬 먼저 확인</p>
      <Section title="소리 가져와 붙이기">
        <p>에셋 → “소리 가져오기”(WAV·OGG) → “재생”으로 듣기 → 이름·“반복 재생” → “저장”</p>
        <p>스킬 시간줄의 “소리”를 컷에 끌어 놓고 소리 고르기 → 재생 단추 옆 “소리”에서 “붙인 소리” 켜고 재생 · 게임과 연결한 스킬은 게임에서도 소리 남</p>
        <p className="caption">새로 가져온 소리가 게임에서 안 들리면 Godot 에디터로 게임을 한 번 열어 가져오기 마치기</p>
      </Section>
      {open('skills', '스킬·이펙트')}
    </>,
    gym: <GymGuide onOpen={onOpen} />,
    ai: <Connection info={info} problem={problem} />,
    help: <>
      <div className="guide-troubles">
        <div><b>게임·에셋이 안 보임</b><span>위 게임 선택 확인 · 없으면 「게임 추가…」 · 에셋의 종류·이름 검색 필터 확인</span></div>
        <div><b>요청을 저장했는데 그대로임</b><span>「확정하면 자동으로 이어서 실행」이 꺼져 있으면 시작 안 함 → “실행”, 또는 “직접 실행하기”의 지시를 Codex·Claude 대화에 붙여 넣기</span></div>
        <div><b>방 콘셉트 뒤 다음 단계가 안 감</b><span>방에서 콘셉트 후보 “받기” → 자동 실행이 꺼져 있으면 “실행”, 또는 “직접 실행하기”의 지시 복사</span></div>
        <div><b>“스킬에 반영”이 안 됨</b><span>단추 옆 이유 확인 · 쓰던 그림이 바뀌었으면 “다시 요청” · 반영하면 스킬 파일이 바로 바뀜</span></div>
        <div><b>AI가 화면을 못 열거나 저장을 거절함</b><span>저장 안 한 편집 먼저 저장 · 게임 설정 같은 열린 창 닫기 → 다시 요청</span></div>
        <div><b>AI 연결이 안 됨</b><span>앱을 켠 채 ‘AI와 연결하기’에서 연결 상태·빌드·확인 명령 보기</span><button type="button" onClick={() => setTopic('ai')}>연결 안내로 →</button></div>
      </div>
      <details className="guide-details"><summary>작업 오류 · 기록 위치 · 보존 규칙</summary>
        <p>AI가 오류라고 해도 파일은 이미 바뀌었을 수 있습니다. AI에게 “결과가 저장됐는지 확인해 줘” 먼저 · 고치려면 다시 요청</p>
        <dl className="guide-dl"><dt>이펙트</dt><dd className="mono">assets/effects/&lt;id&gt;/</dd><dt>소리</dt><dd className="mono">assets/sounds/&lt;id&gt;/</dd><dt>스킬</dt><dd className="mono">assets/skills/&lt;id&gt;/</dd><dt>버그 메모</dt><dd className="mono">gym/bugs/&lt;id&gt;.json</dd><dt>실험</dt><dd className="mono">gym/experiments/&lt;id&gt;/</dd></dl>
        <p>모두 게임 폴더 안 · 이전 결과는 덮어쓰지 않음 · AI는 게임에 넣은 캐릭터 그림과 Aseprite 파일을 못 바꿈 · 스킬에 반영과 ‘게임에 넣기’는 앱에서 직접</p>
      </details>
    </>
  }
  const title = TOPICS.find((item) => item.id === topic)?.label
  return <FloatingPanel id="user-guide" title="사용자 가이드" onClose={onClose} isolateKeys autoFocus className="guide" minWidth={420} minHeight={320}
    size={{ width: Math.min(880, window.innerWidth - 48), height: Math.min(640, window.innerHeight - 80) }}>
    <div className="guide-body"><nav className="guide-toc" aria-label="가이드 목차">
      {TOPICS.map((item, n) => <button key={item.id} type="button" className="guide-topic" aria-current={topic === item.id ? 'true' : undefined} onClick={() => setTopic(item.id)}><span className="guide-num">{n + 1}</span>{item.label}<Mark on={topic === item.id} word="보는 중" /></button>)}
    </nav>
      <article key={topic} className="guide-content" aria-label={title}><h3 className="guide-topic-title">{title}</h3>{content[topic]}</article>
    </div>
  </FloatingPanel>
}
