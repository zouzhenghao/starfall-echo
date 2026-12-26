// 「观测者协议 v2」隐藏高级辅助系统
// 设计原则：暗号解锁、C1 连续平滑 AI、完整遥测与可视化、辅助局与正常存档严格隔离。
import { WEAPONS, WEAPON_MAP, RELICS, BOSSES, EVENTS, SYNERGIES } from './data.js';

const UNLOCK_KEY = 'starfall_observer_protocol_v1';
const TAU = Math.PI * 2;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
// C1 连续衰减核：在 outer 处值与一阶导数均为 0，消除势场边界突变
function smoothFalloff(d, inner, outer) {
  if (d <= inner) return 1;
  if (d >= outer) return 0;
  const t = (d - inner) / (outer - inner);
  return 1 - t * t * (3 - 2 * t);
}
function angleDiff(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}
function norm(x, y) {
  const l = Math.hypot(x, y);
  return l > 1e-6 ? { x: x / l, y: y / l, len: l } : { x: 0, y: 0, len: 0 };
}

// AI 策略档位：影响威胁权重、交战距离、闪避阈值与转向半径
export const AI_PROFILES = {
  cautious:  { name: '稳健', threat: 1.45, engage: 0.25, dodgeDist: 62, dodgeRate: 0.9,  pickup: 1.0, maxOmega: 2.5 },
  balanced:  { name: '均衡', threat: 1.0,  engage: 0.45, dodgeDist: 50, dodgeRate: 0.75, pickup: 1.15, maxOmega: 3.3 },
  aggressive:{ name: '激进', threat: 0.7,  engage: 0.85, dodgeDist: 38, dodgeRate: 0.55, pickup: 0.9, maxOmega: 4.2 },
  harvest:   { name: '收割', threat: 1.15, engage: 0.2,  dodgeDist: 52, dodgeRate: 0.8,  pickup: 2.1, maxOmega: 3.0 },
};

// 平滑度档位：数字越大转向越柔和、轨迹越顺滑
export const SMOOTH_LEVELS = [
  { name: '灵敏', omega: 5.0, response: 15, spring: 14, throttleResp: 9 },
  { name: '均衡', omega: 3.6, response: 12, spring: 11, throttleResp: 7 },
  { name: '柔和', omega: 2.6, response: 10, spring: 9,  throttleResp: 5.5 },
  { name: '丝滑', omega: 1.8, response: 8,  spring: 7,  throttleResp: 4.5 },
];

// 一键场景预设
export const OBSERVER_PRESETS = {
  sightseeing: { name: '观光', desc: '无敌 + 自动 AI + 全域牵引 + 丝滑走位' },
  farming:     { name: '刷尘', desc: '自动 AI + 20× 伤害 + 4× 攻速 + 4× 速度' },
  stress:      { name: '压测', desc: '激进 AI + 8× 速度 + 遥测全开' },
  cinematic:   { name: '电影', desc: '相位冻结 + 丝滑 AI + 无敌' },
  reset:       { name: '复位', desc: '关闭全部辅助能力' },
};

export class ObserverProtocol {
  constructor({ onUnlock = () => {}, onToast = () => {} } = {}) {
    this.onUnlock = onUnlock;
    this.onToast = onToast;
    this.unlocked = false;
    try { this.unlocked = localStorage.getItem(UNLOCK_KEY) === 'active'; } catch { /* ignore */ }
    this.flags = {
      god: false,
      infDodge: false,
      autoPilot: false,
      autoUlt: false,
      telemetry: false,
      magnet: false,
      critForce: false,
      timeFreeze: false,
      shieldLoop: false,
      dmgMult: 1,
      fireRate: 1,
      speed: 1,
      aiProfile: 'balanced',
      smoothness: 2,
    };
    // ---- 平滑运动状态（C1 连续：方向与角速度均连续） ----
    this.steer = { x: 1, y: 0 };
    this.omega = 0;
    this.throttle = 0.6;
    this.desired = { x: 1, y: 0 };
    this.dodgeBias = { x: 0, y: 0, t: 0, dur: 0.28 };
    this.dodgeHold = 0;
    this.threatRadius = 120;
    this.lastVector = { x: 0, y: 0 };
    this.trail = [];
    this._trailAcc = 0;
    this._lockedDrop = null;
    this._lockedEnemy = null;
    this._lockTimer = 0;
    this.autoPicks = 0;
    this.smoothnessMetric = 1;
    this.metrics = { turnDeg: 0, throttle: 0.6, jitter: 0, trail: 0 };
    this.predicted = [];
  }

  unlock() {
    if (this.unlocked) return false;
    this.unlocked = true;
    try { localStorage.setItem(UNLOCK_KEY, 'active'); } catch { /* ignore */ }
    this.onUnlock();
    return true;
  }

  disable() {
    this.unlocked = false;
    this.flags = {
      god: false, infDodge: false, autoPilot: false, autoUlt: false, telemetry: false,
      magnet: false, critForce: false, timeFreeze: false, shieldLoop: false,
      dmgMult: 1, fireRate: 1, speed: 1, aiProfile: 'balanced', smoothness: 2,
    };
    try { localStorage.removeItem(UNLOCK_KEY); } catch { /* ignore */ }
    this.onToast('观测者协议已关闭');
  }

  get activeFlags() {
    if (!this._activeFlags) this._activeFlags = [];
    return this._activeFlags;
  }

  setFlag(key, value) {
    if (!(key in this.flags)) return;
    this.flags[key] = value;
    if (value && !['telemetry', 'speed', 'aiProfile', 'smoothness'].includes(key)
      && !(key === 'dmgMult' || key === 'fireRate') && !this.activeFlags.includes(key)) {
      this.activeFlags.push(key);
    }
  }

  resetRunFlags() {
    this._activeFlags = [];
    this.autoPicks = 0;
    this.steer = { x: 1, y: 0 };
    this.omega = 0;
    this.throttle = 0.6;
    this.desired = { x: 1, y: 0 };
    this.dodgeBias = { x: 0, y: 0, t: 0, dur: 0.28 };
    this.dodgeHold = 0;
    this.threatRadius = 120;
    this.lastVector = { x: 0, y: 0 };
    this.trail = [];
    this._trailAcc = 0;
    this._lockedDrop = null;
    this._lockedEnemy = null;
    this._lockTimer = 0;
    this.smoothnessMetric = 1;
    this.predicted = [];
  }

  // 一键预设
  applyPreset(name) {
    const base = {
      god: false, infDodge: false, autoPilot: false, autoUlt: false, telemetry: false,
      magnet: false, critForce: false, timeFreeze: false, shieldLoop: false,
      dmgMult: 1, fireRate: 1, speed: 1, aiProfile: 'balanced', smoothness: 2,
    };
    const cfg = {
      sightseeing: { god: true, autoPilot: true, autoUlt: true, magnet: true, smoothness: 4, aiProfile: 'cautious', speed: 1 },
      farming: { god: true, autoPilot: true, autoUlt: true, magnet: true, critForce: true, shieldLoop: true, dmgMult: 20, fireRate: 4, speed: 4, smoothness: 3, aiProfile: 'harvest' },
      stress: { god: false, autoPilot: true, telemetry: true, dmgMult: 1, fireRate: 1, speed: 8, smoothness: 1, aiProfile: 'aggressive' },
      cinematic: { god: true, autoPilot: true, timeFreeze: true, smoothness: 4, aiProfile: 'balanced', speed: 1 },
      reset: {},
    }[name];
    if (!cfg) return '未知预设';
    Object.assign(this.flags, base, cfg);
    return `已套用「${OBSERVER_PRESETS[name].name}」预设`;
  }

  // 每步注入引擎：所有生效能力都会为本局打上永久辅助标记
  syncEngine(engine, dt) {
    if (!engine) return;
    engine.observer = this;
    const used = [];
    const p = engine.player;
    if (this.flags.god) {
      p.invuln = Math.max(p.invuln, 0.25);
      if (p.hp < p.maxHp) p.hp = p.maxHp;
      used.push('god');
    }
    if (this.flags.infDodge) { p.dodgeCd = 0; used.push('infDodge'); }
    if (this.flags.shieldLoop) { p.shield = p.maxShield; used.push('shieldLoop'); }
    if (this.flags.timeFreeze) used.push('timeFreeze');
    if (this.flags.magnet) used.push('magnet');
    if (this.flags.critForce) used.push('critForce');
    if (this.flags.autoUlt) used.push('autoUlt');
    if (this.flags.dmgMult > 1) used.push('dmg×' + this.flags.dmgMult);
    if (this.flags.fireRate > 1) used.push('rate×' + this.flags.fireRate);
    engine.cheatDamageMult = this.flags.dmgMult;
    engine.cheatHaste = (this.flags.fireRate - 1) * 0.5;
    engine.cheatCrit = this.flags.critForce ? 1 : 0;
    engine.cheatMagnet = this.flags.magnet ? 40 : 0;
    engine.enemyTimeScale = this.flags.timeFreeze ? 0.16 : 1;
    for (const f of used) engine.markAssist(f);
    if (this.flags.autoPilot) engine.markAssist('autoPilot');
    if (this.flags.telemetry) engine.markAssist('telemetry');
  }

  // 构筑感知选卡：进化 > 可凑连携 > 进化材料遗物 > 新武器 > 稀有度
  autoChoose(engine) {
    if (!engine) return false;
    if (engine.state === 'levelup') {
      const list = engine.choices;
      if (!list.length) return false;
      const owned = engine.activeBaseWeapons;
      const score = c => {
        if (c.type === 'evolve') return 1200;
        if (c.type === 'weapon') {
          let synBonus = 0;
          if (c.isNew) {
            for (const syn of SYNERGIES) {
              if ((syn.a === c.id && owned.has(syn.b)) || (syn.b === c.id && owned.has(syn.a))) synBonus += 260;
            }
            return 900 + (engine.weapons.length < 6 ? 120 : -260) + synBonus;
          }
          return 720 - c.level * 18;
        }
        // 遗物：能补进化材料或激活连携的权重更高
        let s = 480 - c.level * 22 + (c.rarity === 'legend' ? 140 : c.rarity === 'epic' ? 70 : c.rarity === 'rare' ? 30 : 0);
        for (const w of engine.weapons) {
          const def = WEAPON_MAP[w.id];
          if (def && !def.evolved && def.evolveRelic === c.id && w.level >= def.maxLevel) s += 700;
        }
        s += (c.isNew ? 60 : 0);
        return s;
      };
      let best = 0;
      for (let i = 1; i < list.length; i++) if (score(list[i]) > score(list[best])) best = i;
      const ok = engine.applyChoice(best);
      if (ok) this.autoPicks++;
      return ok;
    }
    if (engine.state === 'boon') {
      const pref = { arsenal: 100, starheart: 92, chrono: 88, execute: 82, harvest: 74, phaseveil: 64 };
      let best = 0;
      for (let i = 1; i < engine.boonChoices.length; i++) {
        if ((pref[engine.boonChoices[i].id] || 0) > (pref[engine.boonChoices[best].id] || 0)) best = i;
      }
      const ok = engine.applyBoon(best);
      if (ok) this.autoPicks++;
      return ok;
    }
    return false;
  }

  // ---- C1 连续平滑自动走位 ----
  // 连续势场 → 目标方向 → 角速度限幅 + 临界阻尼 → 油门平滑 → 闪避冲量混合
  autoInput(engine, dt) {
    const p = engine.player;
    const prof = AI_PROFILES[this.flags.aiProfile] || AI_PROFILES.balanced;
    const sm = SMOOTH_LEVELS[clamp(Math.round(this.flags.smoothness), 0, SMOOTH_LEVELS.length - 1)] || SMOOTH_LEVELS[1];
    dt = clamp(dt || 1 / 60, 0.001, 0.05);

    let fx = 0, fy = 0;
    let threat = 0;
    let dodgeDir = null;
    let minDodgeThreat = Infinity;
    const steerAngle = Math.atan2(this.steer.y, this.steer.x);

    // 1) 敌弹威胁：预测最近接近点（连续平滑核 + 碰撞时间紧迫度）
    this.predicted.length = 0;
    for (const b of engine.ebullets) {
      const rx = p.x - b.x, ry = p.y - b.y;
      const v2 = b.vx * b.vx + b.vy * b.vy || 1;
      const horizon = 0.62;
      const tc = clamp((rx * b.vx + ry * b.vy) / v2, 0, horizon);
      const cx = b.x + b.vx * tc - p.x, cy = b.y + b.vy * tc - p.y;
      const d = Math.hypot(cx, cy) || 1;
      const w = smoothFalloff(d, b.radius + 14, 155);
      if (w <= 0) continue;
      const urgency = 1 + 0.65 * (1 - tc / horizon);
      const force = w * w * 3.4 * urgency * prof.threat;
      // 排斥方向优先取「从预测点远离」；近乎重合时取弹道法线
      const away = d > 4 ? norm(-cx, -cy) : norm(-b.vy, b.vx);
      fx += away.x * force; fy += away.y * force;
      threat += force;
      if (this.flags.telemetry && this.predicted.length < 14) {
        this.predicted.push({ x1: b.x, y1: b.y, x2: b.x + b.vx * tc, y2: b.y + b.vy * tc, w });
      }
      if (d < prof.dodgeDist + b.radius && d < minDodgeThreat) {
        minDodgeThreat = d;
        dodgeDir = norm(-b.vy, b.vx);
      }
    }

    // 2) 敌人排斥 + 切向绕行（避免与敌群正面顶牛导致左右抖动）
    for (const e of engine.enemies) {
      if (e.dead || e.hp <= 0) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const range = e.isBoss ? 255 : e.elite ? 185 : 145;
      const w = smoothFalloff(d, e.radius + p.radius + 6, range);
      if (w <= 0) continue;
      const mass = e.isBoss ? 3.0 : e.elite ? 1.7 : 1;
      const force = w * w * mass * 2.5 * prof.threat;
      const away = norm(dx, dy);
      fx += away.x * force; fy += away.y * force;
      // 切向绕行：由敌人 ID 稳定决定左右，越近越明显
      const side = (e.id % 2) ? 1 : -1;
      const tangent = w * w * 0.55;
      fx += -away.y * side * tangent; fy += away.x * side * tangent;
      threat += force * 0.45;
      if (d < prof.dodgeDist + e.radius && d < minDodgeThreat) {
        minDodgeThreat = d;
        dodgeDir = away;
      }
    }

    // 3) 资源吸引：带迟滞的目标锁定，避免在多颗经验晶体间来回横跳
    this._lockTimer -= dt;
    let bestDrop = null, bestScore = -Infinity;
    for (const d of engine.drops) {
      const dist = Math.hypot(d.x - p.x, d.y - p.y);
      if (dist > 520) continue;
      let base = d.kind === 'pod' ? 4.2 : d.kind === 'heal' ? (p.hp < p.maxHp * 0.72 ? 2.6 : 0.5)
        : d.kind === 'dust' ? 1.25 : 1.0;
      base *= Math.min(1.6, 1 + (d.value || 0) / 14);
      const score = base / (1 + dist / 130);
      if (score > bestScore) { bestScore = score; bestDrop = d; }
    }
    if (this._lockedDrop && this._lockTimer > 0) {
      const ld = this._lockedDrop;
      const stillValid = engine.drops.includes(ld) && Math.hypot(ld.x - p.x, ld.y - p.y) < 520;
      const lockScore = bestDrop === ld ? bestScore : (1.0 / (1 + Math.hypot(ld.x - p.x, ld.y - p.y) / 130));
      if (stillValid && bestScore < lockScore * 1.28) bestDrop = ld;
      else { this._lockedDrop = bestDrop; this._lockTimer = 0.45; }
    } else {
      this._lockedDrop = bestDrop;
      this._lockTimer = 0.45;
    }
    if (bestDrop) {
      const to = norm(bestDrop.x - p.x, bestDrop.y - p.y);
      const pull = (1.0 + bestScore * 0.45) * prof.pickup;
      fx += to.x * pull; fy += to.y * pull;
    }

    // 4) 低威胁时向敌群靠拢：目标锁定 + 迟滞切换
    let engageEnemy = this._lockedEnemy;
    if (!engageEnemy || engageEnemy.dead || engageEnemy.hp <= 0
      || Math.hypot(engageEnemy.x - p.x, engageEnemy.y - p.y) > 620 || this._lockTimer <= 0) {
      engageEnemy = engine._nearestEnemy(p.x, p.y, 620);
      this._lockedEnemy = engageEnemy;
      this._lockTimer = 0.7;
    }
    if (threat < 1.5 && engageEnemy) {
      const to = norm(engageEnemy.x - p.x, engageEnemy.y - p.y);
      fx += to.x * prof.engage * 0.55; fy += to.y * prof.engage * 0.55;
    }

    // 5) 软边界：平滑回拉，防止无限远离战场
    const origin = Math.hypot(p.x, p.y);
    const edgeW = smoothFalloff(origin, 300, 560);
    if (edgeW > 0) {
      const inward = norm(-p.x, -p.y);
      fx += inward.x * edgeW * 2.4; fy += inward.y * edgeW * 2.4;
    }

    // 6) 沿当前朝向的微小动量偏置，抑制原地摆动
    fx += this.steer.x * 0.18; fy += this.steer.y * 0.18;

    const desiredVec = norm(fx, fy);
    let desiredAngle = desiredVec.len > 0.05 ? Math.atan2(desiredVec.y, desiredVec.x) : steerAngle;
    // 闪避只改变「期望方向」，由下方角速度限幅平滑转过去，不硬切朝向
    if (this.dodgeBias.t > 0) {
      this.dodgeBias.t = Math.max(0, this.dodgeBias.t - dt);
      const ba = Math.atan2(this.dodgeBias.y, this.dodgeBias.x);
      desiredAngle = steerAngle + angleDiff(steerAngle, ba) * 0.9;
    }
    const diff = angleDiff(steerAngle, desiredAngle);
    this.desired = { x: Math.cos(desiredAngle), y: Math.sin(desiredAngle) };

    // 7) 角速度限幅 + 平滑响应（方向与角速度均连续 → C1 轨迹）
    const maxOmega = prof.maxOmega * (sm.omega / 3.6);
    const omegaTarget = clamp(diff * sm.response, -maxOmega, maxOmega);
    const omegaAlpha = 1 - Math.exp(-dt * sm.spring);
    this.omega += (omegaTarget - this.omega) * omegaAlpha;
    const nextAngle = steerAngle + clamp(this.omega * dt, -maxOmega * dt, maxOmega * dt);
    this.steer = { x: Math.cos(nextAngle), y: Math.sin(nextAngle) };

    // 8) 油门平滑：威胁高时全速，平稳时轻缓移动，输出模拟量（非硬满速）
    const targetThrottle = clamp(0.38 + desiredVec.len * 0.28 + Math.min(0.34, threat * 0.06), 0.35, 1);
    const thrAlpha = 1 - Math.exp(-dt * sm.throttleResp);
    this.throttle += (targetThrottle - this.throttle) * thrAlpha;

    // 9) 闪避：设置平滑偏置，由角速度限幅器逐步转向（不硬切方向）
    this.dodgeHold = Math.max(0, this.dodgeHold - dt);
    let dodge = false;
    if (dodgeDir && p.dodgeCd <= 0 && this.dodgeHold <= 0) {
      let perp = norm(-dodgeDir.y, dodgeDir.x);
      if (perp.x * this.steer.x + perp.y * this.steer.y < 0) perp = { x: -perp.x, y: -perp.y };
      this.dodgeBias = { x: perp.x, y: perp.y, t: 0.28, dur: 0.28 };
      dodge = true;
      this.dodgeHold = 0.32;
      this.throttle = Math.max(this.throttle, 0.85);
    }

    const out = { x: this.steer.x * this.throttle, y: this.steer.y * this.throttle, dodge };
    this.lastVector = out;
    this.threatRadius = Math.min(240, 95 + threat * 20);
    this.metrics.turnDeg = Math.abs(this.omega) * 180 / Math.PI;
    this.metrics.throttle = this.throttle;
    this.metrics.jitter = this.metrics.jitter * 0.9 + Math.abs(diff) * 0.1;

    // 路径拖尾（供渲染可视化）
    this._trailAcc += dt;
    if (this._trailAcc >= 0.05) {
      this._trailAcc = 0;
      this.trail.push({ x: p.x, y: p.y });
      if (this.trail.length > 48) this.trail.shift();
    }
    this.metrics.trail = this.trail.length;
    return out;
  }

  // 高级控制台动作
  cheatAction(engine, action) {
    if (!engine) return '未进入战斗';
    engine.markAssist('console:' + action);
    switch (action) {
      case 'summonBoss': {
        const next = engine.bossSchedule.find(b => !b.spawned) || BOSSES[3];
        const def = engine.mode === 'endless'
          ? { ...BOSSES[0], hp: Math.round(1800 * (1 + engine.time / 180)), damage: 26 }
          : next;
        engine._spawnBoss(def, engine.stats.bossesKilled + 1);
        return `已召唤 ${def.name}`;
      }
      case 'killBoss': {
        if (!engine.boss || engine.boss.hp <= 0) return '当前没有星王';
        const name = engine.boss.def.name;
        engine._damageEnemy(engine.boss, 1e12, { critable: false });
        return `已抹除 ${name}（照常触发祝福）`;
      }
      case 'clearScreen': {
        let n = 0;
        for (const e of engine.enemies) {
          if (!e.dead && !e.isBoss) { engine._damageEnemy(e, 1e9, { critable: false }); n++; }
        }
        engine._shake(10);
        return `全屏清剿 ${n} 个异体`;
      }
      case 'maxBuild': {
        const bases = WEAPONS.filter(w => !w.evolved);
        engine.weapons = bases.slice(0, 6).map(w => ({ id: w.id, level: w.maxLevel, cd: 0.1 }));
        for (const r of RELICS) engine.relics[r.id] = Math.min(r.max, Math.max(engine.relics[r.id] || 0, 2));
        for (const w of engine.weapons) {
          const def = WEAPON_MAP[w.id];
          if (def?.evolveTo && engine.relics[def.evolveRelic]) {
            w.id = def.evolveTo; w.level = 1; delete w.phase;
          }
        }
        engine.player.maxHp += 200; engine.player.hp = engine.player.maxHp;
        engine.player.maxShield = 9; engine.player.shield = 9;
        engine.stats.evolutions = 6;
        engine.turrets = [];
        engine._checkNewSynergies();
        return '已注入满级构筑 + 全武器进化 + 全连携';
      }
      case 'resetBuild': {
        engine.weapons = [{ id: engine.char.startWeapon, level: 1, cd: 0.2 }];
        engine.relics = {};
        engine.boons = [];
        engine.turrets = [];
        engine.knownSynergies = [];
        return '已恢复初始构筑';
      }
      case 'instantLevel':
        engine._gainXp(engine.player.xpNext * 2.5);
        engine.pendingLevels++;
        return '已注入经验';
      case 'dust':
        engine.stats.dust += 1000;
        return '本局星尘 +1000（不入账）';
      case 'heal':
        engine.player.hp = engine.player.maxHp;
        engine.player.shield = engine.player.maxShield;
        return '生命与护盾已回满';
      case 'fillUlt':
        engine.energy = engine.maxEnergy;
        engine.ultCd = 0;
        return '星能已充满';
      case 'summonWave':
        engine._triggerWave();
        return `星潮警报：第 ${engine.waveIndex} 波精英突袭`;
      case 'triggerEvent': {
        const ev = engine.rng.pick(EVENTS);
        engine.activeEvent = { ...ev };
        engine.eventTimer = ev.duration;
        engine.eventBannerTimer = 2.8;
        engine.emit('event', { event: ev });
        return `环境事件：${ev.name}`;
      }
      case 'completeContracts': {
        let n = 0;
        for (const c of engine.contracts) {
          if (c.done) continue;
          c.done = true; c.progress = c.def.goal;
          const r = c.def.reward || {};
          if (r.dust) engine.stats.dust += r.dust;
          if (r.heal) engine.player.hp = Math.min(engine.player.maxHp, engine.player.hp + r.heal);
          if (r.energy) engine._gainEnergy(r.energy);
          if (r.reroll) engine.rerolls += r.reroll;
          engine.emit('contract', { contract: c.def, reward: r });
          n++;
        }
        return `已完成 ${n} 项回响契约`;
      }
      case 'supplyRain': {
        for (let i = 0; i < 5; i++) {
          const a = engine.rng.range(0, Math.PI * 2), d = engine.rng.range(90, 210);
          engine.drops.push({
            x: engine.player.x + Math.cos(a) * d, y: engine.player.y + Math.sin(a) * d,
            kind: 'pod', value: 25, radius: 15, phase: 0, life: 30,
          });
        }
        engine.emit('supply', {});
        return '已空投 5 座补给舱';
      }
      case 'god':
        this.setFlag('god', !this.flags.god);
        return this.flags.god ? '无敌相位：开' : '无敌相位：关';
      case 'infDodge':
        this.setFlag('infDodge', !this.flags.infDodge);
        return this.flags.infDodge ? '无限闪避：开' : '无限闪避：关';
      case 'autoPilot':
        this.setFlag('autoPilot', !this.flags.autoPilot);
        return this.flags.autoPilot ? '自动战斗 AI：开' : '自动战斗 AI：关';
      case 'telemetry':
        this.setFlag('telemetry', !this.flags.telemetry);
        return this.flags.telemetry ? '遥测叠层：开' : '遥测叠层：关';
      case 'timeFreeze':
        this.setFlag('timeFreeze', !this.flags.timeFreeze);
        return this.flags.timeFreeze ? '相位冻结：开' : '相位冻结：关';
      default: return '未知指令';
    }
  }

  telemetryText(engine, fps, frameMs = 0) {
    if (!engine) return '';
    const p = engine.player;
    const prof = AI_PROFILES[this.flags.aiProfile] || AI_PROFILES.balanced;
    const sm = SMOOTH_LEVELS[clamp(Math.round(this.flags.smoothness), 0, 3)] || SMOOTH_LEVELS[1];
    const lines = [
      '◈ OBSERVER // TELEMETRY v2',
      `FPS ${Math.round(fps)}   MS ${frameMs.toFixed(1)}   T ${Math.floor(engine.time / 60)}:${String(Math.floor(engine.time % 60)).padStart(2, '0')}`,
      `ENT ${engine.enemies.length}  BUL ${engine.bullets.length}  EB ${engine.ebullets.length}  DPS ~${engine.summary().dps}`,
      `POS ${Math.round(p.x)},${Math.round(p.y)}  SPD ${Math.round(engine.moveSpeed)}  THR ${this.throttle.toFixed(2)}`,
      `STEER ${this.steer.x.toFixed(2)},${this.steer.y.toFixed(2)}  TURN ${this.metrics.turnDeg.toFixed(0)}°/s  JIT ${this.metrics.jitter.toFixed(2)}`,
      `PROFILE ${prof.name} / ${sm.name}  TRAIL ${this.trail.length}  THR_R ${Math.round(this.threatRadius)}`,
      `SYN ${engine.activeSynergies.length}  BOON ${engine.boons.length}  PICK ${this.autoPicks}`,
      `ULT ${Math.round(engine.energy)}%  CTR ${engine.contracts.filter(c => c.done).length}/3  WAVE ${engine.waveIndex}`,
      `FLAGS ${engine.assistFlags.length ? engine.assistFlags.slice(0, 5).join(',') : 'NONE'}`,
      `MODE ${this.flags.autoPilot ? 'AUTO' : 'MANUAL'} / ${this.flags.god ? 'GOD' : 'MORTAL'} / ${this.flags.timeFreeze ? 'FREEZE' : 'LIVE'}`,
    ];
    return lines.join('\n');
  }
}
