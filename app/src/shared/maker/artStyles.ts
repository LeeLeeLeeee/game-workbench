/** Rendering choices. Skeleton, palette, light and outline remain separate criteria. */
export const ART_STYLE_AXES = {
  shape: {
    label: '형태 표현', note: '얼굴과 윤곽을 그리는 방식입니다. 머리 크기와 팔다리 길이는 뼈대를 따릅니다.',
    options: [
      { id: 'round', label: '둥글게', note: '볼과 옷자락을 부드러운 계단으로', prompt: 'Rounded facial features and gently stepped contours' },
      { id: 'balanced', label: '균형 있게', note: '둥근 부분과 각진 부분을 고르게', prompt: 'Balanced curved and angular contour clusters' },
      { id: 'angular', label: '각지게', note: '턱과 주름을 뚜렷한 꺾임으로', prompt: 'Angular facial features and sharply stepped contour clusters' }
    ]
  },
  shading: {
    label: '명암 방식', note: '같은 색을 쓰더라도 그림자 면을 얼마나 나눌지 정합니다.',
    options: [
      { id: 'simple', label: '간결한 면', note: '넓은 밝은 면과 어두운 면', prompt: 'Few broad light and shadow planes, selecting only the needed shades from the supplied palette' },
      { id: 'cel', label: '선명한 셀', note: '빛과 그림자 경계를 또렷하게', prompt: 'Hard-edged cel shading with clearly separated light and shadow shapes' },
      { id: 'stepped', label: '풍부한 단계', note: '여러 단계의 색 면으로 부피 표현', prompt: 'Several discrete shade bands forming volume through deliberate connected pixel clusters' }
    ]
  },
  surface: {
    label: '표면 표현', note: '장비를 추가하지 않고, 설명에 있는 옷과 물건의 표면만 바꿉니다.',
    options: [
      { id: 'smooth', label: '매끈하게', note: '작은 무늬를 줄여 깨끗하게', prompt: 'Smooth clean surfaces without texture marks' },
      { id: 'material', label: '재질 구분', note: '천·가죽·금속의 면을 다르게', prompt: 'Distinguish only the materials already specified, using their highlight shapes' },
      { id: 'worn', label: '낡은 질감', note: '큰 마모 흔적을 몇 군데만', prompt: 'Restrained connected wear marks on existing surfaces; no scattered speckles or dithering' }
    ]
  },
  detail: {
    label: '디테일 밀도', note: '작은 픽셀 칸에서는 얼굴과 꼭 남길 디테일을 먼저 읽을 수 있게 합니다.',
    options: [
      { id: 'minimal', label: '간결', note: '얼굴·옷·장비의 핵심 특징만', prompt: 'Minimal secondary detail, prioritizing identity and required features' },
      { id: 'standard', label: '기본', note: '작게 봐도 읽히는 특징 위주', prompt: 'Moderate readable detail sized to the logical grid' },
      { id: 'rich', label: '세밀', note: '칸이 허용하는 곳에만 작은 특징', prompt: 'Rich but legible detail only where the logical grid allows it; never shrink required features' }
    ]
  },
  mood: {
    label: '분위기', note: '표정과 명암 배치로 표현합니다. 팔레트와 조명 방향은 바꾸지 않습니다.',
    options: [
      { id: 'cozy', label: '포근', note: '편안한 표정과 부드러운 인상', prompt: 'A cozy, welcoming expression and rendering mood' },
      { id: 'lively', label: '경쾌', note: '생기 있는 표정과 명료한 인상', prompt: 'A lively, upbeat expression and rendering mood' },
      { id: 'calm', label: '차분', note: '절제된 표정과 정돈된 인상', prompt: 'A calm, restrained expression and rendering mood' },
      { id: 'somber', label: '음산', note: '무거운 표정과 긴장된 인상', prompt: 'A somber, ominous expression and rendering mood' },
      { id: 'eerie', label: '기묘', note: '낯설고 묘한 표정', prompt: 'An eerie, uncanny expression and rendering mood' }
    ]
  }
} as const

export type ArtStyleAxis = keyof typeof ART_STYLE_AXES
export const ART_STYLE_AXIS_IDS = Object.keys(ART_STYLE_AXES) as ArtStyleAxis[]
export type ArtStyleTraits = { [K in ArtStyleAxis]: (typeof ART_STYLE_AXES)[K]['options'][number]['id'] }
export type ArtStyleOverrides = Partial<ArtStyleTraits>

export const ART_STYLE_FAMILIES = [
  { id: 'classic', label: '클래식 게임풍', note: '콘솔 · RPG · 아케이드' },
  { id: 'character', label: '만화·캐릭터풍', note: '카툰 · 셀 애니 · 그래픽' },
  { id: 'clean', label: '간결한 픽셀풍', note: '아이콘 · 클린 · 소프트' },
  { id: 'volume', label: '재질·입체풍', note: '미니어처 · 회화 · 마모' }
] as const

interface ArtStylePreset {
  id: string
  family: (typeof ART_STYLE_FAMILIES)[number]['id']
  label: string
  note: string
  /** The rendering tradition only. Trait instructions are compiled once below. */
  prompt: string
  traits: ArtStyleTraits
}

export const ART_STYLES = [
  { id: 'console', family: 'classic', label: '초기 콘솔', note: '큰 색 덩어리 · 핵심 특징만', prompt: 'Early console pixel art', traits: { shape: 'balanced', shading: 'simple', surface: 'smooth', detail: 'minimal', mood: 'lively' } },
  { id: 'classic-rpg', family: 'classic', label: '16비트 RPG', note: '정돈된 픽셀 · 읽히는 재질', prompt: 'Classic 16-bit RPG pixel art', traits: { shape: 'balanced', shading: 'stepped', surface: 'material', detail: 'standard', mood: 'calm' } },
  { id: 'arcade', family: 'classic', label: '아케이드', note: '강한 면 분할 · 또렷한 형태', prompt: 'Arcade sprite pixel art', traits: { shape: 'angular', shading: 'cel', surface: 'material', detail: 'standard', mood: 'lively' } },
  { id: 'rounded-cartoon', family: 'character', label: '둥근 카툰', note: '둥근 인상 · 단순한 표정', prompt: 'Cartoon pixel art', traits: { shape: 'round', shading: 'simple', surface: 'smooth', detail: 'minimal', mood: 'cozy' } },
  { id: 'cel-anime', family: 'character', label: '셀 애니', note: '정돈된 얼굴 · 뚜렷한 그림자', prompt: 'Cel-animation pixel art', traits: { shape: 'balanced', shading: 'cel', surface: 'smooth', detail: 'standard', mood: 'lively' } },
  { id: 'graphic-poster', family: 'character', label: '그래픽 포스터', note: '대담한 면 · 각진 명암 덩어리', prompt: 'Graphic poster pixel art', traits: { shape: 'angular', shading: 'cel', surface: 'smooth', detail: 'minimal', mood: 'calm' } },
  { id: 'icon-minimal', family: 'clean', label: '아이콘 미니멀', note: '필수 특징만 · 매우 적은 세부', prompt: 'Minimal icon-like pixel art', traits: { shape: 'balanced', shading: 'simple', surface: 'smooth', detail: 'minimal', mood: 'calm' } },
  { id: 'clean-pixel', family: 'clean', label: '클린 픽셀', note: '명료한 경계 · 잡음 없는 면', prompt: 'Clean contemporary pixel art', traits: { shape: 'balanced', shading: 'cel', surface: 'smooth', detail: 'standard', mood: 'calm' } },
  { id: 'soft-pixel', family: 'clean', label: '소프트 픽셀', note: '완만한 단계 명암 · 선명한 픽셀', prompt: 'Softly modeled pixel art with crisp pixel steps, never blur or antialiasing', traits: { shape: 'round', shading: 'stepped', surface: 'smooth', detail: 'standard', mood: 'cozy' } },
  { id: 'miniature', family: 'volume', label: '미니어처', note: '작은 입체물 같은 부피감', prompt: 'Miniature-like volumetric pixel art', traits: { shape: 'round', shading: 'stepped', surface: 'material', detail: 'standard', mood: 'calm' } },
  { id: 'painterly', family: 'volume', label: '픽셀 페인터리', note: '색 덩어리를 쌓은 재질과 명암', prompt: 'Painterly pixel art built from discrete connected colour clusters, never brush blur', traits: { shape: 'balanced', shading: 'stepped', surface: 'material', detail: 'rich', mood: 'calm' } },
  { id: 'rough-retro', family: 'volume', label: '거친 레트로', note: '큰 마모 흔적 · 디더링 없음', prompt: 'Retro pixel art', traits: { shape: 'angular', shading: 'stepped', surface: 'worn', detail: 'standard', mood: 'somber' } }
] as const satisfies readonly ArtStylePreset[]

export type ArtStylePresetId = (typeof ART_STYLES)[number]['id']
/** Keep old IDs without rewriting saved specs and invalidating their request hashes. */
export type ArtStyleId = ArtStylePresetId | 'cute-sd' | 'toon' | 'dark-fantasy'
export const ART_STYLE_IDS: readonly ArtStyleId[] = [...ART_STYLES.map((s) => s.id), 'cute-sd', 'toon', 'dark-fantasy']
const LEGACY: Record<'cute-sd' | 'toon' | 'dark-fantasy', { preset: ArtStylePresetId; traits: ArtStyleOverrides }> = {
  'cute-sd': { preset: 'rounded-cartoon', traits: {} },
  toon: { preset: 'cel-anime', traits: { shape: 'round' } },
  'dark-fantasy': { preset: 'classic-rpg', traits: { shape: 'angular', surface: 'worn', mood: 'somber' } }
}

export function resolveArtStyle(id: ArtStyleId | null | undefined) {
  if (id == null) return null
  const legacy = id in LEGACY ? LEGACY[id as keyof typeof LEGACY] : undefined
  const preset = ART_STYLES.find((s) => s.id === (legacy?.preset ?? id))
  if (preset === undefined) return null
  const traits: ArtStyleTraits = { ...preset.traits, ...legacy?.traits }
  return { preset, traits }
}

/** Same compiler for the visible preview and requests; one instruction per axis. */
export function artStylePrompt(id: ArtStyleId | null | undefined, stage: 'design' | 'direction' = 'design'): string | null {
  const resolved = resolveArtStyle(id)
  if (resolved === null) return null
  const phrases = ART_STYLE_AXIS_IDS.map((axis) => ART_STYLE_AXES[axis].options.find((o) => o.id === resolved.traits[axis])?.prompt)
  const lock = stage === 'direction' ? ' Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.' : ''
  return `STYLE CONCEPT: ${resolved.preset.prompt}. ${phrases.join('. ')}. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood.${lock}`
}
