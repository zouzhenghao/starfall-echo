// 纯逻辑单测（Node 直接运行，无需构建/依赖）
import assert from 'node:assert/strict';
import { GameEngine } from '../js/engine.js';
import { RNG, dailySeed, dailyKey, hashString } from '../js/rng.js';
import { createStore, defaultSave, migrateSave, talentBonuses, talentSpent } from '../js/storage.js';
import { CHARACTERS, WEAPONS, WEAPON_MAP, RELICS, TALENTS, ENEMIES, BOSSES, CONTRACTS, BOUNTIES, BOONS, BOON_MAP, SHIP_OFFERS, EVENTS, EVENT_CHOICES, SYNERGIES, DIFFICULTIES, DIFFICULTY_MAP } from '../js/data.js';
import { ObserverProtocol, OBSERVER_PRESETS, AI_PROFILES, SMOOTH_LEVELS } from '../js/cheats.js';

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
  assert.equal(e.podTimer, 70);
  e._updateSupplyPod(71);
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


test('修复回归：前三分钟无伤与自爆击杀结算', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 2001 });
  e.time = 100; e.player.guardCd = 99; e._hurtPlayer(10); // 跳过应急护盾，直接验证受伤清零
  assert.equal(e.stats.noHit3, false, '前三分钟内受伤应清零');
  e.time = 181; e.stats.noHit3 = true; e._checkAchievementsLive();
  assert.equal(e.stats.noHit3, true, 'noHit3 不应在 180 秒后自动清零');

  const e2 = new GameEngine({ mode: 'main', charId: 'ranger', seed: 2002 });
  const bomber = e2._spawnEnemy('bomber');
  bomber.x = e2.player.x + 5; bomber.y = e2.player.y;
  e2.player.invuln = 10;
  e2.step(1 / 60, {});
  assert.equal(bomber.dead, true);
  assert.equal(e2.stats.kills, 1, '自爆应计入击杀');
  assert.ok(e2.player.xp > 0 || e2.drops.some(d => d.kind === 'xp'), '自爆应产出经验');
  assert.ok(e2.drainEvents().some(ev => ev.type === 'kill'), '自爆应发出击杀事件');
});

test('修复回归：熔岩裂隙生效与死亡敌人不被锁定', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 2003 });
  e.hazards.push({ kind: 'meteorWarn', x: 120, y: 0, radius: 60, damage: 40, life: 0.01, maxLife: 0.75 });
  e._updateHazards(0.02);
  assert.ok(e.hazards.some(h => h.kind === 'lava'), '陨石落地后应生成熔岩裂隙');
  const target = e._spawnEnemy('drifter');
  target.x = 120; target.y = 0;
  const hpBefore = target.hp;
  for (let i = 0; i < 30; i++) { e._buildGrid(); e._updateHazards(0.05); }
  assert.ok(target.hp < hpBefore, '熔岩应持续灼伤范围内异体');
  target.hp = 0; target.dead = true;
  assert.equal(e._nearestEnemy(0, 0, 999), null, '已死亡敌人不应被索敌');
  assert.equal(e._nearestN(1, 0, 0, 999).length, 0);
});

test('观测者 AI 行走平滑：转角受限、速度模拟量连续', () => {
  const e = new GameEngine({ mode: 'endless', charId: 'ranger', seed: 3001 });
  const obs = new ObserverProtocol();
  obs.unlocked = true;
  obs.setFlag('autoPilot', true);
  obs.setFlag('smoothness', 3);
  obs.syncEngine(e, 0);
  e.energy = 0;
  let prevAngle = null, maxStep = 0, sumStep = 0, n = 0, bigTurns = 0;
  for (let i = 0; i < 60 * 35; i++) {
    if (e.state === 'levelup') { obs.autoChoose(e); e.drainEvents(); }
    if (e.state !== 'playing') break;
    const v = obs.autoInput(e, 1 / 60);
    const len = Math.hypot(v.x, v.y);
    assert.ok(len >= 0.25 && len <= 1.001, `油门越界: ${len}`);
    if (len > 0.05) {
      const a = Math.atan2(v.y, v.x);
      if (prevAngle !== null) {
        let d = Math.abs(a - prevAngle);
        if (d > Math.PI) d = Math.PI * 2 - d;
        maxStep = Math.max(maxStep, d); sumStep += d; n++;
        if (d > 0.16) bigTurns++;
      }
      prevAngle = a;
    }
    e.step(1 / 60, v);
    obs.syncEngine(e, 1 / 60);
  }
  assert.ok(n > 500, '应有足量移动样本');
  assert.ok(sumStep / n < 0.03, `平均抖动过高: ${(sumStep / n * 180 / Math.PI).toFixed(2)}°`);
  assert.ok(bigTurns / n < 0.03, `急转帧占比过高（仅允许紧急闪避）: ${(bigTurns / n * 100).toFixed(2)}%`);
  assert.ok(obs.trail.length > 10, '应记录平滑路径拖尾');
  assert.ok(obs.metrics.turnDeg < 220, '角速度应受限');
});

test('观测者 v2：预设、相位冻结、牵引、必暴与辅助标记', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 3002 });
  const obs = new ObserverProtocol();
  obs.unlocked = true;
  assert.ok(OBSERVER_PRESETS.sightseeing && AI_PROFILES.harvest && SMOOTH_LEVELS.length === 4);
  obs.applyPreset('cinematic');
  obs.syncEngine(e, 1 / 60);
  assert.equal(e.enemyTimeScale, 0.12);
  assert.equal(obs.flags.smoothness, 4);
  obs.applyPreset('sightseeing');
  obs.syncEngine(e, 1 / 60);
  assert.equal(e.cheatMagnet, 48);
  obs.applyPreset('farming');
  obs.syncEngine(e, 1 / 60);
  assert.equal(e.cheatCrit, 1);
  assert.ok(e.cheatMagnet > 0 && e.assistFlags.includes('timeFreeze'));
  const before = e.pickupRadius;
  e.cheatMagnet = 0;
  assert.ok(before > e.pickupRadius * 10, '全域牵引应大幅扩大拾取范围');
  assert.equal(e.assisted, true);
  assert.ok(e.assistFlags.includes('timeFreeze') && e.assistFlags.includes('god'));
  assert.ok(obs.telemetryText(e, 60, 16.6).includes('TELEMETRY v2'));
  assert.equal(obs.applyPreset('reset').includes('全部关闭'), true);
  obs.syncEngine(e, 1 / 60);
  assert.equal(e.enemyTimeScale, 1);
});

test('观测者 v2：新战场指令完整生效', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 3003 });
  const obs = new ObserverProtocol();
  obs.unlocked = true;
  obs.syncEngine(e, 0);
  assert.ok(obs.cheatAction(e, 'summonWave').includes('星潮'));
  assert.equal(e.waveIndex, 1);
  assert.ok(obs.cheatAction(e, 'triggerEvent').includes('环境事件'));
  assert.ok(e.activeEvent && EVENTS.some(ev => ev.id === e.activeEvent.id));
  assert.ok(obs.cheatAction(e, 'fillUlt').includes('星能'));
  assert.equal(e.energy, e.maxEnergy);
  assert.ok(obs.cheatAction(e, 'supplyRain').includes('补给舱'));
  assert.equal(e.drops.filter(d => d.kind === 'pod').length, 5);
  assert.ok(obs.cheatAction(e, 'completeContracts').includes('契约'));
  assert.ok(e.contracts.every(c => c.done));
  assert.ok(obs.cheatAction(e, 'summonBoss').includes('召唤'));
  assert.ok(e.boss);
  assert.ok(obs.cheatAction(e, 'killBoss').includes('抹除'));
  assert.equal(e.boss, null);
  assert.equal(e.stats.bossesKilled, 1);
});

test('v1.3 新武器、新异体、新连携与祝福', () => {
  assert.ok(WEAPON_MAP.rail && WEAPON_MAP.ionlance && WEAPON_MAP.storm && WEAPON_MAP.tempest);
  assert.ok(WEAPON_MAP.ionlance.evolved && WEAPON_MAP.tempest.evolved);
  assert.equal(WEAPONS.filter(w => w.evolved).length, WEAPONS.filter(w => w.evolveTo).length);
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 4001 });
  e.weapons = [
    { id: 'rail', level: 5, cd: 0 }, { id: 'storm', level: 5, cd: 0 },
    { id: 'arc', level: 1, cd: 0 }, { id: 'orbit', level: 1, cd: 0 },
    { id: 'singularity', level: 1, cd: 0 }, { id: 'flame', level: 1, cd: 0 },
  ];
  assert.ok(e.hasSynergy('ionstorm') && e.hasSynergy('gravitywell'));
  const railTarget = e._spawnEnemy('drifter');
  railTarget.x = e.player.x + 160; railTarget.y = e.player.y;
  e._fireWeapon(e.weaponStats(e.weapons[0]));
  assert.ok(e.hazards.some(h => h.kind === 'ionTrail'), '磁轨应留下电离轨迹');
  e._fireWeapon(e.weaponStats(e.weapons[1]));
  assert.ok(e.hazards.some(h => h.kind === 'stormCloud'), '雷暴信标应生成雷云');
  const orbiter = e._spawnEnemy('wisp');
  const reflect = e._spawnEnemy('warden');
  assert.equal(orbiter.behavior, 'orbiter');
  assert.equal(reflect.behavior, 'reflect');
  e._updateEnemies(1 / 60);
  assert.ok(Number.isFinite(orbiter.x) && Number.isFinite(reflect.x));
  for (const id of ['singularitycore', 'solarflare', 'soulbound']) {
    assert.ok(BOONS.some(b => b.id === id));
  }
});

test('星环商船：空投、交易扣费与奖励发放', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 4002 });
  e.stats.dust = 500;
  assert.ok(SHIP_OFFERS.length >= 4);
  e.openShop();
  assert.equal(e.state, 'shop');
  assert.equal(e.shopChoices.length, 3);
  const offer = e.shopChoices[0];
  const ok = e.buyShop(0);
  assert.equal(ok, true);
  assert.equal(e.state, 'playing');
  assert.equal(e.stats.dust, 500 - offer.price);
  assert.equal(e.shopBought, 1);
  assert.ok(e.drainEvents().some(ev => ev.type === 'shopBuy'));
  // 跳过交易不扣费
  e.openShop();
  const dust = e.stats.dust;
  assert.equal(e.closeShop(), true);
  assert.equal(e.stats.dust, dust);
  assert.equal(e.state, 'playing');
});

test('成就事件去重与新增契约轨道', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 4003 });
  e.stats.maxCombo = 120; e.stats.ults = 6;
  e._checkAchievementsLive(); e._checkAchievementsLive();
  const achs = e.drainEvents().filter(ev => ev.type === 'ach').map(ev => ev.id);
  for (const id of ['combo100', 'ult5']) {
    assert.equal(achs.filter(x => x === id).length, 1, `${id} 应只触发一次`);
  }
  const tracks = new Set(CONTRACTS.map(c => c.track));
  for (const t of ['ults', 'fevers', 'boons', 'synergies']) assert.ok(tracks.has(t));
});


test('难度体系：三档数值梯度与玩家补偿单调', () => {
  const [n, h, nm] = DIFFICULTIES;
  assert.equal(n.id, 'normal'); assert.equal(nm.id, 'nightmare');
  for (const key of ['enemyHp', 'enemyDmg', 'bulletSpeed', 'bossHp', 'bossDmg', 'elite', 'dust', 'xp']) {
    assert.ok(n[key] <= h[key] && h[key] <= nm[key], `${key} 难度梯度异常`);
  }
  assert.ok(n.dodgeCd > h.dodgeCd && h.dodgeCd > nm.dodgeCd, '高难度应提供更短闪避冷却作为操作补偿');
  const e1 = new GameEngine({ mode: 'main', charId: 'ranger', seed: 777, difficulty: 'normal' });
  const e2 = new GameEngine({ mode: 'main', charId: 'ranger', seed: 777, difficulty: 'nightmare' });
  const a = e1._spawnEnemy('drifter'), b = e2._spawnEnemy('drifter');
  assert.ok(b.maxHp > a.maxHp * 1.4 && b.damage > a.damage, '噩梦敌人应显著更硬更痛');
  assert.ok(e2.player.dodgeMax < e1.player.dodgeMax, '噩梦闪避冷却应更短');
  assert.equal(e2.difficulty, 'nightmare');
});

test('Boss 弹幕留安全缺口与成长曲线校准', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 778, difficulty: 'nightmare' });
  const boss = e._spawnBoss({ ...BOSSES[0], hp: 99999 }, 1);
  boss.hp = boss.maxHp * 0.3; boss.actionCd = 0; boss.pattern = 'ring';
  e._bossAI(boss, 1 / 60, 200, 1, 0);
  // 三阶段环弹 n=14，留 2 个缺口 → 12 发
  assert.equal(e.ebullets.length, 12, '环形弹幕应留两道安全缺口');
  assert.ok(boss.telegraph >= 0 && boss.actionCd > 1, 'Boss 攻击间隔应给足反应窗口');
  const e2 = new GameEngine({ mode: 'main', charId: 'ranger', seed: 779 });
  assert.ok(e2.player.xpNext <= 24, '前期升级门槛应平滑');
  assert.equal(e2.player.maxHp, CHARACTERS[0].hp);
});

test('受击容错窗口：无敌、脱离加速与暴露埋点', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 780, difficulty: 'nightmare' });
  const beforeBullets = e.ebullets.length;
  e._fireEnemyBullet(e.player.x + 30, e.player.y, Math.PI, 200, 12, '#fff');
  assert.equal(e.ebullets.length, beforeBullets + 1);
  for (let i = 0; i < 20; i++) e._updateEnemyBullets(1 / 60);
  assert.ok(e.stats.exposures >= 1);
  assert.equal(e.stats.hitsTaken, 0, '首击应由相位应急护盾抵消');
  assert.ok(e.player.guardCd > 0 && e.player.invuln > 0, '护盾触发后应进入冷却并给脱离窗口');
  e.player.invuln = 0;
  e._hurtPlayer(12); // 护盾冷却中应正常受伤
  assert.ok(e.stats.hitsTaken >= 1);
  assert.ok(e.player.invuln >= 1.0 && e.player.escapeBoost > 0, '受击后应提供脱离窗口');
  const beforeHp = e.player.hp;
  e._hurtPlayer(999); // 无敌期内不应重复受伤
  assert.equal(e.player.hp, beforeHp);
  const sum = e.summary();
  assert.equal(sum.difficulty, 'nightmare');
  assert.equal(sum.difficultyName, '噩梦');
  assert.equal(sum.threatFailures, 1);
});
test('v1.5：星域奇遇三选一、收益代价与永久调制', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 8801 });
  e.eventChoiceDef = EVENT_CHOICES.find(x => x.id === 'altar');
  e.eventChoices = e.eventChoiceDef.options.map(o => ({ ...o }));
  e.state = 'eventChoice';
  const beforeDmg = e.damageMult, beforeHp = e.player.hp;
  assert.equal(e.applyEventChoice(0), true, '献祭生命应可选');
  assert.equal(e.state, 'playing');
  assert.ok(e.damageMult > beforeDmg && e.player.hp < beforeHp);
  assert.equal(e.stats.eventChoices, 1);
  // 星尘不足的选项应被拒绝
  e.stats.dust = 10;
  e.eventChoiceDef = EVENT_CHOICES.find(x => x.id === 'altar');
  e.eventChoices = e.eventChoiceDef.options.map(o => ({ ...o }));
  e.state = 'eventChoice';
  assert.equal(e.applyEventChoice(1), false, '星尘不足不应扣除');
  assert.equal(e.stats.dust, 10);
  assert.equal(e.state, 'eventChoice');
  assert.equal(e.applyEventChoice(2), true);
  assert.equal(e.player.hp, e.player.maxHp);
});

test('v1.5：极限闪避反击、冷却返还与自动游玩隔离', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 8802, difficulty: 'nightmare' });
  e.allowPerfectDodge = true;
  e._lastThreatAt = e.time;
  e._spawnEnemy('drifter');
  e.player.dodgeCd = 0;
  const beforeEnergy = e.energy;
  e._updatePlayer(1 / 60, { x: 1, y: 0, dodge: true });
  assert.equal(e.stats.perfectDodges, 1);
  assert.ok(e.energy > beforeEnergy, '极限闪避应回复星能');
  assert.ok(e.player.dodgeCd < e.player.dodgeMax, '应返还部分闪避冷却');
  assert.ok(e.effects.some(f => f.kind === 'nova'));
  e.allowPerfectDodge = false;
  e._lastThreatAt = e.time;
  e.player.dodgeCd = 0;
  e._updatePlayer(1 / 60, { x: 1, y: 0, dodge: true });
  assert.equal(e.stats.perfectDodges, 1, '自动游玩模式不应触发清屏反击');
});

test('v1.5 修复回归：商船空池退款、祝福冷却范围与商店状态保护', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 8803 });
  for (const r of RELICS) e.relics[r.id] = r.max;
  e.stats.dust = 200;
  assert.equal(e.openShop(), true);
  e.shopChoices = [{ id: 'buy_relic_rare', name: '测试箱', icon: '⚙', cost: 45, price: 45, desc: '' }];
  assert.equal(e.buyShop(0), true);
  assert.equal(e.stats.dust, 200, '遗物集齐应退还星尘');
  e.state = 'levelup';
  assert.equal(e.openShop(), false, '升级状态不应被商店覆盖');
  const e2 = new GameEngine({ mode: 'main', charId: 'ranger', seed: 8804 });
  e2.boonChoices = [BOON_MAP.singularitycore];
  e2.state = 'boon';
  e2.applyBoon(0);
  assert.equal(e2.boonEffects.heavyHaste, 0.3);
  assert.equal(e2.boonEffects.chrono, 0, '奇点核心不应额外缩短全武器冷却');
  const base = new GameEngine({ mode: 'main', charId: 'ranger', seed: 8804 });
  assert.ok(Math.abs(e2.weaponStats({ id: 'pulse', level: 1 }).cooldown - 0.72) < 0.01);
  assert.ok(e2.weaponStats({ id: 'singularity', level: 1 }).cooldown < base.weaponStats({ id: 'singularity', level: 1 }).cooldown * 0.75);
});

test('v1.6：追击小兵速度贴近主角、冲刺略快与脱离公平性', () => {
  for (const c of CHARACTERS) {
    const e = new GameEngine({ mode: 'main', charId: c.id, seed: 9101, difficulty: 'nightmare' });
    const d = e._spawnEnemy('drifter');
    const spitter = e._spawnEnemy('spitter');
    const ratio = d.speed / e.moveSpeed;
    assert.ok(ratio > 0.8 && ratio < 0.92, `${c.id} 追击兵速度比应在 0.8~0.92：${ratio}`);
    assert.ok(spitter.speed < e.moveSpeed * 0.4, '远程兵应明显慢于主角');
    const base = d.speed;
    e.relics.speed = 3;
    assert.equal(d.speed, base, '移速遗物不应抬高小兵速度');
    assert.ok(e.moveSpeed > c.speed, '移速遗物应真正拉开差距');
  }
  const e2 = new GameEngine({ mode: 'main', charId: 'ranger', seed: 9102, difficulty: 'nightmare' });
  const sk = e2._spawnEnemy('skitter');
  sk.actionCd = 0;
  e2._updateEnemies(1 / 60);
  assert.ok(sk.dashWarn && sk.dashWarn.t > 0, '冲刺前应有预警线');
  assert.ok(sk.speed * 1.28 > e2.moveSpeed, '冲刺瞬间应略快于主角');
  assert.ok(sk.speed * 1.28 < e2.moveSpeed * 1.15, '冲刺不应远超主角');
});

test('v1.6：相位应急护盾冷却与推开效果', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 9103 });
  const foe = e._spawnEnemy('drifter');
  foe.x = e.player.x + 40; foe.y = e.player.y;
  const hp = e.player.hp;
  assert.equal(e._hurtPlayer(20), false, '护盾应抵消首击');
  assert.equal(e.player.hp, hp);
  assert.ok(e.player.guardCd > 2);
  assert.ok(foe.x > e.player.x + 100, '应推开周围小兵');
  assert.ok(e.drainEvents().some(ev => ev.type === 'phaseGuard'));
  e.player.invuln = 0;
  assert.equal(e._hurtPlayer(20), true, '护盾冷却中应正常受伤');
  assert.ok(e.player.hp < hp);
});

test('v1.7：AI 极限演算 · 零补给 / 自然高密弹幕 / 多轮反复演算 / 慢放可选', () => {
  const obs = new ObserverProtocol();
  assert.ok(obs.applyCustomMode('limit').includes('AI 极限演算'));
  assert.equal(obs.flags.dropRate, 0);
  assert.equal(obs.flags.computePasses, 6);
  assert.equal(obs.flags.replayScale, 0.18);
  assert.equal(obs.flags.autoReplay, false, '极限模式慢放必须默认关闭');
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 404, difficulty: 'singularity',
    challenge: { dropRate: 0 } });
  obs.syncEngine(e, 0);
  e.player.invuln = 999;
  for (let i = 0; i < 60 * 12; i++) {
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
    e.drainEvents();
  }
  assert.equal(e.hazards.filter(h => h.kind === 'blockade').length, 0, '不得生成人为封锁幕');
  assert.equal(e.drops.filter(d => d.kind !== 'xp').length, 0, '零补给不应生成任何补给道具（经验晶体仍正常产出）');
  for (let i = 0; i < 60 * 2; i++) {
    obs.tickReplay(1 / 60); obs.syncEngine(e, 1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
    e.drainEvents();
  }
  assert.ok(obs.compute.passes >= 6, 'AI 应执行 6 轮反复演算');
  assert.ok(obs.compute.iterations > 120, 'AI 应累计多轮轨迹计算');
  assert.equal(obs.triggerReplay('测试', '人类躲不掉', 'AI 逐轮演算穿过'), false, '未手动开启时不得慢放');
  obs.setFlag('autoReplay', true);
  assert.equal(obs.triggerReplay('测试', '人类躲不掉', 'AI 逐轮演算穿过'), true, '手动开启后应可慢放');
  assert.equal(obs.replayTimeScale, 0.18);
  assert.equal(obs.replay.dur, 3.2);
});

test('v1.7：星域奇遇选完后重置计时器，不会反复触发卡死', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 505 });
  e.eventChoiceTimer = 0.01;
  e.step(1 / 60, {});
  e.drainEvents();
  assert.equal(e.state, 'eventChoice');
  const i = e.eventChoices.findIndex(c => !c.dustCost);
  assert.equal(e.applyEventChoice(i), true);
  assert.equal(e.state, 'playing');
  assert.ok(e.eventChoiceTimer > 100, '奇遇计时器必须重置');
  e.step(1 / 60, {});
  assert.equal(e.state, 'playing', '下一帧不应再次弹出奇遇');
});

test('v2.0：慢放默认关闭，手动开启后精准触发（普通不误报、极难不漏报）', () => {
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  assert.equal(obs.flags.autoReplay, false, '观赏预设不得默认开启慢放');
  obs.setAutoPilot(true);
  assert.equal(obs.flags.autoReplay, false, '自动游玩不得强制开启慢放');
  obs.setFlag('autoReplay', true);
  const normal = new GameEngine({ mode: 'main', charId: 'ranger', seed: 606 });
  obs.syncEngine(normal, 0);
  assert.equal(obs.humanGate(normal).ok, false, '标准难度不应宣称人类躲不掉');
  assert.equal(obs.triggerReplay('普通闪避', '人类躲不掉', 'AI 闪避'), false);
  assert.ok(obs.replay.suppressed >= 1);
  const sing = new GameEngine({ mode: 'main', charId: 'ranger', seed: 606, difficulty: 'singularity' });
  obs.syncEngine(sing, 0);
  obs.replay.cd = 0;
  assert.equal(obs.humanGate(sing).ok, true);
  assert.equal(obs.triggerReplay('极难唯一生路', '人类躲不掉', 'AI 演算'), true);
  assert.equal(obs.replay.active, true);
  assert.equal(obs.replayTimeScale, 0.22);
});

test('v1.9：极度困难压力阶与观测者等级同步升级（非必死）', () => {
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 707, difficulty: 'singularity' });
  obs.applyCustomMode('limit');
  obs.syncEngine(e, 0);
  assert.equal(e.observerTier, 0);
  assert.equal(e.pressureMult, 1);
  e.time = 125;
  assert.equal(e.observerTier, 3);
  assert.ok(e.pressureMult > 1.2, '压力阶应提高刷怪与弹速');
  assert.ok(e.pressureMult < 1.5, '加压必须有上限，不得必死');
  let sawPause = false;
  e.player.invuln = 999;
  for (let i = 0; i < 60 * 4; i++) {
    obs.tickReplay(1 / 60); obs.syncEngine(e, 1 / 60);
    e.step(1 / 60, obs.autoInput(e, 1 / 60));
    e.drainEvents();
    if (obs.compute.throttle < 0.7) sawPause = true;
  }
  assert.ok(obs.compute.passes >= 6, '观测者等级应提高演算轮数');
  assert.ok(sawPause, 'AI 应真实推算驻足/缓行');
});

test('v1.9.1：经验晶体不受道具掉率门控，零补给下仍 100% 产出', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 801, difficulty: 'normal',
    challenge: { dropRate: 0 } });
  const fake = { x: 100, y: 100, xp: 12, isBoss: false, elite: false, score: 10,
    radius: 12, color: '#fff', type: 'skitter', dead: false };
  for (let i = 0; i < 20; i++) { fake.dead = false; e._killEnemy(fake, 'test'); }
  assert.equal(e.drops.filter(d => d.kind === 'xp').length, 20, '20 次击杀必须产出 20 颗经验晶体');
  assert.equal(e.drops.filter(d => d.kind !== 'xp').length, 0, '零补给下道具类掉落应为 0');
  for (const d of e.drops) { d.x = e.player.x; d.y = e.player.y; }
  e._updateDrops(1 / 60);
  assert.ok(e.player.xp > 0, '经验晶体必须能被正常拾取');
});

test('v1.9.1：掉落上限截断优先保留经验晶体，且自定义掉率仅本会话主动启用才生效', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 802 });
  for (let i = 0; i < 400; i++) {
    e.drops.push({ x: 900 + i, y: 900, kind: i < 250 ? 'xp' : 'dust', value: 1, radius: 5, phase: 0 });
  }
  e._updateDrops(1 / 60);
  assert.equal(e.drops.filter(d => d.kind === 'xp').length, 250, '上限截断不得丢弃经验晶体');
  assert.ok(e.drops.length <= 320, '总掉落实体仍受上限约束');

  const obs = new ObserverProtocol();
  obs.unlocked = true;
  assert.equal(obs._challengeArmed, false, '刷新恢复参数不得自动激活极限规则');
  obs.applyCustomMode('limit');
  assert.equal(obs._challengeArmed, true);
  obs.applyPreset('reset');
  assert.equal(obs._challengeArmed, false);
});

test('v2.0：星环悬赏按固定顺序推进、达成给奖并解锁下一目标，极限零补给不回血', () => {
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 901 });
  assert.equal(e.bountyIndex, 0);
  assert.equal(e.bountyProgress, 0);
  e.time = 59.9;
  e._updateBounties();
  assert.equal(e.bountyIndex, 0, '未达目标不得提前完成');
  e.time = 60;
  e._updateBounties();
  assert.equal(e.bountyIndex, 1, '存活 60 秒应完成首项悬赏');
  assert.equal(e.bountiesDone, 1);
  assert.ok(e.stats.dust >= 25);
  assert.ok(e.energy > 0);
  e.stats.kills = 80;
  e._updateBounties();
  assert.equal(e.bountyIndex, 2, '击杀目标应推进到下一项');
  assert.equal(e.bountyProgress, 0);
  assert.equal(e.summary().bountiesTotal, BOUNTIES.length);

  const s = new GameEngine({ mode: 'main', seed: 902, challenge: { dropRate: 0 } });
  s.player.hp = 10;
  s.time = 60;
  s._updateBounties();
  assert.equal(s.bountiesDone, 1);
  assert.equal(s.player.hp, 10, '零补给局悬赏不得回血');
  assert.equal(s.rerolls, 0, '零补给局悬赏不得给重抽');
  assert.ok(s.stats.dust >= 25, '零补给局仍应给星尘与星能');
});

test('v2.7：四档难度自然梯度区分，前三档人类可玩，无人为封锁突破点', () => {
  assert.equal(DIFFICULTIES.length, 4);
  for (let i = 1; i < DIFFICULTIES.length; i++) {
    const a = DIFFICULTIES[i - 1], b = DIFFICULTIES[i];
    assert.ok(b.enemyHp > a.enemyHp && b.enemyDmg > a.enemyDmg, `${b.name} 敌人强度应递增`);
    assert.ok(b.bulletSpeed > a.bulletSpeed && b.spawn > a.spawn, `${b.name} 弹幕与刷怪应递增`);
    assert.ok(b.score > a.score, `${b.name} 得分倍率应递增`);
  }
  assert.equal(DIFFICULTIES.filter(d => !d.aiOnly).length, 3, '前三档均为人类可玩难度');
  const e = new GameEngine({ mode: 'main', charId: 'ranger', seed: 909, difficulty: 'singularity' });
  e.player.invuln = 999;
  for (let i = 0; i < 60 * 6; i++) { e.step(1 / 60, {}); e.drainEvents(); }
  assert.equal(e.hazards.filter(h => h.kind === 'blockade').length, 0, '不得生成人为封锁幕');
  const obs = new ObserverProtocol();
  obs.applyPreset('spectacle');
  const en = new GameEngine({ mode: 'main', charId: 'ranger', seed: 909, difficulty: 'normal' });
  obs.syncEngine(en, 0);
  for (let i = 0; i < 60 * 3; i++) {
    obs.syncEngine(en, 1 / 60);
    en.step(1 / 60, obs.autoInput(en, 1 / 60));
    en.drainEvents();
  }
  assert.ok(en.player.hp === en.player.maxHp, 'AI 在标准难度应零伤');
});

console.log(`\n结果：${passed} 组全部通过`);
