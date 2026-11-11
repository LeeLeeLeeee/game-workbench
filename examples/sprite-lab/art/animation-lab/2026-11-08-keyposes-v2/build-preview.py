"""Build a self-contained controller around the actual Aseprite-exported sheets."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
motions = []
for key, title in [('idle', '서 있기'), ('walk', '걷기'), ('attack', '공격하기')]:
    request = json.loads((HERE / key / 'request.json').read_text())
    result = json.loads((HERE / key / 'result.json').read_text())
    durations = result['durations']
    motions.append(dict(key=key, title=title, durations=durations, loop=request['loop']))

html = '''<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>늑대인간 · 핵심 자세 v2</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#111417;color:#e9edf0;font:14px/1.5 system-ui,sans-serif}main{max-width:1200px;margin:auto;padding:24px}h1{font-size:24px;letter-spacing:-.7px;margin:3px 0 8px}h2{font-size:16px;margin:0}p{color:#acb5bd;margin:4px 0 12px}.eyebrow{font-size:11px;color:#95bc9c;letter-spacing:.1em}.toolbar,.controls,.meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap}button,select,a.file{border:1px solid #3b4248;border-radius:6px;background:#252b30;color:#e9edf0;font:inherit;font-size:12px;padding:5px 9px;cursor:pointer;text-decoration:none}button[aria-pressed=true]{border-color:#8fbf9d;background:#314839}select{padding-right:24px}label{font-size:12px;color:#adb7c0}.toolbar{margin:16px 0}button:hover,a.file:hover{background:#374047}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.card{background:#1b2025;border:1px solid #343b41;border-radius:10px;overflow:hidden}.card header{padding:12px 14px 8px;display:flex;justify-content:space-between;align-items:center}.tag{font-size:11px;color:#a6b2ba}.stage{height:266px;display:flex;align-items:center;justify-content:center;background:var(--stage,#272e35)}canvas,img{image-rendering:pixelated}canvas{width:288px;height:252px;max-width:100%;object-fit:contain}.controls{padding:10px 12px 6px}.frame-number{margin-left:auto;font:11px ui-monospace,monospace;color:#bbc5ce}.scrub{display:block;width:calc(100% - 24px);margin:3px 12px 10px;accent-color:#a8cfae}.native{padding:8px 12px;border-top:1px solid #343b41;display:flex;align-items:center;justify-content:space-between;gap:8px}.native canvas{width:96px;height:84px;background:var(--stage,#272e35)}.files{display:flex;gap:5px;flex-wrap:wrap;max-width:180px}.files a{font-size:11px}.refs{display:flex;gap:14px;align-items:center;margin:18px 0;padding:12px;border:1px solid #343b41;border-radius:8px}.refs img{width:96px;height:84px;background:var(--stage,#272e35)}.refs figure{margin:0;text-align:center}.refs figcaption{font-size:11px;color:#a6b2ba}.refs p{font-size:12px;max-width:560px;margin:0}details{border-top:1px solid #343b41;padding:13px 0;margin-top:12px}summary{cursor:pointer;font-weight:600}.sheets{display:grid;gap:14px;margin-top:16px}.sheets img{max-width:100%;height:auto;background:var(--stage,#272e35)}.sheets h3{font-size:13px;margin:6px 0}.reference-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}.reference-grid img{width:100%;background:var(--stage,#272e35)}.note{font-size:12px;color:#adb7c0}a{color:#a8cfb5}input{min-width:0}footer{font-size:12px;color:#8d9aa6;margin-top:22px}@media(max-width:950px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.reference-grid{grid-template-columns:1fr 1fr}}@media(max-width:620px){main{padding:14px}.grid,.reference-grid{grid-template-columns:1fr}.refs{flex-wrap:wrap}h1{font-size:21px}}
</style>
<main><div class="eyebrow">SPRITE LAB / KEY POSES V2</div><h1>늑대인간 · 서 있기, 걷기, 공격하기</h1>
<p>핵심 자세를 그리고 사이를 채웠습니다. 원본과 손·관절 연결·양다리 부피를 비교한 새 작업본입니다.</p>
<div class="toolbar"><button id="all-play">모두 재생</button><button id="all-pause">모두 정지</button><label>속도 <select id="speed"><option value="1">1×</option><option value="0.5">0.5×</option><option value="0.25">0.25×</option></select></label><span style="flex:1"></span><button data-bg="#272e35" aria-pressed="true">어두운 배경</button><button data-bg="#e5e2d9" aria-pressed="false">밝은 배경</button></div>
<div class="grid" id="motions"></div>
<div class="refs"><figure><img src="shared/original.png" alt="등록 원본"><figcaption>등록 원본 · 보존</figcaption></figure><figure><img src="shared/base.png" alt="손을 수정한 대기 기준"><figcaption>이번 작업의 대기 기준</figcaption></figure><p>큰 재생은 3배, 아래 작은 재생은 원본 크기(96×84)입니다. 공격은 한 번 재생한 뒤 마지막 자세에 멈춥니다. 프레임 막대로 손과 다리가 교차하는 순간을 확인할 수 있습니다.<br><a href="shared/before-after.png">손 수정 전후</a> · <a href="walk/manager-old-vs-new-keyposes.png">이전 B와 다리 비교</a> · <a href="manager-review.md">관리자 검수 기록</a></p></div>
<details><summary>전체 프레임과 부위 비교</summary><div class="sheets" id="sheets"></div><p class="note">원본과 같은 부위의 연결·윤곽·부피를 대조했습니다. 가림이나 원근 단축을 고정 픽셀 폭으로 판정하지 않습니다.</p></details>
<details><summary>생성된 핵심 자세 참고 이미지</summary><p class="note">image_gen으로 만든 동작 참고입니다. 캐릭터 외형의 기준은 등록 원본이며 생성 참고의 오류는 픽셀 작업에 그대로 옮기지 않았습니다.</p><div class="reference-grid" id="references"></div></details>
<footer>새 작업본 · 등록 전 재생 검토. 기존 등록 에셋과 이전 A/B 실험은 보존했습니다.</footer></main>
<script>
const specs=__SPECS__;
const items=[];let speed=1;
const root=document.querySelector('#motions');
for(const spec of specs){
 const card=document.createElement('section');card.className='card';card.id=spec.key;
 card.innerHTML=`<header><h2>${spec.title}</h2><span class="tag">${spec.durations.length}프레임 · ${spec.loop?'반복':'단발'}</span></header><div class="stage"><canvas width="96" height="84" aria-label="${spec.title} 확대 재생"></canvas></div><div class="controls"><button data-action="play">정지</button><button data-action="prev" aria-label="${spec.title} 이전 프레임">←</button><button data-action="next" aria-label="${spec.title} 다음 프레임">→</button><button data-action="restart">처음부터</button><output class="frame-number"></output></div><input class="scrub" aria-label="${spec.title} 프레임" type="range" min="0" max="${spec.durations.length-1}" value="0"><div class="native"><canvas width="96" height="84" aria-label="${spec.title} 원본 크기 재생"></canvas><div class="files"><a class="file" href="${spec.key}/draft.aseprite">Aseprite</a><a class="file" href="${spec.key}/sheet.png">PNG 시트</a><span class="tag">실제 크기 96×84</span></div></div>`;
 root.append(card);
 const image=new Image();image.src=`${spec.key}/sheet.png`;
 const item={...spec,image,card,frame:0,playing:true,elapsed:0,draws:0};items.push(item);
 function draw(){for(const canvas of card.querySelectorAll('canvas')){const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,96,84);if(image.complete&&image.naturalWidth)ctx.drawImage(image,item.frame*96,0,96,84,0,0,96,84)}card.querySelector('output').textContent=`${item.frame+1}/${spec.durations.length} · ${spec.durations[item.frame]}ms`;card.querySelector('.scrub').value=item.frame;card.querySelector('[data-action="play"]').textContent=item.playing?'정지':'재생';item.draws++}
 item.draw=draw;image.onload=draw;image.onerror=()=>{card.querySelector('output').textContent='시트를 불러오지 못함'};
 card.addEventListener('click',e=>{const action=e.target.dataset.action;if(!action)return;if(action==='play'){if(!item.playing&&item.frame===spec.durations.length-1&&!spec.loop)item.frame=0;item.playing=!item.playing}if(action==='restart'){item.frame=0;item.playing=true}if(action==='prev'||action==='next'){item.playing=false;item.frame=(item.frame+(action==='prev'?-1:1)+spec.durations.length)%spec.durations.length}item.elapsed=0;draw()});
 card.querySelector('.scrub').addEventListener('input',e=>{item.frame=Number(e.target.value);item.playing=false;item.elapsed=0;draw()});draw();
 const section=document.createElement('div');section.innerHTML=`<h3>${spec.title} · 전체 프레임</h3><img src="${spec.key}/sheet.png" alt="${spec.title} 전체 프레임"><h3>원본과 부위 대조</h3><img src="${spec.key}/manager-parts.png" alt="${spec.title} 손과 다리 비교">`;document.querySelector('#sheets').append(section);
 const ref=document.createElement('figure');ref.style.margin=0;ref.innerHTML=`<figcaption>${spec.title}</figcaption><a href="references/${spec.key}-v1.png"><img src="references/${spec.key}-v1.png" alt="${spec.title} 생성된 핵심 자세 참고"></a>`;document.querySelector('#references').append(ref);
}
document.querySelector('#speed').addEventListener('change',e=>{speed=Number(e.target.value)});
for(const action of ['play','pause'])document.querySelector(`#all-${action}`).onclick=()=>{for(const item of items){item.playing=action==='play';if(item.playing&&item.frame===item.durations.length-1&&!item.loop)item.frame=0;item.elapsed=0;item.draw()}};
for(const button of document.querySelectorAll('[data-bg]'))button.onclick=()=>{document.documentElement.style.setProperty('--stage',button.dataset.bg);for(const b of document.querySelectorAll('[data-bg]'))b.setAttribute('aria-pressed',String(b===button))};
let last=performance.now();function tick(now){const delta=Math.min(now-last,100);last=now;for(const item of items){if(!item.playing||!item.image.naturalWidth)continue;item.elapsed+=delta*speed;while(item.elapsed>=item.durations[item.frame]){item.elapsed-=item.durations[item.frame];if(item.frame===item.durations.length-1){if(!item.loop){item.playing=false;item.elapsed=0;item.draw();break}item.frame=0}else item.frame++;item.draw()}}requestAnimationFrame(tick)}requestAnimationFrame(tick);
window.previewState=()=>items.map(({key,frame,playing,draws,image,durations})=>({key,frame,playing,draws,loaded:!!image.naturalWidth,durations}));
</script></html>'''
(HERE / 'preview.html').write_text(html.replace('__SPECS__', json.dumps(motions, ensure_ascii=False)), encoding='utf-8')
print(HERE / 'preview.html')
