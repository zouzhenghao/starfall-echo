// 《星陨回响》纯逻辑战斗引擎
// 固定步长模拟，不依赖 DOM / Canvas，便于 Node 单测与确定性每日挑战。
import {
  CHARACTERS, WEAPONS, WEAPON_MAP, RELICS, RELIC_MAP,
  ENEMIES, BOSSES, BIOMES, EVENTS, SYNERGIES, SYNERGY_MAP, BOONS, AFFIXES,
  ULTIMATES, COMBO_RANKS, CONTRACTS, BOUNTIES, LORE_MAP, SHIP_OFFERS, DIFFICULTIES, DIFFICULTY_MAP, EVENT_CHOICES, CHASER_SPEED_RATIO, CHALLENGE_MODES,
} from './data.js';
import { RNG, dailySeed, dailyKey } from './rng.js';
import { talentBonuses } from './storage.js';

const MAX_WEAPONS = 6;
const MAIN_DURATION = 900; // 15 分钟

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
function norm(x, y) { const l = Math.hypot(x, y); return l > 1e-6 ? { x: x / l, y: y / l } : { x: 0, y: 0 }; }

class SpatialGrid {
  constructor(cell = 64) { this.cell = cell; this.map = new Map(); }
  clear() { this.map.clear(); }
  key(cx, cy) { return cx * 100000 + cy; }
  insert(e) {
    const cx = Math.floor(e.x / this.cell), cy = Math.floor(e.y / this.cell);
    const k = this.key(cx, cy);
    let bucket = this.map.get(k);
    if (!bucket) { bucket = []; this.map.set(k, bucket); }
    bucket.push(e);
  }
  query(x, y, r, out = []) {
    out.length = 0;
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = this.map.get(this.key(cx, cy));
        if (bucket) for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
    return out;
  }
}

export class GameEngine {
  constructor({ mode = 'main', charId = 'ranger', seed = null, save = null, difficulty = null, challenge = null } = {}) {
    this.mode = mode;
    this.difficulty = difficulty || save?.settings?.difficulty || 'normal';
    this.diff = DIFFICULTY_MAP[this.difficulty] || DIFFICULTIES[0];
    this.char = CHARACTERS.find(c => c.id === charId) || CHARACTERS[0];
    this.seed = mode === 'daily' ? dailySeed() : (seed ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0));
    this.rng = new RNG(this.seed);
    this.dailyKey = mode === 'daily' ? dailyKey() : null;
    this.save = save;
    // AI 极限挑战：可为预设 id 或自定义参数对象；常规局保持全 1 / 关闭
    const baseCh = CHALLENGE_MODES.standard;
    const cfg = typeof challenge === 'string' ? CHALLENGE_MODES[challenge] : challenge;
    this.challenge = { ...baseCh, ...(cfg && typeof cfg === 'object' ? cfg : {}) };
    this.chokeTimer = this.challenge.chokePeriod * 0.55;
    this.chokeCount = 0;
    const bonus = save ? talentBonuses(save) : { hp: 0, damage: 0, move: 0, pickup: 0, luck: 0, regen: 0, reroll: 0, shield: 0 };

    this.time = 0;
    this.state = 'playing'; // playing | levelup | boon | shop | victory | defeat
    // 观测者协议（隐藏辅助）注入点
    this.cheatDamageMult = 1;
    this.cheatHaste = 0;
    this.cheatCrit = 0;
    this.cheatCritDmg = 1;
    this.cheatShieldReflect = false;
    this.cheatMagnet = 0;
    this.enemyTimeScale = 1;
    this.assisted = false;
    this.assistFlags = [];
    this.observer = null;
    this.rerolls = bonus.reroll;
    this.nextId = 1;
    this.events = [];
    this.tmp = [];

    this.player = {
      x: 0, y: 0, vx: 0, vy: 0,
      radius: 14,
      hp: this.char.hp + bonus.hp,
      maxHp: this.char.hp + bonus.hp,
      shield: bonus.shield + (this.char.id === 'vanguard' ? 1 : 0),
      maxShield: bonus.shield + (this.char.id === 'vanguard' ? 3 : 0),
      invuln: 0,
      guardCd: 0, guardMax: 2.5,
      contactGrace: 0,
      escapeBoost: 0,
      shieldTick: 0,
      regenAcc: 0,
      dodgeCd: 0, dodgeMax: this.char.dodgeCd * this.diff.dodgeCd, dodgeTime: 0,
      critBonus: 0,
      level: 1, xp: 0, xpNext: 12,
      facingX: 1, facingY: 0,
    };

    this.weapons = [{ id: this.char.startWeapon, level: 1, cd: 0.25 }];
    this.relics = {};
    this.talent = bonus;
    this.boons = [];
    this.boonEffects = { crit: 0, execute: 0, shieldPeriod: 12, pickupMult: 1, xpMult: 1, chrono: 0, heavyHaste: 0, areaMult: 1, solarFlare: false, soulHeal: 0 };
    // 星域奇遇带来的本局永久调制
    this.runMods = { damage: 0, haste: 0, move: 0, xp: 0, pickup: 0 };
    this.eventChoiceTimer = 105;
    this.eventChoices = [];
    this.eventChoiceDef = null;
    this.knownSynergies = [];
    this.pendingBoon = false;
    this.boonChoices = [];
    this.podTimer = 70;
    this.shipTimer = 140;
    this.solarFlareTimer = 10;
    this.shopChoices = [];
    this.shopBought = 0;
    this.synergyCounters = {};

    // v1.2.0：星能大招、狂热评级、回响契约、星潮与档案
    this.energy = Math.min(100, Math.round((bonus.energy || 0) * 100));
    this.maxEnergy = 100;
    this.ultActive = null;
    this.ultTimer = 0;
    this.ultCd = 0;
    this.ultBuff = { turretRate: 0, aegisField: 0 };
    this.fever = 0;
    this.feverBonus = 0;
    this.comboRank = 'D';
    this.noHitStreak = 0;
    this.waveTimer = 90;
    this.waveIndex = 0;
    this._endlessBossIdx = 0;
    this.hitStop = 0;
    this.loreUnlocked = [];
    this._achLive = new Set();
    this.contracts = this.rng.shuffle(CONTRACTS).slice(0, 3).map(def => ({
      def, progress: 0, done: false,
    }));
    this.bountyIndex = 0;
    this.bountyProgress = 0;
    this.bountiesDone = 0;
    this.bountyBannerTimer = 0;
    this.lastBiome = null;
    this.stats = {
      kills: 0, score: 0, dust: 0, damageDealt: 0, damageTaken: 0,
      dodges: 0, maxCombo: 0, combo: 0, comboTimer: 0,
      bossesKilled: 0, evolutions: 0, level: 1, time: 0,
      noHit3: true, hitAt: Infinity, ults: 0, fevers: 0,
      exposures: 0, hitsTaken: 0, bulletExposures: 0, bulletHits: 0, contactExposures: 0, contactHits: 0,
      threatWindows: 0, threatFailures: 0, perfectDodges: 0, eventChoices: 0, guards: 0,
      blockades: 0, blockadePassed: 0, blockadeHits: 0,
    };

    this.enemies = [];
    this.bullets = [];
    this.ebullets = [];
    this.drops = [];
    this.effects = [];
    this.hazards = [];
    this.turrets = [];
    this.boss = null;
    this.bossSchedule = BOSSES.map(b => ({ ...b, spawned: false, defeated: false }));
    this.spawnAcc = 0;
    this.eventAcc = 68;
    this.activeEvent = null;
    this.eventTimer = 0;
    this.eventBannerTimer = 0;
    this.choices = [];
    this.pendingLevels = 0;
    this.grid = new SpatialGrid(64);
    this._gridDirty = true;
    this._damageMap = new Map(); // 轨道/光环武器对每个敌人的命中冷却
    this.vortexes = [];
  }

  // 道具掉落统一入口：AI 极限挑战下按 dropRate 削减补给类道具；
  // 经验晶体是角色成长核心而非补给道具，任何模式都 100% 生成，绝不因掉率门控而吞经验
  _drop(o) {
    if (o.kind === 'xp') { this.drops.push(o); return true; }
    const rate = clamp(this.challenge.dropRate ?? 1, 0, 1);
    if (rate <= 0) return false;
    if (rate < 1 && !this.rng.chance(rate)) return false;
    this.drops.push(o);
    return true;
  }

  _markThreat() {
    this._threatThisStep = true;
    const p = this.player;
    if (p.invuln > 0 || p.threatWindowActive) return;
    p.threatWindowActive = true;
    this.stats.threatWindows++;
  }
  // 真实必中暴露（弹道 CPA / 接触 CPA）：用于容错率统计与「极限闪避」判定
  _recordExposure(kind) {
    this.stats.exposures++;
    this.stats[kind]++;
    this._lastThreatAt = this.time;
  }
  emit(type, data = {}) { this.events.push({ ...data, type }); }
  drainEvents() { const e = this.events; this.events = []; return e; }
  markAssist(flag) {
    this.assisted = true;
    if (flag && !this.assistFlags.includes(flag)) this.assistFlags.push(flag);
  }

  // ---- 派生属性 ----
  relicSum(key) {
    let s = 0;
    for (const id in this.relics) {
      const r = RELIC_MAP[id];
      if (r && r.effect[key] !== undefined) s += r.effect[key] * this.relics[id];
    }
    return s;
  }
  get damageMult() {
    let m = this.char.damage * (1 + this.relicSum('damage') + this.talent.damage + this.runMods.damage) * this.cheatDamageMult;
    if (this.relics.overdrive && this.player.hp / this.player.maxHp < 0.4) {
      m *= 1 + this.relics.overdrive * 0.45;
    }
    if (this.relics.echo) m *= 1 + Math.floor(this.stats.combo / 10) * this.relics.echo * 0.025;
    if (this.boons.includes('starheart')) m *= 1.2;
    if (this.feverBonus) m *= 1 + this.feverBonus;
    if (this.activeEvent && this.activeEvent.id === 'frenzy') m *= 1.15;
    return m;
  }
  get haste() {
    let h = Math.min(0.62, this.relicSum('haste') + this.boonEffects.chrono + (this.talent.haste || 0)) + this.runMods.haste + this.cheatHaste + this.feverBonus * 0.4;
    if (this.relics.overdrive && this.player.hp / this.player.maxHp < 0.4) h += 0.2 * this.relics.overdrive;
    if (this.activeEvent && this.activeEvent.id === 'frenzy') h += 0.35;
    return h;
  }
  get areaMult() { return this.char.area * (1 + this.relicSum('area')) * this.boonEffects.areaMult; }
  get moveSpeed() { return this.char.speed * (1 + this.relicSum('move') + this.talent.move + this.runMods.move + this.boonEffects.chrono * 0.4); }
  // 极度困难压力阶：随时间分阶加压（非必死，封锁缺口与生成宽限不变），AI 同步解锁更高演算等级
  get observerTier() { return this.difficulty === 'singularity' ? Math.min(4, Math.floor(this.time / 40)) : 0; }
  get pressureMult() { return 1 + this.observerTier * 0.09; }
  get pickupRadius() { return 78 * (1 + this.relicSum('pickup') + this.talent.pickup + this.runMods.pickup + this.cheatMagnet) * this.boonEffects.pickupMult * (this.activeEvent?.id === 'gravity' ? 1.8 : 1) * (this.char.id === 'engineer' ? 1.4 : 1); }
  get xpMult() { return this.char.xp * (1 + this.relicSum('xp') + this.runMods.xp) * this.boonEffects.xpMult; }
  get critChance() { return clamp(0.05 + this.relicSum('crit') + this.boonEffects.crit + (this.talent.crit || 0) + this.cheatCrit + (this.player.critBonus > 0 ? 0.35 : 0), 0, 1); }
  // 把进化武器映射回基础武器 ID，便于共鸣判定
  get activeBaseWeapons() {
    const s = new Set();
    for (const w of this.weapons) {
      const def = WEAPON_MAP[w.id];
      if (!def) continue;
      if (def.evolved) {
        const base = WEAPONS.find(x => x.evolveTo === def.id);
        if (base) s.add(base.id);
      } else s.add(w.id);
    }
    return s;
  }
  get activeSynergies() {
    const owned = this.activeBaseWeapons;
    return SYNERGIES.filter(s => owned.has(s.a) && owned.has(s.b));
  }
  hasSynergy(id) { return this.activeSynergies.some(s => s.id === id); }
  get critMult() { return 1.6 + this.relicSum('critDmg'); }
  get luckMult() { return this.char.luck * (1 + this.relicSum('luck') + this.talent.luck); }
  get biome() {
    for (const b of BIOMES) if (this.time < b.until) return b;
    return BIOMES[BIOMES.length - 1];
  }
  get hpScale() {
    const over = Math.max(0, this.time - MAIN_DURATION);
    return 1 + this.time / 95 + (over / 95) * (1 + over / 600);
  }

  // ---- 主循环 ----
  step(dt, input = {}) {
    if (this.state !== 'playing') return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.stats.time = this.time;
    this.stats.comboTimer -= dt;
    if (this.stats.comboTimer <= 0) this.stats.combo = 0;

    this._updateTimers(dt);
    this._updatePlayer(dt, input);
    this._updateEvents(dt);
    this._updateSpawning(dt);
    this._updateWeapons(dt);
    this._updateBullets(dt);
    this._updateEnemies(dt);
    this._updateEnemyBullets(dt);
    this._updateVortexes(dt);
    this._updateHazards(dt);
    this._updateBlockade(dt);
    this._updateTurrets(dt);
    this._updateDrops(dt);
    this._updateSupplyPod(dt);
    this._updateEffects(dt);
    this._checkAchievementsLive();
    if (!this._threatThisStep) this.player.threatWindowActive = false;
    this._threatThisStep = false;

    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.state = 'defeat';
      this.emit('defeat');
      return;
    }
    if (this.mode === 'main') {
      const finalBoss = this.bossSchedule[this.bossSchedule.length - 1];
      if (finalBoss.defeated || this.time >= MAIN_DURATION + 180) {
        this.state = 'victory';
        this.emit('victory');
        return;
      }
    }
    if (this.state === 'shop') return;
    if (this.pendingBoon) {
      this.pendingBoon = false;
      this.boonChoices = this.rollBoons();
      if (this.boonChoices.length) {
        this.state = 'boon';
        this.emit('boon', { choices: this.boonChoices });
        return;
      }
    }
    if (this.pendingLevels > 0 && !this.choices.length) {
      this.choices = this.rollChoices();
      if (this.choices.length) {
        this.state = 'levelup';
        this.emit('levelup', { level: this.player.level, choices: this.choices });
      } else {
        this.pendingLevels = 0; // 全满级时自动折算星尘
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
        this.stats.dust += 15;
      }
    }
  }

  rollBoons() {
    const owned = new Set(this.boons);
    const pool = BOONS.filter(b => !owned.has(b.id));
    return this.rng.shuffle(pool).slice(0, 3);
  }

  applyBoon(index) {
    if (this.state !== 'boon') return false;
    const b = this.boonChoices[index];
    if (!b) return false;
    this.boons.push(b.id);
    const p = this.player;
    switch (b.id) {
      case 'starheart': p.maxHp += 40; p.hp = p.maxHp; break;
      case 'chrono': this.boonEffects.chrono = 0.25; break;
      case 'harvest': this.boonEffects.pickupMult = 2; this.boonEffects.xpMult = 1.35; break;
      case 'arsenal': this.pendingLevels++; this.rerolls += 2; break;
      case 'phaseveil': p.maxShield += 3; p.shield = p.maxShield; this.boonEffects.shieldPeriod = 6; break;
      case 'execute': this.boonEffects.crit += 0.15; this.boonEffects.execute = 0.6; break;
      case 'singularitycore': this.boonEffects.areaMult = 1.25; this.boonEffects.heavyHaste = 0.3; break;
      case 'solarflare': this.boonEffects.solarFlare = true; break;
      case 'soulbound': p.maxHp = Math.round(p.maxHp * 1.25); p.hp = p.maxHp; this.boonEffects.soulHeal = 0.4; break;
      default: break;
    }
    this.boonChoices = [];
    this.state = 'playing';
    this.emit('boonPick', { id: b.id, name: b.name });
    return true;
  }

  // 补给舱：每 75 秒空投一次，触碰获得免费升阶与星尘
  _updateSupplyPod(dt) {
    this.shipTimer -= dt;
    if (this.shipTimer <= 0) {
      this.shipTimer = 150;
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(110, 190);
      this._drop({
        x: this.player.x + Math.cos(a) * d, y: this.player.y + Math.sin(a) * d,
        kind: 'ship', value: 0, radius: 17, phase: 0, life: 32,
      });
      this.emit('ship', {});
    }
    if (this.boonEffects.solarFlare) {
      this.solarFlareTimer -= dt;
      if (this.solarFlareTimer <= 0) {
        this.solarFlareTimer = 10;
        this._explosion(this.player.x, this.player.y, 420, 65 * this.damageMult, '#ffcb6b');
        this.emit('solarflare', {});
      }
    }
    this.podTimer -= dt;
    if (this.podTimer <= 0) {
      this.podTimer = 75;
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(120, 220);
      this._drop({
        x: this.player.x + Math.cos(a) * d, y: this.player.y + Math.sin(a) * d,
        kind: 'pod', value: 25, radius: 15, phase: 0, life: 26,
      });
      this.emit('supply', {});
    }
  }

  _updateTimers(dt) {
    const p = this.player;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.guardCd > 0) p.guardCd -= dt;
    if (p.contactGrace > 0) p.contactGrace -= dt;
    if (p.escapeBoost > 0) p.escapeBoost -= dt;
    if (p.critBonus > 0) p.critBonus -= dt;
    if (p.dodgeCd > 0) p.dodgeCd = Math.max(0, p.dodgeCd - dt);
    if (p.dodgeTime > 0) p.dodgeTime -= dt;
    if (this.eventBannerTimer > 0) this.eventBannerTimer -= dt;
    if (this.bountyBannerTimer > 0) this.bountyBannerTimer = Math.max(0, this.bountyBannerTimer - dt);
    if (this.ultCd > 0) this.ultCd -= dt;
    if (this.ultTimer > 0) {
      this.ultTimer -= dt;
      this._updateUltimate(dt);
      if (this.ultTimer <= 0) { this.ultActive = null; this.ultBuff.turretRate = 0; this.ultBuff.aegisField = 0; }
    }
    if (this.fever > 0) {
      this.fever -= dt;
      if (this.fever <= 0) { this.fever = 0; this.feverBonus = 0; }
    }
    this.noHitStreak += dt;
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.waveTimer = 90;
      this._triggerWave();
    }
    this._updateContracts();
    this._updateBounties();
    if (this.eventChoiceTimer > 0) {
      this.eventChoiceTimer -= dt;
      if (this.eventChoiceTimer <= 0) {
        if (this.boss && this.boss.hp > 0) this.eventChoiceTimer = 12; // 星王战中不打断
        else this._triggerEventChoice();
      }
    }
    p.regenAcc += dt * (this.talent.regen + this.relicSum('regen'));
    if (p.regenAcc >= 1) {
      const heal = Math.floor(p.regenAcc);
      p.regenAcc -= heal;
      p.hp = Math.min(p.maxHp, p.hp + heal);
    }
    // 护盾按角色/遗物周期恢复
    if (p.maxShield > p.shield) {
      p.shieldTick += dt;
      const period = this.char.id === 'vanguard' && this.boonEffects.shieldPeriod === 12 ? 8 : this.boonEffects.shieldPeriod;
      if (p.shieldTick >= period) { p.shieldTick -= period; p.shield++; }
    } else p.shieldTick = 0;
    const biome = this.biome;
    if (biome.name !== this.lastBiome) {
      this.lastBiome = biome.name;
      this.eventBannerTimer = 2.8;
      this.emit('biome', { name: biome.name });
      const lore = LORE_MAP[biome.name];
      if (lore && !this.loreUnlocked.includes(lore.biome)) {
        this.loreUnlocked.push(lore.biome);
        this.emit('lore', { lore });
      }
    }
  }

  // ---- 星域奇遇：三选一，收益与代价并存 ----
  _triggerEventChoice() {
    const def = this.rng.pick(EVENT_CHOICES);
    this.eventChoiceDef = def;
    this.eventChoices = def.options.map(o => ({ ...o }));
    this.state = 'eventChoice';
    this.emit('eventChoice', { event: def, choices: this.eventChoices });
  }
  applyEventChoice(index) {
    if (this.state !== 'eventChoice') return false;
    const c = this.eventChoices[index];
    if (!c) return false;
    const evName = this.eventChoiceDef?.name || '星域奇遇';
    const p = this.player;
    if (c.dustCost) {
      if (this.stats.dust < c.dustCost) return false;
      this.stats.dust -= c.dustCost;
    }
    if (c.dust) this.stats.dust += c.dust;
    if (c.healFull) p.hp = p.maxHp;
    if (c.hpLoss) p.hp = Math.max(1, p.hp - c.hpLoss);
    if (c.hpLossPct) p.hp = Math.max(1, Math.round(p.hp * (1 - c.hpLossPct)));
    if (c.maxShield) p.maxShield += c.maxShield;
    if (c.shieldFull) p.shield = p.maxShield;
    if (c.energy) this._gainEnergy(c.energy);
    if (c.reroll) this.rerolls += c.reroll;
    if (c.pendingLevel) this.pendingLevels += c.pendingLevel;
    if (c.damagePct) this.runMods.damage += c.damagePct;
    if (c.hastePct) this.runMods.haste += c.hastePct;
    if (c.movePct) this.runMods.move += c.movePct;
    if (c.xpPct) this.runMods.xp += c.xpPct;
    if (c.pickupPct) this.runMods.pickup += c.pickupPct;
    if (c.addRelic) {
      const tiers = c.addRelic === 'rare' ? ['rare', 'epic', 'legend'] : ['epic', 'legend'];
      const pool = RELICS.filter(r => tiers.includes(r.rarity) && !this.relics[r.id]);
      if (pool.length) {
        const r = this.rng.pick(pool);
        this.relics[r.id] = 1;
        if (r.id === 'armor') { p.maxHp += 18; p.hp += 18; }
        if (r.id === 'shield') { p.maxShield++; p.shield++; }
        this.emit('pick', { type: 'relic', id: r.id });
      } else this.stats.dust += 90;
    }
    if (c.eliteWave) {
      for (let i = 0; i < c.eliteWave; i++) {
        const e = this._spawnEnemy();
        e.elite = true;
        e.affix = this.rng.pick(AFFIXES).id;
        e.hp = e.maxHp = Math.round(e.maxHp * 1.6);
        e.x += this.rng.range(-30, 30); e.y += this.rng.range(-30, 30);
      }
      this.waveIndex++;
      this.emit('wave', { index: this.waveIndex, count: c.eliteWave });
    }
    if (c.clearNear) {
      for (const e of this.enemies) {
        if (!e.dead && !e.isBoss && dist2(e.x, e.y, p.x, p.y) < 440 ** 2) {
          this._damageEnemy(e, 1e9, { critable: false });
        }
      }
      this._shake(9);
    }
    if (c.skipTime) {
      this.time += c.skipTime;
      this.stats.time = this.time;
      this.spawnAcc += c.skipTime * 0.6 * this.diff.spawn;
    }
    this.stats.eventChoices++;
    this.eventChoiceTimer = 105; // 选完必须重置，否则下一帧会反复触发奇遇卡死流程
    this.eventChoices = [];
    this.eventChoiceDef = null;
    this.state = 'playing';
    this._checkNewSynergies();
    this.emit('eventPicked', { name: c.name, icon: c.icon, event: evName });
    return true;
  }

  _triggerWave() {
    this.waveIndex++;
    const count = Math.min(7, 3 + Math.floor(this.waveIndex / 2));
    this.eventBannerTimer = 3;
    for (let i = 0; i < count; i++) {
      const e = this._spawnEnemy();
      e.elite = true;
      e.affix = this.rng.pick(AFFIXES).id;
      e.hp = e.maxHp = Math.round(e.maxHp * 1.6);
      e.x += this.rng.range(-30, 30); e.y += this.rng.range(-30, 30);
    }
    this.emit('wave', { index: this.waveIndex, count });
  }

  _trackValue(track) {
    const s = this.stats;
    switch (track) {
      case 'kills': return s.kills;
      case 'combo': return s.maxCombo;
      case 'dodges': return s.dodges;
      case 'level': return this.player.level;
      case 'time': return this.time;
      case 'evolutions': return s.evolutions;
      case 'synergies': return this.activeSynergies.length;
      case 'bosses': return s.bossesKilled;
      case 'noHitStreak': return this.noHitStreak;
      case 'ults': return s.ults;
      case 'fevers': return s.fevers;
      case 'boons': return this.boons.length;
      default: return 0;
    }
  }

  _updateContracts() {
    for (const c of this.contracts) {
      if (c.done) continue;
      c.progress = Math.min(c.def.goal, this._trackValue(c.def.track));
      if (c.progress >= c.def.goal) {
        c.done = true;
        const r = c.def.reward || {};
        if (r.dust) this.stats.dust += r.dust;
        if (r.heal) this.player.hp = Math.min(this.player.maxHp, this.player.hp + r.heal);
        if (r.energy) this._gainEnergy(r.energy);
        if (r.reroll) this.rerolls += r.reroll;
        this.emit('contract', { contract: c.def, reward: r });
      }
    }
  }

  // 星环悬赏：单条推进的目标链，达成即领奖并解锁下一目标；
  // 极限零补给局只发放星尘与星能，不提供回血/重抽，保持「唯一生存路径」语义
  _updateBounties() {
    while (this.bountyIndex < BOUNTIES.length) {
      const def = BOUNTIES[this.bountyIndex];
      const progress = Math.min(def.goal, this._trackValue(def.track));
      this.bountyProgress = progress;
      if (progress < def.goal) break;
      const strict = (this.challenge.dropRate ?? 1) < 1;
      const r = strict ? { dust: def.reward.dust, energy: def.reward.energy } : (def.reward || {});
      if (r.dust) this.stats.dust += r.dust;
      if (r.heal) this.player.hp = Math.min(this.player.maxHp, this.player.hp + r.heal);
      if (r.energy) this._gainEnergy(r.energy);
      if (r.reroll) this.rerolls += r.reroll;
      this.bountyIndex++;
      this.bountyProgress = 0;
      this.bountiesDone++;
      this.bountyBannerTimer = 2.6;
      this.emit('bounty', { bounty: def, reward: r, done: this.bountiesDone, total: BOUNTIES.length });
    }
  }

  _gainEnergy(amount) {
    const before = this.energy;
    this.energy = Math.min(this.maxEnergy, this.energy + amount);
    if (before < this.maxEnergy && this.energy >= this.maxEnergy) this.emit('ultReady', { name: ULTIMATES[this.char.id].name });
  }

  useUltimate() {
    if (this.state !== 'playing' || this.energy < this.maxEnergy || this.ultCd > 0) return false;
    const def = ULTIMATES[this.char.id];
    if (!def) return false;
    this.energy = 0;
    this.stats.ults++;
    this.ultActive = def;
    this.ultTimer = def.duration;
    this.ultCd = def.duration + 1;
    const p = this.player;
    switch (this.char.id) {
      case 'ranger': {
        p.dodgeTime = def.duration;
        p.invuln = Math.max(p.invuln, 0.8);
        const a = Math.atan2(p.facingY, p.facingX);
        for (let i = 0; i < 24; i++) {
          const ang = a + (i - 11.5) * 0.13;
          this._spawnBullet({
            x: p.x, y: p.y, vx: Math.cos(ang) * 640, vy: Math.sin(ang) * 640,
            damage: 34 * this.damageMult, radius: 7, pierce: 3, bounce: 0, life: 1.3, color: '#5ee7ff',
          });
        }
        this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 140, color: '#5ee7ff', life: 0.45, maxLife: 0.45 });
        break;
      }
      case 'engineer':
        this.ultBuff.turretRate = def.duration;
        p.shield = p.maxShield;
        this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 170, color: '#a78bfa', life: 0.45, maxLife: 0.45 });
        break;
      case 'arcanist': {
        for (const e of this.enemies) {
          if (dist2(p.x, p.y, e.x, e.y) < 620 ** 2) e.freeze = Math.max(e.freeze, 2.5);
        }
        this._explosion(p.x, p.y, 540, 78 * this.damageMult, '#9be9ff');
        break;
      }
      case 'vanguard':
        this.ultBuff.aegisField = def.duration;
        p.invuln = Math.max(p.invuln, def.duration);
        this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 180, color: '#ffcb6b', life: 0.5, maxLife: 0.5 });
        break;
      default: break;
    }
    this._shake(12);
    this.emit('ultimate', { name: def.name, icon: def.icon });
    return true;
  }

  _updateUltimate(dt) {
    const p = this.player;
    if (this.ultBuff.aegisField > 0) {
      for (const e of this.grid.query(p.x, p.y, 190, [])) {
        const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
        if (d < 170) {
          if (!e.isBoss) { e.x += (e.x - p.x) / d * 120 * dt; e.y += (e.y - p.y) / d * 120 * dt; }
          if (this.time - (this._damageMap.get('ult:' + e.id) || -10) > 0.2) {
            this._damageMap.set('ult:' + e.id, this.time);
            this._damageEnemy(e, 24 * this.damageMult, { critable: false });
          }
        }
      }
    }
  }

  _updatePlayer(dt, input) {
    const p = this.player;
    let ix = clamp(Number(input.x) || 0, -1, 1);
    let iy = clamp(Number(input.y) || 0, -1, 1);
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    if (len > 0.08) { p.facingX = ix / Math.max(0.001, len); p.facingY = iy / Math.max(0.001, len); }

    if (input.dodge && p.dodgeCd <= 0) {
      // 极限闪避：在必中威胁迫近的 0.28 秒内闪避，触发回响反击
      const perfect = this.allowPerfectDodge !== false && p.invuln <= 0
        && this.time - (this._lastThreatAt ?? -10) <= 0.28;
      // 静止时沿朝向闪避，避免移动端轻点闪避被吞掉
      if (len <= 0.08) { ix = p.facingX; iy = p.facingY; }
      p.dodgeCd = p.dodgeMax;
      p.dodgeTime = 0.30;
      p.invuln = Math.max(p.invuln, 0.62);
      p.critBonus = 1.5;
      this.stats.dodges++;
      this.emit('dodge', { x: p.x, y: p.y });
      for (let i = 0; i < 10; i++) {
        this._particle(p.x, p.y, '#6ee7ff', 1.6);
      }
      if (perfect) {
        this.stats.perfectDodges++;
        this._lastThreatAt = -10;
        this._buildGrid();
        this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 175, color: '#5ee7ff', life: 0.4, maxLife: 0.4 });
        this._explosion(p.x, p.y, 140, 38 * this.damageMult, '#5ee7ff');
        this._gainEnergy(12);
        p.dodgeCd = Math.max(0, p.dodgeCd - 0.9);
        this.hitStop = Math.max(this.hitStop, 0.045);
        this.emit('perfectDodge', { x: p.x, y: p.y });
      }
    }
    let spd = this.moveSpeed;
    if (p.escapeBoost > 0) spd *= 1.3;
    if (p.dodgeTime > 0) spd *= 3.0;
    // 引力奇点轻微减速玩家不影响操作
    p.vx = ix * spd; p.vy = iy * spd;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }

  _updateEvents(dt) {
    if (this.activeEvent) {
      this.eventTimer -= dt;
      if (this.eventTimer <= 0) {
        this.emit('eventEnd', { event: this.activeEvent });
        this.activeEvent = null;
      }
    } else {
      this.eventAcc -= dt;
      if (this.eventAcc <= 0) {
        this.eventAcc = this.rng.range(62, 88);
        const ev = this.rng.pick(EVENTS);
        this.activeEvent = { ...ev };
        this.eventTimer = ev.duration;
        this.eventBannerTimer = 2.8;
        this.emit('event', { event: ev });
      }
    }
    if (this.activeEvent && this.activeEvent.id === 'meteor') {
      this._meteorAcc = (this._meteorAcc || 0) - dt;
      if (this._meteorAcc <= 0) {
        this._meteorAcc = 1.4;
        const p = this.player;
        const x = p.x + this.rng.range(-260, 260), y = p.y + this.rng.range(-220, 220);
        this._spawnMeteor(x, y, 22, 62);
      }
    }
  }

  _updateSpawning(dt) {
    const t = this.time;
    const bi = this.biome;
    const over = Math.max(0, t - MAIN_DURATION);
    let rate = (0.76 + t / 32 + over / 20) * this.diff.spawn * this.pressureMult;
    if (this.activeEvent && this.activeEvent.id === 'swarm') rate *= 2;
    if (this.enemies.length > 220) rate *= 0.35;
    if (this.mode === 'main' && this.bossSchedule[this.bossSchedule.length - 1]?.defeated) rate *= 0.25;
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this._spawnEnemy();
      if (t > 120 && this.rng.chance(0.25)) this._spawnEnemy();
      if (t > 360 && this.rng.chance(0.3)) this._spawnEnemy();
    }

    // Boss 排期
    if (this.mode === 'main') {
      for (const b of this.bossSchedule) {
        if (!b.spawned && t >= b.time) {
          b.spawned = true;
          this._spawnBoss(b, 1);
          break;
        }
      }
    } else {
      // 无尽模式每 180 秒递增强度召唤 Boss
      const idx = Math.floor(t / 180);
      if (idx > this._endlessBossIdx) {
        this._endlessBossIdx = idx;
        const base = BOSSES[(idx - 1) % BOSSES.length] || BOSSES[0];
        this._spawnBoss({ ...base, time: t, hp: Math.round(base.hp * (1 + (idx - 1) * 1.35)) }, idx);
      }
    }
  }

  _spawnPos(minDist = 280) {
    const p = this.player;
    const a = this.rng.range(0, Math.PI * 2);
    const d = this.rng.range(minDist, minDist + 90);
    return { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
  }

  _spawnEnemy(forcedType = null) {
    const pool = this.biome.enemies.filter(id => {
      const e = ENEMIES.find(x => x.id === id);
      return e && this.time >= e.minTime;
    });
    const typeId = forcedType || (pool.length ? this.rng.pick(pool) : 'drifter');
    const def = ENEMIES.find(e => e.id === typeId) || ENEMIES[0];
    const pos = this._spawnPos(forcedType ? 120 : 290);
    const elite = !forcedType && this.time > 90 && this.rng.chance(0.045 * this.diff.elite);
    const hp = Math.round(def.hp * this.hpScale * (elite ? 4.2 : 1) * this.diff.enemyHp);
    // 追击型小兵按角色基础移速略快一点校准；不随玩家移速遗物/天赋膨胀，保证构筑收益
    const baseSpeed = CHASER_SPEED_RATIO[def.id] ? this.char.speed * CHASER_SPEED_RATIO[def.id] : def.speed;
    const e = {
      id: this.nextId++, type: def.id, def,
      x: pos.x, y: pos.y, vx: 0, vy: 0,
      hp, maxHp: hp,
      speed: baseSpeed * (elite ? 0.88 : 1) * this.diff.enemySpeed,
      damage: Math.round(def.damage * (1 + this.time / 260) * (elite ? 1.4 : 1) * this.diff.enemyDmg),
      radius: def.radius * (elite ? 1.35 : 1),
      xp: Math.round(def.xp * (elite ? 4 : 1)),
      color: def.color,
      behavior: def.behavior,
      slow: 0, freeze: 0, burn: 0, flash: 0,
      actionCd: this.rng.range(0.6, 2.2),
      stateTimer: 0,
      elite,
      affix: elite ? this.rng.pick(AFFIXES).id : null,
      affixUsed: false,
      isBoss: false,
      hitCd: new Map(),
    };
    this.enemies.push(e);
    return e;
  }

  _spawnBoss(def, tier) {
    const pos = this._spawnPos(320);
    const hp = Math.round(def.hp * this.diff.bossHp);
    const b = {
      id: this.nextId++, type: def.id, def,
      x: pos.x, y: pos.y, vx: 0, vy: 0,
      hp, maxHp: hp, speed: def.speed,
      damage: Math.round(def.damage * this.diff.bossDmg), radius: def.radius,
      xp: def.xp, color: def.color,
      behavior: 'boss', pattern: def.pattern, tier,
      slow: 0, freeze: 0, burn: 0, flash: 0,
      actionCd: 1.6, stateTimer: 0, phase: 1,
      elite: true, isBoss: true, score: def.score,
      hitCd: new Map(),
    };
    this.boss = b;
    this.enemies.push(b);
    this.eventBannerTimer = 3.2;
    this.emit('boss', { boss: b });
    return b;
  }

  // ---- 武器系统 ----
  weaponStats(w) {
    const def = WEAPON_MAP[w.id];
    if (!def) return null;
    const lv = w.level;
    const evolved = !!def.evolved;
    const dmgMult = evolved ? 1 : (1 + (lv - 1) * 0.28);
    const cdMult = evolved ? 1 : (1 - Math.min(0.36, (lv - 1) * 0.06));
    const damage = def.damage * dmgMult * this.damageMult;
    const heavy = (def.kind === 'vortex' || def.kind === 'storm') ? (1 - this.boonEffects.heavyHaste) : 1;
    const cooldown = Math.max(0.1, def.cooldown * cdMult * (1 - this.haste) * heavy);
    let count = def.count;
    if (!evolved) {
      if (lv >= 4) count += 1;
      if (lv >= 5 && (def.kind === 'bullet' || def.kind === 'turret')) count += 1;
    }
    if (def.kind === 'bullet' || def.kind === 'turret' || def.kind === 'homing') {
      count += Math.min(3, this.relicSum('extra'));
    }
    const radius = (def.radius || 0) * this.areaMult * (evolved ? 1 : (1 + (lv - 1) * 0.08));
    const pierce = (def.pierce || 0) + Math.min(4, Math.round(this.relicSum('pierce')));
    const bounce = Math.min(3, Math.round(this.relicSum('bounce')));
    return { def, damage, cooldown, count, radius, pierce, bounce, lv, evolved };
  }

  _updateWeapons(dt) {
    const p = this.player;
    this.turrets = this.turrets.filter(t => this.weapons.some(w => w.id === t.weaponId));
    this._buildGrid();
    // 清理命中冷却
    if (this._cdAcc === undefined) this._cdAcc = 0;
    this._cdAcc += dt;
    if (this._cdAcc > 0.2) {
      this._cdAcc = 0;
      for (const [k, v] of this._damageMap) {
        if (this.time - v > 0.35) this._damageMap.delete(k);
      }
    }
    for (const w of this.weapons) {
      const st = this.weaponStats(w);
      if (!st) continue;
      if (st.def.kind === 'orbit' || st.def.kind === 'aegis') {
        this._updateOrbitWeapon(st, w, dt);
        continue;
      }
      if (st.def.kind === 'turret') {
        // 炮台由 _updateTurrets 负责，此处仅维持数量
        continue;
      }
      w.cd -= dt;
      if (w.cd <= 0) {
        w.cd = st.cooldown;
        this._fireWeapon(st);
      }
    }
    // 维持炮台数量
    for (const w of this.weapons) {
      const st = this.weaponStats(w);
      if (!st || st.def.kind !== 'turret') continue;
      const mine = this.turrets.filter(t => t.weaponId === w.id);
      const want = st.evolved ? 4 : st.count;
      while (mine.length < want) {
        const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(46, 86);
        this.turrets.push({ weaponId: w.id, x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, cd: 0.2, angle: a, life: Infinity });
        mine.push(this.turrets[this.turrets.length - 1]);
      }
      while (mine.length > want) {
        const t = mine.pop();
        this.turrets.splice(this.turrets.indexOf(t), 1);
      }
    }
  }

  _nearestEnemy(x, y, maxRange = Infinity) {
    let best = null, bd = maxRange * maxRange;
    for (const e of this.enemies) {
      if (e.dead || e.hp <= 0) continue;
      const d = dist2(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  _nearestN(n, x, y, maxRange = Infinity) {
    const list = this.enemies.filter(e => !e.dead && e.hp > 0 && dist2(x, y, e.x, e.y) <= maxRange * maxRange);
    list.sort((a, b) => dist2(x, y, a.x, a.y) - dist2(x, y, b.x, b.y));
    return list.slice(0, n);
  }

  _fireWeapon(st) {
    const p = this.player;
    const { def, damage, count, radius } = st;
    const target = this._nearestEnemy(p.x, p.y, 620);
    const ang = target ? Math.atan2(target.y - p.y, target.x - p.x) : Math.atan2(p.facingY, p.facingX);

    switch (def.kind) {
      case 'bullet': {
        const spread = count > 1 ? 0.14 : 0;
        for (let i = 0; i < count; i++) {
          const a = ang + (i - (count - 1) / 2) * spread;
          this._spawnBullet({
            x: p.x, y: p.y, vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed,
            damage, radius: (st.evolved ? 7 : 5) * this.areaMult,
            pierce: st.pierce, bounce: st.bounce, life: 1.8, color: st.evolved ? '#ffcb6b' : '#5ee7ff',
          });
        }
        if (this.hasSynergy('railgun')) {
          this.synergyCounters.rail = (this.synergyCounters.rail || 0) + 1;
          if (this.synergyCounters.rail % 4 === 0) {
            this._spawnBullet({
              x: p.x, y: p.y, vx: Math.cos(ang) * 320, vy: Math.sin(ang) * 320,
              damage: damage * 1.3, radius: 7, pierce: 0, bounce: 0, life: 2.8,
              color: '#ffd479', homing: true, aoe: 55 * this.areaMult,
            });
          }
        }
        this.emit('shoot', { weapon: def.id });
        break;
      }
      case 'chain': {
        const first = this._nearestN(1, p.x, p.y, 340)[0];
        if (!first) break;
        let cur = first, fromX = p.x, fromY = p.y;
        const jumps = st.evolved ? 7 : (2 + Math.max(0, st.lv - 1));
        const hit = new Set();
        let dmg = damage;
        for (let j = 0; j < jumps && cur; j++) {
          hit.add(cur.id);
          this.effects.push({ kind: 'chain', x1: fromX, y1: fromY, x2: cur.x, y2: cur.y, color: '#7ce9ff', life: 0.18, maxLife: 0.18 });
          this._damageEnemy(cur, dmg, { critable: true, source: def.id });
          fromX = cur.x; fromY = cur.y;
          dmg *= 0.86;
          cur = this.enemies.find(e => !e.dead && e.hp > 0 && !hit.has(e.id) && dist2(fromX, fromY, e.x, e.y) < 175 * 175);
        }
        if (st.evolved) this._explosion(fromX, fromY, 85, damage * 0.7, '#a78bfa');
        break;
      }
      case 'vortex': {
        const tgt = target || { x: p.x + Math.cos(ang) * 170, y: p.y + Math.sin(ang) * 170 };
        this.vortexes.push({
          x: tgt.x, y: tgt.y,
          radius: radius || (st.evolved ? 155 : 105),
          damage: damage * 0.45, life: st.evolved ? 4.0 : 2.2 + Math.max(0, st.lv - 1) * 0.25,
          maxLife: st.evolved ? 4.0 : 2.2 + Math.max(0, st.lv - 1) * 0.25,
          pull: st.evolved ? 210 : 110 + st.lv * 20,
          tick: 0,
        });
        break;
      }
      case 'beam': {
        const range = (def.range || 270) * this.areaMult * (1 + (st.lv - 1) * 0.08);
        const half = st.evolved ? 0.55 : 0.32;
        this.effects.push({ kind: 'beam', x: p.x, y: p.y, angle: ang, range, half, color: st.evolved ? '#d8faff' : '#7ee8ff', life: 0.26, maxLife: 0.26 });
        for (const e of this.enemies) {
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d > range + e.radius) continue;
          const ea = Math.atan2(e.y - p.y, e.x - p.x);
          let diff = Math.abs(ea - ang); if (diff > Math.PI) diff = Math.PI * 2 - diff;
          if (diff <= half) {
            this._damageEnemy(e, damage, { critable: true, source: def.id });
            e.freeze = Math.max(e.freeze, st.evolved ? 1.4 : (st.lv >= 4 ? 0.8 : 0.3));
          }
        }
        break;
      }
      case 'cone': {
        const n = st.evolved ? 7 : 3 + Math.max(0, st.lv - 2);
        for (let i = 0; i < n; i++) {
          const a = ang + this.rng.range(-0.42, 0.42) * this.areaMult;
          this._spawnBullet({
            x: p.x, y: p.y, vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed,
            damage, radius: 10 * this.areaMult, pierce: st.evolved ? 3 : 1, bounce: 0,
            life: (def.range || 190) / def.speed, color: st.evolved ? '#ffcb6b' : '#ff8b5e', burn: 2.2,
          });
        }
        break;
      }
      case 'nova': {
        const r = radius || (96 * this.areaMult);
        this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: r, color: st.evolved ? '#ffcb6b' : '#79e6ff', life: 0.35, maxLife: 0.35 });
        for (const e of this.enemies) {
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d <= r + e.radius) {
            this._damageEnemy(e, damage, { critable: true, source: def.id });
            const push = st.evolved ? 130 : (st.lv >= 4 ? 95 : 55);
            if (!e.isBoss) {
              e.x += (e.x - p.x) / Math.max(1, d) * push;
              e.y += (e.y - p.y) / Math.max(1, d) * push;
            }
          }
        }
        if (st.evolved) p.shield = Math.min(p.maxShield, p.shield + 1);
        if (this.hasSynergy('whiteout')) {
          for (const e of this.grid.query(p.x, p.y, r + 20, [])) {
            if (!e.dead && dist2(p.x, p.y, e.x, e.y) <= (r + e.radius) ** 2) e.freeze = Math.max(e.freeze, 0.7);
          }
        }
        break;
      }
      case 'homing': {
        for (let i = 0; i < count; i++) {
          const a = ang + (i - (count - 1) / 2) * 0.35;
          this._spawnBullet({
            x: p.x, y: p.y, vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed,
            damage, radius: 7, pierce: 0, bounce: 0, life: 3.2,
            color: '#ffd479', homing: true, aoe: st.evolved ? 70 : 42 * this.areaMult,
          });
        }
        break;
      }
      case 'meteor': {
        const spots = this._nearestN(count, p.x, p.y, 560);
        for (let i = 0; i < count; i++) {
          const x = spots[i] ? spots[i].x : p.x + this.rng.range(-220, 220);
          const y = spots[i] ? spots[i].y : p.y + this.rng.range(-180, 180);
          this._spawnMeteor(x, y, radius || 78, damage);
        }
        break;
      }
      case 'rail': {
        const a = target ? Math.atan2(target.y - p.y, target.x - p.x) : ang;
        const len = st.evolved ? 920 : 720;
        const ca = Math.cos(a), sa = Math.sin(a);
        this.effects.push({ kind: 'beam', x: p.x, y: p.y, angle: a, range: len, half: st.evolved ? 0.09 : 0.06,
          color: st.evolved ? '#ffcb6b' : '#7ce9ff', life: 0.24, maxLife: 0.24 });
        const dmg = damage * (st.evolved ? 1 : 1 + (st.lv - 1) * 0.1);
        for (const e of this.enemies) {
          if (e.dead || e.hp <= 0) continue;
          const ex = e.x - p.x, ey = e.y - p.y;
          const proj = ex * ca + ey * sa;
          if (proj < 0 || proj > len) continue;
          if (Math.abs(-ex * sa + ey * ca) > e.radius + (st.evolved ? 15 : 9)) continue;
          this._damageEnemy(e, dmg, { critable: true, source: def.id });
          if (this.hazards.length < 120) {
            this.hazards.push({ kind: 'ionTrail', x: e.x, y: e.y, radius: st.evolved ? 44 : 30,
              damage: dmg * 0.22, life: 2.0, maxLife: 2.0, tick: 0 });
          }
        }
        if (this.hasSynergy('ionstorm') && this.rng.chance(0.45)) {
          const spot = this._nearestEnemy(p.x + ca * len * 0.5, p.y + sa * len * 0.5, 240);
          if (spot) this._explosion(spot.x, spot.y, 92 * this.areaMult, damage * 0.9, '#a78bfa');
        }
        break;
      }
      case 'storm': {
        const spots = this._nearestN(1, p.x, p.y, 560);
        const cx = spots[0]?.x ?? (p.x + Math.cos(ang) * 160);
        const cy = spots[0]?.y ?? (p.y + Math.sin(ang) * 160);
        const r = radius || 130;
        const clouds = st.evolved ? 2 : 1;
        const life = st.evolved ? 5.2 : 3.6 + Math.max(0, st.lv - 1) * 0.3;
        for (let i = 0; i < clouds; i++) {
          this.hazards.push({
            kind: 'stormCloud',
            x: cx + (i ? this.rng.range(-95, 95) : 0), y: cy + (i ? this.rng.range(-95, 95) : 0),
            radius: r, damage, life, maxLife: life, tick: 0.15,
            strikes: st.evolved ? 6 : 3 + Math.max(0, st.lv - 2),
          });
        }
        break;
      }
      case 'soul': {
        const r = radius || 150;
        const targets = this.enemies
          .filter(e => !e.dead && e.hp > 0 && dist2(p.x, p.y, e.x, e.y) <= (r + e.radius) ** 2)
          .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))
          .slice(0, st.evolved ? 3 : 1);
        for (const e of targets) {
          const bonus = (1 - e.hp / e.maxHp) * damage * 0.9;
          this.effects.push({ kind: 'chain', x1: p.x, y1: p.y, x2: e.x, y2: e.y, color: '#c78cff', life: 0.22, maxLife: 0.22 });
          this._damageEnemy(e, damage + bonus, { critable: true, source: def.id });
          if (st.evolved) { p.hp = Math.min(p.maxHp, p.hp + 2); }
        }
        break;
      }
      default: break;
    }
  }

  _updateOrbitWeapon(st, w, dt) {
    const p = this.player;
    if (!w.phase) w.phase = 0;
    const speed = st.def.kind === 'aegis' ? 1.9 : (st.evolved ? 2.6 : 1.8 + st.lv * 0.15);
    const prevPhase = w.phase;
    w.phase = (w.phase + dt * speed) % (Math.PI * 2);
    if (st.def.kind === 'orbit' && w.phase < prevPhase && this.hasSynergy('eclipse')) {
      const tgt = this._nearestEnemy(p.x, p.y, 520);
      if (tgt) this._spawnMeteor(tgt.x, tgt.y, 58 * this.areaMult, st.damage * 2.1);
    }
    const count = st.def.kind === 'aegis' ? (st.evolved ? 3 : Math.max(1, st.lv)) : st.count;
    const r = st.def.kind === 'aegis' ? 48 : (st.radius || 62);
    w.points = [];
    for (let i = 0; i < count; i++) {
      const a = w.phase + (i / count) * Math.PI * 2;
      const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
      w.points.push({ x, y, a });
      if (st.def.kind === 'orbit') {
        for (const e of this.grid.query(x, y, 22 + eRadiusMax, [])) {
          if (e.dead || e.hp <= 0) continue;
          if (dist2(x, y, e.x, e.y) > (e.radius + 20) ** 2) continue;
          const key = `${w.id}:${e.id}`;
          if (this.time - (this._damageMap.get(key) || -10) < 0.32) continue;
          this._damageMap.set(key, this.time);
          const gw = this.hasSynergy('gravitywell') && this.vortexes.some(vt => dist2(vt.x, vt.y, e.x, e.y) < vt.radius ** 2);
          this._damageEnemy(e, st.damage * (gw ? 2 : 1), { critable: true, source: w.id });
        }
      }
    }
  }

  _updateTurrets(dt) {
    for (const t of this.turrets) {
      const w = this.weapons.find(x => x.id === t.weaponId);
      const st = w ? this.weaponStats(w) : null;
      if (!st) continue;
      t.cd -= dt;
      if (t.cd <= 0) {
        const target = this._nearestEnemy(t.x, t.y, 380);
        if (target) {
          t.cd = Math.max(0.18, st.cooldown * 1.15 / (this.ultBuff.turretRate > 0 ? 3 : 1));
          const a = Math.atan2(target.y - t.y, target.x - t.x);
          t.angle = a;
          const beehive = this.hasSynergy('beehive');
          const useMissile = beehive && (this.synergyCounters.turret = (this.synergyCounters.turret || 0) + 1) % 2 === 0;
          this._spawnBullet({
            x: t.x, y: t.y, vx: Math.cos(a) * (useMissile ? 330 : 500), vy: Math.sin(a) * (useMissile ? 330 : 500),
            damage: st.damage * (useMissile ? 1.25 : 1), radius: useMissile ? 7 : 5,
            pierce: st.pierce, bounce: 0, life: useMissile ? 2.6 : 1.5,
            color: useMissile ? '#ffd479' : (st.evolved ? '#ffcb6b' : '#a78bfa'),
            homing: useMissile, aoe: useMissile ? 46 * this.areaMult : 0,
          });
        } else t.cd = 0.2;
      }
    }
  }

  _spawnBullet(o) {
    if (this.bullets.length > 420) this.bullets.shift();
    this.bullets.push({ ...o, hit: new Set(), ...(o.aoe ? {} : {}) });
  }

  _spawnMeteor(x, y, radius, damage) {
    this.hazards.push({
      kind: 'meteorWarn', x, y, radius, damage,
      delay: 0.75, life: 0.75, maxLife: 0.75,
    });
    this.effects.push({ kind: 'warn', x, y, radius, life: 0.75, maxLife: 0.75 });
  }

  _updateBullets(dt) {
    this._buildGrid();
    const alive = [];
    for (const b of this.bullets) {
      b.life -= dt;
      if (b.life <= 0) continue;
      if (b.homing) {
        let tgt = b.target && b.target.hp > 0 ? b.target : null;
        if (!tgt) tgt = this._nearestEnemy(b.x, b.y, 320);
        if (tgt) {
          b.target = tgt;
          const want = Math.atan2(tgt.y - b.y, tgt.x - b.x);
          const cur = Math.atan2(b.vy, b.vx);
          let diff = want - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const na = cur + clamp(diff, -4.5 * dt, 4.5 * dt);
          const spd = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(na) * spd; b.vy = Math.sin(na) * spd;
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      let consumed = false;
      const candidates = this.grid.query(b.x, b.y, b.radius + 40, this.tmp);
      for (const e of candidates) {
        if (b.hit.has(e.id)) continue;
        if (dist2(b.x, b.y, e.x, e.y) > (b.radius + e.radius) ** 2) continue;
        b.hit.add(e.id);
        this._damageEnemy(e, b.damage, { critable: true });
        if (b.burn) e.burn = Math.max(e.burn, b.burn);
        if (b.aoe) {
          this._explosion(b.x, b.y, b.aoe, b.damage * 0.65, '#ffd479');
          consumed = true; break;
        }
        if (b.pierce > 0) { b.pierce--; continue; }
        if (b.bounce > 0) {
          b.bounce--;
          const next = this.enemies.find(x => !x.dead && x.hp > 0 && !b.hit.has(x.id) && dist2(x.x, x.y, e.x, e.y) < 165 * 165);
          if (next) {
            const a = Math.atan2(next.y - b.y, next.x - b.x);
            const spd = Math.hypot(b.vx, b.vy);
            b.vx = Math.cos(a) * spd; b.vy = Math.sin(a) * spd;
            continue;
          }
        }
        consumed = true; break;
      }
      if (!consumed) alive.push(b);
    }
    this.bullets = alive;
  }

  _explosion(x, y, radius, damage, color = '#ffcb6b') {
    this.effects.push({ kind: 'explosion', x, y, radius, color, life: 0.3, maxLife: 0.3 });
    for (const e of this.grid.query(x, y, radius + 30, [])) {
      if (!e.dead && e.hp > 0 && dist2(x, y, e.x, e.y) <= (radius + e.radius) ** 2) {
        this._damageEnemy(e, damage, { critable: false });
      }
    }
    this._shake(4);
  }

  _damageEnemy(e, amount, { critable = true, source = '' } = {}) {
    if (e.hp <= 0) return;
    let dmg = amount;
    let crit = false;
    if (critable && this.rng.chance(this.critChance)) {
      crit = true;
      dmg *= this.critMult * this.cheatCritDmg;
    }
    if (this.boonEffects.execute && e.hp / e.maxHp < 0.3) dmg *= 1 + this.boonEffects.execute;
    if (e.affix === 'shielded' && !e.affixUsed) { e.affixUsed = true; dmg *= 0.5; }
    if (e.behavior === 'reflect' && (this.time % 2.5) < 0.28) { dmg *= 0.65; e.flash = 0.12; }
    dmg = Math.max(1, dmg);
    e.hp -= dmg;
    e.flash = 0.1;
    this.stats.damageDealt += dmg;
    if ((source === 'arc' || source === 'stormgrid') && e.freeze > 0 && this.hasSynergy('superconduct')) {
      const scKey = 'sc:' + e.id;
      if (this.time - (this._damageMap.get(scKey) || -10) > 0.8) {
        this._damageMap.set(scKey, this.time);
        this._explosion(e.x, e.y, 76 * this.areaMult, dmg * 0.75, '#9be9ff');
        for (const o of this.grid.query(e.x, e.y, 90, [])) {
          if (!o.dead && o.hp > 0) o.freeze = Math.max(o.freeze, 0.5);
        }
      }
    }
    if (this.save?.settings?.dmg !== false && (crit || e.isBoss || this.rng.chance(0.35))) {
      this.effects.push({
        kind: 'text', x: e.x + this.rng.range(-8, 8), y: e.y - e.radius,
        text: crit ? `${Math.round(dmg)}!` : `${Math.round(dmg)}`,
        color: crit ? '#ffcb6b' : '#e8f4ff', life: 0.55, maxLife: 0.55,
      });
    }
    if (e.hp <= 0) this._killEnemy(e, source);
  }

  _killEnemy(e, source = '') {
    if (e.dead) return;
    e.dead = true;
    this.emit('kill', { enemyType: e.type, isBoss: e.isBoss, elite: e.elite });
    this.stats.kills++;
    this.stats.combo++;
    this.stats.comboTimer = 3.2;
    if (this.stats.combo > this.stats.maxCombo) this.stats.maxCombo = this.stats.combo;
    this.stats.score += Math.round((e.isBoss ? e.score : e.xp * 4) * (1 + Math.min(1.5, this.stats.combo / 60)));
    this._gainEnergy((e.isBoss ? 35 : e.elite ? 7 : 0.6) * (1 + this.relicSum('energy')));

    const dustMul = (this.activeEvent?.id === 'gold' ? 1.6 : 1) * (this.activeEvent?.id === 'eclipse' ? 2 : 1) * this.diff.dust;
    const dustVal = (e.isBoss ? 45 : e.elite ? 8 : this.rng.chance(0.16) ? 1 : 0) * dustMul;
    if (dustVal > 0) this._drop({ x: e.x, y: e.y, kind: 'dust', value: dustVal, radius: 7, phase: this.rng.range(0, 6) });

    // 经验晶体（合并价值减少实体数）
    const xpChunks = e.isBoss ? 8 : e.elite ? 3 : 1;
    for (let i = 0; i < xpChunks; i++) {
      this._drop({
        x: e.x + this.rng.range(-14, 14), y: e.y + this.rng.range(-14, 14),
        kind: 'xp', value: Math.max(1, Math.round(e.xp / xpChunks)), radius: 5,
        phase: this.rng.range(0, 6),
      });
    }
    if (e.isBoss || e.elite) {
      this._drop({ x: e.x + 18, y: e.y, kind: 'heal', value: e.isBoss ? 30 : 8, radius: 8, phase: 0 });
      this.effects.push({ kind: 'explosion', x: e.x, y: e.y, radius: e.radius * 3.2, color: e.color, life: 0.45, maxLife: 0.45 });
      this._shake(e.isBoss ? 14 : 6);
    } else {
      for (let i = 0; i < 4; i++) this._particle(e.x, e.y, e.color, 1.2);
    }
    // 吸血遗物
    if (this.relics.leech) {
      this._leechAcc = (this._leechAcc || 0) + this.relics.leech;
      if (this._leechAcc >= 18) { this._leechAcc -= 18; this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1); }
    }
    // 分裂
    if (e.behavior === 'splitter' && !e.elite && this.enemies.length < 210) {
      for (let i = 0; i < 2; i++) {
        const c = this._spawnEnemy('drifter');
        c.x = e.x + (i ? 14 : -14); c.y = e.y;
        c.hp = c.maxHp = Math.max(8, Math.round(12 * this.hpScale));
      }
    }
    // 精英词缀与连携死亡效果
    if (e.affix === 'volatile') this._explosion(e.x, e.y, 76, e.damage * 1.6, '#ff6b8a');
    if (source === 'burn' && this.hasSynergy('firestorm')) this._explosion(e.x, e.y, 52, 26 * this.damageMult, '#ff9c5e');
    if (source === 'burn' && this.hasSynergy('phoenix')) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 2);
      this._gainEnergy(1.5);
      this.effects.push({ kind: 'nova', x: e.x, y: e.y, radius: 48, color: '#ffcb6b', life: 0.28, maxLife: 0.28 });
    }
    if (this.boonEffects.soulHeal) this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.boonEffects.soulHeal);
    if (this.hasSynergy('soulharvest') && this.vortexes.some(v => dist2(v.x, v.y, e.x, e.y) < v.radius ** 2)) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
    }
    if (e.affix === 'splitting' && this.enemies.length < 210) {
      for (let i = 0; i < 2; i++) {
        const c = this._spawnEnemy('drifter');
        c.x = e.x + (i ? 16 : -16); c.y = e.y;
        c.hp = c.maxHp = Math.max(10, Math.round(16 * this.hpScale));
      }
    }
    if (e.isBoss) {
      this.stats.bossesKilled++;
      if (this.mode === 'main') {
        const idx = this.bossSchedule.findIndex(b => b.id === e.type);
        if (idx >= 0) this.bossSchedule[idx].defeated = true;
      }
      if (this.boss === e) this.boss = null;
      this.pendingBoon = true;
      this.hitStop = 0.11;
      this.emit('bossDefeat', { boss: e });
    }
  }

  _updateEnemies(dt) {
    dt *= this.enemyTimeScale;
    const p = this.player;
    this._buildGrid();
    const alive = [];
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.flash > 0) e.flash -= dt;
      if (e.dashWarn) { e.dashWarn.t -= dt; if (e.dashWarn.t <= 0) e.dashWarn = null; }
      if (e.freeze > 0) { e.freeze -= dt; alive.push(e); continue; }
      if (e.burn > 0) {
        e.burn -= dt;
        e.hp -= 9 * this.damageMult * dt;
        if (e.hp <= 0) { this._killEnemy(e, 'burn'); continue; }
      }
      if (e.slow > 0) e.slow -= dt;
      const slowFactor = (e.slow > 0 ? 0.55 : 1) * (1 - Math.min(0.4, this.relicSum('slow'))) * (this.activeEvent?.id === 'gravity' ? 0.7 : 1);
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const oldX = e.x, oldY = e.y;
      let ux = dx / d, uy = dy / d;
      let spd = e.speed * slowFactor * (e.affix === 'swift' ? 1.15 : 1);
      e.actionCd -= dt;

      switch (e.behavior) {
        case 'dasher':
          if (e.actionCd <= 0) {
            e.actionCd = this.rng.range(1.8, 2.8); e.stateTimer = 0.35;
            e.dashWarn = { dx: ux, dy: uy, t: 0.42, max: 0.42 };
          }
          spd *= e.stateTimer > 0 ? 1.28 : 0.94;
          if (e.stateTimer > 0) e.stateTimer -= dt;
          break;
        case 'shooter': {
          const want = 195;
          spd *= d > want + 25 ? 1 : d < want - 35 ? -0.7 : 0.15;
          if (e.actionCd <= 0 && d < 420) {
            e.actionCd = this.rng.range(2.0, 3.0);
            this._fireEnemyBullet(e.x, e.y, Math.atan2(dy, dx), 175, e.damage, '#a7e07a');
          }
          break;
        }
        case 'bomber':
          if (d < e.radius + p.radius + 18) {
            this._explosion(e.x, e.y, 56, e.damage, '#ffb45c');
            this._hurtPlayer(e.damage);
            this._killEnemy(e, 'bomb');
            continue;
          }
          break;
        case 'healer':
          spd *= d > 160 ? 1 : -0.35;
          if (e.actionCd <= 0) {
            e.actionCd = 3.2;
            for (const o of this.grid.query(e.x, e.y, 150, [])) {
              if (o !== e && !o.dead && o.hp > 0) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.08);
            }
            this.effects.push({ kind: 'nova', x: e.x, y: e.y, radius: 150, color: '#6ee7a8', life: 0.3, maxLife: 0.3 });
          }
          break;
        case 'summoner':
          spd *= d > 240 ? 0.7 : -0.5;
          if (e.actionCd <= 0) {
            e.actionCd = 4.2;
            if (this.enemies.length < 210) for (let i = 0; i < 2; i++) this._spawnEnemy('drifter');
          }
          break;
        case 'charge':
          if (e.actionCd <= 0) {
            e.actionCd = 2.6; e.stateTimer = 0.55; e.chargeX = ux; e.chargeY = uy;
            e.dashWarn = { dx: ux, dy: uy, t: 0.55, max: 0.55 };
          }
          if (e.stateTimer > 0) { e.stateTimer -= dt; ux = e.chargeX; uy = e.chargeY; spd *= 1.95; }
          break;
        case 'phantom':
          if (e.actionCd <= 0) {
            e.actionCd = 2.4;
            const a = this.rng.range(0, Math.PI * 2);
            e.x += Math.cos(a) * 62; e.y += Math.sin(a) * 62;
            this.effects.push({ kind: 'explosion', x: e.x, y: e.y, radius: 22, color: '#6be5ff', life: 0.2, maxLife: 0.2 });
          }
          break;
        case 'orbiter': {
          const orbit = 132;
          const radial = d > orbit + 26 ? 1 : d < orbit - 26 ? -0.65 : 0;
          const tangent = (e.id % 2 ? 1 : -1) * 0.9;
          const rux = ux, ruy = uy;
          const n = norm(rux * radial + (-ruy) * tangent, ruy * radial + rux * tangent);
          ux = n.x; uy = n.y;
          if (e.actionCd <= 0 && d < 420) {
            e.actionCd = this.rng.range(2.1, 3.1);
            this._fireEnemyBullet(e.x, e.y, Math.atan2(dy, dx), 145, e.damage, '#7ce9ff');
          }
          break;
        }
        case 'reflect': {
          spd *= d > 190 ? 1 : -0.3;
          if (e.actionCd <= 0 && d < 430) {
            e.actionCd = 2.5;
            const a = Math.atan2(dy, dx);
            for (let i = -1; i <= 1; i++) this._fireEnemyBullet(e.x, e.y, a + i * 0.24, 185, e.damage, '#c78cff');
          }
          break;
        }
        case 'boss':
          this._bossAI(e, dt, d, ux, uy);
          spd *= 0.8;
          break;
        default: break;
      }
      e.x += ux * spd * dt;
      e.y += uy * spd * dt;
      if (e.behavior === 'shooter' || e.behavior === 'healer' || e.behavior === 'summoner') {
        // 侧移增加压迫感
        e.x += -uy * spd * 0.22 * dt * (e.id % 2 ? 1 : -1);
        e.y += ux * spd * 0.22 * dt * (e.id % 2 ? 1 : -1);
      }
      e.vx = (e.x - oldX) / dt; e.vy = (e.y - oldY) / dt;
      // 接触威胁暴露埋点：按相对运动 CPA 判断是否构成真实必中接触
      if (this.time - (e.threatAt ?? -10) > 0.9) {
        const rvx = p.vx - e.vx, rvy = p.vy - e.vy;
        const rv2 = rvx * rvx + rvy * rvy || 1;
        const tc = clamp(-(dx * rvx + dy * rvy) / rv2, 0, 0.35);
        const cpa = Math.hypot(dx + rvx * tc, dy + rvy * tc);
        if (cpa < e.radius + p.radius - 3) {
          this._markThreat();
          e.threatAt = this.time;
          this._recordExposure('contactExposures');
        }
      }
      // 与玩家接触
      if (dist2(e.x, e.y, p.x, p.y) <= (e.radius + p.radius - 3) ** 2) {
        this._markThreat();
        if (p.contactGrace > 0) {
          // 贴身宽限期内只推开不重复扣血，防止被怪群黏住连击
          if (!e.isBoss) { e.x -= ux * 150; e.y -= uy * 150; e.slow = Math.max(e.slow, 0.7); }
        } else if (this._hurtPlayer(e.damage)) {
          this.stats.contactHits++;
          p.contactGrace = 0.9;
          if (!e.isBoss) { e.x -= ux * 150; e.y -= uy * 150; e.slow = Math.max(e.slow, 0.7); }
        } else if (!e.isBoss) {
          // 无敌/护盾窗口内接触也推开，避免无敌结束后立刻贴身连环受击
          e.x -= ux * 150; e.y -= uy * 150;
          e.slow = Math.max(e.slow, 0.7);
        }
      }
      alive.push(e);
    }
    this.enemies = alive;
  }

  _bossAI(b, dt, d, ux, uy) {
    const hpRatio = b.hp / b.maxHp;
    const newPhase = hpRatio < 0.35 ? 3 : hpRatio < 0.7 ? 2 : 1;
    if (newPhase !== b.phase) {
      b.phase = newPhase;
      this.effects.push({ kind: 'nova', x: b.x, y: b.y, radius: 180, color: b.color, life: 0.45, maxLife: 0.45 });
      this.emit('bossPhase', { boss: b, phase: newPhase });
    }
    if (b.actionCd <= 0.6 && b.actionCd > 0) b.telegraph = Math.min(0.6, b.actionCd);
    if (b.actionCd > 0) return;
    b.telegraph = 0;
    const baseCd = Math.max(0.95, (2.15 - (b.phase - 1) * 0.3) / Math.sqrt(this.diff.bossRate));
    b.actionCd = baseCd;
    const pattern = b.pattern;
    const speed = 155 + b.phase * 22;
    const dmg = b.damage;
    const n = 8 + b.phase * 2;
    if (pattern === 'ring' || pattern === 'all') {
      const off = this.time * 0.6;
      for (let i = 0; i < n; i++) {
        // 环形弹幕留两道安全缺口，保证密集但可躲
        if (i === 0 || i === Math.floor(n / 2)) continue;
        this._fireEnemyBullet(b.x, b.y, off + (i / n) * Math.PI * 2, speed, dmg, b.color);
      }
    }
    if (pattern === 'spiral' || pattern === 'all') {
      const arms = b.phase + 1;
      b.stateTimer += 0.42;
      for (let i = 0; i < arms; i++) {
        this._fireEnemyBullet(b.x, b.y, b.stateTimer + (i / arms) * Math.PI * 2, speed * 1.1, dmg, '#a78bfa');
      }
    }
    if (pattern === 'cross' || pattern === 'all') {
      const a = Math.atan2(this.player.y - b.y, this.player.x - b.x);
      for (let i = -2; i <= 2; i++) {
        this._fireEnemyBullet(b.x, b.y, a + i * 0.14, speed * 1.55, dmg, '#ffcb6b');
      }
    }
    if (b.phase >= 3 && this.enemies.length < 190) {
      this._spawnEnemy('skitter'); this._spawnEnemy('skitter');
    }
  }

  _fireEnemyBullet(x, y, angle, speed, damage, color) {
    if (this.ebullets.length > 300) this.ebullets.shift();
    this.ebullets.push({
      x, y, vx: Math.cos(angle) * speed * this.diff.bulletSpeed * this.pressureMult,
      vy: Math.sin(angle) * speed * this.diff.bulletSpeed * this.pressureMult,
      damage: Math.round(damage * this.diff.bulletDmg), radius: 6, color, life: 5.5,
    });
  }

  _updateEnemyBullets(dt) {
    dt *= this.enemyTimeScale;
    const p = this.player;
    const aegis = this.weapons.find(w => WEAPON_MAP[w.id]?.kind === 'aegis');
    const aegisSt = aegis ? this.weaponStats(aegis) : null;
    const alive = [];
    for (const b of this.ebullets) {
      b.life -= dt;
      if (b.life <= 0) continue;
      b.x += b.vx * dt; b.y += b.vy * dt;
      // 危险暴露埋点：预测 0.4s 内弹道与玩家碰撞，用于量化躲避容错率
      this._markThreat();
      if (!b.counted) {
        const rx = p.x - b.x, ry = p.y - b.y;
        const v2 = b.vx * b.vx + b.vy * b.vy || 1;
        const tc = (rx * b.vx + ry * b.vy) / v2;
        if (tc > 0 && tc < 0.4) {
          const cx = b.x + b.vx * tc - p.x, cy = b.y + b.vy * tc - p.y;
          if (Math.hypot(cx, cy) < b.radius + p.radius - 3) {
            b.counted = true;
            this._recordExposure('bulletExposures');
          }
        }
      }
      let blocked = false;
      if (aegisSt && aegis.points) {
        const r = aegisSt.evolved ? 24 : 18;
        for (const pt of aegis.points) {
          if (dist2(b.x, b.y, pt.x, pt.y) <= (r + b.radius) ** 2) {
            blocked = true;
            // 反弹为穿透能量弹
            const tgt = this._nearestEnemy(b.x, b.y, 360);
            const a = tgt ? Math.atan2(tgt.y - b.y, tgt.x - b.x) : Math.atan2(-b.vy, -b.vx);
            this._spawnBullet({
              x: b.x, y: b.y, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520,
              damage: aegisSt.damage, radius: 7, pierce: aegisSt.evolved ? 3 : 1,
              bounce: 0, life: 1.5, color: '#5ee7ff',
            });
            this.effects.push({ kind: 'explosion', x: b.x, y: b.y, radius: 18, color: '#5ee7ff', life: 0.16, maxLife: 0.16 });
            if (this.hasSynergy('aegisbreak')) this._explosion(b.x, b.y, 92 * this.areaMult, aegisSt.damage * 1.6, '#79e6ff');
            break;
          }
        }
      }
      if (blocked) continue;
      if (dist2(b.x, b.y, p.x, p.y) <= (b.radius + p.radius - 3) ** 2) {
        if (!b.counted) { b.counted = true; this._recordExposure('bulletExposures'); }
        this._markThreat();
        if (this._hurtPlayer(b.damage)) this.stats.bulletHits++;
        continue;
      }
      alive.push(b);
    }
    this.ebullets = alive;
  }

  _hurtPlayer(dmg) {
    const p = this.player;
    if (p.invuln > 0) return false;
    // 相位应急护盾：每 22 秒充能一次，抵消一次贴身围殴伤害并推开周围小兵
    if (p.guardCd <= 0) {
      p.guardCd = p.guardMax;
      this.stats.guards++;
      p.invuln = Math.max(p.invuln, 1.5);
      p.contactGrace = Math.max(p.contactGrace, 1.5);
      p.escapeBoost = Math.max(p.escapeBoost, 0.9);
      this._buildGrid();
      for (const e of this.grid.query(p.x, p.y, 220, [])) {
        if (e.dead || e.hp <= 0 || e.isBoss) continue;
        const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d < 220) {
          e.x += (dx / d) * 170; e.y += (dy / d) * 170;
          e.slow = Math.max(e.slow, 0.75);
        }
      }
      this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 220, color: '#5ee7ff', life: 0.42, maxLife: 0.42 });
      this.emit('phaseGuard', {});
      return false;
    }
    // 无限护盾强化：消耗一层护盾抵消伤害并反弹周围敌人与近身弹幕
    if (this.cheatShieldReflect && p.shield > 0) {
      p.shield--;
      p.invuln = Math.max(p.invuln, 0.9);
      this._buildGrid();
      for (const e of this.grid.query(p.x, p.y, 180, [])) {
        if (!e.dead && e.hp > 0) this._damageEnemy(e, 45 * this.damageMult, { critable: false });
      }
      for (const b of this.ebullets) if (Math.hypot(b.x - p.x, b.y - p.y) < 120) b.life = 0;
      this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 180, color: '#a8d5ff', life: 0.35, maxLife: 0.35 });
      this.emit('shieldReflect', {});
      return false;
    }
    p.invuln = 1.7;
    p.contactGrace = 1.7;
    p.escapeBoost = 1.0;
    this.stats.hitsTaken++;
    if (p.threatWindowActive) { this.stats.threatFailures++; p.threatWindowActive = false; }
    this.stats.damageTaken += dmg;
    this.stats.combo = 0;
    this.noHitStreak = 0;
    if (this.time < 180) this.stats.noHit3 = false;
    this.stats.hitAt = this.time;
    if (p.shield > 0) {
      p.shield--;
      this.effects.push({ kind: 'nova', x: p.x, y: p.y, radius: 44, color: '#5ee7ff', life: 0.24, maxLife: 0.24 });
      if (this.relics.barrier) this._explosion(p.x, p.y, 110 * this.areaMult, 30 * this.relics.barrier * this.damageMult, '#9be9ff');
    } else {
      p.hp = Math.max(0, p.hp - dmg);
      this.effects.push({ kind: 'text', x: p.x, y: p.y - 26, text: `-${Math.round(dmg)}`, color: '#ff6b8a', life: 0.6, maxLife: 0.6 });
    }
    this._shake(7);
    this.emit('hurt', { dmg });
    return true;
  }

  _updateVortexes(dt) {
    const alive = [];
    for (const v of this.vortexes) {
      v.life -= dt;
      if (v.life <= 0) continue;
      v.tick -= dt;
      for (const e of this.grid.query(v.x, v.y, v.radius + 20, [])) {
        if (e.dead || e.hp <= 0) continue;
        const dx = v.x - e.x, dy = v.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > v.radius + e.radius) continue;
        if (!e.isBoss) {
          e.x += (dx / d) * v.pull * dt * (1 - d / (v.radius + 40));
          e.y += (dy / d) * v.pull * dt * (1 - d / (v.radius + 40));
        }
        if (v.tick <= 0) {
          if (this.hasSynergy('firestorm')) e.burn = Math.max(e.burn, 2.2);
          if (this.hasSynergy('soulharvest')) v.bonus = Math.min(1.5, (v.bonus || 0) + 0.04);
          this._damageEnemy(e, v.damage * (1 + (v.bonus || 0)), { critable: false });
        }
      }
      if (v.tick <= 0) v.tick = 0.25;
      alive.push(v);
    }
    this.vortexes = alive;
  }

  _updateHazards(dt) {
    dt *= this.enemyTimeScale;
    const alive = [];
    for (const h of this.hazards) {
      h.life -= dt;
      if (h.kind === 'meteorWarn' && h.life <= 0) {
        this._explosion(h.x, h.y, h.radius, h.damage, '#ffb45c');
        alive.push({ kind: 'lava', x: h.x, y: h.y, radius: h.radius * 0.8, damage: h.damage, life: 3.5, maxLife: 3.5, tick: 0 });
        continue;
      }
      if (h.kind === 'ionTrail' || h.kind === 'stormCloud') {
        h.tick -= dt;
        if (h.tick <= 0) {
          h.tick = h.kind === 'stormCloud' ? 0.55 : 0.35;
          if (h.kind === 'ionTrail' && this.hasSynergy('ionstorm') && this.rng.chance(0.25)) {
            this._explosion(h.x, h.y, 76 * this.areaMult, h.damage * 1.4, '#a78bfa');
          }
          let hits = h.kind === 'stormCloud' ? Math.min(2, h.strikes || 1) : 99;
          for (const e of this.grid.query(h.x, h.y, h.radius + 24, [])) {
            if (e.dead || e.hp <= 0) continue;
            if (dist2(h.x, h.y, e.x, e.y) > (h.radius + e.radius) ** 2) continue;
            this._damageEnemy(e, h.damage * (h.kind === 'stormCloud' ? 0.7 : 0.8), { critable: true, source: h.kind });
            if (h.kind === 'stormCloud') { e.freeze = Math.max(e.freeze, 0.22); if (--hits <= 0) break; }
          }
          if (h.kind === 'stormCloud') {
            h.strikes = Math.max(0, (h.strikes || 1) - 1);
            this.effects.push({ kind: 'chain', x1: h.x, y1: h.y - 90, x2: h.x, y2: h.y, color: '#a78bfa', life: 0.18, maxLife: 0.18 });
          }
        }
      }
      if (h.kind === 'lava') {
        h.tick -= dt;
        if (h.tick <= 0) {
          h.tick = 0.4;
          for (const e of this.grid.query(h.x, h.y, h.radius + 20, [])) {
            if (!e.dead && e.hp > 0 && dist2(h.x, h.y, e.x, e.y) <= (h.radius + e.radius) ** 2) {
              this._damageEnemy(e, h.damage * 0.12, { critable: false });
            }
          }
          const pr = this.player.radius;
          if (dist2(h.x, h.y, this.player.x, this.player.y) <= (h.radius + pr) ** 2) {
            this._markThreat();
            this._hurtPlayer(Math.round(h.damage * 0.25));
          }
        }
      }
      if (h.life > 0) alive.push(h);
    }
    this.hazards = alive;
  }

  // 唯一突破点：全屏封锁幕只留 1 个移动的窄缺口，穿过才能继续。
  // 缺口位置按固定速度推进，AI 可预测，人类在高速弹幕下几乎无法反应。
  _updateBlockade(dt) {
    const ch = this.challenge;
    if (!ch || !ch.choke) return;
    const p = this.player;
    const scale = this.enemyTimeScale || 1;
    this.chokeTimer -= dt;
    if (this.chokeTimer <= 0 && !this.hazards.some(h => h.kind === 'blockade')) {
      this.chokeTimer = ch.chokePeriod ?? 22;
      this.chokeCount++;
      const axis = this.chokeCount % 2 === 1 ? 'v' : 'h';
      const dir = this.chokeCount % 4 <= 2 ? 1 : -1;
      const alongNow = axis === 'v' ? p.y : p.x;
      const perpNow = axis === 'v' ? p.x : p.y;
      const gapStart = alongNow + this.rng.range(-110, 110);
      const b = {
        kind: 'blockade', id: this.nextId++, axis, dir,
        pos: perpNow - dir * (axis === 'v' ? 230 : 175),
        gap: gapStart, gapDir: gapStart >= alongNow ? -1 : 1,
        gapWidth: clamp(ch.chokeGap ?? 44, 28, 140),
        speed: ch.chokeSpeed ?? 210,
        gapSpeed: ch.gapSpeed ?? 130,
        warn: 0.95, active: 1.7, t: 0,
        damage: Math.max(8, Math.round(p.maxHp * 0.55)),
        life: 4, maxLife: 4, hit: false, passed: false,
      };
      this.hazards.push(b);
      this.stats.blockades++;
      this.emit('blockade', { axis: b.axis, gapWidth: b.gapWidth, count: this.chokeCount });
    }
    for (const h of this.hazards) {
      if (h.kind !== 'blockade') continue;
      h.t += dt * scale;
      const active = h.t >= h.warn;
      h.gap += h.gapDir * h.gapSpeed * (active ? 1 : 0.35) * dt * scale;
      if (active) h.pos += h.dir * h.speed * dt * scale;
      const perp = h.axis === 'v' ? p.x : p.y;
      const along = h.axis === 'v' ? p.y : p.x;
      if (active && !h.hit && Math.abs(perp - h.pos) <= 10 + p.radius) {
        const half = Math.max(6, h.gapWidth / 2 - p.radius * 0.35);
        if (Math.abs(along - h.gap) > half) {
          h.hit = true;
          this._markThreat();
          if (this._hurtPlayer(h.damage)) this.stats.blockadeHits++;
          this.emit('blockadeHit', { gapWidth: h.gapWidth });
        }
      }
      if (active && !h.passed && !h.hit
        && (h.dir > 0 ? perp >= h.pos + 10 + p.radius : perp <= h.pos - 10 - p.radius)) {
        h.passed = true;
        this.stats.blockadePassed++;
        this.emit('blockadePassed', { count: this.stats.blockadePassed });
      }
    }
    this.hazards = this.hazards.filter(h => h.kind !== 'blockade' || h.t < h.warn + h.active);
  }

  _updateDrops(dt) {
    const p = this.player;
    const pr = this.pickupRadius;
    const alive = [];
    for (const d of this.drops) {
      d.phase += dt * 3;
      if (d.life !== undefined) { d.life -= dt; if (d.life <= 0) continue; }
      const dx = p.x - d.x, dy = p.y - d.y;
      const dist = Math.hypot(dx, dy);
      if (dist < pr) {
        const pull = 320 + (1 - dist / pr) * 420;
        d.x += (dx / Math.max(1, dist)) * pull * dt;
        d.y += (dy / Math.max(1, dist)) * pull * dt;
      }
      if (dist <= p.radius + d.radius + 6) {
        if (d.kind === 'xp') this._gainXp(d.value);
        else if (d.kind === 'dust') { this.stats.dust += d.value; }
        else if (d.kind === 'heal') { p.hp = Math.min(p.maxHp, p.hp + d.value); this.effects.push({ kind: 'text', x: p.x, y: p.y - 28, text: `+${d.value}`, color: '#6ee7a8', life: 0.55, maxLife: 0.55 }); }
        else if (d.kind === 'ship') {
          if (this.openShop()) this.emit('shipOpen', {});
          else { p.hp = Math.min(p.maxHp, p.hp + 15); this.stats.dust += 20; }
        }
        else if (d.kind === 'pod') {
          p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.35));
          this.stats.dust += d.value;
          this.pendingLevels++;
          this._explosion(d.x, d.y, 70, 0, '#ffcb6b');
          this.emit('supplyOpen', { dust: d.value });
        }
        continue;
      }
      alive.push(d);
    }
    // 掉落实体上限：优先保留经验晶体，避免高强度刷怪时把未拾取的经验直接截断丢弃
    if (alive.length > 320) {
      const xp = alive.filter(d => d.kind === 'xp');
      const other = alive.filter(d => d.kind !== 'xp');
      const keepOther = other.slice(-Math.max(0, 320 - xp.length));
      this.drops = xp.length > 320 ? xp.slice(-320) : [...keepOther, ...xp];
    } else {
      this.drops = alive;
    }
  }

  _gainXp(amount) {
    const p = this.player;
    p.xp += amount * this.xpMult * this.diff.xp;
    while (p.xp >= p.xpNext) {
      p.xp -= p.xpNext;
      p.level++;
      p.xpNext = Math.round(10 + p.level * 6.5 + Math.pow(p.level, 1.5) * 1.15);
      this.pendingLevels++;
      this.stats.level = p.level;
      this.emit('xpLevel', { level: p.level });
      if (this.state === 'playing') break; // 一次只弹一次升级选择
    }
  }

  _updateEffects(dt) {
    const alive = [];
    for (const e of this.effects) {
      e.life -= dt;
      if (e.life > 0) {
        if (e.kind === 'particle') { e.x += e.vx * dt; e.y += e.vy * dt; e.vx *= 0.94; e.vy *= 0.94; }
        if (e.kind === 'text') e.y -= 26 * dt;
        alive.push(e);
      }
    }
    this.effects = alive;
  }

  _particle(x, y, color, speed = 1) {
    if (this.effects.length > 340) return;
    const a = this.rng.range(0, Math.PI * 2), s = this.rng.range(30, 120) * speed;
    this.effects.push({ kind: 'particle', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color, size: this.rng.range(1.5, 3.5), life: this.rng.range(0.25, 0.55), maxLife: 0.55 });
  }
  _shake(amount) {
    if (this.save?.settings?.shake === false) return;
    this.shake = Math.max(this.shake || 0, amount);
  }

  _buildGrid() {
    this.grid.clear();
    for (const e of this.enemies) if (!e.dead) this.grid.insert(e);
  }

  // ---- 升级三选一 ----
  rollChoices() {
    const pool = [];
    const evolutions = [];
    const owned = new Map(this.weapons.map(w => [w.id, w]));
    // 进化必出（满足条件时优先展示，最多 2 项）
    for (const w of this.weapons) {
      const def = WEAPON_MAP[w.id];
      if (!def || def.evolved || w.level < def.maxLevel || !def.evolveTo || !def.evolveRelic) continue;
      if (!this.relics[def.evolveRelic]) continue;
      const evo = WEAPON_MAP[def.evolveTo];
      if (!evo) continue;
      evolutions.push({
        type: 'evolve', id: evo.id, name: evo.name, icon: evo.icon,
        rarity: 'legend', desc: `${def.name} + ${RELIC_MAP[def.evolveRelic]?.name || ''} → ${evo.desc}`,
        level: 1, maxLevel: 1, isNew: true, weight: 1,
      });
    }
    const forced = evolutions.slice(0, 2);
    // 武器
    if (this.weapons.length < MAX_WEAPONS) {
      for (const def of WEAPONS) {
        if (def.evolved || owned.has(def.id)) continue;
        pool.push({
          type: 'weapon', id: def.id, name: def.name, icon: def.icon,
          rarity: def.rarity, desc: def.desc, level: 0, maxLevel: def.maxLevel,
          isNew: true, weight: def.rarity === 'rare' ? 2.2 : def.rarity === 'epic' ? 1.2 : def.rarity === 'legend' ? 0.6 : 3.2,
        });
      }
    }
    for (const w of this.weapons) {
      const def = WEAPON_MAP[w.id];
      if (!def || def.evolved || w.level >= def.maxLevel) continue;
      pool.push({
        type: 'weapon', id: def.id, name: def.name, icon: def.icon,
        rarity: def.rarity, desc: def.levelTxt[w.level] || '伤害与效率提升',
        level: w.level, maxLevel: def.maxLevel, isNew: false, weight: 3.4,
      });
    }
    // 遗物
    for (const r of RELICS) {
      const lv = this.relics[r.id] || 0;
      if (lv >= r.max) continue;
      pool.push({
        type: 'relic', id: r.id, name: r.name, icon: r.icon,
        rarity: r.rarity, desc: r.desc, level: lv, maxLevel: r.max,
        isNew: lv === 0,
        weight: (r.rarity === 'legend' ? 0.5 : r.rarity === 'epic' ? 1.1 : r.rarity === 'rare' ? 2.1 : 3.0) * (lv > 0 ? 0.85 : 1),
      });
    }
    // 稀有度权重受幸运影响
    const luck = this.luckMult;
    const weighted = pool.map(o => ({
      ...o,
      weight: o.weight * (o.rarity === 'rare' || o.rarity === 'epic' || o.rarity === 'legend' ? luck : 1),
    }));
    const picked = [...forced];
    for (let i = picked.length; i < 3 && weighted.length; i++) {
      const item = this.rng.weighted(weighted);
      if (!item) break;
      picked.push(item);
      const idx = weighted.indexOf(item);
      if (idx >= 0) weighted.splice(idx, 1);
    }
    return picked;
  }

  applyChoice(index) {
    if (this.state !== 'levelup') return false;
    const c = this.choices[index];
    if (!c) return false;
    if (c.type === 'evolve') {
      const def = WEAPON_MAP[c.id];
      if (def?.evolved) {
        const wi = this.weapons.findIndex(w => w.id === WEAPONS.find(x => x.evolveTo === c.id)?.id);
        if (wi >= 0) {
          this.weapons[wi] = { id: c.id, level: 1, cd: 0 };
          // 移除环绕武器相位以便重算
          delete this.weapons[wi].phase;
          this.stats.evolutions++;
          this.emit('evolve', { id: c.id, name: c.name });
        }
      }
    } else if (c.type === 'weapon') {
      const w = this.weapons.find(x => x.id === c.id);
      if (w) w.level = Math.min(WEAPON_MAP[c.id].maxLevel, w.level + 1);
      else this.weapons.push({ id: c.id, level: 1, cd: 0.2 });
      this.emit('pick', { type: 'weapon', id: c.id });
    } else if (c.type === 'relic') {
      this.relics[c.id] = (this.relics[c.id] || 0) + 1;
      if (c.id === 'armor') { this.player.maxHp += 18; this.player.hp += 18; }
      if (c.id === 'shield') { this.player.maxShield++; this.player.shield++; }
      this.emit('pick', { type: 'relic', id: c.id });
    }
    this.choices = [];
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
    this.state = 'playing';
    this._checkNewSynergies();
    return true;
  }

  _checkNewSynergies() {
    for (const s of this.activeSynergies) {
      if (!this.knownSynergies.includes(s.id)) {
        this.knownSynergies.push(s.id);
        this.emit('synergy', { synergy: s });
      }
    }
  }

  reroll() {
    if (this.state !== 'levelup' || this.rerolls <= 0) return false;
    this.rerolls--;
    this.choices = this.rollChoices();
    return true;
  }

  _emitAchLive(id) {
    if (this._achLive.has(id)) return;
    this._achLive.add(id);
    this.emit('ach', { id });
  }

  // ---- 星环商船交易 ----
  rollShop() {
    const pool = SHIP_OFFERS.filter(o => {
      if (o.id === 'buy_evolve') return this.weapons.some(w => {
        const def = WEAPON_MAP[w.id];
        return def && !def.evolved && w.level >= def.maxLevel && def.evolveTo && this.relics[def.evolveRelic];
      });
      if (o.id === 'buy_weapon') return this.weapons.some(w => {
        const def = WEAPON_MAP[w.id];
        return def && !def.evolved && w.level < def.maxLevel;
      });
      return true;
    });
    const fallback = pool.length >= 3 ? pool : SHIP_OFFERS.filter(o => o.id !== 'buy_evolve' && o.id !== 'buy_weapon');
    return this.rng.shuffle(fallback).slice(0, 3).map(o => ({
      ...o, price: Math.round(o.cost * (1 + this.shopBought * 0.16)),
    }));
  }
  openShop() {
    if (this.state !== 'playing') return false;
    this.state = 'shop';
    this.shopChoices = this.rollShop();
    this.emit('shop', { choices: this.shopChoices });
    return true;
  }
  closeShop() {
    if (this.state !== 'shop') return false;
    this.shopChoices = [];
    this.state = 'playing';
    return true;
  }
  buyShop(index) {
    if (this.state !== 'shop') return false;
    const o = this.shopChoices[index];
    if (!o || this.stats.dust < o.price) return false;
    this.stats.dust -= o.price;
    this.shopBought++;
    const p = this.player;
    switch (o.id) {
      case 'buy_relic_rare':
      case 'buy_relic_epic': {
        const want = o.id === 'buy_relic_rare' ? ['rare'] : ['epic', 'legend'];
        const pool = RELICS.filter(r => want.includes(r.rarity) && !this.relics[r.id]);
        if (pool.length) {
          const r = this.rng.pick(pool);
          this.relics[r.id] = 1;
          if (r.id === 'armor') { p.maxHp += 18; p.hp += 18; }
          if (r.id === 'shield') { p.maxShield++; p.shield++; }
          this.emit('pick', { type: 'relic', id: r.id });
        } else {
          // 遗物已集齐时退还星尘，避免白扣费
          this.stats.dust += o.price;
          this.emit('shopRefund', { reason: '遗物已集齐' });
        }
        break;
      }
      case 'buy_weapon': {
        const pool = this.weapons.filter(w => {
          const def = WEAPON_MAP[w.id];
          return def && !def.evolved && w.level < def.maxLevel;
        });
        if (pool.length) {
          const w = this.rng.pick(pool);
          w.level++;
          this.emit('pick', { type: 'weapon', id: w.id });
        } else this.pendingLevels++;
        break;
      }
      case 'buy_heal':
        p.hp = p.maxHp; p.shield = p.maxShield;
        break;
      case 'buy_reroll':
        this.rerolls += 2; this.energy = this.maxEnergy;
        break;
      case 'buy_evolve': {
        const w = this.weapons.find(x => {
          const def = WEAPON_MAP[x.id];
          return def && !def.evolved && x.level >= def.maxLevel && def.evolveTo && this.relics[def.evolveRelic];
        });
        if (w) {
          const def = WEAPON_MAP[w.id];
          w.id = def.evolveTo; w.level = 1; delete w.phase;
          this.stats.evolutions++;
          this.emit('evolve', { id: w.id, name: WEAPON_MAP[w.id].name });
        }
        break;
      }
      default: break;
    }
    this.shopChoices = [];
    this.state = 'playing';
    this._checkNewSynergies();
    this.emit('shopBuy', { offer: o });
    return true;
  }

  _checkAchievementsLive() {
    let rank = COMBO_RANKS[0];
    for (const r of COMBO_RANKS) if (this.stats.combo >= r.min) rank = r;
    if (rank.rank !== this.comboRank) {
      this.comboRank = rank.rank;
      if (rank.bonus > 0 && rank.bonus > this.feverBonus) {
        this.fever = 5.5;
        this.feverBonus = rank.bonus;
        this.stats.fevers++;
        this.emit('fever', { rank: rank.rank, bonus: rank.bonus });
      }
    }
    if (this.stats.maxCombo >= 50) this._emitAchLive('combo50');
    if (this.stats.dodges >= 20) this._emitAchLive('dodge20');
    if (this.weapons.length >= 6) this._emitAchLive('sixweapons');
    if (Object.values(this.relics).some(v => v >= 3)) this._emitAchLive('maxrelic');
    if (this.stats.maxCombo >= 100) this._emitAchLive('combo100');
    if (this.stats.ults >= 5) this._emitAchLive('ult5');
    if (this.activeSynergies.length >= 3) this._emitAchLive('synergy3');
    if (this.stats.bossesKilled >= 4) this._emitAchLive('bossAll');
    if (this.contracts.length && this.contracts.every(c => c.done)) this._emitAchLive('contractAll');
    if (this.stats.perfectDodges >= 10) this._emitAchLive('perfect10');
    if (this.stats.eventChoices >= 5) this._emitAchLive('event5');
  }

  summary() {
    return {
      mode: this.mode, charId: this.char.id, seed: this.seed, dailyKey: this.dailyKey,
      result: this.state === 'victory' ? 'victory' : 'defeat',
      time: Math.round(this.time),
      level: this.player.level,
      kills: this.stats.kills,
      score: Math.round(this.stats.score + this.stats.kills * 2 + (this.state === 'victory' ? 3000 : 0)),
      dust: this.stats.dust + Math.round(this.stats.score / 120) + (this.state === 'victory' ? 60 : 0),
      bosses: this.stats.bossesKilled,
      evolutions: this.stats.evolutions,
      maxCombo: this.stats.maxCombo,
      damageDealt: Math.round(this.stats.damageDealt),
      dps: Math.round(this.stats.damageDealt / Math.max(1, this.time)),
      dodges: this.stats.dodges,
      noHit3: this.stats.damageTaken === 0 && this.time >= 180,
      weapons: this.weapons.map(w => w.id),
      relics: { ...this.relics },
      synergies: this.activeSynergies.map(s => s.id),
      boons: [...this.boons],
      contractsDone: this.contracts.filter(c => c.done).length,
      contractsTotal: this.contracts.length,
      bountiesDone: this.bountiesDone,
      bountiesTotal: BOUNTIES.length,
      difficulty: this.difficulty,
      difficultyName: this.diff.name,
      exposures: this.stats.exposures,
      hitsTaken: this.stats.hitsTaken,
      dodgeRate: this.stats.exposures ? Math.max(0, 1 - this.stats.hitsTaken / this.stats.exposures) : 1,
      threatWindows: this.stats.threatWindows,
      threatFailures: this.stats.threatFailures,
      windowFault: this.stats.threatWindows ? this.stats.threatFailures / this.stats.threatWindows : 0,
      ults: this.stats.ults,
      fevers: this.stats.fevers,
      shopBought: this.shopBought,
      waveIndex: this.waveIndex,
      loreUnlocked: [...this.loreUnlocked],
      perfectDodges: this.stats.perfectDodges,
      eventChoices: this.stats.eventChoices,
      blockades: this.stats.blockades,
      blockadePassed: this.stats.blockadePassed,
      blockadeHits: this.stats.blockadeHits,
      comboRank: this.comboRank,
      assisted: this.assisted,
      assistFlags: [...this.assistFlags],
    };
  }
}

export const CONSTANTS = { MAX_WEAPONS, MAIN_DURATION };
export const eRadiusMax = 52;
