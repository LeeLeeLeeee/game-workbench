"""Index generated originals by content without breaking existing input paths."""
from collections import defaultdict
import hashlib
import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CURRENT = '2026-11-08-claude-image-redraw'
groups = defaultdict(list)
for prompt in sorted(ROOT.rglob('*.prompt.txt')):
    image = prompt.with_name(prompt.name.removesuffix('.prompt.txt') + '.png')
    if image.is_file():
        groups[hashlib.sha256(image.read_bytes()).hexdigest()].append(image)

records = []
for sha, copies in groups.items():
    image = next((p for p in copies if CURRENT in p.parts), copies[0])
    relative = image.relative_to(ROOT).as_posix()
    latest = CURRENT in image.parts
    character = '좀비' if 'zombie_sheet' in image.parts else '늑대인간'
    motion = image.stem.replace('-v1', '')
    title = {'idle': '대기 · 네 자세', 'walk': '걷기 참고 · 네 자세',
             'attack': '공격 참고 · 네 자세', 'anchor': '기준 자세',
             'raw': '동작 생성 시트', 'keyposes': '걷기 핵심 자세'}.get(motion, motion)
    if latest:
        experiment = '이번 비교에 사용하는 원본'
    elif 'method-1' in image.parts:
        experiment = '1차 · 전체 동작 시트 생성'
    elif 'method-2' in image.parts:
        experiment = '1차 · 핵심 자세 생성'
    elif 'method-3' in image.parts:
        experiment = '1차 · 기준 자세를 먼저 생성'
    else:
        experiment = '2차 · 관절과 핵심 자세 비교'
    records.append({'sha256': sha, 'file': relative, 'character': character,
                    'title': title, 'experiment': experiment, 'current': latest,
                    'prompt': relative.removesuffix('.png') + '.prompt.txt',
                    'metadata': relative.removesuffix('.png') + '.json',
                    'copies': [p.relative_to(ROOT).as_posix() for p in copies]})

records.sort(key=lambda item: (not item['current'], item['character'], item['file']))
(ROOT / 'image-catalog.json').write_text(json.dumps({
    'scope': 'animation-lab generated PNG originals with prompt sidecars',
    'organization': 'content-deduplicated catalogue; existing files preserved in place',
    'archivePolicy': 'User selected: keep originals and archive previous results. Preserve existing paths and group older experiments in the archive view.',
    'uniqueOriginals': len(records), 'originalFileCopies': sum(len(r['copies']) for r in records),
    'images': records,
}, ensure_ascii=False, indent=2) + '\n')

def cards(current):
    result = []
    for record in records:
        if record['current'] != current:
            continue
        r = {key: html.escape(str(value), quote=True) for key, value in record.items()}
        result.append(f'''<article data-character="{r['character']}">
<a class="picture" href="{r['file']}"><img src="{r['file']}" loading="lazy" alt="{r['character']} {r['title']} 생성 원본"></a>
<div class="info"><small>{r['experiment']} · {r['character']}</small><h3>{r['title']}</h3>
<div class="links"><a href="{r['file']}">원본 PNG</a><a href="{r['prompt']}">요청문</a><a href="{r['metadata']}">생성 기록</a></div>
<p class="hash">{record['sha256'][:12]} · 같은 파일 {len(record['copies'])}개를 한 장으로 표시</p></div></article>''')
    return '\n'.join(result)

page = '''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sprite Lab · 이미지 보관함</title><style>
*{box-sizing:border-box}body{margin:0;background:#121417;color:#ebedf0;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:1160px;margin:auto;padding:32px 24px 60px}h1{font-size:26px;letter-spacing:-1px;margin:3px 0 8px}h2{font-size:18px;margin:28px 0 12px}h3{font-size:16px;margin:5px 0 10px}p{color:#a5aab4;margin:6px 0}a{color:#9ac9ff;text-decoration:none}a:hover{text-decoration:underline}.eyebrow{font-size:12px;color:#92b8eb;letter-spacing:1px}.notice{padding:14px 18px;background:#1d2633;border:1px solid #35465e;border-radius:10px;margin:22px 0}.notice a{display:inline-block;font-weight:600;margin-top:7px}.filters{display:flex;gap:7px;margin:18px 0}.filters button{border:1px solid #3b414b;background:transparent;color:#b8bec9;padding:6px 13px;border-radius:7px;font:inherit;cursor:pointer}.filters button[aria-pressed=true]{background:#2c3e59;color:white;border-color:#6086b7}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}article{border:1px solid #30353c;border-radius:10px;overflow:hidden;background:#1b1e23;min-width:0}article[hidden]{display:none}.picture{display:block;height:225px;background-color:#24272d;background-image:linear-gradient(45deg,#2e3239 25%,transparent 25%),linear-gradient(-45deg,#2e3239 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#2e3239 75%),linear-gradient(-45deg,transparent 75%,#2e3239 75%);background-size:24px 24px;background-position:0 0,0 12px,12px -12px,-12px 0}.picture img{width:100%;height:100%;object-fit:contain;padding:10px}.info{padding:13px 15px}small{color:#9aabc0;font-size:11px}.links{display:flex;gap:14px;font-size:12px}.hash{font-size:10px;margin-top:12px;color:#818b99}summary{font-size:17px;font-weight:600;cursor:pointer;padding:16px 0}details{border-top:1px solid #30353c;margin-top:24px}.history{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.history a{display:block;padding:13px 16px;background:#1b1e23;border:1px solid #30353c;border-radius:8px}.history span{display:block;font-size:12px;color:#9ca5b2;margin-top:4px}footer{margin-top:30px;color:#858d9a;font-size:12px}@media(max-width:800px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){main{padding:22px 15px}.grid,.history{grid-template-columns:1fr}}
</style><main><div class="eyebrow">SPRITE LAB / IMAGE ARCHIVE</div><h1>생성 이미지와 제작 결과</h1>
<p>이번에 사용할 원본을 먼저 보고, 이전 실험은 아래에서 펼쳐 봅니다. 같은 이미지의 복사본은 하나로 묶었습니다.</p>
<div class="notice">최신 비교 · 같은 늑대인간 원본 → 이전 Sol / Sonnet 5.5 / Opus 5.5<br><a href="2026-11-08-claude-image-redraw/comparison.html">원본과 픽셀 변환 결과 비교하기 →</a></div>
<nav class="filters" aria-label="캐릭터 필터"><button type="button" aria-pressed="true" data-filter="all">전체</button><button type="button" aria-pressed="false" data-filter="늑대인간">늑대인간</button><button type="button" aria-pressed="false" data-filter="좀비">좀비</button></nav>
<h2>현재 사용 원본 · 3장</h2><div class="grid">CURRENT_CARDS</div>
<details><summary>보관한 이전 원본 · OLD_COUNT장</summary><div class="grid">OLD_CARDS</div></details>
<details><summary>보관한 제작 결과 · 4개 실험</summary><div class="history">
<a href="2026-11-08-sol-image-redraw/preview.html">Sol · 원본 이미지 재제작<span>이전 결과 · 11색 팔레트와 픽셀 수정 적용</span></a>
<a href="2026-11-08-keyposes-v2/preview.html">Terra · 핵심 자세 2차<span>대기 / 걷기 / 공격 제작 결과</span></a>
<a href="2026-11-08-rig-vs-keyposes/comparison.html">관절 제어와 핵심 자세<span>늑대인간 걷기 제작 방식 비교</span></a>
<a href="2026-11-07-character-motion/comparison.html">첫 세 가지 방식 비교<span>좀비 / 늑대인간 · 전체 시트와 핵심 자세</span></a>
</div></details><footer>CATALOG_COUNT개 생성 원본 · 이미지와 요청문, 생성 기록은 기존 경로에 보존했습니다. 등록 에셋과 실험 결과는 별개입니다. <a href="image-catalog.json">원본 파일 목록</a></footer></main>
<script>document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));document.querySelectorAll('[data-character]').forEach(card=>card.hidden=button.dataset.filter!=='all'&&card.dataset.character!==button.dataset.filter)}));</script></html>'''
page = page.replace('CURRENT_CARDS', cards(True)).replace('OLD_CARDS', cards(False))
page = page.replace('OLD_COUNT', str(sum(not r['current'] for r in records)))
page = page.replace('CATALOG_COUNT', str(len(records)))
(ROOT / 'index.html').write_text(page)
