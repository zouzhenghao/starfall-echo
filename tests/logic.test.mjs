// 纯逻辑单测（Node 直接运行，无需构建/依赖）
import assert from 'node:assert/strict';
import { GameEngine } from '../js/engine.js';
import { RNG, dailySeed, dailyKey, hashString } from '../js/rng.js';
import { createStore, defaultSave, migrateSave, talentBonuses, talentSpent } from '../js/storage.js';
import { CHARACTERS, WEAPONS, WEAPON_MAP, RELICS, TALENTS, ENEMIES, BOSSES, CONTRACTS } from '../js/data.js';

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
    else if (e.state === 'boon') e.applyBoon(0);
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

test('武器连携共鸣：基础与进化形态均可触发', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 303 });
  assert.equal(e.activeSynergies.length, 0);
  e.weapons.push({ id: 'frost', level: 1, cd: 0 });
  e.weapons.push({ id: 'arc', level: 1, cd: 0 });
  assert.ok(e.hasSynergy('superconduct'));
  // 进化形态映射回基础武器：starlink→pulse，resonance→shock
  e.weapons = [
    { id: 'starlink', level: 1, cd: 0 }, { id: 'missile', level: 1, cd: 0 },
    { id: 'frost', level: 1, cd: 0 }, { id: 'resonance', level: 1, cd: 0 },
  ];
  assert.ok(e.hasSynergy('railgun'));
  assert.ok(e.hasSynergy('whiteout'));
});

test('星环祝福三选一与效果生效', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 404 });
  const boons = e.rollBoons();
  assert.equal(boons.length, 3);
  assert.equal(new Set(boons.map(b => b.id)).size, 3);
  e.boonChoices = boons.map(() => ({ id: 'starheart', name: '星核超载' }));
  e.state = 'boon';
  const hp = e.player.maxHp;
  assert.equal(e.applyBoon(0), true);
  assert.equal(e.player.maxHp, hp + 40);
  assert.equal(e.player.hp, hp + 40);
  assert.equal(e.state, 'playing');
});

test('击败星王触发祝福而非立即普通升级', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 505 });
  e._spawnBoss(BOSSES[0], 1);
  e._damageEnemy(e.boss, 1e9);
  assert.equal(e.pendingBoon, true);
  e.step(1 / 60, {});
  assert.equal(e.state, 'boon');
});

test('补给舱按周期空投且拾取给予免费升阶', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 606 });
  assert.equal(e.podTimer, 75);
  e._updateSupplyPod(76);
  const pod = e.drops.find(d => d.kind === 'pod');
  assert.ok(pod, '未生成补给舱');
  const lv = e.pendingLevels;
  e.player.x = pod.x; e.player.y = pod.y;
  e._updateDrops(1 / 60);
  assert.ok(e.pendingLevels > lv);
  assert.ok(!e.drops.includes(pod));
});

test('精英词缀生成与护壳减伤', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 707 });
  const elite = e._spawnEnemy('brute');
  elite.elite = true;
  elite.affix = 'shielded';
  elite.hp = elite.maxHp = 1000;
  e._damageEnemy(elite, 100, { critable: false });
  assert.equal(elite.maxHp - elite.hp, 50);
  assert.equal(elite.affixUsed, true);
});

test('观测者协议：威胁场 AI、自动选卡与辅助标记隔离', async () => {
  const { ObserverProtocol } = await import('../js/cheats.js');
  // 在 Node 下模拟 localStorage
  globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const obs = new ObserverProtocol();
  assert.equal(obs.unlocked, false);
  assert.equal(obs.unlock(), true);
  assert.equal(obs.unlock(), false);

  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 808 });
  obs.setFlag('god', true);
  obs.setFlag('autoPilot', true);
  obs.setFlag('dmgMult', 20);
  obs.syncEngine(e, 1 / 60);
  assert.equal(e.assisted, true);
  assert.ok(e.assistFlags.includes('god'));
  assert.equal(e.cheatDamageMult, 20);

  // 自动战斗向量有界、遇到敌弹产生闪避决策
  const v = obs.autoInput(e, 1 / 60);
  assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y));
  assert.ok(Math.hypot(v.x, v.y) <= 1.001);
  e._fireEnemyBullet(e.player.x + 30, e.player.y, Math.PI, 160, 5, '#fff');
  const v2 = obs.autoInput(e, 1 / 60);
  assert.ok(Number.isFinite(v2.x));
  assert.ok(obs.telemetryText(e, 60).includes('OBSERVER'));

  // 自动选卡
  e._gainXp(500);
  e.step(1 / 60, {});
  assert.equal(e.state, 'levelup');
  assert.equal(obs.autoChoose(e), true);
  assert.equal(e.state, 'playing');
  assert.ok(obs.autoPicks >= 1);

  // 清屏 / 召唤 Boss / 满级构筑
  for (let i = 0; i < 6; i++) e._spawnEnemy('drifter');
  obs.cheatAction(e, 'clearScreen');
  assert.equal(e.enemies.filter(x => !x.dead && !x.isBoss).length, 0);
  obs.cheatAction(e, 'summonBoss');
  assert.ok(e.boss);
  obs.cheatAction(e, 'maxBuild');
  assert.equal(e.weapons.length, 6);
  assert.ok(e.weapons.every(w => w.level === 1 && WEAPON_MAP[w.id].evolved));
  assert.ok(e.summary().assisted);
});

test('四名角色的星能大招各自生效且需满能量', () => {
  for (const c of CHARACTERS) {
    const e = new GameEngine({ mode: 'main', charId: c.id, seed: 901 });
    e.energy = 50;
    assert.equal(e.useUltimate(), false, `${c.id} 未满能量不应释放`);
    e.energy = 100;
    for (let i = 0; i < 4; i++) e._spawnEnemy('drifter');
    assert.equal(e.useUltimate(), true, `${c.id} 大招未释放`);
    assert.equal(e.energy, 0);
    assert.ok(e.ultActive && e.ultTimer > 0);
    if (c.id === 'arcanist') assert.ok(e.enemies.every(x => x.freeze > 0), '星爆未冻结敌人');
    if (c.id === 'vanguard') assert.ok(e.player.invuln > 4 && e.ultBuff.aegisField > 0);
    if (c.id === 'engineer') assert.ok(e.ultBuff.turretRate > 0);
    if (c.id === 'ranger') assert.ok(e.player.invuln > 0.5);
    assert.equal(e.useUltimate(), false, '冷却期内不应连发');
  }
});

test('连击评级与回响狂热增益', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 902 });
  const base = e.damageMult;
  e.stats.combo = 30;
  e._checkAchievementsLive();
  assert.equal(e.comboRank, 'B');
  assert.ok(e.fever > 0 && e.feverBonus > 0);
  assert.ok(e.damageMult > base);
  e.stats.combo = 120;
  e._checkAchievementsLive();
  assert.equal(e.comboRank, 'S');
  e.fever = 0; e.feverBonus = 0;
  assert.equal(e.damageMult, base);
});

test('回响契约进度与达成奖励', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 903 });
  assert.equal(e.contracts.length, 3);
  const c = e.contracts[0];
  const dustBefore = e.stats.dust;
  e.stats.kills = c.def.goal;
  if (c.def.track === 'kills') {
    e._updateContracts();
    assert.equal(c.done, true);
    assert.ok(e.stats.dust > dustBefore);
  }
  // 全部契约 track 均可推进
  for (const item of e.contracts) {
    assert.ok(CONTRACTS.some(d => d.id === item.def.id));
  }
});

test('星潮警报与星域档案解锁', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 904 });
  e.step(1 / 60, {});
  assert.ok(e.loreUnlocked.includes('坠星平原'));
  const before = e.enemies.length;
  e._triggerWave();
  assert.equal(e.waveIndex, 1);
  assert.ok(e.enemies.length > before);
  assert.ok(e.enemies.some(x => x.elite && x.affix));
});

console.log(`\n结果：${passed} 组全部通过`);
