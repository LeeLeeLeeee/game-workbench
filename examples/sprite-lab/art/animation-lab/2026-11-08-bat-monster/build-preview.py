#!/usr/bin/env python3
"""동굴 박쥐 동작 검토 페이지(preview.html) 빌더. 표준 라이브러리만 씁니다.

    python3 build-preview.py [--result phase2-result.json] [--base base.png]
        [--clip idle=DIR --clip walk=DIR --clip attack=DIR] [--intent intent.json] [--out preview.html]

요청 폴더는 phase2-result.json 안의 경로(또는 요청 ID)에서 찾고, superseded.json이 있으면 새 요청을 따라갑니다.
동작마다 clip.py review 뒤의 최종 상태가 있어야 하며, 없으면 어떤 파일이 없는지 알리고 멈춥니다.
  request.json  motion, loop, frameCount, frameWidth, frameHeight
  result.json   durations(프레임별 ms), requestSha256 / pngSha256 / asepriteSha256
  sheet.png     Aseprite 내보내기 가로 시트 (frameWidth*frameCount x frameHeight)
  draft.aseprite
  있으면 사용: plan.md, import.json의 raw(생성 원본 시트) 또는 raw-v*.png
기준 그림은 --base, phase2-result.json의 base PNG, 04-touch/base.png 순서로 찾습니다.
의도 문구는 아래 INTENT 또는 intent.json({"walk": [["라벨", "다음 변화"], ...프레임 수만큼]})으로 바꿉니다.
"""
import argparse
import hashlib
import json
import os
import re
import struct
import sys
import zlib
from pathlib import Path
from urllib.parse import quote

M = Path(__file__).resolve().parent
MAKE = M.parents[1] / "make"
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MOTIONS = [("idle", "대기", True), ("walk", "비행", True), ("attack", "공격", False)]  # id, 이름, 기대 반복 여부

# 프레임별 [목적 라벨(짧게), 다음 프레임까지의 변화]. 실제 그림과 다르면 intent.json으로 덮어씁니다.
INTENT = {
    "idle": [
        ["날개 든 준비", "날개가 더 위로 올라감"],
        ["날개 상승", "날개가 가장 높이 펼쳐짐"],
        ["가장 높이 펼침", "수평으로 내려치기 시작"],
        ["수평 내려치기", "날개가 가장 낮게 펼쳐짐"],
        ["가장 낮게 펼침", "낮게 접히기 시작"],
        ["낮게 접음", "접힌 날개가 풀리며 회복"],
        ["접음·회복", "반쯤 열리며 위로 올라감"],
        ["반쯤 펴며 상승", "1번 준비 자세로 이어짐(반복)"],
    ],
    "walk": [
        ["위로 든 준비", "더 넓게 수평으로 펼쳐짐"],
        ["넓게 수평 펼침", "강하게 내려치며 몸이 앞으로 기욺"],
        ["강한 내려치기·앞 기움", "날개가 가장 낮게 펼쳐짐"],
        ["가장 낮게 펼침", "날개를 접기 시작"],
        ["접기 시작", "가장 많이 접으며 위로 올림"],
        ["가장 접은 상승", "날개가 다시 열리기 시작"],
        ["다시 펼침", "높이 든 반쯤 준비 자세로"],
        ["높이 든 반준비", "1번 준비 자세로 이어짐(반복)"],
    ],
    "attack": [
        ["날개 든 준비", "날개를 뒤로 당기고 머리를 숙임"],
        ["날개 당김·머리 숙임", "급강하 시작, 입이 열리기 시작"],
        ["급강하 시작·입 열림", "앞·아래로 더 내려가며 입 크게 벌림"],
        ["급강하·입 벌림", "가장 멀고 낮은 곳에서 물기"],
        ["가장 낮은 물기 타격", "날개를 넓게 펴 제동"],
        ["날개 펴 제동", "속도를 줄이며 자세 회복"],
        ["회복", "준비 자세로 정리"],
        ["준비 유지", "마지막 자세 유지"],
    ],
}


def fail(message):
    sys.exit(f"build-preview: {message}")


def read(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        fail(f"{path}을 읽지 못했습니다: {error}")


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def pairs(node, keys=()):
    """JSON 안의 모든 문자열을 (키 경로, 문자열)로 훑는다."""
    if isinstance(node, str):
        yield keys, node
    elif isinstance(node, dict):
        for key, value in node.items():
            yield from pairs(value, keys + (str(key),))
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from pairs(value, keys + (str(i),))


def locate(text):
    """실제로 있는 경로만 돌려준다. 절대 경로 또는 이 폴더·현재 폴더 기준 상대 경로."""
    if not text or len(text) > 500:
        return None
    try:
        path = Path(text).expanduser()
        for candidate in ([path] if path.is_absolute() else [M / path, Path.cwd() / path]):
            if candidate.exists():
                return candidate.resolve()
    except (OSError, ValueError):
        return None
    return None


def png_head(path):
    with open(path, "rb") as file:
        head = file.read(33)
    if head[:8] != PNG_MAGIC:
        fail(f"PNG가 아닙니다: {path}")
    return struct.unpack(">IIBBBBB", head[16:29])  # w, h, depth, kind, compression, filter, interlace


def png_floor(path):
    """가장 아래 불투명 행의 아래 경계(y). 알파를 읽을 수 없는 PNG(8비트·비인터레이스 외)는 None."""
    w, h, depth, kind, _, _, interlace = png_head(path)
    data, palette_alpha, i = [], b"", 8
    raw_bytes = Path(path).read_bytes()
    while i < len(raw_bytes):
        size, tag = struct.unpack(">I4s", raw_bytes[i:i + 8])
        if tag == b"IDAT":
            data.append(raw_bytes[i + 8:i + 8 + size])
        if tag == b"tRNS":
            palette_alpha = raw_bytes[i + 8:i + 8 + size]
        i += 12 + size
    bpp = {3: 1, 4: 2, 6: 4}.get(kind)
    if depth != 8 or interlace or bpp is None:
        return None
    raw, stride = zlib.decompress(b"".join(data)), w * bpp
    prev, bottom = bytearray(stride), None
    for y in range(h):
        mode = raw[y * (stride + 1)]
        row = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for x in range(stride):
            left = row[x - bpp] if x >= bpp else 0
            corner = prev[x - bpp] if x >= bpp else 0
            up = prev[x]
            if mode == 1:
                row[x] = (row[x] + left) & 255
            elif mode == 2:
                row[x] = (row[x] + up) & 255
            elif mode == 3:
                row[x] = (row[x] + (left + up) // 2) & 255
            elif mode == 4:
                guess = left + up - corner
                da, db, dc = abs(guess - left), abs(guess - up), abs(guess - corner)
                row[x] = (row[x] + (left if da <= db and da <= dc else up if db <= dc else corner)) & 255
        prev = row
        if kind == 6:
            opaque = any(row[3::4])
        elif kind == 4:
            opaque = any(row[1::2])
        else:
            opaque = any((palette_alpha[v] if v < len(palette_alpha) else 255) for v in row)
        if opaque:
            bottom = y
    return None if bottom is None else bottom + 1


def request_dir(text):
    path = locate(text)
    if path:
        folder = path if path.is_dir() else path.parent
        return folder if (folder / "request.json").is_file() else None
    if UUID.fullmatch(text):
        return next(MAKE.glob(f".animations/*/{text}"), None)
    return None


def follow(folder):
    """수정 요청으로 대체된 폴더는 새 요청을 따라간다. 등록한 폴더는 그대로 쓴다."""
    seen = set()
    while (folder / "superseded.json").is_file() and not (folder / "published.json").is_file() and folder not in seen:
        seen.add(folder)
        nxt = folder.parent / str(read(folder / "superseded.json").get("id", ""))
        if not (nxt / "request.json").is_file():
            fail(f"대체된 요청 {folder.name}의 새 요청을 찾지 못했습니다.")
        folder = nxt
    return folder


def pick_dirs(result, overrides):
    found = {}
    for _, text in pairs(result):
        folder = request_dir(text)
        if folder:
            folder = follow(folder.resolve())
            found.setdefault(read(folder / "request.json").get("motion"), set()).add(folder)
    chosen = {}
    for motion, _, _ in MOTIONS:
        options = {Path(overrides[motion]).resolve()} if motion in overrides else found.get(motion, set())
        if not options:
            fail(f"{motion} 요청 폴더를 phase2-result.json에서 찾지 못했습니다(찾은 동작: {sorted(map(str, found))}). --clip {motion}=DIR로 지정하세요.")
        if len(options) > 1:
            fail(f"{motion} 요청 폴더가 여러 개입니다: {sorted(map(str, options))}. --clip {motion}=DIR로 하나를 지정하세요.")
        chosen[motion] = next(iter(options))
    return chosen


def find_base(result, override):
    if override:
        return Path(override).resolve()
    found = [p for keys, text in pairs(result) if any("base" in k.lower() for k in keys) and text.lower().endswith(".png")
             for p in [locate(text)] if p and p.is_file()]
    exact = [p for p in found if p.name == "base.png"]
    return (exact or found or [MAKE / "bat_cave" / "04-touch" / "base.png"])[0]


def find_base_ase(result, base):
    found = [p for keys, text in pairs(result) if any("base" in k.lower() for k in keys) and text.lower().endswith((".aseprite", ".ase"))
             for p in [locate(text)] if p and p.is_file()]
    sibling = base.with_suffix(".aseprite")
    return (found or ([sibling] if sibling.is_file() else [None]))[0]


def source_sheet(folder):
    record = folder / "import.json"
    if record.is_file():
        raw = locate(str(read(record).get("raw", "")))
        if raw and raw.is_file():
            return raw
    raws = sorted(folder.glob("raw-v*.png"), key=lambda p: int(re.sub(r"\D", "", p.stem) or 0))
    return raws[-1] if raws else None


def build_clip(motion, name, expect_loop, folder, link, table):
    missing = [f for f in ("request.json", "result.json", "sheet.png", "draft.aseprite") if not (folder / f).is_file()]
    if missing:
        fail(f"{motion}: 최종 입력이 없습니다({', '.join(missing)}). Aseprite 작업과 clip.py review를 마친 뒤 다시 실행하세요.\n  {folder}")
    request, result = read(folder / "request.json"), read(folder / "result.json")
    for key in ("frameWidth", "frameHeight", "frameCount"):
        if not isinstance(request.get(key), int) or request[key] < 1:
            fail(f"{motion}: request.json의 {key}가 올바르지 않습니다.")
    if not isinstance(request.get("loop"), bool):
        fail(f"{motion}: request.json의 loop가 올바르지 않습니다.")
    w, h, n = request["frameWidth"], request["frameHeight"], request["frameCount"]
    ms = result.get("durations")
    if not (isinstance(ms, list) and len(ms) == n and all(isinstance(v, int) and 20 <= v <= 60000 for v in ms)):
        fail(f"{motion}: result.json의 durations가 프레임 수 {n}와 맞지 않습니다.")
    for field, file in (("requestSha256", "request.json"), ("pngSha256", "sheet.png"), ("asepriteSha256", "draft.aseprite")):
        if result.get(field) != sha(folder / file):
            fail(f"{motion}: {file}이 review 이후 바뀌었습니다. clip.py review를 다시 실행하세요.")
    sheet_w, sheet_h = png_head(folder / "sheet.png")[:2]
    if (sheet_w, sheet_h) != (w * n, h):
        fail(f"{motion}: sheet.png {sheet_w}x{sheet_h}가 {w * n}x{h}(프레임 {n}개)와 다릅니다.")
    entries = table.get(motion)
    if not (isinstance(entries, list) and len(entries) == n
            and all(isinstance(e, list) and len(e) == 2 and all(isinstance(s, str) for s in e) for e in entries)):
        fail(f"{motion}: 의도 문구가 프레임 수 {n}개와 맞지 않습니다. intent.json에 [라벨, 다음 변화] {n}개를 지정하세요.")
    if request["loop"] != expect_loop:
        print(f"경고: {motion}의 request.json loop={request['loop']} (요구: {expect_loop}). 페이지는 request.json을 따릅니다.", file=sys.stderr)
    raw, plan = source_sheet(folder), folder / "plan.md"
    return {"id": motion, "name": name, "loop": request["loop"], "w": w, "h": h, "n": n, "ms": ms, "intent": entries,
            "sheet": link(folder / "sheet.png"), "ase": link(folder / "draft.aseprite"),
            "raw": link(raw) if raw else None, "plan": link(plan) if plan.is_file() else None}


def main():
    parser = argparse.ArgumentParser(description="동굴 박쥐 동작 검토 페이지 빌더")
    parser.add_argument("--result", type=Path, default=M / "phase2-result.json")
    parser.add_argument("--base", type=Path)
    parser.add_argument("--clip", action="append", default=[], metavar="MOTION=DIR")
    parser.add_argument("--intent", type=Path, default=M / "intent.json")
    parser.add_argument("--out", type=Path, default=M / "preview.html")
    args = parser.parse_args()

    overrides = {}
    for item in args.clip:
        motion, _, folder = item.partition("=")
        if motion not in [m[0] for m in MOTIONS] or not folder:
            fail(f"--clip은 idle|walk|attack=DIR 형식입니다: {item}")
        overrides[motion] = folder
    if not args.result.is_file() and len(overrides) < len(MOTIONS):
        fail(f"{args.result}가 아직 없습니다. 제작이 끝난 뒤 다시 실행하거나 --clip으로 요청 폴더를 지정하세요.")
    result = read(args.result) if args.result.is_file() else {}
    dirs = pick_dirs(result, overrides)

    out = args.out.resolve()
    here = out.parent

    def link(path):
        return quote(os.path.relpath(path, here).replace(os.sep, "/"))

    table = {key: [list(e) if isinstance(e, (list, tuple)) else e for e in value] for key, value in INTENT.items()}
    if args.intent.is_file():
        table.update(read(args.intent))

    base = find_base(result, args.base)
    if not base.is_file():
        fail(f"기준 PNG가 없습니다: {base}")
    base_w, base_h = png_head(base)[:2]
    clips = [build_clip(m, name, loop, dirs[m], link, table) for m, name, loop in MOTIONS]
    floor = png_floor(base)
    if floor is None:
        print("경고: 기준 PNG에서 바닥(가장 아래 불투명 행)을 읽지 못해 바닥선을 생략합니다.", file=sys.stderr)
    for clip in clips:
        same = (clip["w"], clip["h"]) == (base_w, base_h)
        clip["floor"] = floor if same else None
        if not same:
            print(f"경고: {clip['id']} 프레임 {clip['w']}x{clip['h']}와 기준 {base_w}x{base_h}가 달라 바닥선을 생략합니다.", file=sys.stderr)
    ase = find_base_ase(result, base)
    data = {"base": {"src": link(base), "w": base_w, "h": base_h, "floor": floor, "ase": link(ase) if ase else None}, "clips": clips}
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    temp = out.with_name(out.name + ".tmp")
    temp.write_text(TEMPLATE.replace("__DATA__", payload), encoding="utf-8")
    temp.replace(out)
    print(f"기준: {base} ({base_w}x{base_h}, 바닥 y={floor})")
    for clip in clips:
        print(f"{clip['id']:6} {clip['n']}프레임 {clip['w']}x{clip['h']} {'반복' if clip['loop'] else '1회'} {clip['ms']} {dirs[clip['id']]}")
    print(f"-> {out}")


TEMPLATE = r'''<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>동굴 박쥐 · 동작 검토</title>
<style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#13161b;color:#e5e8ef;font-size:14px;--stage:#30343b}
*{box-sizing:border-box}
body{max-width:1080px;margin:auto;padding:12px 16px}
body[data-bg=light]{--stage:#e6e2d8}
h1{font-size:19px;margin:0}
p{margin:3px 0;color:#aeb8c9;line-height:1.5;overflow-wrap:anywhere}
a{color:#a1c6ff}
button,select,a.link{font:inherit;font-size:13px;color:inherit;background:#252d39;border:1px solid #435064;border-radius:6px;padding:4px 10px;text-decoration:none;cursor:pointer;line-height:1.4}
button:hover,select:hover,a.link:hover{border-color:#98b7dd}
button[aria-pressed=true],button[aria-selected=true]{background:#325e51;border-color:#64b69a}
button:disabled{opacity:.45;cursor:default}
select{padding-right:22px}
label{display:inline-flex;gap:4px;align-items:center;white-space:nowrap;font-size:13px}
header,.controls,.links{display:flex;gap:6px 8px;align-items:center;flex-wrap:wrap}
header{justify-content:space-between}
.controls{margin:10px 0}
.links{margin-top:10px}
.tabs{display:flex;gap:6px}
.tab small{opacity:.65;font-size:11px}
.panel{background:#1c222c;border:1px solid #343e4f;border-radius:10px;padding:10px}
.stage-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.caption{display:flex;justify-content:space-between;flex-wrap:wrap;gap:2px 8px;margin:0 0 6px;color:#b5c4d9;font-size:13px}
.stage{background:var(--stage);border-radius:7px;padding:8px;display:flex;align-items:flex-end;justify-content:center;min-width:0}
.cv{position:relative;line-height:0;min-width:0;max-width:100%}
canvas{display:block;max-width:100%;height:auto;image-rendering:crisp-edges;image-rendering:pixelated}
.floor{position:absolute;left:0;right:0;height:0;border-top:1px dashed #2ec4a6;pointer-events:none}
.nofloor .floor{display:none}
.intent{margin:10px 0;min-height:4.6em}
.intent strong{font-size:15px;margin-left:6px}
.tag{font-size:11px;padding:1px 6px;border-radius:4px;background:#26384a;color:#c9def6}
.frames{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:5px}
.frame{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;padding:3px;background:#1c222c;border-color:#343e4f}
.frame canvas{background:var(--stage)}
.frame.active{outline:2px solid #83d5b8}
.frame span{font-size:11px;line-height:1.3;text-align:center;overflow-wrap:anywhere}
.frame small{font-size:10px;color:#9fb0c7}
.source{display:none;margin-top:10px}
.source.show{display:block}
.source img{display:block;max-width:100%;height:auto;margin:auto;border-radius:6px;background:var(--stage)}
@media(max-width:760px){.frames{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:520px){body{padding:10px}.stage-grid{grid-template-columns:minmax(0,1fr)}.intent{min-height:6em}}
</style>
<header><div><h1>동굴 박쥐</h1><p id="meta"></p></div><div class="tabs" id="tabs" role="tablist"></div></header>
<div class="controls"><button id="play">일시정지</button><button id="prev">이전</button><button id="next">다음</button><select id="speed" aria-label="재생 속도"><option value="1">원래 속도</option><option value="0.25">느리게</option></select><label><input id="onion" type="checkbox"> 이전 프레임 겹침</label><label><input id="floor" type="checkbox"> 기준선</label><select id="bg" aria-label="배경"><option value="dark">어두운 배경</option><option value="light">밝은 배경</option></select></div>
<div class="stage-grid">
<section class="panel"><div class="caption"><strong id="cap">움직임</strong><span id="counter">불러오는 중</span></div><div class="stage"><div class="cv" id="cv-anim"><canvas id="anim"></canvas><i class="floor"></i></div></div></section>
<section class="panel"><div class="caption"><strong>기준 그림</strong><span id="base-size"></span></div><div class="stage"><div class="cv" id="cv-base"><canvas id="base"></canvas><i class="floor"></i></div></div></section>
</div>
<section class="panel intent"><div><span class="tag">의도</span><strong id="phase"></strong></div><p id="next-change"></p></section>
<div id="frames" class="frames"></div>
<div class="links"><button id="src-btn" aria-pressed="false">원본 시트</button><a class="link" id="ase" href="#">Aseprite</a><a class="link" id="base-ase" hidden>Base Aseprite</a><a class="link" id="plan" hidden>plan.md</a></div>
<section id="source" class="panel source"><div class="caption"><strong>원본 생성 시트</strong><a id="src-link" target="_blank" rel="noopener">파일 열기</a></div><img id="src-img" alt="원본 생성 시트"></section>
<script type="application/json" id="data">__DATA__</script>
<script>
const D=JSON.parse(document.getElementById('data').textContent),$=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
const view=$('#anim'),vx=view.getContext('2d'),bview=$('#base'),bx=bview.getContext('2d');
let cur=null,frame=0,playing=true,t0=0,speed=1;
const load=src=>new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(new Error(src));im.src=src});
function floorLine(el,y,h){el.hidden=y==null;if(y!=null)el.style.top=y/h*100+'%'}
function fit(){
  if(!cur)return;
  const w=Math.max(cur.w,D.base.w),h=Math.max(cur.h,D.base.h);
  const z=Math.max(1,Math.min(8,Math.floor(($('.stage').clientWidth-16)/w),Math.floor(Math.max(192,innerHeight-440)/h)));
  view.style.width=cur.w*z+'px';bview.style.width=D.base.w*z+'px';
  $$('.stage').forEach(s=>s.style.height=h*z+16+'px');
  const f=$('.frame');
  if(!f)return;
  const tz=Math.max(1,Math.min(3,Math.floor((f.clientWidth-8)/cur.w)));
  $$('.frame canvas').forEach(c=>c.style.width=cur.w*tz+'px');
}
function draw(){
  if(!cur)return;
  const c=cur,w=c.w,h=c.h,end=!c.loop&&!playing&&frame===c.n-1;
  vx.clearRect(0,0,w,h);
  if($('#onion').checked){
    const p=frame?frame-1:c.loop?c.n-1:-1;
    if(p>=0){vx.globalAlpha=.35;vx.drawImage(c.img,p*w,0,w,h,0,0,w,h);vx.globalAlpha=1}
  }
  vx.drawImage(c.img,frame*w,0,w,h,0,0,w,h);
  $('#counter').textContent=`${frame+1} / ${c.n} · ${c.ms[frame]}ms${end?' · 끝, 마지막 자세 유지':''}`;
  $('#phase').textContent=`${frame+1}. ${c.intent[frame][0]}`;
  $('#next-change').textContent=`다음 변화 · ${c.intent[frame][1]}`;
  $('#play').textContent=playing?'일시정지':end?'다시 재생':'재생';
  $$('.frame').forEach((b,i)=>b.classList.toggle('active',i===frame));
}
function showSource(){
  const on=$('#src-btn').getAttribute('aria-pressed')==='true'&&!!cur.raw;
  $('#source').classList.toggle('show',on);
  if(on){$('#src-img').src=cur.raw;$('#src-link').href=cur.raw}
}
function pick(c){
  cur=c;frame=0;playing=true;t0=performance.now();
  view.width=c.w;view.height=c.h;vx.imageSmoothingEnabled=false;
  $$('.tab').forEach(b=>b.setAttribute('aria-selected',b.dataset.id===c.id));
  const total=c.ms.reduce((a,b)=>a+b,0);
  $('#meta').textContent=`${c.w} × ${c.h}px · ${c.n}프레임 · ${c.loop?'반복':'한 번 재생 후 마지막 자세 유지'} · ${total}ms`;
  $('#cap').textContent=`${c.name} · ${c.id}`;
  floorLine($('#cv-anim .floor'),c.floor,c.h);
  const box=$('#frames');box.replaceChildren();
  c.intent.forEach((t,i)=>{
    const b=document.createElement('button'),cv=document.createElement('canvas'),s=document.createElement('span'),m=document.createElement('small');
    b.className='frame';b.title=`${i+1}. ${t[0]} → ${t[1]}`;
    cv.width=c.w;cv.height=c.h;const g=cv.getContext('2d');g.imageSmoothingEnabled=false;g.drawImage(c.img,i*c.w,0,c.w,c.h,0,0,c.w,c.h);
    s.textContent=`${i+1} · ${t[0]}`;m.textContent=`${c.ms[i]}ms`;
    b.append(cv,s,m);b.onclick=()=>{playing=false;frame=i;draw()};box.append(b);
  });
  $('#ase').href=c.ase;$('#ase').textContent=`Aseprite · ${c.name}`;
  $('#plan').hidden=!c.plan;if(c.plan)$('#plan').href=c.plan;
  $('#src-btn').disabled=!c.raw;showSource();
  fit();draw();
}
function tick(){
  const now=performance.now();
  if(playing&&cur){
    const ms=cur.ms[frame]/speed;
    if(now-t0>=ms){
      t0=now-t0>ms*2?now:t0+ms;
      if(frame<cur.n-1)frame++;else if(cur.loop)frame=0;else playing=false;
      draw();
    }
  }
  setTimeout(tick,8);
}
$('#play').onclick=()=>{
  if(playing)playing=false;
  else{if(!cur.loop&&frame===cur.n-1)frame=0;playing=true;t0=performance.now()}
  draw();
};
const step=d=>{playing=false;frame=(frame+cur.n+d)%cur.n;draw()};
$('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);
$('#speed').onchange=e=>{speed=Number(e.target.value);t0=performance.now()};
$('#onion').onchange=draw;
$('#floor').onchange=e=>document.body.classList.toggle('nofloor',!e.target.checked);
document.body.classList.toggle('nofloor',!$('#floor').checked);
$('#bg').onchange=e=>{document.body.dataset.bg=e.target.value};
$('#src-btn').onclick=e=>{const b=e.currentTarget;b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');showSource()};
addEventListener('resize',fit);
Promise.all([load(D.base.src),...D.clips.map(c=>load(c.sheet))]).then(([b,...sheets])=>{
  bview.width=D.base.w;bview.height=D.base.h;bx.imageSmoothingEnabled=false;bx.drawImage(b,0,0);
  $('#base-size').textContent=`${D.base.w} × ${D.base.h}px`;
  floorLine($('#cv-base .floor'),D.base.floor,D.base.h);
  $('#base-ase').hidden=!D.base.ase;if(D.base.ase)$('#base-ase').href=D.base.ase;
  D.clips.forEach((c,i)=>{
    c.img=sheets[i];
    const t=document.createElement('button');t.className='tab';t.dataset.id=c.id;t.setAttribute('role','tab');
    t.innerHTML=`${c.name} <small>${c.id}</small>`;t.onclick=()=>pick(c);$('#tabs').append(t);
  });
  pick(D.clips[0]);tick();
}).catch(e=>{$('#counter').textContent=`이미지를 불러오지 못함: ${e.message}`});
</script>
</html>
'''


if __name__ == "__main__":
    main()
