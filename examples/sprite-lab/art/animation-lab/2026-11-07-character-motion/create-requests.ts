import { createAnimation } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const game = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab';
const root = "/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-07-character-motion";
const output = join(root, 'experiment.json');
if (existsSync(output)) throw new Error('Experiment already exists; preserve it.');
const clips = [];
for (const asset of ['zombie_sheet', 'werewolf_sheet']) {
 for (const method of [1, 2, 3]) {
  for (const motion of ['idle', 'walk', 'attack']) {
   const result = createAnimation(game, asset, {
    motion: 'm' + method + '_' + motion, sourceMotion: '기준그림', sourceFrame: 0,
    frameCount: 8, durationMs: motion === 'idle' ? 160 : (motion === 'walk' && asset === 'zombie_sheet' ? 120 : 100),
    loop: motion !== 'attack', direction: '오른쪽 3/4, 제자리',
    brief: '세 공정 비교 실험 ' + method + ': 원본은 외형만 참조. 제작용 팔 벌린 자세를 대기 자세로 사용하지 않음. 자연스러운 대기에서 시작해 캐릭터에 맞는 ' + motion + ' 후 같은 대기 자세로 연결. 방식 1 직접 시트 생성 / 방식 2 Codex 키 포즈와 Claude Sonnet 5.5 max Aseprite 재작화 / 방식 3 자연 대기 기준 확립 후 시트 생성.',
    route: 'sheet'
   });
   if (!result.ok || !result.id) throw new Error(JSON.stringify(result));
   const assetKey = createHash('sha256').update(asset).digest('hex').slice(0,16);
   clips.push({ asset, method, motion, id: result.id, dir: join(game, 'art/make/.animations', assetKey, result.id) });
  }
 }
}
const sources = ['zombie_sheet', 'werewolf_sheet'].map(asset => {
 const file=join(game, 'assets/characters', asset, '기준그림.png');
 return {asset, file, sha256:createHash('sha256').update(readFileSync(file)).digest('hex')};
});
writeFileSync(output, JSON.stringify({version:1, createdAt:new Date().toISOString(), sources,
 shared:{frameWidth:96,frameHeight:84,frameCount:8, sourceRole:'identity, not production pose'},
 methods:['Codex direct complete sheet','Codex key poses; Claude Sonnet 5.5 max Aseprite redraw/in-betweens','Codex natural idle anchor; Codex complete sheet from anchor'],
 clips},null,2));
console.log(output);
