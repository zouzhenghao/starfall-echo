// AI 极限演算压测：零补给 + 主游戏唯一突破点 / 躲避球饱和弹幕唯一零伤走廊，AI vs 人类随机操作
import assert from 'node:assert/strict';
import { GameEngine } from '../js/engine.js';
import { ObserverProtocol as MainObs } from '../js/cheats.js';
import { DodgeEngine } from '../bonus/engine.js';
import { ObserverProtocol as BonusObs } from '../bonus/cheats.js';

const MAIN_CH = { dropRate: 0, choke: true, chokeGap: 36, chokePeriod: 16, chokeSpeed: 260, gapSpeed: 165 };
const BONUS_CH = { dropRate: 0, saturation: true, corridorWidth: 36 };
const SEEDS = [101, 202, 303];

function runMainAI(seed, seconds = 120, enableReplay = false) {
  const obs = new MainObs();
  obs.applyCustomMode('limit');
  if (enableReplay) obs.setFlag('autoReplay', true);
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed, difficulty: 'singularity', challenge: MAIN_CH });
  obs.syncEngine(e, 0);
  for (let i = 0; i < seconds * 60 && e.state !== 'defeat' && e.state !== 'victory'; i++) {
    obs.tickReplay(1 / 60);
    obs.syncEngine(e, 1 / 60);
    if (['levelup', 'boon', 'shop', 'eventChoice'].includes(e.state)) {
      obs.autoChoose(e);
      if (e.state === 'shop') e.closeShop();
      e.drainEvents();
      continue;
    }
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
    e.drainEvents();
  }
  return { e, obs };
}
function runMainHuman(seed, seconds = 120) {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed, difficulty: 'singularity', challenge: MAIN_CH });
  for (let i = 0; i < seconds * 60 && e.state !== 'defeat' && e.state !== 'victory'; i++) {
    if (['levelup', 'boon', 'shop', 'eventChoice'].includes(e.state)) {
      if (e.state === 'shop') e.closeShop();
      else if (e.state === 'levelup') e.applyChoice(0);
      else if (e.state === 'boon') e.applyBoon(0);
      else e.applyEventChoice(e.eventChoices.findIndex(c => !c.dustCost));
      e.drainEvents();
      continue;
    }
    e.step(1 / 60, { x: Math.sin(e.time * 1.9 + seed), y: Math.cos(e.time * 1.4 + seed) });
    e.drainEvents();
  }
  return e;
}
function runBonusAI(seed, seconds = 60, enableReplay = false) {
  const obs = new BonusObs();
  obs.applyCustomMode('limit');
  if (enableReplay) obs.setFlag('autoReplay', true);
  const e = new DodgeEngine({ difficulty: 'singularity', seed, observer: obs, challenge: BONUS_CH });
  obs.syncEngine(e, 0);
  for (let i = 0; i < seconds * 60 && e.state === 'playing'; i++) {
    obs.tickReplay(1 / 60);
    obs.syncEngine(e, 1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
  }
  return { e, obs };
}
function runBonusHuman(seed, seconds = 60) {
  const e = new DodgeEngine({ difficulty: 'singularity', seed, challenge: BONUS_CH });
  for (let i = 0; i < seconds * 60 && e.state === 'playing'; i++) {
    e.step(1 / 60, { x: Math.sin(e.time * 1.9 + seed), y: Math.cos(e.time * 1.4 + seed) });
  }
  return e;
}

console.log('=== AI 极限演算压测（零补给 + 主游戏封锁突破点 / 躲避球饱和唯一零伤走廊）===');
let mAlive = 0, mIters = 0, mBlock = 0, mDrops = 0, mReplays = 0, mHuman = 0;
for (const seed of SEEDS) {
  const { e, obs } = runMainAI(seed);
  const h = runMainHuman(seed);
  if (e.state !== 'defeat') mAlive++;
  mIters += obs.compute.iterations;
  mBlock += e.stats.blockadePassed;
  mDrops += e.drops.filter(d => d.kind !== 'xp').length;
  mReplays += obs.replay.count;
  mHuman += h.time;
  console.log(`  主游戏 seed ${seed}: AI ${e.state !== 'defeat' ? '存活' : '失守'} ${e.time.toFixed(0)}s / 穿过 ${e.stats.blockadePassed} 次封锁 / 演算 ${obs.compute.iterations} 次 / 慢放 ${obs.replay.count} 次；人类 ${h.time.toFixed(1)}s 阵亡`);
}
console.log(`主游戏：AI 存活 ${mAlive}/3 · 封锁穿过 ${mBlock} · 道具 ${mDrops} · 慢放 ${mReplays} · 人类平均 ${(mHuman / 3).toFixed(1)}s`);
assert.equal(mAlive, 3, '主游戏 AI 极限演算应全部存活');
assert.equal(mDrops, 0, '零补给模式不得生成道具');
assert.ok(mBlock >= 9, 'AI 应穿过多数封锁幕');
assert.ok(mIters > 100000, 'AI 应累计大量反复演算');
assert.equal(mReplays, 0, '慢动作默认关闭，极限演算不得自动慢放');
assert.ok(mHuman / 3 < 45, '人类在该模式应远早于 AI 阵亡');
const { obs: manualMain } = runMainAI(SEEDS[0], 120, true);
assert.ok(manualMain.replay.count >= 6, '手动开启慢放后应触发多次讲解');

let bTime = 0, bSteps = 0, bIters = 0, bReplays = 0, bHuman = 0;
for (const seed of SEEDS) {
  const { e, obs } = runBonusAI(seed);
  const h = runBonusHuman(seed);
  bTime += e.time; bSteps += e.stats.corridorSteps;
  bIters += obs.compute.iterations; bReplays += obs.replay.count;
  bHuman += h.time;
  console.log(`  躲避球 seed ${seed}: AI ${e.state === 'playing' ? '存活' : '失守'} ${e.time.toFixed(0)}s / 沿唯一走廊推进 ${e.stats.corridorSteps} 次 / 演算 ${obs.compute.iterations} 次 / 慢放 ${obs.replay.count} 次；人类 ${h.time.toFixed(1)}s 阵亡`);
}
console.log(`躲避球：AI 平均 ${(bTime / 3).toFixed(1)}s · 走廊推进 ${bSteps} · 慢放 ${bReplays} · 人类平均 ${(bHuman / 3).toFixed(1)}s`);
assert.ok(bTime / 3 >= 50, '躲避球 AI 极限演算平均应撑过 50 秒');
assert.ok(bSteps >= 6, 'AI 应沿唯一零伤走廊持续穿行');
assert.ok(bIters > 100000, 'AI 应累计大量反复演算');
assert.equal(bReplays, 0, '躲避球慢动作默认关闭，极限演算不得自动慢放');
assert.ok(bHuman / 3 < 15, '人类在该模式应远早于 AI 阵亡');
const { obs: manualBonus } = runBonusAI(SEEDS[0], 60, true);
assert.ok(manualBonus.replay.count >= 6, '手动开启慢放后应触发多次讲解');
console.log('✓ 全项通过');
