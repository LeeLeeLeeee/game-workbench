import { useEffect, useState, type ReactNode } from 'react'
import { DEFAULT_ARENA, deliveryOf, legacyArenaDelivery, type ArenaScene, type ArenaTarget } from '../../shared/arena'
import { DEFAULT_COMBAT, combatSceneProblems, type CombatScene, type CombatRunResult } from '../../shared/combat'
import { withDelivery, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import type { CharacterView, PlayAssetList } from '../../shared/types'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import { ArenaReplay, type ReplayParts } from './ArenaReplay'
import { NumberInput } from './NumberInput'
import { Playhead } from './playback'

/** 맵 전투's parts for 스킬·피격 실험's frame (V4): the side panel's tabs, the example scenes, the replay and the Godot runs. */
export interface ArenaLabParts {
  tabs: { scene: ReactNode; map: ReactNode; targets: ReactNode; start: ReactNode }
  presets: ReactNode
  /** The replay laid out by the frame, or the placement problem with 배치 초기화. */
  replay: (layout: (parts: ReplayParts) => ReactNode) => ReactNode
  problems: string[]
  busy: boolean
  /** Godot에서 기록 검사 (true) or Godot에서 직접 조작 (false). */
  run: (check: boolean) => void
  report: Extract<CombatRunResult, { ok: true }> | null
  message: string
}

export function useArenaLab({ gameId, bundle, scene, assets, plays, targetName, setTarget, patchScene, patchSkill, chooseSkill, sheets, playhead }: {
  gameId: string; bundle: PlayBundle; scene: CombatScene & { arena: ArenaScene }; assets: Record<string, CharacterView>; plays: PlayAssetList
  targetName: string; setTarget: (name: string) => void; patchScene: (value: Partial<CombatScene>) => void
  patchSkill: (value: Partial<SkillFile>) => void; chooseSkill: (id: string) => void; sheets: ReadonlyMap<string, string>; playhead: Playhead
}): ArenaLabParts {
  const [editTerrain, setEditTerrain] = useState(false), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [report, setReport] = useState<Extract<CombatRunResult, { ok: true }> | null>(null)
  const skill = bundle.skill, c = skill.combat ?? DEFAULT_COMBAT, selected = deliveryOf(skill), d = selected ?? legacyArenaDelivery(skill), arena = scene.arena
  const multiHit = skill.version === 1 && !!selected && (d.kind !== 'projectile' || d.pierce)
  const problems = combatSceneProblems(scene)
  useEffect(() => { setReport(null); setMessage('') }, [bundle, scene, targetName])
  const change = (patch: Partial<ArenaScene>): void => { setReport(null); patchScene({ arena: { ...arena, ...patch } }) }
  const targetChange = (index: number, patch: Partial<ArenaTarget>): void => change({ targets: arena.targets.map((t, i) => i === index ? { ...t, ...patch } : t) })
  const delivery = (patch: Partial<Omit<typeof d, 'kind'>>): void => {
    const current = c.delivery
    if (skill.version === 1) patchSkill({ combat: { ...c, delivery: { ...legacyArenaDelivery(skill), ...patch } } })
    else if (current?.kind === 'projectile' || current?.kind === 'area') patchSkill({ combat: { ...c, delivery: { ...current, ...patch } } })
  }
  const num = (label: string, value: number, min: number, max: number, onCommit: (n: number) => void) => <label>{label}<NumberInput label={label} value={value} min={min} max={max} onCommit={onCommit} /></label>
  const native = async (play: boolean): Promise<void> => {
    setBusy(true); setMessage(''); setReport(null)
    try {
      const input = { bundle, scene, target: targetName }
      if (play) {
        const result = await window.wb.gymArenaPlay(gameId, input)
        setMessage(result.ok ? `Godot 게임 장면을 열었습니다. WASD 이동 · 마우스 조준 · Space 발사 · R 초기화. 저장: ${result.dir}` : result.message)
      } else {
        const result = await window.wb.gymCombatRun(gameId, input)
        if (result.ok) setReport(result); else setMessage(result.message)
      }
    } catch (e) { setMessage(errorText(e)) } finally { setBusy(false) }
  }
  const tabs = {
    scene: <>
      <label>스킬<select className="input" aria-label="맵 전투 스킬" value={skill.id} onChange={(e) => chooseSkill(e.target.value)}>{plays.skills.filter((s) => s.skill).map((s) => <option key={s.id} value={s.id}>{s.skill?.name}</option>)}</select></label>
      <label>대상 그림<select className="input" aria-label="맵 전투 대상" value={targetName} onChange={(e) => setTarget(e.target.value)}>{Object.values(assets).filter((v) => (v.kind ?? 'character') === 'character').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label>공격 방식<select className="input" aria-label="공격 전달 방식" value={selected?.kind ?? ''} onChange={(e) => patchSkill(withDelivery(skill, e.target.value as typeof d.kind))}><option value="" disabled>미정</option><option value="projectile">날아가는 투사체</option><option value="area">조준 위치에 범위 공격</option><option value="melee">근접 공격</option><option value="dash">가까운 곳에 돌진 공격</option></select></label>
      <div className="combat-fields">{d.kind === 'projectile' && num('투사체 속도 (px/s)', d.speed, 10, 600, (speed) => delivery({ speed }))}{(skill.version === 1 && !!selected || d.kind === 'projectile' || d.kind === 'area') && num('판정 반경 (px)', d.radius, 1, 120, (radius) => delivery({ radius }))}{(d.kind === 'projectile' || d.kind === 'area') && num('유지 시간 (ms)', d.lifetimeMs, 40, 6000, (lifetimeMs) => delivery({ lifetimeMs }))}{multiHit && num('대상당 최대 타수', d.maxHits, 1, 20, (maxHits) => delivery({ maxHits }))}{multiHit && d.maxHits > 1 && num('재타격 간격 (ms)', d.intervalMs, 40, 3000, (intervalMs) => delivery({ intervalMs }))}{num('피해량', skill.damage, 0, 9999, (damage) => patchSkill({ damage }))}</div>
      {d.kind === 'projectile' && <label className="arena-check"><input type="checkbox" checked={d.pierce} onChange={(e) => delivery({ pierce: e.target.checked })} />투사체 관통</label>}
      <div className="combat-fields">{num('재사용 시간 (ms)', skill.cooldownMs, 0, 60000, (cooldownMs) => patchSkill({ cooldownMs }))}{num('밀림 거리 (px)', skill.staging.knockback, 0, 40, (knockback) => patchSkill({ staging: { ...skill.staging, knockback } }))}{num('경직 (ms)', c.stunMs, 0, 3000, (stunMs) => patchSkill({ combat: { ...c, stunMs } }))}{num('타격 정지 (ms)', skill.staging.hitstop, 0, 200, (hitstop) => patchSkill({ staging: { ...skill.staging, hitstop } }))}</div>
</>,
    map: <>
      <label>등록 맵<select className="input" aria-label="평면 전투 맵" value={scene.map ?? ''} onChange={(e) => patchScene({ map: e.target.value || null })}><option value="">기본 격자</option>{Object.values(assets).filter((v) => v.kind === 'map').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label>충돌 프롭<select className="input" aria-label="맵 전투 프롭" value={scene.prop ?? ''} onChange={(e) => { const prop = e.target.value || null; patchScene({ prop, arena: { ...arena, obstacles: [...arena.obstacles.filter((b) => b.kind !== 'prop'), ...(prop ? [{ x: 140, y: 144, width: 24, height: 18, kind: 'prop' as const }] : [])] } }) }}><option value="">없음</option>{Object.values(assets).filter((v) => v.kind === 'prop').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label className="fx-check"><input type="checkbox" checked={editTerrain} onChange={(e) => setEditTerrain(e.target.checked)} />지형 칸 편집</label>
      <Button variant="text" onClick={() => change({ obstacles: [] })}>장애물 모두 지우기</Button>
</>,
    targets: <><span className="caption">대상 최대 8개</span>

      {arena.targets.map((t, i) => <fieldset className="arena-target" key={t.id}><legend>대상 {t.id}</legend>
        <div className="combat-fields">{num(`${t.id} X`, t.x, 8, 312, (x) => targetChange(i, { x }))}{num(`${t.id} Y`, t.y, 8, 200, (y) => targetChange(i, { y }))}{num(`${t.id} HP`, t.hp, 1, 9999, (hp) => targetChange(i, { hp }))}{num(`${t.id} 밀림 저항 (%)`, t.resistance, 0, 100, (resistance) => targetChange(i, { resistance }))}</div>
        <label>방어 상태<select className="input" aria-label={`${t.id} 방어 상태`} value={t.defense} onChange={(e) => targetChange(i, { defense: e.target.value as ArenaTarget['defense'] })}><option value="normal">일반</option><option value="block">방어 · 피해 감소</option><option value="invincible">시작부터 일정 시간 무적</option></select></label>
        {t.defense === 'block' && num(`${t.id} 피해 감소 (%)`, t.blockPercent, 0, 100, (blockPercent) => targetChange(i, { blockPercent }))}
        {t.defense === 'invincible' && num(`${t.id} 무적 시간 (ms)`, t.invincibleMs, 0, 15000, (invincibleMs) => targetChange(i, { invincibleMs }))}
        <Button variant="text" onClick={() => change({ targets: arena.targets.filter((_, n) => n !== i) })}>대상 {t.id} 삭제</Button>
      </fieldset>)}
      <Button disabled={arena.targets.length >= 8} onClick={() => { const id = 'ABCDEFGH'.split('').find((v) => !arena.targets.some((t) => t.id === v))!; change({ targets: [...arena.targets, { ...DEFAULT_ARENA.targets[0], id, x: 270, y: 170 }] }) }}>대상 추가</Button>
</>,
    start: <><div className="combat-fields">{num('공격자 X', arena.attacker.x, 8, 312, (x) => change({ attacker: { ...arena.attacker, x } }))}{num('공격자 Y', arena.attacker.y, 8, 200, (y) => change({ attacker: { ...arena.attacker, y } }))}{num('재생 길이 (ms)', arena.durationMs, 500, 15000, (durationMs) => change({ durationMs }))}</div>
</>
  }
  return {
    tabs, problems, busy, report, message,
    presets: <><Button onClick={() => { chooseSkill('lava-bolt'); change(structuredClone(DEFAULT_ARENA)) }}>용암탄 테스트</Button><Button onClick={() => { chooseSkill('lava-burst'); change({ ...structuredClone(DEFAULT_ARENA), aim: { x: 225, y: 115 }, inputs: [{ time: 0, dx: 0, dy: 0, fire: true, aimX: 225, aimY: 115 }] }) }}>폭발 · 방어 · 다단히트</Button></>,
    replay: (layout) => problems.length ? <p role="alert">{problems.join(' · ')}<Button onClick={() => change(structuredClone(DEFAULT_ARENA))}>배치 초기화</Button></p> : <ArenaReplay layout={layout} gameId={gameId} bundle={bundle} scene={scene} attacker={assets[skill.character] ?? null} target={assets[targetName] ?? null} map={assets[scene.map ?? ''] ?? null} prop={assets[scene.prop ?? ''] ?? null} playhead={playhead} effectSheets={sheets} onRecord={(record) => change(record)} onCell={editTerrain ? (x, y) => {
        const cellX = Math.floor(x / 16) * 16, cellY = Math.floor(y / 16) * 16
        if ([arena.attacker, ...arena.targets].some((p) => p.x + 8 > cellX && p.x - 8 < cellX + 16 && p.y + 8 > cellY && p.y - 8 < cellY + 16)) { setMessage('캐릭터의 시작 위치에는 장애물을 놓을 수 없습니다.'); return }
        const exists = arena.obstacles.some((b) => b.kind === 'terrain' && b.x === cellX && b.y === cellY)
        change({ obstacles: exists ? arena.obstacles.filter((b) => !(b.kind === 'terrain' && b.x === cellX && b.y === cellY)) : [...arena.obstacles, { x: cellX, y: cellY, width: 16, height: 16, kind: 'terrain' }] })
      } : undefined} />,
    run: (check) => void native(!check)
  }
}
