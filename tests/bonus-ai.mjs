// 回响审判 · 躲避球 2.0 —— 自动躲避 AI 与难度曲线压测
import assert from 'node:assert/strict';
import { DodgeEngine } from '../bonus/engine.js';
import { ObserverProtocol } from '../bonus/cheats.js';
import { DIFFICULTIES } from '../bonus/data.js';

const SEEDS = [7, 19, 31];
const MAX_SEC = 90;

function runAI(diff, seed) {
  const obs = new ObserverProtocol(); obs.setAutoPilot(true);
  const e = new DodgeEngine({ difficulty: diff, seed, observer: obs });
  for (let i = 0; i < MAX_SEC * 60 && e.state === 'playing'; i++) {
    obs.syncEngine(e, 1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
  }
  return { time: e.time, hits: e.stats.hits, phase: e.phase, micro: obs.microPhases,
    skills: obs.autoSkills, bullets: e.bullets.length, score: e.scoreNow };
}
function runRandom(diff, seed) {
  const e = new DodgeEngine({ difficulty: diff, seed });
  for (let i = 0; i < 180 * 60 && e.state === 'playing'; i++) {
    e.step(1 / 60, { x: Math.sin(e.time * 1.9 + seed), y: Math.cos(e.time * 1.4 + seed) });
  }
  return e.time;
}

console.log('=== 回响审判 · 自动躲避 AI 压测（90 秒连续弹幕） ===\n');
let failed = 0;
for (const d of DIFFICULTIES) {
  let t = 0, h = 0, m = 0;
  for (const seed of SEEDS) {
    const r = runAI(d.id, seed);
    t += r.time; h += r.hits; m += r.micro;
    console.log(`  [${d.name}] seed ${seed}: 存活 ${r.time.toFixed(1)}s  阶段 ${r.phase}  命中 ${r.hits}  微相位 ${r.micro}  自动技能 ${r.skills}`);
  }
  const avgT = t / SEEDS.length, avgH = h / SEEDS.length;
  console.log(`  → ${d.name}：平均存活 ${avgT.toFixed(1)}s / ${MAX_SEC}s，平均命中 ${avgH.toFixed(1)}\n`);
  const minT = (d.id === 'judgement' || d.id === 'singularity') ? 70 : MAX_SEC - 0.5;
  const maxH = (d.id === 'judgement' || d.id === 'singularity') ? 5 : d.id === 'hard' ? 4 : 1.5;
  if (avgT < minT || avgH > maxH) { console.error(`  ✗ ${d.name} 自动躲避 AI 未达标`); failed++; }
}

console.log('=== 随机走位对照（难度必须拉开） ===');
let prev = Infinity;
for (const d of DIFFICULTIES) {
  const times = [1, 2, 3, 4, 5].map(s => runRandom(d.id, s));
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(`  [${d.name}] 随机走位平均存活 ${avg.toFixed(1)}s（${times.map(x => x.toFixed(1)).join(' / ')}）`);
  if (d.id !== 'easy' && avg > prev) { console.error(`  ✗ ${d.name} 难度未高于上一档`); failed++; }
  prev = avg;
}
const easy = [1,2,3].reduce((a,s)=>a+runRandom('easy',s),0)/3;
const judge = [1,2,3].reduce((a,s)=>a+runRandom('judgement',s),0)/3;
const sing = [1,2,3].reduce((a,s)=>a+runRandom('singularity',s),0)/3;
assert.ok(easy > judge * 2, '简单与审判级难度差距不足 2 倍');
assert.ok(sing < judge, '极度困难应比审判级更难');

if (failed) { console.error(`\n${failed} 项未达标`); process.exitCode = 1; }
else console.log('\n结果：自动躲避 AI 与难度曲线全部达标');
