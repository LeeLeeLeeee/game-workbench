import { wantsParts } from '../../../shared/maker/steps'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { projectSide } from '../../../shared/maker/projection'
import { fail, type Result } from '../../../shared/maker/result'
import {
  BONE_GROUPS,
  BONE_SIDES,
  MAX_BONES,
  aimBone,
  applyPosePreset,
  applySavedPose,
  attachWeapon,
  bodySliders,
  bonesBelow,
  groundJoints,
  matchSegment,
  mirrorBack,
  pairsAgree,
  sameSegment,
  detachWeapon,
  exactPosePreset,
  matchingPosePreset,
  mirrorChain,
  mirrorName,
  moveJoint,
  posePresetsFor,
  reachTo,
  removeBone,
  removeBranch,
  renameBone,
  resetPose,
  rotateBone,
  samePose,
  scaleGroup,
  scaleHeight,
  setBoneMeta,
  setParent,
  validateSkeleton,
  type Bone,
  type BoneGroup,
  type BoneMeta,
  type BoneSide,
  type CheckProblem,
  type PosePreset,
  type Skeleton
} from '../../../shared/maker/skeleton3d'
import type { PoseFile } from '../../../shared/maker/files'
import { skeletonChangeRefusal } from '../../../shared/maker/job'
import { generateSkeleton, templateById } from '../../../shared/maker/templates'
import { IDENTITY, eulerDegFromQuat, length, quatFromEulerDeg, sub, type Quat, type Vec3 } from '../../../shared/maker/vec3'
import type { CharacterMakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import { boneColours, cssColour, type ColourMode } from './boneColours'
import { dropRefusal, parentChoices } from './parentDrop'
import { limbRadius, placeBone } from './placeBone'
import { STEP_JOIN_MS, followSaved, joinHistory, partLabel, pushHistory, redoHistory, startHistory, treeRows, undoHistory, type EditMode, type History, type JointRef } from './helpers'
import { NameField, NumField } from './SkeletonFields'
import { SkeletonViewport, type PreviewView, type ViewId } from './SkeletonViewport'
import { StickCanvas } from './StickCanvas'

const GROUP_LABELS: Record<BoneGroup, string> = {
  head: '머리',
  neck: '목',
  torso: '몸통',
  arm: '팔',
  leg: '다리',
  foot: '발',
  tail: '꼬리',
  weapon: '무기',
  other: '기타'
}
const SIDE_LABELS: Record<BoneSide, string> = { near: '가까운 쪽', center: '가운데', far: '먼 쪽' }
const AXES = ['앞 x', '위 y', '가까이 z']
/** architecture §3-5: plain axes, because which one twists depends on where the bone points. */
const TURNS = ['x 축', 'y 축', 'z 축']
/** 2D previews beside the 3D screen, top to bottom; 옆 is the side view image_gen gets. */
const PREVIEWS: PreviewView[] = ['front', 'side', 'back']
type PanelTab = 'bone' | 'body' | 'check'
const TABS: { id: PanelTab; label: string }[] = [
  { id: 'bone', label: '선택한 뼈' },
  { id: 'body', label: '체형' },
  { id: 'check', label: '고칠 것' }
]
/** Under the note row (measured): its 8px gap and the page's 40px bottom padding. */
const FOOT = 48
/** Said after a pose that is not the assembly pose. */
const NOT_ASSEMBLY = '이 자세는 팔다리가 몸통과 겹쳐서, 나중에 부위를 나누기 어려울 수 있습니다.'
/** One skeleton as another (spec.json is read again as a new object). */
const sameSkeleton = (a: Skeleton, b: Skeleton): boolean => JSON.stringify(a) === JSON.stringify(b)
const round1 = (x: number): number => Math.round(x * 10) / 10
/** A pose preset's name on this screen; the request keeps POSE_PRESETS' own (조립 자세) for the picture AI and the agent. */
const POSE_SHOWN: Partial<Record<PosePreset, string>> = { assembly: '팔다리 벌린 자세' }
const poseShown = (p: { id: PosePreset; label: string }): string => POSE_SHOWN[p.id] ?? p.label
/** A refusal as this screen says it: bone names in Korean (as the 뼈 목록), pose names as the menu. */
const said = (r: { problems: { message: string }[] }): string =>
  r.problems
    .map((p) => p.message.replace(/\b[a-z][a-z0-9_]*\b/g, (word) => partLabel(word)).replace('조립 자세', POSE_SHOWN.assembly ?? '조립 자세'))
    .join(' ')
/** Which axis the arrow keys move a joint along in each view: the screen's nearest one (2026-11-22). */
const ARROW_AXES: Record<ViewId, string> = {
  side: '화살표 키(1px): ←→ 앞뒤(x) · ↑↓ 위아래(y).',
  front: '화살표 키(1px): ←→ 옆(z) · ↑↓ 위아래(y).',
  back: '화살표 키(1px): ←→ 옆(z) · ↑↓ 위아래(y).',
  top: '화살표 키(1px): ←→ 앞뒤(x) · ↑↓ 옆(z).',
  tq: '화살표 키는 화면 방향에 가까운 축으로 1px 옮깁니다. 정확히 옮기려면 옆·앞·위 보기에서 누르세요.',
  free: '화살표 키는 화면 방향에 가까운 축으로 1px 옮깁니다. 정확히 옮기려면 옆·앞·위 보기에서 누르세요.'
}
const PLACE_HINT = '붙일 뼈 위를 눌러 시작점, 한 번 더 눌러 끝점 · 이어서 누르면 다음 뼈 · Esc로 끝'
/** A bone's Korean name and its own name (먼 1번 다리 위 · leg1_far_up); a name partLabel does not know stays as it is. */
const named = (name: string): string => (partLabel(name) === name ? name : `${partLabel(name)} · ${name}`)

/**
 * 뼈대 고치기 not sent yet, by game and asset: kept when the editor goes away (창 X, Esc, 자세히 정하기 접기), so opening
 * it again goes on from there (2026-11-22). Gone once it is sent or 고친 것 버리기 is pressed.
 */
const changesKept = new Map<string, { history: History<Skeleton>; reason: string }>()

interface EditorProps {
  gameId: string
  view: CharacterMakerView
  /** Saved: re-read the view; resolves once the new view is in. */
  onSaved: () => Promise<void>
  /** The save line, held by DetailSettings so 만들기 시작 waits for it too; resolves to whether the last save went through. */
  saving: MutableRefObject<Promise<boolean>>
  onNext: () => void
  /** A new number above 0: 뼈대 고치기 starts at once, when it can (DetailSettings' change). */
  changeAsk?: number
  /** The bone to pick whenever `n` changes (DetailSettings' openBone): 구조, 선택한 뼈 open. */
  pickAsk?: { bone: string; n: number } | null
}

/**
 * 뼈대 편집 (MakeTune.dc.html): every change goes through the skeleton3d edits and is saved (makerSaveSkeleton) when it
 * is let go. Drags and sliders show a draft first. 되돌리기/다시 keep the last skeletons in this screen only.
 */
export function SkeletonEditor({ gameId, view, onSaved, saving, onNext, changeAsk = 0, pickAsk = null }: EditorProps) {
  const parts = wantsParts(view.spec)
  const partWarning = parts ? ` ${NOT_ASSEMBLY}` : ''
  const keptKey = `${gameId}/${view.char}`
  const [restored] = useState(() => (view.locked ? (changesKept.get(keptKey) ?? null) : null))
  const [history, setHistory] = useState<History<Skeleton>>(() => restored?.history ?? startHistory(view.spec.skeleton))
  const [draft, setDraft] = useState<Skeleton | null>(null)
  const draftRef = useRef<Skeleton | null>(null)
  const [mode, setMode] = useState<EditMode>('build')
  const [picked, setPicked] = useState<JointRef>({ bone: view.spec.skeleton.bones[0].name, end: 'head' })
  // 대칭 편집 is a 구조 tool: in 자세 a mirror turn about z is the same turn, so the far limb would land on the near one
  // and undo the assembly spread.
  // Twins set differently from each other (a far leg moved by hand): 대칭 편집 starts off, or it bends them (2026-11-22).
  const [mirror, setMirror] = useState(() => pairsAgree(view.spec.skeleton))
  /** Said in the tool line until 대칭 편집 is pressed: why it started off. */
  const [mirrorOffSaid, setMirrorOffSaid] = useState(() => !pairsAgree(view.spec.skeleton))
  /** 아래 뼈도 같이: a joint drag moves the bones below it too. */
  const [branch, setBranch] = useState(false)
  const symmetric = mode === 'build' && mirror
  /** 아래 뼈도 같이 moves one limb on its own (a copied far leg set back from the near one): its twin does not follow. */
  const moveTwin = symmetric && !branch
  /** A preview pressed: the 3D screen turns to that side (n counts presses, so the same side again turns it back). */
  const [lookRequest, setLookRequest] = useState<{ view: PreviewView; n: number }>()
  /** The 3D screen's view, for the arrow keys' axes in the note (it starts at 3/4). */
  const [view3d, setView3d] = useState<ViewId>('tq')
  /** 조작법 open: how the mouse and keys work, over the 3D screen (the note row only says what just happened). */
  const [howto, setHowto] = useState(false)
  const [pickingParent, setPickingParent] = useState(false)
  /** 뼈 목록 끌기: the bone being dragged and the row it is over (null = none). */
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [tab, setTab] = useState<PanelTab>('bone')
  const [flesh, setFlesh] = useState(true)
  const [axes, setAxes] = useState(false)
  /** 살 색: 가지별 (a hue per branch) or 뼈마다 (a hue per bone). */
  const [colourMode, setColourMode] = useState<ColourMode>('branch')
  /** 뼈 추가 놓기: null = off; from = the start clicked on a bone (its parent to be), shared by the 3D screen and the side preview. */
  /** chained: the start is the end of the bone just placed, so the next one takes its flesh. */
  const [placing, setPlacing] = useState<{ from: { parent: string; head: Vec3; chained?: boolean } | null } | null>(null)
  const [presetMessage, setPresetMessage] = useState<string | null>(null)
  /** 뼈대 고치기 after the start: edits stay on this screen until 저장하고 디자인부터 다시 (asking = the confirm shown). */
  const [changing, setChanging] = useState(restored !== null)
  const [asking, setAsking] = useState(false)
  const [changeReason, setChangeReason] = useState(restored?.reason ?? '')
  /** 고친 것 버리기 was pressed: 되돌리기 takes the change back up. */
  const [discarded, setDiscarded] = useState(false)
  const [sending, setSending] = useState(false)
  /** 내 자세 of this body; the name typed while saving one (null = not saving). */
  const [poses, setPoses] = useState<PoseFile[]>([])
  const [poseLabel, setPoseLabel] = useState<string | null>(null)
  /** The menu value last picked: kept while the pose is still exactly that (조립 자세 and 서 있기 are one pose on a lone root). */
  const [posePick, setPosePick] = useState<string | null>(null)
  /** Saves sent and not answered yet. */
  const pending = useRef(0)
  /** What this screen last saved and saw go through (it opens on what is saved). */
  const lastSaved = useRef<Skeleton | null>(view.spec.skeleton)
  /** 저장 중 / 저장됨 beside 닫기 (null = nothing changed on this screen yet, or the last save was refused). */
  const [saveState, setSaveState] = useState<'saving' | 'saved' | null>(null)
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const treeRef = useRef<HTMLUListElement>(null)
  /** The last kept step's joint and when (keep joins the next one of the same joint); the joint a 3D drag is moving. */
  const lastStep = useRef<{ group: string; at: number } | null>(null)
  const movingRef = useRef<string | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const footRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)
  const focusRow = useRef<string | null>(null)
  // Slider ranges are 50–200% of the values when the screen opened (architecture §3-3).
  const [opened] = useState(() => new Map(bodySliders(view.spec.skeleton).map((s) => [s.key, s.value])))

  const present = history.present
  const shown = draft ?? present
  const bone = shown.bones.find((b) => b.name === picked.bone) ?? shown.bones[0]
  const selected: JointRef = bone.name === picked.bone ? picked : { bone: bone.name, end: 'head' }
  const side = useMemo(() => projectSide(shown), [shown])
  const colours = useMemo(() => boneColours(shown.bones, colourMode), [shown.bones, colourMode])
  const check = useMemo(() => validateSkeleton(shown), [shown])
  const presentCheck = useMemo(() => validateSkeleton(present), [present])
  const ready = presentCheck.notReady.length === 0
  const locked = view.locked && !changing
  const changeRefusal = view.locked ? skeletonChangeRefusal(view.job) : null
  const finished = view.job.started && view.job.current === null
  const label = templateById(present.from.template)?.label ?? present.from.template
  const twin = mirrorName(bone.name)
  const hasTwin = twin !== null && shown.bones.some((b) => b.name === twin)
  const hasPose = Object.keys(shown.pose).length > 0
  /** 반대쪽으로 복사's 뒤로 돌리기 px (the foot's): where the bone's pair says (mirrorBack), until a number is typed for this bone. */
  const [backTyped, setBackTyped] = useState<{ bone: string; px: number } | null>(null)
  const backFrom = mirrorBack(present, bone.name)
  const back = backFrom !== null && backTyped?.bone === bone.name ? backTyped.px : backFrom
  const mirrored = bone.side === 'center' ? null : mirrorChain(present, bone.name, back ?? undefined)
  /** The name 반대쪽으로 복사 gives the copy (a name without near/far gets the side word, mirrorChain). */
  const copyName = mirrorName(bone.name) ?? `${bone.name}_${bone.side === 'near' ? 'far' : 'near'}`
  const below = bonesBelow(shown.bones, bone.name)
  /** 같은 마디: every leg's upper bone for an upper bone, both sides (sameSegment). */
  const segment = useMemo(() => sameSegment(shown.bones, bone.name), [shown.bones, bone.name])
  const matchAll = (what: { radius: true } | { y: JointRef['end'] } | { z: JointRef['end'] }): void => {
    apply(matchSegment(present, bone.name, what), `같은 자리 뼈 ${segment.length}개의 ${matchedWhat(what)}로 맞췄습니다.`)
  }
  const matchedWhat = (what: { radius: true } | { y: JointRef['end'] } | { z: JointRef['end'] }): string => {
    if ('radius' in what) return `굵기를 ${round1(bone.radius * 2)}px`
    const end = 'y' in what ? what.y : what.z
    const at = end === 'head' ? bone.head : bone.tail
    const place = end === 'head' ? '시작' : '끝'
    return 'y' in what ? `${place} 높이를 ${round1(at[1])}px` : `${place}의 옆 거리를 ${round1(Math.abs(at[2]))}px(먼 쪽은 반대 방향)`
  }
  const canUndo = history.past.length > 0 && (!locked || discarded)
  const canRedo = history.future.length > 0 && !locked
  const copyRefusal = ((): string | null => {
    if (locked) return null
    if (mirrored === null) return '가까운 쪽이나 먼 쪽 뼈를 고르면 켜집니다'
    return mirrored.ok ? null : mirrored.problems[0].message
  })()
  const armed = present.bones.find((b) => b.group === 'weapon')
  const weaponEdit = armed === undefined ? attachWeapon(present) : detachWeapon(present)
  const full = present.bones.length >= MAX_BONES
  const myPoses = useMemo(() => poses.filter((p) => p.body === present.body), [poses, present.body])
  // The menu names the pose only when it is exactly a 내 자세 or a preset, so picking that name again always re-applies
  // it; a pose near a preset (presetNow, what the 01 prompt calls it) shows as 직접 바꾼 자세 near that preset.
  const savedNow = useMemo(
    () =>
      myPoses.find((p) => {
        const r = applySavedPose(present, p.body, p.pose)
        return r.ok && samePose(r.value.pose, present.pose)
      }),
    [myPoses, present]
  )
  const exactPreset = useMemo(() => exactPosePreset(present), [present])
  const presetNow = useMemo(() => matchingPosePreset(present), [present])
  const nearCard = posePresetsFor(present.body).find((p) => p.id === presetNow)
  const nearLabel = nearCard === undefined ? undefined : poseShown(nearCard)
  const pickStill = useMemo(() => {
    const [kind, id] = (posePick ?? '').split(':')
    if (kind !== 'preset') return false
    const card = posePresetsFor(present.body).find((p) => p.id === id)
    const r = card === undefined ? null : applyPosePreset(present, card.id)
    return r !== null && r.ok && samePose(r.value.pose, present.pose)
  }, [posePick, present])
  const poseValue =
    savedNow !== undefined
      ? `saved:${savedNow.name}`
      : pickStill && posePick !== null
        ? posePick
        : exactPreset !== null
          ? `preset:${exactPreset}`
          : ''
  const joined = shown.bones.filter((b) => b.partOf === bone.name).map((b) => b.name)
  const partTargets = shown.bones.filter((b) => b.partOf === null && b.name !== bone.name)
  /** 조각, what it means and what joins this one; 살 두께. */
  const partNote = `부위: 그림을 잘라 따로 움직이는 단위입니다.${joined.length > 0 ? ` 이 부위에 함께 들어가는 뼈: ${joined.map(partLabel).join(', ')}.` : ''}`
  /** Its pair on the other side (by the near/far word in the name), and whether 대칭 편집 moves it too. */
  const pairNote = ((): string => {
    if (!symmetric) return ''
    return branch ? ' · ‘아래 뼈도 같이’가 켜져 있어 짝은 따라오지 않습니다' : ' · ‘짝도 같이’가 켜져 함께 움직입니다'
  })()
  const twinNote =
    twin !== null && hasTwin ? `짝(반대쪽 같은 뼈): ${partLabel(twin)}${pairNote}` : '짝(반대쪽 같은 뼈) 없음 · 반대쪽으로 복사하면 생깁니다'

  // spec.json is the source once nothing is in flight (followSaved): a change from outside after this screen's last save
  // (새 에셋's 발을 바닥에 붙이기) is read in as one 되돌리기 step, so the next edit never saves the old skeleton over it;
  // a refused save starts over from what is saved.
  useEffect(() => {
    const busy = pending.current > 0 || draft !== null || changing
    const next = followSaved(history, view.spec.skeleton, busy, view.locked ? null : lastSaved.current, sameSkeleton)
    if (next === null) return
    const outside = next.past.length > history.past.length
    lastSaved.current = view.spec.skeleton
    setHistory(next)
    if (outside) setNote('뼈대가 다른 화면에서 바뀌어 다시 읽었습니다. 되돌리기를 누르면 바뀌기 전으로 돌아갑니다.')
  }, [view.spec.skeleton, view.locked, history, draft, changing])

  // Opened from 에셋 페이지's 뼈대 고치기: straight into it, once per press.
  const askedChange = useRef(0)
  useEffect(() => {
    if (changeAsk <= 0 || changeAsk === askedChange.current) return
    askedChange.current = changeAsk
    if (view.locked && changeRefusal === null) setChanging(true)
  }, [changeAsk, view.locked, changeRefusal])

  // A bone named elsewhere (새 에셋's 시작할 수 없습니다 list): picked to be fixed, once per press.
  const askedPick = useRef(0)
  useEffect(() => {
    if (pickAsk === null || pickAsk.n === askedPick.current) return
    askedPick.current = pickAsk.n
    if (!view.spec.skeleton.bones.some((b) => b.name === pickAsk.bone)) return
    setMode('build')
    setPlacing(null)
    setPicked({ bone: pickAsk.bone, end: 'head' })
    setTab('bone')
  }, [pickAsk, view.spec.skeleton])

  useEffect(() => {
    if (changing) changesKept.set(keptKey, { history, reason: changeReason })
    else changesKept.delete(keptKey)
  }, [changing, history, changeReason, keptKey])

  useEffect(() => {
    let alive = true
    window.wb.makerPoses(gameId).then(
      (list) => {
        if (alive) setPoses(list)
      },
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [gameId])

  // After a delete the 삭제 button can turn off; the focus goes to the newly picked row instead of the page, or to the
  // open tab when the tree is in a hidden one.
  useEffect(() => {
    if (focusRow.current === null) return
    const row = rows.current.get(focusRow.current)
    if (row !== undefined) row.focus({ preventScroll: true })
    else tabsRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    focusRow.current = null
  }, [picked, tab])

  // A bone picked in 3D: the 뼈 목록 scrolls to its row, inside the list only (the page and the panel stay put).
  useEffect(() => {
    const list = treeRef.current
    const row = rows.current.get(bone.name)
    if (list === null || row === undefined) return
    const r = row.getBoundingClientRect()
    const l = list.getBoundingClientRect()
    if (r.top < l.top) list.scrollTop -= l.top - r.top
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom
  }, [bone.name])

  // The 3D screen and tabs take the height left under them and the note row: the bar and toolbar above change height
  // with their captions, the note with its message. Inside 자세히 정하기 that is its panel's inside (2026-11-22: moved
  // or made smaller, the bottom row stays in it), measured again whenever the panel changes size; else the window's.
  // Measured after every render (the captions above change with it), and again once that render's layout has settled:
  // observing the panel anew makes its one ResizeObserver report after layout (what a new observer per render did).
  const fitWork = (): void => {
    const el = editorRef.current
    if (el === null) return
    const panel = el.closest<HTMLElement>('.floating-panel-body')
    const foot = (footRef.current?.offsetHeight ?? 36) + FOOT
    const room =
      panel === null
        ? window.innerHeight - (el.getBoundingClientRect().top + window.scrollY)
        : panel.clientHeight - (el.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop)
    el.style.setProperty('--mk-work-h', `${Math.round(Math.min(900, Math.max(320, room - foot)))}px`)
  }
  const fitWorkRef = useRef(fitWork)
  fitWorkRef.current = fitWork
  const panelWatch = useRef<{ watch: ResizeObserver; panel: HTMLElement } | null>(null)
  useLayoutEffect(() => {
    fitWorkRef.current()
    const w = panelWatch.current
    if (w === null) return
    w.watch.unobserve(w.panel)
    w.watch.observe(w.panel)
  })
  useLayoutEffect(() => {
    const panel = editorRef.current?.closest<HTMLElement>('.floating-panel-body') ?? null
    const fit = (): void => fitWorkRef.current()
    window.addEventListener('resize', fit)
    if (panel !== null) {
      panelWatch.current = { watch: new ResizeObserver(fit), panel }
      panelWatch.current.watch.observe(panel)
    }
    return () => {
      window.removeEventListener('resize', fit)
      panelWatch.current?.watch.disconnect()
      panelWatch.current = null
    }
  }, [])

  const save = (sk: Skeleton): void => {
    if (view.locked) return   // 뼈대 고치기: kept on this screen until it is sent with its redo (sendChange)
    pending.current++
    setSaveState('saving')
    saving.current = saving.current.then(async () => {
      let ok = false
      try {
        const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'character', skeleton: sk })
        ok = result.ok
        if (ok) lastSaved.current = sk
        if (!result.ok) setNote(said(result))
      } catch (e) {
        setNote(errorText(e))
      }
      // Counted down before the re-read, so the effect above compares the view it brings.
      pending.current--
      if (pending.current === 0) setSaveState(ok ? 'saved' : null)
      await onSaved()
      return ok
    })
  }

  /**
   * `group` names the joint an edit moved: the next edit of the same one soon after (화살표 키 or the ↑/↓ of a number)
   * joins this step, so 30 presses are one 되돌리기, not 30.
   */
  const keep = (sk: Skeleton, message: string | null, group: string | null = null): void => {
    const now = Date.now()
    const last = lastStep.current
    const join = group !== null && last !== null && last.group === group && now - last.at < STEP_JOIN_MS
    lastStep.current = group === null ? null : { group, at: now }
    setHistory((h) => (join ? joinHistory(h, sk) : pushHistory(h, sk)))
    draftRef.current = null
    setDraft(null)
    setNote(message)
    setPresetMessage(null)
    save(sk)
  }

  /** 고친 것 버리기: back to the saved skeleton, as one more step, so 되돌리기 brings the change back. */
  const discardChange = (): void => {
    setChanging(false)
    setAsking(false)
    setDiscarded(true)
    setHistory((h) => pushHistory(h, view.spec.skeleton))
    draftRef.current = null
    setDraft(null)
    setNote('고친 것을 버렸습니다. 되돌리기를 누르면 고치던 뼈대로 돌아갑니다.')
  }

  const sendChange = async (): Promise<void> => {
    setSending(true)
    try {
      const result = await window.wb.makerChangeSkeleton(gameId, view.char, present, changeReason)
      if (!result.ok) {
        setNote(said(result))
        return
      }
      setChanging(false)
      setAsking(false)
      setChangeReason('')
      setDiscarded(false)
      setHistory(startHistory(present))
      setNote(null)
      await onSaved()
    } catch (e) {
      setNote(errorText(e))
    } finally {
      setSending(false)
    }
  }

  /** A finished edit: kept (history + save), or its problems shown. */
  const apply = (result: Result<Skeleton>, message: string | null = null, group: string | null = null): boolean => {
    if (!result.ok) {
      setNote(said(result))
      return false
    }
    keep(result.value, message, group)
    return true
  }

  /** While dragging: shown, not kept. A refused step keeps the last good draft. */
  const preview = (result: Result<Skeleton>): void => {
    if (!result.ok) return
    draftRef.current = result.value
    setDraft(result.value)
  }

  const commitDraft = (): void => {
    if (draftRef.current !== null) keep(draftRef.current, null, movingRef.current)
  }

  const undo = (): void => {
    lastStep.current = null
    // A chain of 뼈 추가 may go on from a bone the undo takes away: it starts again from a new start.
    setPlacing((p) => (p?.from ? { from: null } : p))
    if (locked) {
      // Only after 고친 것 버리기: the change comes back up.
      setChanging(true)
      setDiscarded(false)
    }
    const h = undoHistory(history)
    setHistory(h)
    setNote('한 단계 되돌렸습니다.')
    save(h.present)
  }

  const redo = (): void => {
    lastStep.current = null
    const h = redoHistory(history)
    setHistory(h)
    setNote('다시 적용했습니다.')
    save(h.present)
  }

  /**
   * The second click of 뼈 추가 놓기: the new bone from the start to here, one edit (one 되돌리기 takes it away). The next
   * one starts at its end (Esc ends), and 선택한 뼈 opens to set its 묶음 and 쪽.
   */
  const placeEnd = (tail: Vec3): void => {
    if (!placing?.from) return
    const { parent, head, chained } = placing.from
    const radius = chained ? present.bones.find((b) => b.name === parent)?.radius : limbRadius(present.bones)
    const result = placeBone(present, parent, head, tail, radius)
    if (!result.ok) {
      setNote(said(result))
      return
    }
    const made = result.value.name
    setPlacing({ from: { parent: made, head: tail, chained: true } })
    keep(
      result.value.skeleton,
      `새 뼈 ‘${made}’을 ‘${partLabel(parent)}’에 붙였습니다. 몸 부분과 어느 쪽은 ‘${partLabel(parent)}’와 같게 두었고, ‘선택한 뼈’에서 바꿉니다. 이어서 누르면 다음 뼈가 이어지고 Esc로 끝냅니다.`
    )
    setPicked({ bone: made, end: 'tail' })
    setTab('bone')
  }

  // Cmd+Z / Shift+Cmd+Z (Ctrl on other systems) as the 되돌리기 / 다시 buttons; a text field keeps its own.
  // Registered once per mount; the handler reads this render's history through the ref.
  const undoKey = useRef<(e: globalThis.KeyboardEvent) => void>(() => undefined)
  undoKey.current = (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
    const t = e.target
    if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
    if (e.shiftKey ? !canRedo : !canUndo) return
    e.preventDefault()
    if (e.shiftKey) redo()
    else undo()
  }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => undoKey.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Esc cancels 뼈 추가 놓기 wherever the focus is. Caught before the page (capture) and marked handled, so the
  // 자세히 정하기 panel around the editor does not also close on it.
  useEffect(() => {
    if (placing === null) return
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setPlacing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [placing])

  /** 삭제 takes the bone with every bone under it; 이 뼈만 빼기 (whole = false) hangs them on the bone above. */
  const remove = (whole: boolean): void => {
    if (bone.parent === null) return
    const done = whole
      ? apply(removeBranch(present, bone.name), below === 0 ? `‘${partLabel(bone.name)}’을 지웠습니다.` : `‘${partLabel(bone.name)}’과 아래 뼈 ${below}개를 지웠습니다.`)
      : apply(removeBone(present, bone.name), `‘${partLabel(bone.name)}’만 뺐습니다. 아래 뼈는 위 뼈에 다시 매달렸습니다.`)
    if (!done) return
    focusRow.current = bone.parent
    setPicked({ bone: bone.parent, end: 'head' })
  }

  /** Where the copy went in `after`: the foot's real 뒤로 when the leg could not turn as far as asked (it barely splays out). */
  const copiedWhere = (after: Skeleton): string => {
    if (back === null) return ' 복사본은 부모 뼈의 짝 끝에 붙였습니다.'
    if (back === 0) return ' 발끝을 뒤로 0px로 두어, 옆에서 보면 원래 다리에 가려집니다.'
    const reached = mirrorBack(after, mirrorName(bone.name) === null ? `${bone.name}_${bone.side}` : bone.name) ?? back
    if (Math.abs(reached - back) > 0.5) return ` 발끝을 ${back}px 뒤로 보내려 했지만, 다리가 옆으로 벌어진 폭이 좁아 ${round1(reached)}px까지만 갔습니다.`
    return ` 뿌리는 같은 자리이고, 다리를 돌려 발끝이 ${back}px 뒤에 있습니다.`
  }

  /** 반대쪽으로 복사: root on the mirror, the leg turned until its foot is `back` px behind; at 0 it hides behind the original from the side. */
  const copyAcross = (): void => {
    if (mirrored === null) return
    const fresh = !present.bones.some((b) => b.name === copyName)
    if (!mirrored.ok || !apply(mirrored, `‘${partLabel(bone.name)}’와 아래 뼈를 반대쪽으로 복사했습니다.${copiedWhere(mirrored.value)}`)) return
    // The hidden copy is the one to move next; else a name without near/far got its side word (bone_1 → bone_1_near).
    if (fresh) setPicked({ bone: copyName, end: 'head' })
    else if (mirrorName(bone.name) === null) setPicked({ ...selected, bone: `${bone.name}_${bone.side}` })
  }

  /** 무기 붙이기 picks the weapon's tip; 무기 떼기 picks the nearest bone above the picked one that stays. Either ends 부모 바꾸기. */
  const toggleWeapon = (): void => {
    setPickingParent(false)
    if (armed === undefined) {
      if (apply(weaponEdit, '가까운 쪽 손에 무기를 붙였습니다. 파란 선이 무기입니다.')) setPicked({ bone: 'weapon', end: 'tail' })
      return
    }
    if (!apply(weaponEdit, '무기를 뗐습니다.') || !weaponEdit.ok) return
    const stays = new Set(weaponEdit.value.bones.map((b) => b.name))
    let keep = present.bones.find((b) => b.name === bone.name)
    while (keep !== undefined && !stays.has(keep.name)) keep = present.bones.find((b) => b.name === keep?.parent)
    if (keep !== undefined && keep.name !== bone.name) setPicked({ bone: keep.name, end: 'tail' })
  }

  /** A pick in the list or the 3D view: the new parent while 부모 바꾸기 is on, else the bone to edit. */
  const choose = (name: string, end: JointRef['end']): void => {
    if (!pickingParent) {
      setPicked({ bone: name, end })
      return
    }
    setPickingParent(false)
    reparent(bone.name, name)
  }

  /** 부모 바꾸기, 뼈 목록 끌기 and the 부모 menu: one edit (one 되돌리기 takes it back). */
  const reparent = (name: string, parentName: string): boolean =>
    apply(setParent(present, name, parentName), `‘${partLabel(name)}’을 ‘${partLabel(parentName)}’에 매달았습니다(부모를 바꿨습니다).`)

  /** 뼈 목록 끌기 is a 구조 edit: not in 자세, not while locked; the top bone stays where it is. */
  const canDrag = (b: Bone): boolean => mode === 'build' && !locked && b.parent !== null
  const stopDrag = (): void => {
    setDragging(null)
    setDragOver(null)
  }
  /** A row while dragging: the dragged one (self), one it can be dropped on (ok; over = under the pointer), or one it cannot (no). */
  const dropMark = (target: string): 'self' | 'ok' | 'over' | 'no' | undefined => {
    if (dragging === null) return undefined
    if (target === dragging) return 'self'
    if (dropRefusal(present.bones, dragging, target) !== null) return 'no'
    return target === dragOver ? 'over' : 'ok'
  }
  const dropOn = (target: string): void => {
    const moving = dragging
    stopDrag()
    if (moving === null || dropRefusal(present.bones, moving, target) !== null) return
    setPickingParent(false)
    if (reparent(moving, target)) setPicked({ bone: moving, end: 'head' })
  }

  /** A turn in 자세 (null = none); the feet stay on the ground (the domain re-grounds every pose edit). */
  const turned = (name: string, q: Quat | null): Result<Skeleton> => (q === null ? resetPose(present, name) : rotateBone(present, name, q))

  /** A drag in 자세: the bone points at `to`, or (reach) its limb reaches there. */
  const aimed = (name: string, to: Vec3, reach: boolean): Result<Skeleton> => (reach ? reachTo(present, name, to) : aimBone(present, name, to))

  /** 살 두께 and 조각: the twin gets the same (its own side's bone to join) under 대칭 편집. */
  const metaBoth = (meta: (name: string) => BoneMeta): Result<Skeleton> => {
    const r = setBoneMeta(present, bone.name, meta(bone.name))
    return r.ok && symmetric && twin !== null && hasTwin ? setBoneMeta(r.value, twin, meta(twin)) : r
  }
  const joinPart = (target: string | null): Result<Skeleton> =>
    metaBoth((name) => {
      if (target === null || name === bone.name) return { partOf: target }
      const other = mirrorName(target)
      return { partOf: other !== null && present.bones.some((b) => b.name === other) ? other : target }
    })

  const rename = (name: string): void => {
    if (apply(renameBone(present, bone.name, name))) setPicked({ ...selected, bone: name })
  }

  /** px for a body slider → the factor against the kept skeleton. */
  const scaled = (key: string, px: number): Result<Skeleton> => {
    const now = bodySliders(present).find((s) => s.key === key)
    if (now === undefined || now.value <= 0) return fail([{ field: 'key', message: '잴 수 없는 체형 값입니다.' }])
    return key === 'height' ? scaleHeight(present, px / now.value) : scaleGroup(present, key, px / now.value)
  }

  /** 자세 모음 or 내 자세 from the menu: `preset:<id>` or `saved:<name>`. */
  const pickPose = (value: string): void => {
    setPosePick(value)
    const [kind, id] = value.split(':')
    if (kind === 'preset') {
      const card = posePresetsFor(present.body).find((p) => p.id === id)
      if (card === undefined) return
      const done =
        card.id === 'assembly'
          ? '팔다리 벌린 자세로 바꿨습니다. 옆에서 볼 때 팔꿈치와 무릎 아래가 몸통과 겹치지 않습니다.'
          : card.id === 'rest'
            ? `돌림 없이 서 있는 자세로 바꿨습니다.${partWarning}`
            : `‘${poseShown(card)}’ 자세로 바꿨습니다.${partWarning}`
      apply(applyPosePreset(present, card.id), done)
      return
    }
    const mine = myPoses.find((p) => p.name === id)
    if (mine !== undefined) apply(applySavedPose(present, mine.body, mine.pose), `내 자세 ‘${mine.label}’을 썼습니다.${partWarning}`)
  }

  const savePose = async (): Promise<void> => {
    const label = (poseLabel ?? '').trim()
    try {
      const result = await window.wb.makerSavePose(gameId, { label, body: present.body, pose: present.pose })
      if (!result.ok) {
        setNote(said(result))
        return
      }
      setPoses(await window.wb.makerPoses(gameId))
      setPoseLabel(null)
      setNote(`내 자세에 ‘${label}’로 저장했습니다. 같은 종류 뼈대의 자세 메뉴에 보입니다.`)
    } catch (e) {
      setNote(errorText(e))
    }
  }

  const savePreset = async (): Promise<void> => {
    const name = `${label} · ${view.char}`
    try {
      const result = await window.wb.makerSavePreset(gameId, { name: view.char, label: name, skeleton: present })
      setPresetMessage(result.ok ? `내 뼈대에 ‘${name}’로 저장했습니다. 다음에 뼈대를 고를 때 보입니다.` : said(result))
    } catch (e) {
      setPresetMessage(errorText(e))
    }
  }

  const joint: Vec3 = selected.end === 'head' ? bone.head : bone.tail
  const turn = eulerDegFromQuat(shown.pose[bone.name] ?? IDENTITY)
  const parent = shown.bones.find((b) => b.name === bone.parent)
  /** The one line above the 뼈 목록 (its height is fixed, so the rows never move while dragging). */
  const treeHint = ((): string => {
    if (pickingParent) return '새 부모로 쓸 뼈를 화면이나 뼈 목록에서 누르세요.'
    if (mode !== 'build') return '부모는 ‘뼈 놓기’에서 바꿉니다.'
    if (locked) return '잠겨 있어 부모를 바꿀 수 없습니다.'
    if (dragging === null) return '뼈를 끌어 다른 뼈 위에 놓으면 그 뼈에 매달립니다(부모가 바뀝니다).'
    if (dragOver === null) return `‘${named(dragging)}’을(를) 새 부모가 될 뼈 위에 놓으세요. 흐린 줄에는 놓을 수 없습니다.`
    return dropRefusal(present.bones, dragging, dragOver) ?? `놓으면 ‘${named(dragging)}’이 ‘${named(dragOver)}’에 매달립니다.`
  })()
  /** Under the side preview: what the picture AI gets (structure shows it standing when there is a pose). */
  const previewCaption = (v: PreviewView): string | undefined => {
    if (v !== 'side') return undefined
    return mode === 'build' && hasPose ? '서 있는 자세' : '그림 AI에 보내는 그림'
  }
  /** A body without arms (거미) has nothing to hold a weapon with: no 무기 button. */
  const hasArms = armed !== undefined || present.bones.some((b) => b.group === 'arm')
  /** Why the tools are off for this bone, or how 뼈 추가 goes on while it is on. */
  const toolSaid = ((): string => {
    if (locked) return ''
    if (mode === 'build' && placing !== null) return PLACE_HINT
    const off: string[] = []
    if (mode === 'build' && full) off.push(`뼈 추가: 뼈는 ${MAX_BONES}개까지입니다`)
    if (mode === 'build' && bone.parent !== null && below === 0) off.push('이 뼈만 빼기: 아래 뼈가 있을 때 씁니다')
    if (mode === 'build' && copyRefusal !== null) off.push(`반대쪽으로 복사: ${copyRefusal}`)
    else if (mode === 'build' && back === null) off.push('복사본 발끝을 뒤로: 다리 중간 뼈를 복사하면 복사본은 윗뼈의 짝에 붙습니다. 뒤로 보내려면 다리 뿌리 뼈를 골라 복사하세요')
    if (mode === 'build' && mirrorOffSaid && !mirror) off.push('짝도 같이: 좌우 짝의 모양이 서로 달라 꺼 두었습니다. 켜면 한쪽을 옮긴 만큼 반대쪽도 움직입니다')
    if (hasArms && !weaponEdit.ok) off.push(`${armed === undefined ? '무기 붙이기' : '무기 떼기'}: ${weaponEdit.problems[0].message}`)
    return off.join(' · ')
  })()
  /** Beside 닫기: what closing leaves behind. */
  const barSaid = ((): string => {
    if (changing) return '닫아도 고친 것은 남습니다'
    if (saveState === 'saving') return '저장 중…'
    return saveState === 'saved' ? '저장됨' : ''
  })()
  const problems = [
    ...[...check.broken, ...check.notReady].map((p: CheckProblem) => ({ mark: '고칠 것', problem: p })),
    ...check.warnings.map((p) => ({ mark: '알림', problem: p }))
  ]
  /** What must be fixed before 만들기 시작 (the 고칠 것 line and tab); 알림 only shows in the tab. */
  const fixes: CheckProblem[] = [...check.broken, ...check.notReady]
  const firstFix = fixes.length === 0 ? null : fixes[0]
  /** A bone named in 고칠 것: picked, with 선택한 뼈 open to fix it. */
  const goTo = (name: string): void => {
    setPicked({ bone: name, end: 'head' })
    setTab('bone')
  }
  const groundAll = (): void => {
    apply(groundJoints(present), '땅 아래 관절을 바닥(높이 0)에 붙였습니다. 되돌리기로 취소됩니다.')
  }
  /** The 3D screen and its previews draw the same skeleton; only the 3D screen edits. */
  const viewport = {
    flesh,
    axes,
    skeleton: shown,
    colours,
    placing: mode === 'build' && !locked ? placing : null,
    onPlaceStart: (parent: string, head: Vec3) => setPlacing({ from: { parent, head } }),
    onPlaceEnd: placeEnd,
    onPlaceCancel: () => setPlacing(null),
    mode,
    selected,
    readOnly: locked,
    drafting: draft !== null,
    onSelect: choose,
    onMoveJoint: (name: string, end: JointRef['end'], to: Vec3) => {
      movingRef.current = `${name}:${end}`
      preview(moveJoint(present, name, end, to, moveTwin, branch))
    },
    onAim: (name: string, to: Vec3, reach: boolean) => {
      movingRef.current = `${name}:turn`
      preview(aimed(name, to, reach))
    },
    onRotate: (name: string, q: Quat) => {
      movingRef.current = `${name}:turn`
      preview(turned(name, q))
    },
    onCommit: commitDraft,
    onPreviewClick: (v: PreviewView) => setLookRequest((r) => ({ view: v, n: (r?.n ?? 0) + 1 })),
    lookRequest,
    onViewChange: setView3d
  }
  const defaultNote =
    mode === 'build'
      ? '관절을 끌어 옮깁니다. 마우스와 키 사용법은 ‘조작법’에 있습니다.'
      : `뼈 끝을 끌면 뼈가 그쪽을 가리킵니다. 손이나 발목을 끌면 팔다리 전체가 따라옵니다(Shift: 아래 뼈만). 길이는 그대로입니다.${presetNow === 'assembly' ? '' : partWarning}`

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          {changing
            ? '뼈대를 고치는 중입니다. 저장하기 전까지는 이 화면에서만 바뀌고, 창을 닫았다 열어도 남아 있습니다.'
            : locked
              ? '만들기를 시작한 뒤라 뼈대가 잠겨 있습니다. ‘뼈대 고치기’를 누르면 고칠 수 있고, 저장하면 디자인 단계부터 다시 만듭니다.'
              : view.stale
                ? view.job.hint
                : '관절을 옮기거나 뼈를 더해 뼈대를 맞추세요. 그림 AI는 옆에서 본 모습을 따라 그립니다. 바꾸면 바로 저장됩니다.'}
        </p>
        {view.locked && !changing && (
          <Button disabled={changeRefusal !== null} disabledReason={changeRefusal} onClick={() => setChanging(true)}>
            뼈대 고치기
          </Button>
        )}
        {(changing || !locked) && (
          <Button
            onClick={() => {
              const fresh = generateSkeleton(present.from.template)
              keep({ ...fresh, from: present.from }, `기본 뼈대 모양으로 다시 놓았습니다. 되돌리기(⌘Z)를 누르면 방금 뼈대로 돌아옵니다.${changing ? ' 저장 전까지는 이 화면에서만 바뀝니다.' : ''}`)
            }}
          >
            기본 뼈대 모양으로 다시 시작
          </Button>
        )}
        {changing && (
          <>
            <Button disabled={sending} onClick={discardChange}>
              고친 것 버리기
            </Button>
            <Button variant="primary" disabled={!ready || asking} disabledReason={ready ? null : '위 ‘고칠 것’ 줄에 고칠 것이 남아 있습니다'} onClick={() => setAsking(true)}>
              저장하고 디자인부터 다시
            </Button>
          </>
        )}
        <span className="caption mk-bar-said">{barSaid}</span>
        <Button
          variant={changing ? 'ghost' : 'primary'}
          onClick={() => {
            void saving.current.then(onNext)
          }}
        >
          닫기
        </Button>
      </div>
      {asking && (
        <div role="alertdialog" aria-label="뼈대를 바꾸면" className="mk-bar mk-skeleton-change">
          <div>
            <p>뼈대를 바꾸면 디자인부터 다시 합니다. 지금까지 결과는 기록(이전 시도)에 남습니다.</p>
            {finished && <p>만든 애니메이션은 옛 뼈대로 만든 것이라 다시 만들어야 합니다.</p>}
            <label className="caption">
              바꾼 이유 (선택)
              <input className="input" value={changeReason} placeholder="예: 다리 8개가 서로 가로지르지 않게 다시 놓음" onChange={(e) => setChangeReason(e.target.value)} />
            </label>
          </div>
          <Button disabled={sending} onClick={() => setAsking(false)}>
            돌아가기
          </Button>
          <Button variant="primary" disabled={sending} onClick={() => void sendChange()}>
            디자인부터 다시
          </Button>
        </div>
      )}

      {/* 고칠 것, always in sight at the top (2026-11-22, user: "확인 탭이 어딨음?"): one line of fixed height, the first
          problem with its bones to pick and its one-press fix; all of them in the 고칠 것 tab. */}
      <div role="status" aria-label="고칠 것" className="mk-fix-line" data-fix={firstFix !== null}>
        {firstFix === null ? (
          <span>고칠 것 없음</span>
        ) : (
          <>
            <button type="button" className="mk-check-bone" onClick={() => setTab('check')}>
              고칠 것 {fixes.length}개
            </button>
            <span className="mk-fix-text" title={firstFix.message}>
              {firstFix.about?.lead ?? firstFix.message}
            </span>
            {firstFix.about?.bones.slice(0, 2).map((name) => (
              <button key={name} type="button" className="mk-check-bone" title={name} onClick={() => goTo(name)}>
                {partLabel(name)}
              </button>
            ))}
            {firstFix.about !== undefined && firstFix.about.bones.length > 2 && <span className="caption">외 {firstFix.about.bones.length - 2}개</span>}
            {firstFix.action === 'ground' && (
              <Button disabled={locked} onClick={groundAll}>
                발을 바닥에 붙이기
              </Button>
            )}
            <span className="caption">· 만들기 시작은 고친 뒤에 됩니다</span>
          </>
        )}
      </div>
      <div role="toolbar" aria-label="뼈대 도구" className="mk-toolbar">
        <div role="group" aria-label="편집 방식" className="mk-segments">
          <Button
            variant="segment"
            pressed={mode === 'build'}
            onClick={() => {
              setMode('build')
              setPickingParent(false)
            }}
          >
            뼈 놓기
          </Button>
          <Button
            variant="segment"
            pressed={mode === 'pose'}
            onClick={() => {
              setMode('pose')
              setPickingParent(false)
              setPlacing(null)
            }}
          >
            자세 잡기
          </Button>
        </div>
        <span aria-hidden="true" className="mk-toolbar-sep" />
        {mode === 'build' ? (
          <>
            {/* Three named groups (2026-11-22): what each set of buttons is about shows before reading them. */}
            <div role="group" aria-label="뼈" className="mk-tool-group">
              <span className="caption" aria-hidden="true">
                뼈
              </span>
              <Button
                icon={<Icon name="plus" />}
                pressed={placing !== null}
                disabled={locked || full}
                onClick={() => setPlacing(placing === null ? { from: null } : null)}
              >
                뼈 추가
              </Button>
              <Button icon={<Icon name="trash" />} className="mk-delete" disabled={locked || bone.parent === null} onClick={() => remove(true)}>
                {below === 0 ? '삭제' : `삭제 (아래 뼈 ${below}개 포함)`}
              </Button>
              <Button disabled={locked || bone.parent === null || below === 0} onClick={() => remove(false)}>
                이 뼈만 빼기
              </Button>
            </div>
            <div role="group" aria-label="반대쪽" className="mk-tool-group">
              <span className="caption" aria-hidden="true">
                반대쪽
              </span>
              <Button icon={<Icon name="flip" />} disabled={locked || mirrored === null || !mirrored.ok} onClick={copyAcross}>
                반대쪽으로 복사
              </Button>
              {/* How far the copy's foot goes back, the leg turned about its root; seen before the press (2026-11-22). */}
              <div className="mk-back">
                <span className="caption" aria-hidden="true">
                  복사본 발끝을 뒤로
                </span>
                <NumField
                  key={`${bone.name}-${backFrom}`}
                  label="복사본 발끝을 뒤로 px"
                  quiet
                  value={back ?? 0}
                  step={1}
                  disabled={locked || back === null}
                  onCommit={(n) => setBackTyped({ bone: bone.name, px: Math.max(0, n) })}
                />
                <span className="caption" aria-hidden="true">
                  px
                </span>
              </div>
            </div>
            <div role="group" aria-label="옮길 때" className="mk-tool-group">
              <span className="caption" aria-hidden="true">
                옮길 때
              </span>
              <Button
                pressed={mirror}
                onClick={() => {
                  setMirror(!mirror)
                  setMirrorOffSaid(false)
                }}
              >
                짝도 같이
              </Button>
              <Button pressed={branch} onClick={() => setBranch(!branch)}>
                아래 뼈도 같이
              </Button>
            </div>
          </>
        ) : (
          <>
            <select aria-label="자세 고르기" className="input mk-pose-pick" disabled={locked} value={poseValue} onChange={(e) => pickPose(e.target.value)}>
              {poseValue === '' && <option value="">{nearLabel === undefined ? '직접 바꾼 자세' : `직접 바꾼 자세 (${nearLabel}에 가까움)`}</option>}
              <optgroup label="자세 모음">
                {posePresetsFor(present.body).map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {poseShown(p)}
                  </option>
                ))}
              </optgroup>
              {myPoses.length > 0 && (
                <optgroup label="내 자세">
                  {myPoses.map((p) => (
                    <option key={p.name} value={`saved:${p.name}`}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {poseLabel === null ? (
              <Button disabled={locked} onClick={() => setPoseLabel('')}>
                내 자세로 저장
              </Button>
            ) : (
              <form
                className="mk-pose-save"
                onSubmit={(e) => {
                  e.preventDefault()
                  void savePose()
                }}
              >
                <input
                  aria-label="자세 이름"
                  className="input"
                  value={poseLabel}
                  maxLength={40}
                  placeholder="자세 이름"
                  autoFocus
                  onChange={(e) => setPoseLabel(e.target.value)}
                />
                <Button type="submit" disabled={poseLabel.trim() === ''}>
                  저장
                </Button>
                <Button onClick={() => setPoseLabel(null)}>취소</Button>
              </form>
            )}
          </>
        )}
        {hasArms && (
          <>
            <span aria-hidden="true" className="mk-toolbar-sep" />
            <Button disabled={locked || !weaponEdit.ok} onClick={toggleWeapon}>
              {armed === undefined ? '무기 붙이기' : '무기 떼기'}
            </Button>
          </>
        )}
        <div className="mk-toolbar-end">
          <Button variant="icon" aria-label="되돌리기" title="되돌리기 (⌘Z)" disabled={!canUndo} onClick={undo}>
            <Icon name="undo" size={18} />
          </Button>
          <Button variant="icon" aria-label="다시 하기" title="다시 하기 (⇧⌘Z)" disabled={!canRedo} onClick={redo}>
            <Icon name="redo" size={18} />
          </Button>
        </div>
      </div>

      {/* One line under the tools, whatever it says: why a tool is off, or how 뼈 추가 goes on. The buttons keep their
          widths, so the toolbar wraps the same way for every bone and the 3D screen below never moves. */}
      <p className="caption mk-lines-1 mk-tool-said" title={toolSaid}>
        {toolSaid}
      </p>
      <div ref={editorRef} className="mk-editor">
        <section aria-label="3D 뼈대" className="mk-stage3d">
          <div className="mk-stage-row">
            <div className="mk-pane">
              <SkeletonViewport {...viewport} />
            </div>
            <div role="group" aria-label="2D 미리보기" className="mk-previews">
              {PREVIEWS.map((view) => (
                <div key={view} className="mk-pane">
                  <SkeletonViewport
                    {...viewport}
                    preview={view}
                    caption={previewCaption(view)}
                  />
                </div>
              ))}
            </div>
          </div>
          <div ref={footRef} className="mk-stage-foot">
            {howto && (
              <div role="dialog" aria-label="조작법" className="mk-howto">
                <ul>
                  <li>관절 끌기: {mode === 'build' ? '관절을 옮깁니다' : '뼈가 그쪽을 가리킵니다'}</li>
                  <li>빈 곳 끌기: 화면을 돌립니다 · 휠: 확대 · 오른쪽 끌기: 화면 옮기기</li>
                  <li>{ARROW_AXES[view3d]}</li>
                  <li>오른쪽 미리보기를 누르면 큰 화면이 그 방향으로 돕니다</li>
                  <li>밝을수록 가까운 쪽 뼈입니다</li>
                  {mode === 'build' && hasPose && <li>‘뼈 놓기’에서는 돌림을 뺀 서 있는 자세로 보입니다</li>}
                </ul>
              </div>
            )}
            <Button pressed={howto} onClick={() => setHowto(!howto)}>
              조작법
            </Button>
            <p role="status" className="mk-note" data-told={note !== null} title={note ?? defaultNote}>
              {note ?? defaultNote}
            </p>
            <div role="group" aria-label="보이는 것" className="mk-segments mk-compact">
              <Button variant="segment" pressed={flesh} onClick={() => setFlesh(!flesh)}>
                굵기 보기
              </Button>
              <Button variant="segment" pressed={axes} onClick={() => setAxes(!axes)}>
                축 화살표
              </Button>
            </div>
            <div role="group" aria-label="살 색" className="mk-segments mk-compact">
              <Button variant="segment" pressed={colourMode === 'branch'} onClick={() => setColourMode('branch')}>
                색: 팔다리별
              </Button>
              <Button variant="segment" pressed={colourMode === 'bone'} onClick={() => setColourMode('bone')}>
                뼈마다
              </Button>
            </div>
          </div>
        </section>

        <div className="mk-inspector">
          <section aria-labelledby="mk-tree-h" className="mk-group-box mk-tree-box">
            <div className="mk-section-head">
              <h2 id="mk-tree-h" className="eyebrow">
                뼈 목록
              </h2>
              <span className="caption">{shown.bones.length}개</span>
            </div>
            <p className="caption mk-lines-2" aria-live="polite">
              {treeHint}
            </p>
            <ul
              ref={treeRef}
              className="mk-tree"
              onDragLeave={(e) => {
                if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragOver(null)
              }}
            >
              {treeRows(shown.bones).map(({ bone: b, depth }) => (
                <li key={b.name}>
                  <button
                    ref={(el) => {
                      if (el === null) rows.current.delete(b.name)
                      else rows.current.set(b.name, el)
                    }}
                    type="button"
                    className="mk-tree-row"
                    title={b.name}
                    aria-label={named(b.name)}
                    aria-pressed={b.name === bone.name}
                    data-drop={dropMark(b.name)}
                    style={{ paddingLeft: 10 + Math.min(depth, 8) * 12 }}
                    onClick={() => choose(b.name, 'head')}
                    draggable={canDrag(b)}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', b.name)
                      e.dataTransfer.effectAllowed = 'move'
                      setDragging(b.name)
                    }}
                    onDragEnd={stopDrag}
                    onDragOver={(e) => {
                      if (dragging === null) return
                      if (dragOver !== b.name) setDragOver(b.name)
                      if (dropRefusal(present.bones, dragging, b.name) !== null) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      dropOn(b.name)
                    }}
                  >
                    <span aria-hidden="true" className="mk-bone-swatch" style={{ background: cssColour(colours.get(b.name) ?? 0x888888) }} />
                    <span className="mk-tree-name">{partLabel(b.name)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <div ref={tabsRef} role="group" aria-label="오른쪽 칸" className="mk-segments mk-tabs">
            {TABS.map((t) => (
              <Button key={t.id} variant="segment" pressed={tab === t.id} onClick={() => setTab(t.id)}>
                {t.id === 'check' && fixes.length > 0 ? `${t.label} ${fixes.length}` : t.label}
              </Button>
            ))}
          </div>


          <fieldset className="mk-fieldset mk-inspect mk-tab-panel" disabled={locked} aria-labelledby="mk-insp-h" hidden={tab !== 'bone'}>
            <div className="mk-section-head">
              <h2 id="mk-insp-h" className="eyebrow">
                선택한 뼈
              </h2>
              <span className="caption">
                길이 <span className="mono">{round1(length(sub(bone.tail, bone.head)))}px</span>
              </span>
            </div>
            {mode === 'build' ? (
              <>
                <div className="mk-num">
                  <span className="caption">부모</span>
                  <div className="mk-parent">
                    {parent === undefined ? (
                      <span title="없음 · 맨 위 뼈(다른 뼈가 모두 여기에 매달립니다)">없음 · 맨 위 뼈(다른 뼈가 모두 여기에 매달립니다)</span>
                    ) : (
                      <select aria-label="부모" className="input" value={parent.name} onChange={(e) => reparent(bone.name, e.target.value)}>
                        {parentChoices(present.bones, bone.name).map((c) => (
                          <option key={c.name} value={c.name} disabled={c.mark !== null}>
                            {`${'  '.repeat(Math.min(c.depth, 8))}${named(c.name)}${c.mark === null ? '' : ` · ${c.mark}`}`}
                          </option>
                        ))}
                      </select>
                    )}
                    <Button pressed={pickingParent} disabled={parent === undefined} onClick={() => setPickingParent(!pickingParent)}>
                      {pickingParent ? '취소' : '화면에서 고르기'}
                    </Button>
                  </div>
                </div>
                {/* 굵기 is shown whole (both sides of the bone); spec.json keeps half of it (radius), as before. */}
                <div className="mk-row2">
                  <NumField
                    key={`${bone.name}-radius`}
                    label="굵기 px"
                    value={round1(bone.radius * 2)}
                    step={1}
                    onCommit={(n) => apply(metaBoth(() => ({ radius: Math.max(0, n) / 2 })))}
                  />
                </div>
                <div className="mk-match">
                  <Button disabled={segment.length === 0} onClick={() => matchAll({ radius: true })}>
                    굵기를 같은 자리 뼈 {segment.length}개에도
                  </Button>
                </div>
                <p className="caption">굵기: 그림 AI에 보내는 그림에서 이 뼈 둘레의 몸 굵기입니다.</p>
                {/* Fixed height (mk-lines-1): picking another bone changes the words, never where the rows below sit. */}
                <p className="caption mk-lines-1" title={twinNote}>
                  {twinNote}
                </p>
                <fieldset className="mk-plain">
                  <legend className="caption">관절 위치 (px · 바닥 가운데가 0)</legend>
                  <div role="group" aria-label="고칠 관절" className="mk-segments">
                    <Button variant="segment" pressed={selected.end === 'head'} onClick={() => setPicked({ bone: bone.name, end: 'head' })}>
                      뼈 시작
                    </Button>
                    <Button variant="segment" pressed={selected.end === 'tail'} onClick={() => setPicked({ bone: bone.name, end: 'tail' })}>
                      뼈 끝
                    </Button>
                  </div>
                  <div className="mk-row3">
                    {AXES.map((axis, i) => (
                      <NumField
                        key={`${bone.name}-${selected.end}-${i}`}
                        label={axis}
                        value={joint[i]}
                        step={1}
                        onCommit={(n) => {
                          const to: Vec3 = [joint[0], joint[1], joint[2]]
                          to[i] = n
                          apply(moveJoint(present, bone.name, selected.end, to, moveTwin, branch), null, `${bone.name}:${selected.end}`)
                        }}
                      />
                    ))}
                  </div>
                  <div className="mk-match">
                    <Button disabled={segment.length === 0} onClick={() => matchAll({ y: selected.end })}>
                      {selected.end === 'head' ? '시작' : '끝'} 높이를 같은 자리 뼈 {segment.length}개에도
                    </Button>
                    <Button disabled={segment.length === 0} onClick={() => matchAll({ z: selected.end })}>
                      {selected.end === 'head' ? '시작' : '끝'}의 옆 거리를 같은 자리 뼈 {segment.length}개에도
                    </Button>
                  </div>
                  <p className="caption">같은 자리 뼈: 다른 팔다리에서 같은 순서에 있는 뼈입니다(예: 다리 8개의 위 뼈).</p>
                  <p className="caption mk-lines-2">
                    {branch
                      ? '이 관절과 그 아래 뼈를 함께 옮깁니다(아래 뼈도 같이).'
                      : '이 관절만 옮깁니다. 여기에 붙은 뼈 끝은 같이 움직이고 나머지 뼈는 그대로입니다.'}
                  </p>
                </fieldset>
                {/* Changed now and then (2026-11-22): folded, so 굵기 and 관절 위치 show without scrolling. */}
                <details className="mk-more">
                  <summary>더 보기 · 이름 · 몸 부분 · 어느 쪽{parts && ' · 부위'}</summary>
                  <NameField key={bone.name} value={bone.name} onCommit={rename} />
                <div className="mk-row2">
                  <div className="mk-num">
                    <label htmlFor="mk-bone-group">몸 부분</label>
                    <select
                      id="mk-bone-group"
                      className="input"
                      value={bone.group}
                      onChange={(e) => apply(setBoneMeta(present, bone.name, { group: e.target.value as BoneGroup }))}
                    >
                      {BONE_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          {GROUP_LABELS[g]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mk-num">
                    <label htmlFor="mk-bone-side">어느 쪽</label>
                    <select
                      id="mk-bone-side"
                      className="input"
                      value={bone.side}
                      onChange={(e) => apply(setBoneMeta(present, bone.name, { side: e.target.value as BoneSide }))}
                    >
                      {BONE_SIDES.map((s) => (
                        <option key={s} value={s}>
                          {SIDE_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <label className="mk-check">
                  <input
                    type="checkbox"
                    checked={bone.connected}
                    disabled={parent === undefined}
                    onChange={(e) => apply(setBoneMeta(present, bone.name, { connected: e.target.checked }))}
                  />
                  부모 뼈 끝에서 시작
                </label>
                  {parts && <><div className="mk-num">
                    <label htmlFor="mk-bone-part">부위</label>
                    <select
                      id="mk-bone-part"
                      className="input"
                      value={bone.partOf ?? ''}
                      disabled={joined.length > 0}
                      onChange={(e) => apply(joinPart(e.target.value === '' ? null : e.target.value))}
                    >
                      <option value="">따로 자름</option>
                      {partTargets.map((b) => (
                        <option key={b.name} value={b.name}>
                          {partLabel(b.name)} 부위에 포함
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="caption mk-lines-2" title={partNote}>
                    {partNote}
                  </p></>}
                </details>
              </>
            ) : (
              <>
                <p className="mono">{bone.name}</p>
                <fieldset className="mk-plain">
                  <legend className="caption">돌림 (도 · 시작 관절을 중심으로)</legend>
                  <div className="mk-row3">
                    {TURNS.map((axis, i) => (
                      <NumField
                        key={`${bone.name}-${i}`}
                        label={axis}
                        value={round1(turn[i])}
                        step={5}
                        onCommit={(n) => {
                          const degrees: Vec3 = [turn[0], turn[1], turn[2]]
                          degrees[i] = n
                          apply(turned(bone.name, quatFromEulerDeg(degrees)), null, `${bone.name}:turn`)
                        }}
                      />
                    ))}
                  </div>
                  <p className="caption">길이는 그대로이고 아래 뼈가 같이 돕니다. 그림 AI는 이 자세로 그립니다.{parts && ' 부위도 이 자세에서 나눕니다.'} 옆에서 본 그림에서 돌리려면 z 축을 바꿉니다.</p>
                </fieldset>
                <Button disabled={shown.pose[bone.name] === undefined} onClick={() => apply(turned(bone.name, null))}>
                  이 뼈 돌림 없애기
                </Button>
              </>
            )}
          </fieldset>

          <fieldset className="mk-fieldset mk-body-panel mk-tab-panel" disabled={locked} aria-label="체형" hidden={tab !== 'body'}>
            {bodySliders(shown).map((s) => {
              // A slider that appears later (무기 붙이기) keeps the range it had when it appeared, not one that moves with it.
              if (!opened.has(s.key)) opened.set(s.key, s.value)
              // 굵기 is shown whole (both sides of the bone) as in 선택한 뼈; the slider measures half of it (radius).
              const k = s.key === 'flesh' || s.key === 'leg_flesh' ? 2 : 1
              const from = (opened.get(s.key) ?? s.value) * k
              const value = s.value * k
              return (
                <div key={s.key} className="mk-slider">
                  <label htmlFor={`mk-body-${s.key}`}>{s.label}</label>
                  <input
                    id={`mk-body-${s.key}`}
                    type="range"
                    min={Math.min(Math.max(1, Math.round(from * 0.5)), Math.round(value))}
                    max={Math.max(Math.round(from * 2), Math.round(value))}
                    step={1}
                    value={Math.round(value)}
                    aria-valuetext={`${round1(value)}px`}
                    onChange={(e) => preview(scaled(s.key, Number(e.target.value) / k))}
                    onPointerUp={commitDraft}
                    onKeyUp={commitDraft}
                    onBlur={commitDraft}
                  />
                  <NumField label={`${s.label} px`} quiet value={round1(value)} step={1} onCommit={(n) => apply(scaled(s.key, n / k))} />
                </div>
              )
            })}
            <p className="caption">
              바꾸면 뼈대에 바로 적용됩니다. ‘키’는 전체를 같은 비율로 키우고, ‘몸 굵기’는 모든 뼈의 굵기를 함께 바꿉니다. 나머지는 그 부분 뼈의 길이만 바꿉니다. 이어진 뼈는 따라 움직이고 발은 바닥에 둡니다.
            </p>
          </fieldset>

          <section aria-labelledby="mk-check-h" className="mk-group-box mk-tab-panel" hidden={tab !== 'check'}>
            <h2 id="mk-check-h" className="eyebrow">
              고칠 것
            </h2>
            <ul className="mk-checks">
              {problems.length === 0 && (
                <li>
                  <span>고칠 것이 없습니다.</span>
                </li>
              )}
              {problems.map(({ mark, problem: p }) => (
                <li key={p.message}>
                  <div className="mk-check-text">
                    {p.about === undefined ? (
                      <span>{p.message}</span>
                    ) : (
                      <span>
                        {p.about.lead}:{' '}
                        {p.about.bones.map((name, i) => (
                          <span key={name}>
                            {i > 0 && ', '}
                            <button type="button" className="mk-check-bone" title={name} onClick={() => goTo(name)}>
                              {partLabel(name)}
                            </button>
                          </span>
                        ))}
                      </span>
                    )}
                    {p.fix !== undefined && <span className="caption">고치는 법: {p.fix}</span>}
                    {p.action === 'ground' && (
                      <span>
                        <Button disabled={locked} onClick={groundAll}>
                          발을 바닥에 붙이기
                        </Button>
                      </span>
                    )}
                  </div>
                  <span className="caption">{mark}</span>
                </li>
              ))}
            </ul>
            <div className="mk-side">
              <span className="eyebrow">그림 AI에 보내는 그림</span>
              <StickCanvas skeleton={side} box={272} label={`옆에서 본 뼈대 그림. 캔버스 ${side.canvas[0]}×${side.canvas[1]}, 바닥 ${side.groundY}.`} />
              <p className="caption">
                옆에서 본 모습을 실제 크기로 그린 것 · {side.canvas[0]}×{side.canvas[1]}px
              </p>
            </div>
            <p className="caption">
              뼈 {side.bones.length}개{parts && ` · 부위 ${side.slots.length}개`}
            </p>
            <div className="mk-actions">
              <Button onClick={() => void savePreset()}>내 뼈대로 저장</Button>
              <p className="caption">다음 캐릭터를 만들 때 ‘몸의 뼈대’에서 고를 수 있습니다.</p>
              {presetMessage && <p role="status">{presetMessage}</p>}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
