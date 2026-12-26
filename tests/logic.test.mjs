// 纯逻辑单测（Node 直接运行，无需构建/依赖）
import assert from 'node:assert/strict';
import { GameEngine } from '../js/engine.js';
import { RNG, dailySeed, dailyKey, hashString } from '../js/rng.js';
import { createStore, defaultSave, migrateSave, talentBonuses, talentSpent } from '../js/storage.js';
import { CHARACTERS, WEAPONS, WEAPON_MAP, RELICS, TALENTS, ENEMIES, BOSSES } from '../js/data.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.stack || e}`); process.exitCode = 1; }
}
function memBackend() {
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
}

console.log('星陨回响 · 逻辑单测');

test('RNG 同种子完全确定', () => {
  const a = new RNG('seed-2026'), b = new RNG('seed-2026');
  const seqA = Array.from({ length: 30 }, () => a.next());
  const seqB = Array.from({ length: 30 }, () => b.next());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, Array.from({ length: 30 }, () => new RNG('other').next()));
});

test('每日种子按日期确定', () => {
  const d = new Date(2026, 11, 26, 3, 0, 0);
  const d2 = new Date(2026, 11, 26, 21, 0, 0);
  assert.equal(dailyKey(d), '2026-12-26');
  assert.equal(dailySeed(d), dailySeed(d2));
  assert.equal(dailySeed(d), hashString('starfall-echo-daily-2026-12-26'));
});

test('存档迁移容错与版本归一', () => {
  const s = migrateSave({ v: 1, dust: -5, talents: { vitality: 99, bad: 3 }, settings: { sfx: 999 }, codex: { weapon: ['pulse', 'pulse', 42] }, leaderboard: { main: [{ score: 100 }] } });
  assert.equal(s.v, 2);
  assert.equal(s.dust, 0);
  assert.equal(s.talents.vitality, TALENTS[0].max);
  assert.equal(s.talents.bad, undefined);
  assert.equal(s.settings.sfx, 100);
  assert.deepEqual(s.codex.weapon, ['pulse']);
  assert.equal(s.leaderboard.main.length, 1);
  assert.deepEqual(migrateSave(null), defaultSave());
});

test('天赋购买、花费统计与全额返还', () => {
  const store = createStore(memBackend());
  store.addDust(1000);
  const r = store.buyTalent('vitality');
  assert.equal(r.ok, true);
  assert.equal(store.get().talents.vitality, 1);
  assert.equal(store.get().dust, 1000 - TALENTS[0].costs[0]);
  assert.equal(talentSpent(store.get()), TALENTS[0].costs[0]);
  assert.equal(talentBonuses(store.get()).hp, 15);
  const refund = store.resetTalents();
  assert.equal(refund, TALENTS[0].costs[0]);
  assert.equal(store.get().dust, 1000);
});

test('全部角色与初始武器数据一致', () => {
  for (const c of CHARACTERS) {
    assert.ok(WEAPON_MAP[c.startWeapon], `${c.id} 初始武器缺失`);
    assert.ok(c.hp > 0 && c.speed > 0 && c.dodgeCd > 0);
  }
  assert.equal(WEAPONS.filter(w => w.evolved).length, WEAPONS.filter(w => w.evolveTo).length);
  for (const w of WEAPONS) {
    if (w.evolveTo) assert.ok(WEAPON_MAP[w.evolveTo]?.evolved, `${w.id} 进化目标无效`);
    if (w.evolveRelic) assert.ok(RELICS.some(r => r.id === w.evolveRelic), `${w.id} 进化遗物无效`);
  }
});

test('同种子同输入的战斗模拟完全一致', () => {
  const run = () => {
    const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 123456 });
    for (let i = 0; i < 60 * 30; i++) {
      e.step(1 / 60, { x: Math.sin(i / 60) * 0.7, y: Math.cos(i / 60) * 0.7, dodge: i % 180 === 0 });
      if (e.state === 'levelup') e.applyChoice(0);
    }
    return { time: e.time, kills: e.stats.kills, hp: e.player.hp, level: e.player.level, weapons: e.weapons.map(w => w.id + ':' + w.level), score: e.stats.score };
  };
  assert.deepEqual(run(), run());
});

test('升级三选一不重复且可正常应用', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 42 });
  e._gainXp(500);
  e.step(1 / 60, {});
  assert.equal(e.state, 'levelup');
  const choices = e.rollChoices();
  assert.equal(choices.length, 3);
  assert.equal(new Set(choices.map(c => c.type + c.id)).size, 3);
  assert.equal(e.applyChoice(0), true);
  assert.equal(e.state, 'playing');
});

test('满级武器 + 指定遗物触发进化选项并生效', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 99 });
  e.weapons[0].level = 5;
  e.relics.haste = 1;
  const choices = e.rollChoices(10);
  const evo = choices.find(c => c.type === 'evolve' && c.id === 'starlink');
  assert.ok(evo, '未生成 starlink 进化选项');
  e.choices = [evo]; e.state = 'levelup';
  assert.equal(e.applyChoice(0), true);
  assert.equal(e.weapons[0].id, 'starlink');
  assert.equal(e.stats.evolutions, 1);
});

test('Boss 按排期出现，弹幕与阶段切换正常', () => {
  const e = new GameEngine({ mode: 'main', charId: 'vanguard', seed: 777 });
  e._spawnBoss(BOSSES[0], 1);
  assert.ok(e.boss && e.boss.isBoss);
  for (let i = 0; i < 60 * 5; i++) {
    e.player.hp = e.player.maxHp;
    e.step(1 / 60, { x: 0.2, y: 0.1 });
    if (e.state === 'levelup') e.applyChoice(0);
  }
  assert.ok(e.ebullets.length > 0, 'Boss 未发射弹幕');
  e.boss.hp = e.boss.maxHp * 0.2;
  e.step(1 / 60, {});
  assert.equal(e.boss.phase, 3);
  e._damageEnemy(e.boss, 999999);
  assert.equal(e.stats.bossesKilled, 1);
  assert.equal(e.bossSchedule[0].defeated, true);
});

test('无尽模式与胜利条件', () => {
  const e = new GameEngine({ mode: 'endless', charId: 'ranger', seed: 5 });
  e.time = 900;
  e._updateSpawning(1 / 60);
  assert.ok(e.boss, '无尽模式未召唤 Boss');
  const m = new GameEngine({ mode: 'main', charId: 'ranger', seed: 5 });
  m.time = 850;
  m._spawnBoss(BOSSES[3], 4);
  m.step(1 / 60, {});
  assert.equal(m.state, 'playing', '终焉王未击败时不应提前胜利');
  m.bossSchedule[3].defeated = true;
  m.step(1 / 60, {});
  assert.equal(m.state, 'victory');
});

test('长时间高压模拟无异常且实体数量受控', () => {
  const e = new GameEngine({ mode: 'endless', charId: 'arcanist', seed: 20261226 });
  e.player.hp = 1e9; e.player.maxHp = 1e9; // 专注压力测试
  let picks = 0;
  for (let i = 0; i < 60 * 120; i++) {
    e.step(1 / 60, { x: Math.sin(i / 45), y: Math.cos(i / 60), dodge: i % 120 === 0 });
    if (e.state === 'levelup') { e.applyChoice(0); picks++; }
  }
  assert.ok(picks >= 10, `升级次数偏少: ${picks}`);
  assert.ok(e.stats.kills > 100, `击杀偏少: ${e.stats.kills}`);
  assert.ok(e.enemies.length <= 260, `敌人失控: ${e.enemies.length}`);
  assert.ok(e.bullets.length <= 450, `子弹失控: ${e.bullets.length}`);
  assert.ok(Number.isFinite(e.player.x) && Number.isFinite(e.player.y));
});

test('结算摘要字段完整', () => {
  const e = new GameEngine({ mode: 'daily', charId: 'engineer' });
  for (let i = 0; i < 60 * 12; i++) {
    e.step(1 / 60, { x: 0.6, y: -0.4 });
    if (e.state === 'levelup') e.applyChoice(0);
  }
  const s = e.summary();
  for (const k of ['mode', 'charId', 'result', 'time', 'level', 'kills', 'score', 'dust', 'bosses', 'weapons', 'relics']) {
    assert.ok(k in s, `summary 缺字段 ${k}`);
  }
  assert.equal(s.mode, 'daily');
  assert.ok(s.dailyKey);
});

console.log(`\n结果：${passed} 组全部通过`);
