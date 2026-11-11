"""Build a local source / Sol / Sonnet / Opus pose comparison."""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent
MOTIONS = ['idle', 'walk', 'attack']
data = {}
for motion in MOTIONS:
    source = Image.open(ROOT / 'references' / f'{motion}-v1.png').convert('RGBA')
    folder = ROOT / 'manager' / 'sources' / motion
    folder.mkdir(parents=True, exist_ok=True)
    source_frames = []
    source_sizes = []
    for index, box in enumerate([(0, 0, 670, 586), (670, 0, 1341, 586),
                                 (0, 586, 670, 1173), (670, 586, 1341, 1173)]):
        target = folder / f'{index:02}.png'
        source.crop(box).save(target)
        source_frames.append(target.relative_to(ROOT).as_posix())
        source_sizes.append([box[2] - box[0], box[3] - box[1]])
    data[motion] = {'source': {'frames': source_frames, 'sizes': source_sizes,
                             'image': f'references/{motion}-v1.png',
                             'note': '생성 원본의 네 컷 · 원본 색상 그대로'}}
    sol = ROOT.parent / '2026-11-08-sol-image-redraw' / motion / 'keyposes.png'
    if sol.exists():
        strip = Image.open(sol).convert('RGBA')
        sol_folder = ROOT / 'manager' / 'sol' / motion
        sol_folder.mkdir(parents=True, exist_ok=True)
        frames = []
        for index in range(4):
            target = sol_folder / f'{index:02}.png'
            strip.crop((index * 96, 0, (index + 1) * 96, 84)).save(target)
            frames.append(target.relative_to(ROOT).as_posix())
        data[motion]['sol'] = {'frames': frames, 'size': [96, 84],
                              'aseprite': f'../2026-11-08-sol-image-redraw/{motion}/keyposes.aseprite',
                              'note': '이전 제작 · 기존 11색 팔레트 적용'}
    for name in ['sonnet', 'opus']:
        target = ROOT / name / motion / 'sheet.png'
        aseprite = ROOT / name / motion / 'draft.aseprite'
        if not target.exists() or not aseprite.exists():
            data[motion][name] = {'frames': [], 'note': '제작 중'}
            continue
        strip = Image.open(target)
        width, height = strip.width // 4, strip.height
        frames = []
        folder = ROOT / 'manager' / name / motion
        folder.mkdir(parents=True, exist_ok=True)
        for index in range(4):
            image = strip.crop((index * width, 0, (index + 1) * width, height))
            path = folder / f'{index:02}.png'
            image.save(path)
            frames.append(path.relative_to(ROOT).as_posix())
        colors = {p[:3] for p in strip.convert('RGBA').getdata() if p[3] > 0}
        data[motion][name] = {'frames': frames, 'size': [width, height],
                             'aseprite': aseprite.relative_to(ROOT).as_posix(),
                             'note': f'원본 색 추출 · 이 시트의 실제 사용 색 {len(colors)}개'}

page = '''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>늑대인간 · 원본과 픽셀 변환 비교</title><style>
*{box-sizing:border-box}body{margin:0;background:#121417;color:#e6eaf0;font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:1380px;margin:auto;padding:26px 24px 45px}a{color:#9bcaff;text-decoration:none}a:hover{text-decoration:underline}.back{font-size:12px}h1{font-size:25px;letter-spacing:-.7px;margin:12px 0 7px}p{color:#a5afbd;margin:5px 0}.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:20px 0 14px}.motions{display:flex;gap:4px;margin-right:auto}button{font:inherit;color:#bcc7d6;background:#1e232b;border:1px solid #3a4657;border-radius:7px;padding:6px 12px;cursor:pointer;white-space:nowrap}button[aria-pressed=true]{background:#334c70;border-color:#6f99d1;color:white}button:hover{border-color:#8aafd9}.counter{font-variant-numeric:tabular-nums;min-width:47px;text-align:center;color:#d3dce9}input[type=range]{width:110px;accent-color:#9ac4ff}.cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.card{min-width:0;background:#1a1e25;border:1px solid #303947;border-radius:10px;overflow:hidden}.card header{padding:13px 15px 11px;display:flex;align-items:baseline;justify-content:space-between;gap:7px}.card h2{font-size:15px;margin:0}.size{font-size:11px;color:#9cacc2;white-space:nowrap}.stage{height:310px;display:flex;align-items:center;justify-content:center;background:#292e36;overflow:hidden}.stage canvas{width:100%;height:100%;object-fit:contain;image-rendering:pixelated}#source-canvas{image-rendering:auto}.stage.light{background:#e7e6df}.caption{font-size:11px;color:#a1b1c6;padding:11px 15px;min-height:58px}.links{display:flex;gap:12px;padding:0 15px 13px;font-size:12px}.warning{padding:12px 15px;border-left:3px solid #8d7650;background:#242322;color:#c6bca9;font-size:12px;margin-top:18px}.review{padding:15px 18px;background:#1a212c;border:1px solid #354257;border-radius:9px;margin-top:18px}.review strong{color:#e5ecf8}.review p{font-size:13px;margin-top:7px}.review a{font-size:12px}.strip{margin-top:24px}summary{cursor:pointer;color:#aabdd8}.fullsheets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}.fullsheets img{width:100%;background:#272c34;border-radius:7px}.fullsheets figcaption{font-size:12px;color:#a5b3c5;margin-bottom:7px}figure{margin:0}footer{margin-top:20px;color:#7e8b9d;font-size:11px}@media(max-width:1000px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.stage{height:290px}}@media(max-width:550px){main{padding:18px 13px}.cards{gap:8px}.card header{display:block;padding:10px}.caption,.links{padding:9px}.stage{height:210px}.fullsheets{grid-template-columns:1fr}}
</style><main><a class="back" href="../index.html">← 생성 이미지 보관함</a><h1>원본이 얼마나 유지됐을까?</h1><p>같은 생성 이미지 → 이전 Sol 결과 / Sonnet 5.5 / Opus 5.5. 네 화면을 함께 반복 재생합니다. 프레임당 200ms · 한 바퀴 0.8초.</p>
<div class="toolbar"><nav class="motions" aria-label="동작"><button data-motion="idle" aria-pressed="true">대기</button><button data-motion="walk" aria-pressed="false">걷기 참고</button><button data-motion="attack" aria-pressed="false">공격 참고</button></nav>
<button id="prev" aria-label="이전 자세">←</button><span class="counter" id="counter">1 / 4</span><button id="next" aria-label="다음 자세">→</button><input id="frame" type="range" min="0" max="3" value="0" aria-label="자세 번호"><button id="play" aria-pressed="true">일시정지</button><button id="background" aria-pressed="false">밝은 배경</button></div>
<div class="cards">CARDS</div>
<div class="warning">이번 결과는 생성 원본의 네 자세를 픽셀로 옮기는 실험입니다. 걷기 원본은 비슷한 지지 다리 자세를 반복하므로, 네 컷을 이어 보는 것은 완성된 보행 주기 검증과 다릅니다. 이전 Sol은 기존 11색 팔레트, 이번 두 모델은 원본에서 추출한 최대 48색을 사용했습니다. 모델 외에 팔레트와 변환 과정도 달라진 비교입니다. 표시 크기는 화면에 맞춘 크기이며, 각 카드의 수치는 실제 프레임 해상도입니다.</div>
<div class="review" id="review"><strong>관리자 검수</strong><p>REVIEW_TEXT</p><a href="manager-review.md">비교 기록</a> · <a href="manager-verification.json">Aseprite 내보내기 검사</a></div>
<details class="strip"><summary>생성 원본 전체 시트 보기</summary><div class="fullsheets">SOURCES</div></details><footer>같은 원본 PNG 사용 · 등록 에셋에 반영하지 않은 비교용 결과</footer></main>
<script>
const data=DATA;let motion='idle',frame=0,playing=true,timer=null,light=false;
const names=['source','sol','sonnet','opus'];const cache=new Map();let renderId=0;
async function load(src){if(!cache.has(src)){cache.set(src,new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=src}))}return cache.get(src)}
async function render(){
    const own=++renderId,currentMotion=motion,currentFrame=frame;
    const items=names.map(name=>data[currentMotion][name]);
    const images=await Promise.all(items.map(item=>item.frames.length?load(item.frames[currentFrame]).catch(()=>null):null));
    if(own!==renderId)return;
    document.getElementById('counter').textContent=`${currentFrame+1} / 4`;
    document.getElementById('frame').value=currentFrame;
    document.querySelectorAll('[data-motion]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.motion===currentMotion)));
    names.forEach((name,index)=>{
        const item=items[index],im=images[index];
        const canvas=document.getElementById(name+'-canvas'),ctx=canvas.getContext('2d');
        canvas.width=384;canvas.height=336;
        const size=item.sizes?item.sizes[currentFrame]:item.size;
        document.getElementById(name+'-size').textContent=size?size.join(' × '):'';
        document.getElementById(name+'-caption').textContent=item.note;
        const link=document.getElementById(name+'-link');
        link.hidden=!item.aseprite&&!item.image;link.href=item.aseprite||item.image||'#';
        if(!im){ctx.fillStyle='#f1a5a5';ctx.font='15px sans-serif';ctx.fillText(item.frames.length?'이미지를 불러오지 못했습니다':'제작 중',24,160);return}
        ctx.imageSmoothingEnabled=name==='source';
        const scale=Math.min(368/im.width,320/im.height);
        ctx.drawImage(im,(384-im.width*scale)/2,(336-im.height*scale)/2,im.width*scale,im.height*scale);
    });
}
function setPlaying(value){
    playing=value;clearInterval(timer);timer=null;
    const button=document.getElementById('play');
    button.setAttribute('aria-pressed',String(playing));button.textContent=playing?'일시정지':'재생';
    if(playing)timer=setInterval(()=>{frame=(frame+1)%4;render()},200);
}
function selectFrame(value){setPlaying(false);frame=value;render()}
document.querySelectorAll('[data-motion]').forEach(b=>b.addEventListener('click',()=>{motion=b.dataset.motion;frame=0;render();setPlaying(playing)}));
document.getElementById('prev').onclick=()=>selectFrame((frame+3)%4);
document.getElementById('next').onclick=()=>selectFrame((frame+1)%4);
document.getElementById('frame').oninput=e=>selectFrame(Number(e.target.value));
document.getElementById('play').onclick=()=>setPlaying(!playing);
document.getElementById('background').onclick=e=>{light=!light;e.target.setAttribute('aria-pressed',String(light));e.target.textContent=light?'어두운 배경':'밝은 배경';document.querySelectorAll('.stage').forEach(s=>s.classList.toggle('light',light))};
async function start(){await Promise.allSettled(Object.values(data).flatMap(m=>names.flatMap(name=>m[name].frames)).map(load));await render();setPlaying(playing)}
start();
</script></html>'''
titles = {'source': '생성 원본', 'sol': 'Sol · 이전 결과',
          'sonnet': 'Sonnet 5.5', 'opus': 'Opus 5.5'}
cards = []
for name, title in titles.items():
    label = '전체 원본 PNG' if name == 'source' else '.aseprite 파일'
    cards.append(f'''<article class="card"><header><h2>{title}</h2><span class="size" id="{name}-size"></span></header><div class="stage"><canvas id="{name}-canvas" aria-label="{title} 현재 자세"></canvas></div><div class="caption" id="{name}-caption"></div><div class="links"><a id="{name}-link" href="#">{label}</a></div></article>''')
sources = ''.join(f'<figure><figcaption>{label} · 원본</figcaption><a href="references/{motion}-v1.png"><img src="references/{motion}-v1.png" alt="{label} 원본 네 컷" loading="lazy"></a></figure>'
                  for motion, label in [('idle', '대기'), ('walk', '걷기'), ('attack', '공격')])
review_file = ROOT / 'manager-review-summary.txt'
review = review_file.read_text().strip() if review_file.exists() else '두 모델이 제작 중입니다. 실제 Aseprite 내보내기를 확인한 뒤 얼굴·색감·손·다리 굵기를 원본과 대조합니다.'
import html
page = page.replace('CARDS', '\n'.join(cards)).replace('SOURCES', sources)
page = page.replace('REVIEW_TEXT', html.escape(review)).replace('DATA', json.dumps(data, ensure_ascii=False))
(ROOT / 'comparison.html').write_text(page)
(ROOT / 'comparison-data.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
