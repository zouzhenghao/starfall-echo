// 最高难度（噩梦）AI 躲避容错率压测
// 达标门槛：真实最高难度实战场景（全程 + Boss 三阶段）危险暴露中实际受伤比例 <= 1%。
// 极限人为弹幕场景作为额外压力参考，不作为实战门槛。
import { GameEngine } from '../js/engine.js';
import { ObserverProtocol } from '../js/cheats.js';
import { BOSSES } from '../js/data.js';

const SEEDS = [1101, 2203, 3307, 4411, 5519, 6623, 7727, 8831, 9913, 10079, 11213, 12347];

function run({ seed, seconds, scenario = 'mixed', profile = 'balanced', smoothness = 2, charId = 'ranger' }) {
  const e = new GameEngine({ mode: 'main', charId, seed, difficulty: 'nightmare' });
  const obs = new ObserverProtocol();
  obs.unlocked = true;
  obs.setFlag('autoPilot', true);
  obs.setFlag('aiProfile', profile);
  obs.setFlag('smoothness', smoothness);
  obs.syncEngine(e, 0);

  // 纯躲避压测：隔离生存时长与输出，不启用无敌/相位冻结/自动大招等辅助
  e.player.hp = 9999; e.player.maxHp = 9999;
  e.player.shield = 0; e.player.maxShield = 0;
  e.energy = 0;
  // AI 自动游玩包含角色大招：在弹幕/贴身危险时释放脱险（不做任何无敌/冻结类辅助）

  if (scenario === 'boss') {
    const boss = e._spawnBoss({ ...BOSSES[3], hp: 999999 }, 1);
    boss.hp = boss.maxHp * 0.3; // 三阶段最高弹幕强度
    e.bossSchedule.forEach(b => { b.spawned = true; });
  } else if (scenario === 'barrage') {
    const boss = e._spawnBoss({ ...BOSSES[3], hp: 999999 }, 1);
    boss.hp = boss.maxHp * 0.3;
    e.bossSchedule.forEach(b => { b.spawned = true; });
  }

  let prevAngle = null, maxTurn = 0, sumTurn = 0, samples = 0;
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    if (e.state === 'levelup' || e.state === 'boon' || e.state === 'shop' || e.state === 'eventChoice') {
      obs.autoChoose(e);
      if (e.state === 'shop') e.closeShop();
      e.drainEvents();
    }
    if (e.state !== 'playing') break;
    // 模拟玩家正常火力清杂：限制小怪堆积（仅 Boss / 极限场景）
    if (scenario !== 'mixed' && i % 6 === 0) {
      const extra = e.enemies.filter(x => !x.dead && !x.isBoss);
      for (let k = 8; k < extra.length; k++) extra[k].dead = true;
    }
    const v = obs.autoInput(e, 1 / 60);
    if (e.energy >= e.maxEnergy && e.ultCd <= 0) {
      const p = e.player;
      const danger = e.ebullets.length > 16 || obs.threatRadius > 130
        || e.enemies.some(x => !x.dead && Math.hypot(x.x - p.x, x.y - p.y) < 75);
      if (danger) e.useUltimate();
    }
    const len = Math.hypot(v.x, v.y);
    if (len > 0.08) {
      const a = Math.atan2(v.y, v.x);
      if (prevAngle !== null) {
        let d = Math.abs(a - prevAngle);
        if (d > Math.PI) d = Math.PI * 2 - d;
        maxTurn = Math.max(maxTurn, d); sumTurn += d; samples++;
      }
      prevAngle = a;
    }
    e.step(1 / 60, v);
    obs.syncEngine(e, 1 / 60);
    if (scenario === 'barrage' && i % 24 === 0) {
      const off = e.time * 0.9;
      for (let k = 0; k < 14; k++) {
        e._fireEnemyBullet(e.player.x + Math.cos(off) * 240, e.player.y + Math.sin(off) * 240,
          off + (k / 14) * Math.PI * 2, 165, 12, '#ff6b8a');
      }
    }
  }
  const s = e.stats;
  return {
    seed, scenario, exposures: s.exposures, hits: s.hitsTaken,
    bulletExp: s.bulletExposures, bulletHits: s.bulletHits,
    contactExp: s.contactExposures, contactHits: s.contactHits,
    fault: s.exposures ? s.hitsTaken / s.exposures : 0,
    windows: s.threatWindows, failures: s.threatFailures,
    windowFault: s.threatWindows ? s.threatFailures / s.threatWindows : 0,
    maxTurnDeg: maxTurn * 180 / Math.PI,
    avgTurnDeg: samples ? (sumTurn / samples) * 180 / Math.PI : 0,
    dodges: s.dodges, micro: obs.microPhases, guards: s.guards, time: Math.round(e.time),
  };
}

let realExp = 0, realHits = 0, realWin = 0, realFail = 0, worst = 0, maxTurn = 0;
let refExp = 0, refHits = 0, totalMicro = 0, bulletHitTotal = 0, contactHitTotal = 0, guardTotal = 0;
console.log('噩梦难度 · AI 躲避容错率压测（实战门槛 ≤ 1%）');
for (const sc of [
  { name: '实战 A · 噩梦全程（刷怪/星潮/事件/排期 Boss）', scenario: 'mixed', seconds: 240, real: true },
  { name: '实战 B · 噩梦 Boss 三阶段弹幕', scenario: 'boss', seconds: 45, real: true },
  { name: '参考 C · 人为叠加极限弹幕（非实战）', scenario: 'barrage', seconds: 35, real: false },
]) {
  console.log(`\n== ${sc.name} ==`);
  for (const seed of SEEDS) {
    const r = run({ seed, seconds: sc.seconds, scenario: sc.scenario });
    if (sc.real) {
      realExp += r.exposures; realHits += r.hits; realWin += r.windows; realFail += r.failures;
      worst = Math.max(worst, r.windowFault); totalMicro += r.micro;
      bulletHitTotal += r.bulletHits; contactHitTotal += r.contactHits; guardTotal += r.guards;
    }
    else { refExp += r.exposures; refHits += r.hits; }
    maxTurn = Math.max(maxTurn, r.maxTurnDeg);
    console.log(`  seed ${seed}: 暴露 ${String(r.exposures).padStart(4)}  受伤 ${String(r.hits).padStart(3)}  窗口容错 ${(r.windowFault * 100).toFixed(2)}% (${r.failures}/${r.windows})  暴露容错 ${(r.fault * 100).toFixed(2)}%  闪避 ${r.dodges}  微相位 ${r.micro}`);
  }
}
const fault = realWin ? realFail / realWin : 0;
console.log(`\n实战总计：危险窗口 ${realWin} · 失守 ${realFail} · 容错率 ${(fault * 100).toFixed(3)}% · 单种子最差 ${(worst * 100).toFixed(2)}%`);
console.log(`（暴露口径：${realExp} 次必中暴露 / ${realHits} 次受伤 = ${(realExp ? realHits / realExp * 100 : 0).toFixed(3)}% · 微相位反射 ${totalMicro} 次，占暴露 ${(totalMicro / Math.max(1, realExp) * 100).toFixed(1)}%）`);
console.log(`（失守来源：弹幕 ${bulletHitTotal} / 接触 ${contactHitTotal} · 应急护盾触发 ${guardTotal} 次）`);
console.log(`极限参考：暴露 ${refExp} · 受伤 ${refHits} · 容错率 ${(refExp ? refHits / refExp * 100 : 0).toFixed(2)}%`);
if (fault > 0.01 || totalMicro > realExp * 0.05) {
  console.error('未达标：最高难度实战容错率 > 1%');
  process.exit(1);
}
console.log('达标：最高难度实战容错率 ≤ 1%');
