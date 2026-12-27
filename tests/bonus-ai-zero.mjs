// 回响审判 · 躲避球 2.3 —— 「最强 AI · 全模式零伤」严格压测
// 不开启无敌，不消耗复活：所有难度与自定义极限模式均要求 hits === 0 且全程存活。
import assert from 'node:assert/strict';
import { DodgeEngine } from '../bonus/engine.js';
import { ObserverProtocol } from '../bonus/cheats.js';
import { DIFFICULTIES, CUSTOM_MODES } from '../bonus/data.js';

const SEEDS = [7, 19, 31];
const MAX_SEC = 60;

function runZero(diff, seed, mode = null) {
  const obs = new ObserverProtocol();
  obs.unlocked = true;
  obs.applyPreset('spectacle'); // 纯 AI：不开无敌、不开复活
  if (mode) obs.applyCustomMode(mode);
  const e = new DodgeEngine({ difficulty: diff, seed, observer: obs });
  const tactics = new Set();
  let minSurvival = Infinity, maxIters = 0;
  for (let i = 0; i < MAX_SEC * 60 && e.state === 'playing'; i++) {
    obs.syncEngine(e, 1 / 60);
    obs.tickReplay(1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
    e.drainEvents();
    if (obs.compute.survivalPaths < minSurvival) minSurvival = obs.compute.survivalPaths;
    if (obs.compute.iterations > maxIters) maxIters = obs.compute.iterations;
    tactics.add(obs.compute.strategy);
  }
  return {
    time: e.time, hits: e.stats.hits, state: e.state,
    micro: obs.microPhases, skills: obs.autoSkills, revives: 3 - obs.revivesLeft,
    replays: obs.replay.count, passes: obs.compute.passes,
    iters: maxIters, minSurvival, tactics: [...tactics].join('/'),
    blockades: e.stats.blockades, blockadePassed: e.stats.blockadePassed,
    blockHits: e.stats.blockadeHits, assisted: e.assisted,
  };
}

console.log('=== 躲避球 · 最强 AI 全模式零伤压测（不开无敌 / 不消耗复活） ===\n');
let failed = 0;
for (const d of DIFFICULTIES) {
  let hits = 0, minT = Infinity;
  for (const seed of SEEDS) {
    const r = runZero(d.id, seed);
    hits += r.hits; minT = Math.min(minT, r.time);
    console.log(`  [${d.name}] seed ${seed}: ${r.time.toFixed(1)}s 命中 ${r.hits} 微相位 ${r.micro} 技能 ${r.skills} 复活 ${r.revives} 慢放 ${r.replays} 演算轮 ${r.passes} 累计 ${r.iters} 最少零伤路径 ${r.minSurvival}`);
    console.log(`      战术：${r.tactics}`);
    if (r.hits > 0 || r.state !== 'playing' || r.revives > 0) failed++;
  }
  console.log(`  → ${d.name}：命中合计 ${hits} · 最短存活 ${minT.toFixed(1)}s\n`);
}

console.log('=== 自定义极限模式（零补给 / 唯一突破点 / 超慢放） ===');
const MODES = ['bridge', 'limit', 'pure', 'speedrun'];
for (const mode of MODES) {
  const m = CUSTOM_MODES[mode];
  let hits = 0, passed = 0, blockades = 0;
  for (const seed of SEEDS.slice(0, 2)) {
    const r = runZero('singularity', seed, mode);
    hits += r.hits; passed += r.blockadePassed; blockades += r.blockades;
    console.log(`  [${m.name}] seed ${seed}: ${r.time.toFixed(1)}s 命中 ${r.hits} 封锁 ${r.blockadePassed}/${r.blockades} 微相位 ${r.micro} 技能 ${r.skills} 复活 ${r.revives} 慢放 ${r.replays} 演算轮 ${r.passes} 累计 ${r.iters} 战术 ${r.tactics}`);
    if (r.hits > 0 || r.state !== 'playing' || r.revives > 0) failed++;
  }
  console.log(`  → ${m.name}：命中 ${hits} · 穿过封锁 ${passed}/${blockades}\n`);
}

assert.equal(failed, 0, `存在 ${failed} 组未达零伤全存活`);
console.log('结果：5 档难度 + 4 套极限模式全部零伤全存活 · 0 复活 · 0 无敌');
