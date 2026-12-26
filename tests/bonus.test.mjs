// 回响审判 · 躲避球 —— 逻辑单测
import assert from 'node:assert/strict';
import { VERSION, DIFFICULTIES, DIFFICULTY_MAP, BOSSES, BOSS_MAP, ACTS, ACHIEVEMENTS, OBSERVER_PRESETS } from '../bonus/data.js';
import { ATTACKS, ATTACK_MAP, spawnBall, spawnHazard } from '../bonus/patterns.js';
import { DodgeEngine, stepSoulMotion, stepBullet, bulletHits } from '../bonus/engine.js';
import { ObserverProtocol } from '../bonus/cheats.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}
const advance = (e, sec, input = {}) => { for (let i = 0; i < sec * 60; i++) e.step(1 / 60, input); };

console.log('=== 回响审判 · 躲避球逻辑单测 ===');

test('数据表完整且引用有效', () => {
  assert.equal(VERSION, '1.0.0');
  assert.equal(DIFFICULTIES.length, 4);
  assert.equal(BOSSES.length, 3);
  assert.equal(ACTS.length, 4);
  assert.ok(ATTACKS.length >= 20);
  for (const b of BOSSES) for (const id of b.attacks) assert.ok(ATTACK_MAP[id], `${b.id} 引用了不存在的招式 ${id}`);
  for (const p of Object.values(OBSERVER_PRESETS)) assert.ok(p.name && p.desc);
  assert.ok(ACHIEVEMENTS.length >= 6);
});

test('难度曲线：简单明显友好，审判级明显更难', () => {
  const easy = DIFFICULTY_MAP.easy, hard = DIFFICULTY_MAP.judgement;
  assert.ok(easy.bulletSpeed < hard.bulletSpeed);
  assert.ok(easy.density < hard.density);
  assert.ok(easy.hitbox < hard.hitbox);
  assert.ok(easy.hp > hard.hp);
  assert.equal(easy.hint, true);
  assert.equal(hard.mindRead, true);
});

test('对话 → 命令 → 攻击 → 回合结束流程', () => {
  const e = new DodgeEngine({ difficulty: 'easy', seed: 7 });
  assert.equal(e.state, 'dialogue');
  for (let i = 0; i < 60 && e.state === 'dialogue'; i++) e.skipDialogue();
  assert.equal(e.state, 'command');
  assert.ok(e.chooseAct('endure'));
  assert.equal(e.state, 'attack');
  assert.ok(e.attack && ATTACK_MAP[e.attack.id]);
  advance(e, 12, { x: 1, y: 0 });
  assert.ok(e.round >= 1);
  assert.ok(e.stats.rounds >= 1);
});

test('心形自由移动与边界约束', () => {
  const s = { x: 180, y: 108, vx: 0, vy: 0, radius: 5.2, mode: 'red', onGround: false, jumps: 0 };
  for (let i = 0; i < 60; i++) stepSoulMotion(s, { x: 1, y: -1 }, 1 / 60, {});
  assert.ok(s.x > 180 && s.y < 108);
  for (let i = 0; i < 300; i++) stepSoulMotion(s, { x: 1, y: 1 }, 1 / 60, {});
  assert.ok(s.x <= 360 - 6 - s.radius + 0.01 && s.y <= 216 - 6 - s.radius + 0.01);
});

test('蓝心重力与跳跃落地', () => {
  const s = { x: 180, y: 40, vx: 0, vy: 0, radius: 5.2, mode: 'blue', onGround: false, jumps: 1 };
  stepSoulMotion(s, { x: 0, jump: true }, 1 / 60, {});
  assert.ok(s.vy < 0, '起跳应向上');
  advanceBlue(s);
  assert.ok(s.onGround, '最终应落地');
  assert.ok(s.y <= 216 - 9 - s.radius + 0.01);
});
function advanceBlue(s) { for (let i = 0; i < 180; i++) stepSoulMotion(s, {}, 1 / 60, {}); }

test('弹幕推进：折墙反弹与重力弹跳', () => {
  const p = { x: 180, y: 108 };
  const wall = spawnBall(new DodgeEngine(), { x: 20, y: 100, vx: -120, vy: 0, kind: 'wall' });
  for (let i = 0; i < 20; i++) stepBullet(wall, 1 / 60, p, DIFFICULTY_MAP.normal);
  assert.ok(wall.vx > 0 && wall.bounces >= 1, '折墙球应反弹');
  const bounce = spawnBall(new DodgeEngine(), { x: 100, y: 20, vx: 0, vy: 0, kind: 'bounce', data: { grav: 135 } });
  for (let i = 0; i < 180; i++) stepBullet(bounce, 1 / 60, p, DIFFICULTY_MAP.normal);
  assert.ok(bounce.bounces >= 1, '重力球应触底弹跳');
});

test('判定半径：简单版更小、心形判定小于视觉球', () => {
  assert.ok(DodgeEngine.prototype.constructor);
  const easy = new DodgeEngine({ difficulty: 'easy' });
  const judge = new DodgeEngine({ difficulty: 'judgement' });
  assert.ok(easy.player.hitRadius < judge.player.hitRadius);
  assert.ok(easy.player.hitRadius < easy.player.radius);
});

test('反击命令可发射光弹并削减 Boss 耐力', () => {
  const e = new DodgeEngine({ difficulty: 'easy', seed: 11 });
  while (e.state === 'dialogue') e.skipDialogue();
  e.commandSel = ACTS.findIndex(a => a.id === 'counter');
  e.confirmCommand();
  const hp0 = e.boss.hp;
  assert.ok(e.triggerCounter());
  assert.equal(e.shots.length, 1);
  for (let i = 0; i < 60; i++) e.step(1 / 60, {});
  assert.ok(e.stats.counterHits >= 1 && e.boss.hp < hp0);
});

test('护盾命令可手动格挡并扣 1 点生命作为代价', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 3 });
  while (e.state === 'dialogue') e.skipDialogue();
  const hp0 = e.player.hp;
  e.commandSel = ACTS.findIndex(a => a.id === 'guard');
  e.confirmCommand();
  assert.equal(e.player.guardCharges, 1);
  assert.equal(e.player.hp, hp0 - 1);
  assert.ok(e.triggerGuard());
  assert.equal(e.player.guardCharges, 0);
  assert.ok(e.player.invuln > 0);
});

test('受击触发 KR 侵蚀但不单独致死', () => {
  const e = new DodgeEngine({ difficulty: 'judgement', seed: 5 });
  while (e.state === 'dialogue') e.skipDialogue();
  e.chooseAct('endure');
  e.player.hp = 2;
  spawnBall(e, { x: e.player.x, y: e.player.y, vx: 0, vy: 0, r: 6 });
  e._updateBullets(1 / 60);
  assert.equal(e.player.hp, 1);
  assert.ok(e.player.kr > 0);
  e.bullets.length = 0;
  e.state = 'command';
  advance(e, 4, {});
  assert.ok(e.player.hp >= 1, 'KR 不应把最后 1 点血扣到 0');
});

test('全部 22 种招式均可实际发射弹幕或危险物', () => {
  for (const a of ATTACKS) {
    const obs = new ObserverProtocol();
    obs.flags.god = true;
    const e = new DodgeEngine({ difficulty: 'normal', seed: 99, observer: obs });
    e.player.invuln = 999;
    e.beginAttack(a.id);
    advance(e, 4, {});
    assert.ok(e.bullets.length + e.hazards.length > 0, `招式 ${a.id} 未产生任何弹幕/危险物`);
  }
});

test('AI 预览命令与实际选择一致', () => {
  const obs = new ObserverProtocol();
  const e = new DodgeEngine({ difficulty: 'normal', seed: 12, observer: obs });
  while (e.state === 'dialogue') e.skipDialogue();
  const pick = obs.previewCommand(e);
  assert.ok(ACTS.some(a => a.id === pick));
  assert.ok(obs.autoCommand(e));
  assert.equal(e.act, pick);
});

test('观测者预设、开关、指令与辅助标记', () => {
  const obs = new ObserverProtocol();
  const e = new DodgeEngine({ difficulty: 'judgement', seed: 21, observer: obs });
  obs.unlock();
  assert.ok(obs.applyPreset('practice').includes('背板练习'));
  assert.equal(obs.flags.autoPilot, true);
  assert.equal(obs.flags.pathViz, true);
  obs.syncEngine(e, 0);
  assert.equal(e.assisted, true);
  assert.ok(e.assistFlags.includes('autoPilot'));
  while (e.state === 'dialogue') e.skipDialogue();
  e.chooseAct('endure');
  spawnBall(e, { x: 180, y: 108, vx: 20, vy: 20, r: 6, life: 9 });
  assert.ok(obs.cheatAction(e, 'clearBullets').includes('清空'));
  assert.equal(e.bullets.length, 0);
  assert.ok(obs.cheatAction(e, 'heal').includes('生命'));
  assert.equal(e.player.hp, e.player.maxHp);
  obs.applyPreset('reset');
  assert.equal(obs.flags.autoPilot, false);
});

test('相同种子与输入完全确定性', () => {
  const run = () => {
    const e = new DodgeEngine({ difficulty: 'normal', seed: 4242 });
    while (e.state === 'dialogue') e.skipDialogue();
    e.chooseAct('endure');
    advance(e, 8, { x: 0.6, y: -0.4 });
    return { round: e.round, hits: e.stats.hits, bullets: e.bullets.length, x: e.player.x.toFixed(3), hp: e.player.hp };
  };
  assert.deepEqual(run(), run());
});

console.log(`\n结果：${passed} 组全部通过`);
