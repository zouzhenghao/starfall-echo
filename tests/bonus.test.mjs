// 回响审判 · 躲避球 2.0 —— 逻辑单测
import assert from 'node:assert/strict';
import { VERSION, DIFFICULTIES, DIFFICULTY_MAP, HEART_MODES, SKILLS, ACHIEVEMENTS, OBSERVER_PRESETS } from '../bonus/data.js';
import { ATTACKS, ATTACK_MAP, PRIMITIVES, composeAttack, spawnBall, spawnHazard, hazardHit } from '../bonus/patterns.js';
import { DodgeEngine, stepSoulMotion, stepBullet, bulletHits } from '../bonus/engine.js';
import { ObserverProtocol } from '../bonus/cheats.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}
const advance = (e, sec, input = {}) => { for (let i = 0; i < sec * 60; i++) e.step(1 / 60, input); };

console.log('=== 回响审判 · 躲避球 2.0 逻辑单测 ===');

test('数据表与招式库规模', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(DIFFICULTIES.length, 5);
  assert.equal(DIFFICULTY_MAP.singularity.aiOnly, true);
  assert.equal(Object.keys(HEART_MODES).length, 3);
  assert.equal(Object.keys(SKILLS).length, 2);
  assert.ok(Object.keys(PRIMITIVES).length >= 35, '原语应 >= 35');
  assert.ok(ATTACKS.length >= 50, '具名招式应 >= 50');
  assert.ok(ACHIEVEMENTS.length >= 8);
  for (const a of ATTACKS) for (const [p] of a.parts) assert.ok(PRIMITIVES[p], `招式 ${a.id} 引用了未知原语 ${p}`);
});

test('难度曲线：简单友好、审判级极难', () => {
  const e = DIFFICULTY_MAP.easy, j = DIFFICULTY_MAP.judgement;
  assert.ok(e.bulletSpeed < j.bulletSpeed && e.density < j.density && e.hp > j.hp);
  assert.ok(e.hitbox < j.hitbox && e.ramp < j.ramp && e.hp >= 30 && j.hp <= 8);
  assert.equal(e.hint, true);
  assert.equal(j.telegraph < e.telegraph, true);
  const s = DIFFICULTY_MAP.singularity;
  assert.ok(s.bulletSpeed > j.bulletSpeed && s.density > j.density && s.hp < j.hp && s.ramp > j.ramp);
});

test('进入即开打：无剧情、无对话、无命令状态', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 3 });
  assert.equal(e.state, 'playing');
  assert.ok(e.attack && e.attack.def.name);
  assert.equal(e.player.hp, 20);
  advance(e, 1, { x: 1, y: 0 });
  assert.equal(e.state, 'playing');
  assert.ok(e.time >= 0.9);
});

test('随时间升阶：速度、密度、连击倍率递增', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 9 });
  const s0 = e.speedNow, d0 = e.densityNow;
  e.ob = new ObserverProtocol(); e.ob.flags.god = true;
  advance(e, 50, {});
  assert.ok(e.phase >= 2);
  assert.ok(e.speedNow > s0 && e.densityNow > d0);
  assert.ok(e.comboMult >= 1.25);
  assert.ok(e.scoreNow > 0);
});

test('红心自由移动、蓝心重力跳跃、橙心移动免疫', () => {
  const s = { x: 180, y: 108, vx: 0, vy: 0, radius: 5.2, mode: 'red', onGround: false, jumps: 0 };
  for (let i = 0; i < 30; i++) stepSoulMotion(s, { x: 1, y: -1 }, 1 / 60, {});
  assert.ok(s.x > 180 && s.y < 108);
  s.mode = 'blue'; s.y = 40; s.vy = 0; s.jumps = 1;
  stepSoulMotion(s, { x: 0, jump: true }, 1 / 60, { doubleJump: true });
  assert.ok(s.vy < 0, '蓝心应起跳向上');
  for (let i = 0; i < 180; i++) stepSoulMotion(s, {}, 1 / 60, { doubleJump: true });
  assert.ok(s.onGround, '蓝心应落地');
  const orange = spawnBall(new DodgeEngine(), { x: 100, y: 100, vx: 0, vy: 0, r: 6, kind: 'orange' });
  const moving = { mode: 'orange', vx: 80, vy: 0 };
  const still = { mode: 'orange', vx: 0, vy: 0 };
  assert.equal(bulletHits(orange, 100, 100, 3, moving), false, '橙心移动应免疫橙球');
  assert.equal(bulletHits(orange, 100, 100, 3, still), true, '橙心静止应被橙球命中');
});

test('主动技能：冲刺无敌位移、回响爆发清场、护盾格挡', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 11 });
  e.bullets.length = 0;
  assert.ok(e.dash({ x: 1, y: 0 }));
  assert.ok(e.player.dashTime > 0 && e.player.invuln > 0 && e.player.dashCd > 0);
  advance(e, 0.2, { x: 1, y: 0 });
  assert.ok(e.player.x > 180);
  assert.equal(e.dash({ x: 1, y: 0 }), false, '冷却中不能重复冲刺');
  for (let i = 0; i < 6; i++) spawnBall(e, { x: e.player.x + 20, y: e.player.y, vx: 0, vy: 0, r: 4 });
  const cleared0 = e.stats.cleared;
  assert.ok(e.burst());
  assert.equal(e.bullets.length, 0);
  assert.ok(e.stats.cleared - cleared0 >= 6);
  e.player.guardCharges = 1;
  assert.ok(e.triggerGuard());
  assert.equal(e.player.guardCharges, 0);
  assert.equal(e.stats.guards, 1);
});

test('拾取物：星尘、回血、护盾、充能', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 5 });
  e.player.hp = 10; e.player.dashCd = 2;
  for (const [kind, y] of [['star', 108], ['heart', 109], ['shield', 110], ['energy', 111]]) {
    e.pickups.push({ kind, x: e.player.x, y, r: 5.2, age: 0, life: 7 });
    e._updatePickups(1 / 60);
  }
  assert.equal(e.stats.stars, 1);
  assert.equal(e.player.hp, 11);
  assert.equal(e.player.guardCharges, 1);
  assert.ok(e.player.dashCd < 2);
});

test('场地机关：激光、地刺、传送门、引力场', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 8 });
  e.ob = new ObserverProtocol(); e.ob.flags.god = true;
  const laser = spawnHazard(e, { kind: 'laser', axis: 'h', pos: e.player.y, warn: 0.1, active: 0.5, thickness: 8 });
  assert.equal(hazardHit(laser, 100, e.player.y, 3), false, '预警期不判定伤害');
  laser.t = 0.2;
  assert.equal(hazardHit(laser, 100, e.player.y, 3), true);
  const spike = spawnHazard(e, { kind: 'spike', side: 'bottom', warn: 0.1, active: 0.5, gapX: 180, gapW: 50 });
  spike.t = 0.2;
  assert.equal(hazardHit(spike, 180, 210, 3), false, '地刺缺口安全');
  assert.equal(hazardHit(spike, 60, 210, 3), true);
  e.hazards.length = 0;
  e.player.x = 40; e.player.y = 40;
  spawnHazard(e, { kind: 'portal', x: 40, y: 40, tx: 300, ty: 170, r: 15, warn: 0.1, active: 2, rawWarn: true });
  advance(e, 0.25, {});
  assert.ok(Math.hypot(e.player.x - 300, e.player.y - 170) < 3, '传送门应把心形送到出口');
  assert.equal(e.stats.portals, 1);
  e.hazards.length = 0;
  e.player.x = 180; e.player.y = 108;
  spawnHazard(e, { kind: 'gravity', x: 240, y: 108, r: 80, pull: 120, warn: 0.05, active: 2, rawWarn: true });
  const x0 = e.player.x;
  advance(e, 0.4, {});
  assert.ok(e.player.x > x0, '引力场应拉向中心');
});

test('全部 51 种招式与随机组合招式均能实际发射弹幕或机关', () => {
  for (const a of ATTACKS) {
    const obs = new ObserverProtocol(); obs.flags.god = true;
    const e = new DodgeEngine({ difficulty: 'normal', seed: 99, observer: obs });
    e.attack = { def: a, t: 0, st: {}, parts: a.parts.map(([p, cfg]) => ({
      fn: PRIMITIVES[p], cfg: cfg || {},
    })) };
    e.player.invuln = 999;
    for (let i = 0; i < 60 * 2.5; i++) e.step(1 / 60, {});
    assert.ok(e.bullets.length + e.hazards.length + e.pickups.length > 0, `招式 ${a.id} 未产生弹幕/机关`);
  }
  const e = new DodgeEngine({ difficulty: 'judgement', seed: 77 });
  const combo = composeAttack(e, 4);
  assert.ok(combo.parts.length >= 4 && combo.combo);
});

test('观测者预设、开关、指令与辅助标记', () => {
  const obs = new ObserverProtocol();
  const e = new DodgeEngine({ difficulty: 'judgement', seed: 21, observer: obs });
  obs.unlock();
  assert.ok(obs.applyPreset('practice').includes('背板练习'));
  assert.equal(obs.flags.autoPilot, true);
  obs.syncEngine(e, 0);
  assert.equal(e.assisted, true);
  assert.ok(e.assistFlags.includes('autoPilot'));
  spawnBall(e, { x: 180, y: 108, vx: 20, vy: 20, r: 6, life: 9 });
  assert.ok(obs.cheatAction(e, 'clearBullets').includes('清空'));
  assert.equal(e.bullets.length, 0);
  assert.ok(obs.cheatAction(e, 'heal').includes('生命'));
  assert.equal(e.player.hp, e.player.maxHp);
  assert.ok(obs.cheatAction(e, 'switchHeart').includes('切换'));
  assert.ok(obs.cheatAction(e, 'summonFinal').includes('审判终章'));
  assert.equal(e.attack.def.id, 'finalJudgement');
  obs.applyPreset('reset');
  assert.equal(obs.flags.autoPilot, false);
  for (const p of Object.values(OBSERVER_PRESETS)) assert.ok(p.name && p.desc);
});

test('相同种子与输入完全确定性', () => {
  const run = () => {
    const e = new DodgeEngine({ difficulty: 'normal', seed: 4242 });
    advance(e, 8, { x: 0.6, y: -0.4 });
    return { phase: e.phase, hits: e.stats.hits, bullets: e.bullets.length, x: e.player.x.toFixed(3), score: e.scoreNow };
  };
  assert.deepEqual(run(), run());
});

test('慢放默认关闭，手动开启后可回放并解说 AI 通过机制', () => {
  const obs = new ObserverProtocol();
  const e = new DodgeEngine({ difficulty: 'singularity', seed: 42, observer: obs });
  obs.syncEngine(e, 0);
  assert.ok(obs.applyPreset('spectacle').includes('AI 观赏'));
  assert.equal(obs.flags.autoReplay, false, '观赏预设不得默认开启慢放');
  assert.equal(obs.triggerReplay('测试瞬间', '人类躲不掉', 'AI 用轨迹仿真与微相位通过'), false, '未手动开启时不得慢放');
  assert.equal(obs.flags.showDecision, true);
  assert.equal(obs.flags.god, false);
  obs.setFlag('autoReplay', true);
  const ok = obs.triggerReplay('测试瞬间', '人类躲不掉', 'AI 用轨迹仿真与微相位通过');
  assert.equal(ok, true);
  assert.equal(obs.replay.active, true);
  assert.equal(obs.replayTimeScale, 0.22);
  assert.ok(obs.replay.why.includes('人类') && obs.replay.how.includes('AI'));
  assert.ok(obs.decisionText().includes('✦'));
  obs.tickReplay(4.0);
  assert.equal(obs.replay.active, false);
  assert.equal(obs.replayTimeScale, 1);
});

test('自定义模式：自然高密弹幕 / 零补给 / 多轮反复演算 / 慢放可选', () => {
  const obs = new ObserverProtocol();
  const msg = obs.applyCustomMode('limit');
  assert.ok(msg.includes('AI 极限演算'));
  assert.equal(obs.flags.dropRate, 0);
  assert.equal(obs.flags.computePasses, 6);
  assert.equal(obs.flags.replayScale, 0.18);
  assert.equal(obs.flags.replayDur, 3.2);
  assert.equal(obs.flags.autoReplay, false, '极限模式慢放必须默认关闭');
  const e = new DodgeEngine({ difficulty: 'singularity', seed: 7, observer: obs,
    challenge: { dropRate: 0 } });
  obs.syncEngine(e, 0);
  for (let i = 0; i < 60 * 2; i++) e.step(1 / 60, { x: 0, y: 0 });
  assert.equal(e.corridor, undefined, '不得存在人为唯一走廊');
  assert.equal(e.hazards.filter(h => h.kind === 'blockade').length, 0, '不再生成封锁幕');
  assert.equal(e.pickups.length, 0, '零补给不应生成任何拾取物');
  e.player.invuln = 99;
  let sawTarget = false;
  for (let i = 0; i < 60 * 3 && (!sawTarget || obs.compute.iterations < 150); i++) {
    obs.tickReplay(1 / 60); obs.syncEngine(e, 1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
    if (obs.compute.target) sawTarget = true;
  }
  assert.ok(obs.compute.passes >= 6, 'AI 应执行 6 轮反复演算');
  assert.ok(obs.compute.iterations > 100, 'AI 应累计多轮轨迹计算');
  assert.ok(sawTarget, 'AI 应给出本帧规划落点');
  assert.equal(obs.triggerReplay('测试', '人类躲不掉', 'AI 逐轮演算穿过'), false, '未手动开启时不得慢放');
  obs.setFlag('autoReplay', true);
  assert.equal(obs.triggerReplay('测试', '人类躲不掉', 'AI 逐轮演算穿过'), true, '手动开启后可慢放');
  assert.equal(obs.replayTimeScale, 0.18, '极限模式慢放应为 0.18× 流畅区间');
  assert.equal(obs.replay.dur, 3.2);
});

test('相位复活在弹幕遍历中途触发不应崩溃', () => {
  const obs = new ObserverProtocol();
  obs.applyCustomMode('limit');
  const e = new DodgeEngine({ difficulty: 'normal', seed: 11, observer: obs });
  obs.syncEngine(e, 0);
  e.player.hp = 1; e.player.invuln = 0;
  for (let i = 0; i < 60; i++) spawnBall(e, { x: e.player.x - 12 + i * 0.3, y: e.player.y, vx: 90, vy: 0, r: 4 });
  for (const b of e.bullets) b.spawnGrace = 0; // 跳过生成宽限，专测遍历中途复活
  e.step(1 / 60, {});
  assert.ok(e.player.hp > 0, '复活后应继续存活');
  assert.equal(obs.revivesLeft, 2);
  assert.equal(e.state, 'playing');
});

test('v2.5：慢放默认关闭，手动开启后精准触发（普通不误报、极难不漏报）', () => {
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  assert.equal(obs.flags.autoReplay, false, '慢动作必须默认关闭');
  obs.setFlag('autoReplay', true);
  const normal = new DodgeEngine({ difficulty: 'normal', seed: 3, observer: obs });
  obs.syncEngine(normal, 0);
  assert.equal(obs.humanGate(normal).ok, false, '标准难度不应宣称人类躲不掉');
  assert.equal(obs.triggerReplay('普通闪避', '人类躲不掉', 'AI 闪避'), false);
  assert.ok(obs.replay.suppressed >= 1, '应记录误报抑制次数');
  const sing = new DodgeEngine({ difficulty: 'singularity', seed: 3, observer: obs });
  obs.syncEngine(sing, 0);
  assert.equal(obs.humanGate(sing).ok, true, '极度困难必须允许慢放');
  assert.equal(obs.triggerReplay('极难唯一路径', '人类躲不掉', 'AI 演算'), true);
  assert.equal(obs.replay.active, true);
});

test('最强 AI 支持驻足与变速推算（非一直满速乱走）', () => {
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  const e = new DodgeEngine({ difficulty: 'singularity', seed: 17, observer: obs });
  obs.syncEngine(e, 0);
  let sawPause = false, sawSlow = false;
  for (let i = 0; i < 60 * 12; i++) {
    obs.tickReplay(1 / 60); obs.syncEngine(e, 1 / 60);
    const input = obs.autoInput(e, 1 / 60);
    if (obs.compute.throttle < 0.12) sawPause = true;
    if (obs.compute.throttle < 0.7) sawSlow = true;
    e.step(1 / 60, input);
    if (e.state !== 'playing') break;
  }
  assert.ok(sawPause || sawSlow, 'AI 应实际推算并采用驻足/缓行，而非一直满速');
  assert.equal(e.stats.hits, 0, '驻足/变速候选不应破坏零伤');
});

test('v2.4：极度困难压力阶与观测者等级同步升级（非必死）', () => {
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  const e = new DodgeEngine({ difficulty: 'singularity', seed: 23, observer: obs });
  obs.setFlag('choke', true);
  obs.syncEngine(e, 0);
  const s0 = e.speedNow;
  assert.equal(e.observerTier, 0);
  e.time = 95;
  assert.equal(e.observerTier, 3);
  assert.ok(e.speedNow > s0 * 1.2, '压力阶应提高弹速');
  assert.ok(e.speedNow < s0 * 3.2, '含时间 ramp 与压力阶的总弹速必须有上限，不得必死');
  obs.syncEngine(e, 0);
  e.player.invuln = 999;
  for (let i = 0; i < 60 * 3; i++) {
    obs.tickReplay(1 / 60); obs.syncEngine(e, 1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
  }
  assert.ok(obs.compute.passes >= 7, '观测者等级应提高演算轮数');
  assert.ok(obs.decisionText().includes('观测者 Lv.'), '决策栏应显示观测者等级');
});

test('v2.5：阶段试炼轮换、达成即时奖励，且零补给挑战不回血不给护盾', () => {
  const e = new DodgeEngine({ difficulty: 'normal', seed: 915 });
  assert.equal(e.trial.id, 'flawless');
  e.stageStreak = 20;
  e._updateTrial(1 / 60);
  assert.equal(e.trialDone, true);
  assert.equal(e.stats.trials, 1);
  assert.equal(e.player.guardCharges, 1);
  assert.ok(e.scoreNow > 0);

  e._startTrial(2);
  assert.equal(e.trial.id, 'collector');
  assert.equal(e.trialDone, false);
  e.stageStars = 4;
  e._updateTrial(1 / 60);
  assert.equal(e.trialDone, true);
  assert.equal(e.stats.trials, 2);

  const s = new DodgeEngine({ difficulty: 'normal', seed: 916, challenge: { dropRate: 0 } });
  s.player.hp = 4;
  s._startTrial(2);
  s.stageStars = 4;
  s._updateTrial(1 / 60);
  assert.equal(s.stats.trials, 1);
  assert.equal(s.player.hp, 4, '零补给试炼不得回血');
  assert.equal(s.player.guardCharges, 0, '零补给试炼不得给护盾');
  assert.ok(s.stats.trialStars > 0, '零补给试炼仍给分数星尘');
});

test('v2.7：五档难度梯度明确区分，前四档人类可玩，AI 全档可演算，无人为走廊', () => {
  assert.equal(DIFFICULTIES.length, 5);
  for (let i = 1; i < DIFFICULTIES.length; i++) {
    const a = DIFFICULTIES[i - 1], b = DIFFICULTIES[i];
    assert.ok(b.bulletSpeed > a.bulletSpeed, `${b.name} 弹速应高于 ${a.name}`);
    assert.ok(b.density > a.density, `${b.name} 密度应高于 ${a.name}`);
    assert.ok(b.hp < a.hp, `${b.name} 生命应少于 ${a.name}`);
    assert.ok(b.attackGap < a.attackGap, `${b.name} 招式节奏应更快`);
    assert.ok(b.phaseLen < a.phaseLen, `${b.name} 阶段间隔应更短`);
    assert.ok(b.scoreMult > a.scoreMult, `${b.name} 得分倍率应更高`);
  }
  assert.equal(DIFFICULTIES.filter(d => !d.aiOnly).length, 4, '前四档均为人类可玩难度');
  const e = new DodgeEngine({ difficulty: 'hard', seed: 33 });
  assert.equal(e.corridor, undefined, '不得存在人为唯一零伤走廊');
  assert.equal(e.hazards.filter(h => h.kind === 'blockade').length, 0);
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  const eh = new DodgeEngine({ difficulty: 'normal', seed: 33, observer: obs });
  obs.syncEngine(eh, 0);
  for (let i = 0; i < 60 * 3; i++) {
    obs.syncEngine(eh, 1 / 60);
    eh.step(1 / 60, obs.autoInput(eh, 1 / 60));
  }
  assert.equal(eh.stats.hits, 0, 'AI 在标准难度应零伤');
});

console.log(`\n结果：${passed} 组全部通过`);
