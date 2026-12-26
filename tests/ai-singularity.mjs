// 极度困难（AI 专属）实战压测：只有观测者 AI 能完成，人类操作难以存活
import assert from 'node:assert/strict';
import { GameEngine } from '../js/engine.js';
import { ObserverProtocol } from '../js/cheats.js';
import { BOSSES, DIFFICULTY_MAP } from '../js/data.js';

const SEEDS = [1101, 2203, 3307, 4411, 5519, 6623, 7727, 8831, 9913, 10079, 11213, 12347];
const DIFF = 'singularity';

function run(seed, { auto = true, seconds = 240, bossOnly = false } = {}) {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed, difficulty: DIFF });
  const obs = new ObserverProtocol();
  obs.unlocked = true;
  if (auto) obs.setAutoPilot(true);
  obs.syncEngine(e, 0);
  if (bossOnly) {
    const boss = e._spawnBoss({ ...BOSSES[3], hp: 999999 }, 1);
    boss.hp = boss.maxHp * 0.3;
    e.bossSchedule.forEach(b => { b.spawned = true; });
    e.player.hp = 9999; e.player.maxHp = 9999;
    e.player.shield = 0; e.player.maxShield = 0;
    e.energy = 0;
  }
  let prevAngle = null, maxTurn = 0;
  for (let i = 0; i < seconds * 60; i++) {
    if (e.state === 'levelup' || e.state === 'boon' || e.state === 'shop' || e.state === 'eventChoice') {
      if (auto) obs.autoChoose(e);
      else if (e.state === 'levelup') e.applyChoice(0);
      else if (e.state === 'boon') e.applyBoon(0);
      else if (e.state === 'eventChoice') e.applyEventChoice(0);
      else e.closeShop();
      e.drainEvents();
    }
    if (e.state !== 'playing') break;
    if (bossOnly && i % 6 === 0) {
      const extra = e.enemies.filter(x => !x.dead && !x.isBoss);
      for (let k = 8; k < extra.length; k++) extra[k].dead = true;
    }
    const v = auto ? obs.autoInput(e, 1 / 60) : { x: Math.sin(i / 45), y: Math.cos(i / 31), dodge: false };
    if (e.energy >= e.maxEnergy && e.ultCd <= 0) {
      const p = e.player;
      if (e.ebullets.length > 16 || obs.threatRadius > 130 || e.enemies.some(x => !x.dead && Math.hypot(x.x - p.x, x.y - p.y) < 75)) e.useUltimate();
    }
    if (auto && Math.hypot(v.x, v.y) > 0.08) {
      const a = Math.atan2(v.y, v.x);
      if (prevAngle !== null) {
        let d = Math.abs(a - prevAngle); if (d > Math.PI) d = Math.PI * 2 - d;
        maxTurn = Math.max(maxTurn, d);
      }
      prevAngle = a;
    }
    e.step(1 / 60, { x: v.x, y: v.y, dodge: auto ? v.dodge : false });
    e.drainEvents();
  }
  const s = e.summary();
  return {
    state: e.state, time: e.time, hits: s.hitsTaken, exposures: s.exposures,
    windows: s.threatWindows, failures: s.threatFailures, kills: s.kills,
    bosses: s.bossesKilled, micro: obs.microPhases, guards: s.guards,
    score: s.score, maxTurn: maxTurn * 180 / Math.PI,
  };
}

console.log('=== 极度困难（AI 专属）12 种子实战压测 ===\n');
let exp = 0, hits = 0, alive = 0, micro = 0, worst = 0, maxTurn = 0, timeSum = 0;
for (const seed of SEEDS) {
  const r = run(seed);
  exp += r.exposures; hits += r.hits; micro += r.micro; timeSum += r.time;
  if (r.state !== 'defeat') alive++;
  worst = Math.max(worst, r.exposures ? r.hits / r.exposures * 100 : 0);
  maxTurn = Math.max(maxTurn, r.maxTurn);
  console.log(`  seed ${seed}: ${r.state === 'victory' ? '通关' : r.state === 'defeat' ? '失守' : '存活'}  T ${Math.round(r.time)}s  击杀 ${r.kills}  暴露 ${r.exposures}  受伤 ${r.hits}  微相位 ${r.micro}`);
}
const rate = exp ? hits / exp * 100 : 0;
console.log(`\n实战总计：完整存活 ${alive}/${SEEDS.length} · 平均存活 ${(timeSum / SEEDS.length).toFixed(1)}s · ${exp} 次必中暴露 / ${hits} 次受伤 = ${rate.toFixed(3)}% · 单种子最差 ${worst.toFixed(2)}% · 微相位 ${micro} · 最大瞬时转向 ${maxTurn.toFixed(1)}°`);

console.log('\n=== 纯 AI 极限 Boss 三阶段（无限血参考） ===');
const b = run(1101, { bossOnly: true, seconds: 60 });
console.log(`  暴露 ${b.exposures} · 受伤 ${b.hits} · 容错 ${(b.exposures ? b.hits / b.exposures * 100 : 0).toFixed(3)}% · 微相位 ${b.micro}`);

console.log('\n=== 人类随机操作对照（3 种子） ===');
const human = [1101, 2203, 3307].map(s => run(s, { auto: false, seconds: 240 }));
console.log('  ' + human.map((r, i) => `seed ${[1101,2203,3307][i]}: ${r.state} ${r.time.toFixed(1)}s 受伤 ${r.hits}`).join(' | '));
assert.ok(DIFFICULTY_MAP[DIFF].aiOnly === true);
assert.ok(rate <= 1, `AI 容错率 ${rate.toFixed(3)}% 超过 1%`);
assert.ok(alive === SEEDS.length, `AI 完整存活数 ${alive} 不足`);
assert.ok(human.every(r => r.state === 'defeat' && r.time < 150), '人类随机操作应难以完成极度困难');
console.log('\n达标：极度困难仅 AI 可完成，且 AI 容错率 ≤ 1%');
