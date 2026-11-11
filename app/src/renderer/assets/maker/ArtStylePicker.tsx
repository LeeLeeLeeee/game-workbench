import { useId, useState } from 'react'
import {
  ART_STYLES, ART_STYLE_FAMILIES,
  artStylePrompt, resolveArtStyle, type ArtStyleId, type ArtStylePresetId
} from '../../../shared/maker/artStyles'

const THUMBNAILS: Record<ArtStylePresetId, string> = {
  console: new URL('./art-styles/console.png', import.meta.url).href,
  'classic-rpg': new URL('./art-styles/classic-rpg.png', import.meta.url).href,
  arcade: new URL('./art-styles/arcade.png', import.meta.url).href,
  'rounded-cartoon': new URL('./art-styles/rounded-cartoon.png', import.meta.url).href,
  'cel-anime': new URL('./art-styles/cel-anime.png', import.meta.url).href,
  'graphic-poster': new URL('./art-styles/graphic-poster.png', import.meta.url).href,
  'icon-minimal': new URL('./art-styles/icon-minimal.png', import.meta.url).href,
  'clean-pixel': new URL('./art-styles/clean-pixel.png', import.meta.url).href,
  'soft-pixel': new URL('./art-styles/soft-pixel.png', import.meta.url).href,
  miniature: new URL('./art-styles/miniature.png', import.meta.url).href,
  painterly: new URL('./art-styles/painterly.png', import.meta.url).href,
  'rough-retro': new URL('./art-styles/rough-retro.png', import.meta.url).href
}

interface ArtStylePickerProps {
  value: ArtStyleId | null | undefined
  disabled: boolean
  onChange: (value: ArtStyleId | null) => void
  onSkeleton: () => void
  onPalette: () => void
}

export function ArtStylePicker({ value, disabled, onChange, onSkeleton, onPalette }: ArtStylePickerProps) {
  const id = useId()
  const resolved = resolveArtStyle(value)
  const [family, setFamily] = useState<(typeof ART_STYLE_FAMILIES)[number]['id']>(resolved?.preset.family ?? 'classic')
  const prompt = artStylePrompt(value)

  return (
    <fieldset disabled={disabled} className="mk-fieldset mk-art-style" aria-describedby={`${id}-note`}>
      <legend className="h-card">그림체 · 컨셉</legend>
      <p id={`${id}-note`} className="caption">
        선택한 그림체는 디자인과 8방향 생성 요청에 들어갑니다. 체형·색·외곽선은 기존 기준을 따릅니다.
        픽셀 단위 수정은 생성 후 손질 단계에서 진행합니다.
      </p>
      <div className="mk-style-browser">
        <div className="mk-style-tree" role="group" aria-label="그림체 계열">
          <span className="eyebrow">그림체 계열</span>
          {ART_STYLE_FAMILIES.map((item) => (
            <button key={item.id} type="button" aria-pressed={family === item.id} onClick={() => setFamily(item.id)}>
              <span>{item.label}<span className="caption">3</span></span>
              <small>{item.note}</small>
              {resolved?.preset.family === item.id && <small className="mk-style-current">선택: {resolved.preset.label}</small>}
            </button>
          ))}
        </div>
        <div className="mk-style-catalog">
          <div className="mk-art-style-grid" role="group" aria-label="그림체 프리셋">
            {ART_STYLES.filter((style) => style.family === family).map((style) => (
              <label key={style.id} className="mk-art-style-card">
                <img src={THUMBNAILS[style.id]} alt="" width={192} height={192} />
                <span className="mk-art-style-choice">
                  <input type="radio" name={id} value={style.id} aria-label={style.label} checked={resolved?.preset.id === style.id} onChange={() => onChange(style.id)} />
                  <span>{style.label}</span>
                </span>
                <span className="caption">{style.note}</span>
              </label>
            ))}
          </div>
          <p className="caption">같은 여행자·자세·색 구성을 요청한 그림체 비교용 예시입니다.</p>
        </div>
      </div>
      <label className="mk-art-style-none">
        <input type="radio" name={id} value="" checked={value == null} onChange={() => onChange(null)} />
        스타일 지정 안 함
      </label>

      {resolved !== null && (
        <>
          <details className="mk-style-details">
            <summary>예시 이미지 확대 <span className="caption">선택한 프리셋의 전신 · 얼굴 · 옷</span></summary>
            <div className="mk-style-inspect">
              <figure><img className="mk-style-whole" src={THUMBNAILS[resolved.preset.id]} alt={`${resolved.preset.label} 전신 예시`} /><figcaption>전신</figcaption></figure>
              <figure><div className="mk-style-crop"><img src={THUMBNAILS[resolved.preset.id]} alt={`${resolved.preset.label} 얼굴 확대`} /></div><figcaption>얼굴 · 픽셀 경계</figcaption></figure>
              <figure><div className="mk-style-crop mk-style-crop-cloth"><img src={THUMBNAILS[resolved.preset.id]} alt={`${resolved.preset.label} 옷 표면 확대`} /></div><figcaption>옷 · 명암과 표면</figcaption></figure>
              <p className="caption">생성된 고해상도 예시의 일부를 확대한 이미지입니다. 실제 게임 픽셀 크기는 아래 논리 격자로 정합니다.</p>
            </div>
          </details>
        </>
      )}

      <div className="mk-style-links">
        <span className="caption">함께 정하면 좋은 기준</span>
        <button type="button" onClick={onSkeleton}>귀여운 SD → 뼈대에서 체형 정하기</button>
        <button type="button" onClick={onPalette}>휴대용 게임기 색감 → 팔레트 정하기</button>
        <span className="caption">설정 위치로 이동합니다. 선택값을 자동으로 바꾸지 않습니다.</span>
      </div>
      <details className="mk-style-details mk-art-style-prompt">
        <summary>요청문에 들어갈 컨셉 <span className="caption">선택한 그림체의 실제 문장</span></summary>
        {prompt === null ? <p className="caption">별도 스타일 문장을 추가하지 않습니다.</p> : <p className="mono" aria-label="컨셉 프롬프트">{prompt}</p>}
      </details>
    </fieldset>
  )
}
