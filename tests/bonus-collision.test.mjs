// 回响审判 · 躲避球 —— 碰撞与判定可视化一致性回归测试
import assert from 'node:assert/strict';
import { DodgeEngine, bulletHits } from '../bonus/engine.js';
import { spawnBall, spawnHazard, hazardHit } from '../bonus/patterns.js';
import { ObserverProtocol } from '../bonus/cheats.js';
import { bulletCoreRadius, heartCoreRadius } from '../bonus/render.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('=== 回响审判 · 碰撞与判定可视化核对 ===');

const fresh = (difficulty = 'normal') => {
  const e = new DodgeEngine({ difficulty, seed: 7 });
  e.bullets.length = 0; e.hazards.length = 0; e.pickups.length = 0;
  e.player.invuln = 0; e.player.hp = e.player.maxHp;
  return e;
};

test('球心压到红心中心白点必中，判定与渲染半径完全一致', () => {
  const e = fresh();
  const b = spawnBall(e, { x: e.player.x, y: e.player.y, vx: 0, vy: 0, r: 5, kind: 'wall', life: 10, data: {} });
  b.spawnGrace = 0; // 跳过 0.05s 生成宽限，直接核对命中判定
  assert.equal(bulletCoreRadius(b), b.r * 0.78, '渲染实心圆必须等于 bulletHits 的判定半径系数');
  assert.equal(bulletHits(b, e.player.x, e.player.y, e.hitRadius, e.player), true, '球心与红心中心重合必须命中');
  e.step(1 / 60, {});
  assert.equal(e.player.hp, e.player.maxHp - 1, '球心命中必须扣血');
  assert.equal(e.stats.hits, 1);
});

test('球外缘擦过白点但判定未相交时不扣血，且擦弹提示可识别', () => {
  const e = fresh();
  const rr = bulletCoreRadius({ r: 5 }) + e.hitRadius;
  const b = spawnBall(e, { x: e.player.x + rr + 0.8, y: e.player.y, vx: 0, vy: 0, r: 5, kind: 'wall', life: 10, data: {} });
  assert.equal(bulletHits(b, e.player.x, e.player.y, e.hitRadius, e.player), false, '判定边缘外 0.8px 应不命中');
  e.step(1 / 60, {});
  assert.equal(e.player.hp, e.player.maxHp, '擦过不扣血');
  assert.equal(e.stats.exposures, 0);
});

test('红心中心白点半径随真实判定半径同步（含难度 / AI / 判定缩小）', () => {
  const easy = fresh('easy'), hard = fresh('hard');
  assert.ok(heartCoreRadius(easy) < heartCoreRadius(hard), '白点应随难度判定半径变化');
  assert.ok(heartCoreRadius(easy) <= easy.hitRadius && heartCoreRadius(hard) <= hard.hitRadius);
  const e = fresh('normal');
  const base = e.hitRadius, baseDot = heartCoreRadius(e);
  e.ob = new ObserverProtocol();
  e.ob.flags.autoPilot = true;
  assert.ok(e.hitRadius < base, 'AI 自动游玩判定应缩小');
  assert.ok(heartCoreRadius(e) < baseDot, 'AI 判定时白点必须同步缩小');
  e.ob.flags.smallHit = true;
  assert.ok(heartCoreRadius(e) <= e.hitRadius, '判定缩小外挂下白点不得超过判定圈');
});

test('激光命中必须扣血（修复：此前只记暴露不掉血）', () => {
  const e = fresh();
  assert.equal(hazardHit({ kind: 'laser', axis: 'h', pos: e.player.y, thickness: 10, t: 0.2, warn: 0.1 }, e.player.x, e.player.y, e.hitRadius), true);
  const laser = spawnHazard(e, { kind: 'laser', axis: 'h', pos: e.player.y, warn: 0.05, active: 1, thickness: 10 });
  laser.t = 0.2;
  e.step(1 / 60, {});
  assert.equal(e.player.hp, e.player.maxHp - 1, '激光扫到红心必须扣血');
  assert.equal(e.stats.hits, 1);
  assert.ok(e.effects.some(f => f.kind === 'hit'), '受击应有闪光反馈');
  const hpAfter = e.player.hp;
  for (let i = 0; i < 30; i++) e.step(1 / 60, {});
  assert.equal(e.player.hp, hpAfter, '同一激光的 0.6s 冷却内不得连续扣血');
});

test('地刺命中扣血、缺口安全、格挡与无敌可免疫', () => {
  const e = fresh();
  const spike = spawnHazard(e, { kind: 'spike', side: 'bottom', warn: 0.05, active: 1, gapX: 180, gapW: 50 });
  spike.t = 0.2;
  e.player.x = 180; e.player.y = 210;
  e.step(1 / 60, {});
  assert.equal(e.player.hp, e.player.maxHp, '地刺缺口安全');
  e.player.x = 60;
  e.step(1 / 60, {});
  assert.equal(e.player.hp, e.player.maxHp - 1, '踩到地刺必须扣血');

  const e2 = fresh();
  e2.player.guardCharges = 1;
  e2.triggerGuard();
  const s2 = spawnHazard(e2, { kind: 'spike', side: 'bottom', warn: 0.05, active: 1, gapX: -1, gapW: 0 });
  s2.t = 0.2;
  e2.player.y = 210;
  e2.step(1 / 60, {});
  assert.equal(e2.player.hp, e2.player.maxHp, '格挡应免疫地刺');
  assert.equal(e2.player.guardCharges, 0, '格挡应被消耗');

  const e3 = fresh();
  e3.player.invuln = 0.5;
  const l3 = spawnHazard(e3, { kind: 'laser', axis: 'h', pos: e3.player.y, warn: 0.05, active: 1, thickness: 10 });
  l3.t = 0.2;
  e3.step(1 / 60, {});
  assert.equal(e3.player.hp, e3.player.maxHp, '无敌帧应免疫激光');
});

test('橙心移动穿橙弹与静止被灼伤规则保持一致', () => {
  const e = fresh();
  e.setHeart('orange');
  e.player.vx = 90;
  const b = spawnBall(e, { x: e.player.x, y: e.player.y, vx: 0, vy: 0, r: 5, kind: 'orange', life: 10, data: {} });
  assert.equal(bulletHits(b, e.player.x, e.player.y, e.hitRadius, e.player), false, '橙心移动免疫橙弹');
  e.player.vx = 0;
  assert.equal(bulletHits(b, e.player.x, e.player.y, e.hitRadius, e.player), true, '橙心静止应被橙弹命中');
});

console.log(`碰撞核对通过 ${passed} 项`);
