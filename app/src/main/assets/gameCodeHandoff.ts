import { statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { ASSET_ROLES } from '../../shared/contracts/assets'
import type { GameEntry } from '../../shared/contracts/shell'
import { CHARACTER_SETTINGS_FILE, readCharacterSettingsFile } from '../../shared/characterSettings'
import { WEAPONS_FILE, readWeaponsFile } from '../../shared/weapons'
import { ASSET_KINDS, CAMERA_VIEWS, DEFAULT_GAME_MAKE } from '../../shared/maker/kinds'
import { readRoomMapOutput, withV1MapDefaults, type MapOutput } from '../../shared/maker/map'
import { ASSET_NAME } from '../../shared/validators'
import { readJsonOptional } from '../infra/jsonStore'
import { sameRegisteredRoom, sameWorkingRoomPictures } from '../maker/roomEditor'
import { ownScreen } from '../maker/projectScreen'
import { createMakeStore } from '../maker/store'
import { readSettings } from '../workbench'
import { readPresentation } from './metadata'
import { registeredHandoffAssets } from './scan'
import { readSkillNames } from './skillNames'

const genreNames = {
  'quarter-action': '쿼터뷰 액션',
  'top-shooter': '위에서 보는 슈팅',
  'side-action': '옆모습 액션',
}

function roomLines(name: string, path: string, map: MapOutput, draft: boolean): string[] {
  const lines = [`- ${name} · ${path}${draft ? ' (확정 예정)' : ''} · 형식 v${map.version}`]
  if (map.version === 1) {
    lines.push('  방 그림은 map.json과 같은 폴더의 map-preview.png에서 읽으세요.')
  } else {
    lines.push(
      '  바닥 그림은 map.json과 같은 폴더에 있습니다. ground.file이 가리키는 map-ground.png를 읽으세요.',
      '  벽은 walls[y][x]가 지정한 세트의 walls.png(:low면 walls-low.png)에서 wallPieces[y][x]에 해당하는 조각을 읽으세요. 조각 위치는 wall.json에 있습니다.',
      '  walls[y][x]가 null이거나 wallPieces[y][x]가 -1이면 벽이 없는 칸입니다.',
      '  pass에서 #은 막힘, .은 걸음, =은 옆뷰 발판입니다. actors의 at은 캐릭터 발 위치(픽셀)입니다.',
    )
  }
  if (map.version === 3) lines.push(
    '  heights[y][x]는 칸의 높이 단계(0–3)이고, heightStep은 한 단의 픽셀 높이입니다. heightFaces는 단과 계단 옆면에 쓰는 벽 세트 이름입니다.',
    '  stairs의 cell은 계단 칸, up은 오르는 방향(N은 북쪽, W는 서쪽)입니다. 계단은 낮은 쪽의 heights 값에서 up 쪽 가장자리까지 한 단 올라갑니다.',
  )
  if (map.props.length) lines.push(`  소품 배치 ${JSON.stringify(map.props)}`)
  if (map.version !== 1) {
    if (map.actors.length) lines.push(`  캐릭터 배치와 꼬리표 ${JSON.stringify(map.actors)}`)
    if (map.actors.some(actor => actor.facing === 'left')) lines.push(
      '  캐릭터는 map.gd의 facings(tag)로 보는 쪽을 읽으세요. 같은 꼬리표(tag)의 spots(tag)와 순서가 같으므로, 값이 -1인 캐릭터는 그림을 좌우로 뒤집고(예: flip_h), 1이면 원래 그림을 쓰세요.',
    )
    if (map.actors.some(({ override }) => override)) lines.push('  배치의 override는 그 한 명에게만 쓰는 값입니다. 캐릭터 값보다 먼저 쓰세요.')
    if (map.items?.length) lines.push(`  아이템 배치 ${JSON.stringify(map.items)}`)
    if (map.effects?.length) lines.push(`  이펙트 배치 ${JSON.stringify(map.effects)}`)
    if (map.exits.length) lines.push(`  출입구 ${JSON.stringify(map.exits)}`)
  }
  return lines
}

export function gameCodeHandoff(game: GameEntry, current?: string, draft?: MapOutput): string {
  const store = createMakeStore(game.path)
  const productionView = store.readGame()?.view ?? DEFAULT_GAME_MAKE.view
  const combatView = readSettings(game.path).view ?? 'side'
  const viewLabel = (view: string) => CAMERA_VIEWS.find(entry => entry.id === view)?.label ?? view
  const lines = [
    `${game.displayName ?? game.name}에서 Workbench로 만든 에셋과 방을 쓸 수 있게 연결해 주세요.`,
    game.genre && Object.hasOwn(genreNames, game.genre) ? `장르 ${genreNames[game.genre]}` :
      `장르 직접 정하기 · 전투 시점 ${viewLabel(combatView)} · 제작 시점 ${viewLabel(productionView)}`,
  ]
  const screen = game.screen
  // The game's own size comes first; the genre's is only what it started with.
  const own = ownScreen(game.path)
  if (screen && own && own.join() !== [screen.width, screen.height].join()) lines.push(`게임 내부 화면 ${own.join('×')}px`)
  else if (screen) lines.push(`게임 내부 화면 ${screen.width}×${screen.height}px · 정수 배율 ${screen.scale}배`)
  if (current) lines.push(`이번에 연결할 방 ${current}`)
  lines.push('방에 배치된 캐릭터는 배치의 scale을 그대로 최종 배율로 쓰고, 소환이나 스폰으로 새로 만드는 캐릭터는 gameScale을 쓰세요.')
  const assets = registeredHandoffAssets(game.path)
  const resource = (path: string) => `res://${relative(game.path, path).split(sep).join('/')}`
  lines.push('', '등록 에셋')
  if (!assets.length) lines.push('- 등록한 에셋 없음')
  for (const { name, dir, info, kind, motions } of assets) {
    const kindLabel = ASSET_KINDS.find(entry => entry.id === kind)?.label ?? kind
    const label = info.displayName && info.displayName !== name ? `${info.displayName} (${name})` : name
    const role = info.role ? ASSET_ROLES[info.role] : ['character', 'prop', 'item'].includes(kind) ? '역할 미지정' : null
    const scale = kind === 'character' ? `게임 크기 ${info.gameScale ?? 1}배 (gameScale)` : null
    lines.push(`- ${label} · ${[kindLabel, role, resource(dir), scale].filter(Boolean).join(' · ')}${kind === 'character' ? ` · 동작 ${motions.join(', ') || '없음'}` : ''}`)
  }

  if (assets.some(({ kind }) => kind === 'item')) lines.push(
    '아이템을 주운 수를 경험치나 성장에 쓰려면 방 장면의 links.item_count(이름)으로 읽고 links.item_received(이름, 수) 신호를 받으세요. 이름은 등록 폴더 이름이고 열쇠는 들어가지 않습니다.')

  const characters = Object.entries(readCharacterSettingsFile(readJsonOptional(join(game.path, CHARACTER_SETTINGS_FILE))))
    .filter(([, settings]) => Object.keys(settings).length)
  if (characters.length) lines.push('', `캐릭터마다 정한 값 (${CHARACTER_SETTINGS_FILE})`,
    '체력은 hp, 빠르기는 speed(1초에 px), 알아채는 거리는 sight(칸)입니다. 적지 않은 값은 정하지 않은 것입니다.',
    'jump는 옆에서 본 게임에서 주인공의 점프입니다. cells는 높이(칸), riseMs는 꼭대기까지 오르는 시간, lateMs는 발판을 벗어난 뒤에도 뛸 수 있는 시간, earlyMs는 착지 전에 누른 점프를 기억하는 시간, lowCells는 짧게 눌렀을 때의 높이(칸)입니다. cells가 없으면 3.25칸, riseMs가 없으면 400입니다.',
    'drops는 적과 보스가 쓰러질 때 떨어뜨리는 아이템이고 chance는 저마다 나올 확률(%)입니다. chance가 없으면 언제나 나옵니다.',
    ...characters.map(([name, settings]) => `- ${name} ${JSON.stringify(settings)}`))
  const weapons = Object.entries(readWeaponsFile(readJsonOptional(join(game.path, WEAPONS_FILE))))
  if (weapons.length) lines.push('', `무기마다 정한 값 (${WEAPONS_FILE})`,
    '손에 들면 skill이 Z로 나갑니다. 탄창은 magazine, 예비탄은 reserve(없으면 끝없음), 장전 시간은 reloadMs(없으면 1000)입니다. magazine이 없으면 탄약을 쓰지 않습니다.',
    ...weapons.map(([name, arms]) => `- ${name} ${JSON.stringify(arms)}`))

  const rooms: { created: number; text: string[] }[] = []
  for (const { name, dir, kind } of assets) {
    if (kind !== 'map') continue
    const presentation = readPresentation(dir, 'map')
    const map = presentation?.kind === 'map' ? presentation.data : null
    const { map: work, hasPlacement } = (name === current ? draftMap(name, draft) : null) ?? {}
    const changed = work !== undefined && (map === null || (work.version === 1
      ? !isDeepStrictEqual(map, work)
      : !sameRegisteredRoom({ ...map }, work) || !sameWorkingRoomPictures(game.path, name, work, hasPlacement === true)))
    const shown = changed ? work : map
    if (shown) rooms.push({ created: roomAge(name, dir), text: roomLines(name, resource(join(dir, 'map.json')), shown, changed) })
  }
  if (current && ASSET_NAME.test(current) && !assets.some(asset => asset.kind === 'map' && asset.name === current)) {
    const work = draftMap(current, draft)?.map
    if (work) {
      const path = `${readSettings(game.path).characterDir ?? 'assets/characters'}/${current}/map.json`
      rooms.push({ created: roomAge(current), text: roomLines(current, `res://${path}`, work, true) })
    }
  }
  lines.push('', '방 (만든 순서)')
  if (!rooms.length) lines.push('- 읽을 수 있는 방 없음')
  for (const room of rooms.sort((a, b) => a.created - b.created)) lines.push(...room.text)

  const skills = Object.entries(readSkillNames(game.path).table.skills)
  lines.push('', '게임에서 부르는 스킬 이름 (workbench-skills.json)')
  lines.push('「무기 끝」 이펙트를 쓰고 공격자가 스프라이트가 아니면 configure의 options.sprite에 실제 캐릭터 스프라이트(Sprite2D 또는 AnimatedSprite2D)를 넘기세요.')
  if (!skills.length) lines.push('- 연결한 스킬 이름 없음')
  for (const [name, skill] of skills) lines.push(`- ${name} → ${skill.skill} · ${skill.path}`)
  return lines.join('\n')

  function roomAge(name: string, dir?: string): number {
    try {
      const spec = Date.parse(store.readSpec(name)?.createdAt ?? '')
      if (Number.isFinite(spec)) return spec
    } catch { /* Older rooms may have no readable production request. */ }
    return dir ? statSync(dir, { throwIfNoEntry: false })?.birthtimeMs ?? Infinity : Infinity
  }

  function draftMap(name: string, edited?: MapOutput) {
    try {
      const spec = store.readSpec(name)
      if (spec?.kind !== 'map') return null
      const fallback = readRoomMapOutput(store.readJson(name, 'map.json'), spec.map)
      const raw = edited ?? withV1MapDefaults(store.readJson(name, '05-map/placement.json'), fallback)
      const placement = readRoomMapOutput(raw, spec.map, { allowDuplicateExitCells: true })
      const map = placement ?? fallback
      return map ? { map, hasPlacement: placement !== null } : null
    } catch {
      return null
    }
  }
}
