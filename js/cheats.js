// 「观测者协议」隐藏高级辅助系统
// 设计原则：暗号解锁、真实环境感知 AI、完整遥测、辅助局与正常存档严格隔离。
import { WEAPONS, WEAPON_MAP, RELICS, BOSSES } from './data.js';

const UNLOCK_KEY = 'starfall_observer_protocol_v1';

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
      telemetry: false,
      dmgMult: 1,
      fireRate: 1,
      speed: 1,
    };
    this.lastVector = { x: 0, y: 0 };
    this.threatRadius = 120;
    this.dodgeHold = 0;
    this.autoPicks = 0;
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
    this.flags = { god: false, infDodge: false, autoPilot: false, telemetry: false, dmgMult: 1, fireRate: 1, speed: 1 };
    try { localStorage.removeItem(UNLOCK_KEY); } catch { /* ignore */ }
    this.onToast('观测者协议已关闭');
  }

  setFlag(key, value) {
    if (!(key in this.flags)) return;
    this.flags[key] = value;
    if (value && key !== 'telemetry' && key !== 'speed') this.activeFlags.push(key);
  }

  get activeFlags() {
    if (!this._activeFlags) this._activeFlags = [];
    return this._activeFlags;
  }
  resetRunFlags() { this._activeFlags = []; this.autoPicks = 0; this.lastVector = { x: 0, y: 0 }; }

  // 每步前注入引擎：所有生效能力都会给本局打上永久辅助标记
  syncEngine(engine, dt) {
    if (!engine) return;
    engine.observer = this;
    const used = [];
    if (this.flags.god) {
      engine.player.invuln = Math.max(engine.player.invuln, 0.25);
      if (engine.player.hp < engine.player.maxHp) engine.player.hp = engine.player.maxHp;
      used.push('god');
    }
    if (this.flags.infDodge) { engine.player.dodgeCd = 0; used.push('infDodge'); }
    if (this.flags.dmgMult > 1) used.push('dmg×' + this.flags.dmgMult);
    if (this.flags.fireRate > 1) used.push('rate×' + this.flags.fireRate);
    engine.cheatDamageMult = this.flags.dmgMult;
    engine.cheatHaste = (this.flags.fireRate - 1) * 0.5;
    for (const f of used) engine.markAssist(f);
    if (this.flags.autoPilot) engine.markAssist('autoPilot');
    if (this.flags.telemetry) engine.markAssist('telemetry');
  }

  // 自动选择升级 / 祝福卡
  autoChoose(engine) {
    if (!engine) return false;
    if (engine.state === 'levelup') {
      const list = engine.choices;
      if (!list.length) return false;
      const score = c => {
        if (c.type === 'evolve') return 1000;
        if (c.type === 'weapon') return c.isNew ? 800 : 650 - c.level * 10;
        return 500 - c.level * 20 + (c.rarity === 'legend' ? 120 : c.rarity === 'epic' ? 60 : 0);
      };
      let best = 0;
      for (let i = 1; i < list.length; i++) if (score(list[i]) > score(list[best])) best = i;
      const ok = engine.applyChoice(best);
      if (ok) this.autoPicks++;
      return ok;
    }
    if (engine.state === 'boon') {
      const pref = { arsenal: 100, starheart: 90, chrono: 85, execute: 80, harvest: 70, phaseveil: 60 };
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

  // 威胁场 + 资源梯度驱动的自动走位
  autoInput(engine, dt) {
    const p = engine.player;
    let fx = 0, fy = 0;
    let threat = 0;
    let dodgeDir = null;
    let minDodgeThreat = Infinity;

    // 1) 敌弹威胁：预测 0.55 秒内弹道与玩家的最近距离
    for (const b of engine.ebullets) {
      const rx = p.x - b.x, ry = p.y - b.y;
      const v2 = b.vx * b.vx + b.vy * b.vy || 1;
      const t = Math.max(0, Math.min(0.55, (rx * b.vx + ry * b.vy) / v2));
      const cx = b.x + b.vx * t - p.x, cy = b.y + b.vy * t - p.y;
      const d = Math.hypot(cx, cy) || 1;
      if (d < 150) {
        const w = (150 - d) / 150;
        const force = w * w * 4.2;
        fx -= (cx / d) * force; fy -= (cy / d) * force;
        threat += force;
        if (d < 44 && d < minDodgeThreat) {
          minDodgeThreat = d;
          dodgeDir = { x: -b.vy, y: b.vx };
        }
      }
    }

    // 2) 敌人排斥与近身闪避
    for (const e of engine.enemies) {
      if (e.dead) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const range = e.isBoss ? 250 : 145;
      if (d < range) {
        const mass = e.isBoss ? 3.5 : e.elite ? 2 : 1;
        const w = (range - d) / range;
        const force = w * w * mass * 2.4;
        fx += (dx / d) * force; fy += (dy / d) * force;
        threat += force * 0.5;
        if (d < 48 + e.radius && d < minDodgeThreat) {
          minDodgeThreat = d;
          dodgeDir = { x: dx / d, y: dy / d };
        }
      }
    }

    // 3) 资源吸引：经验/星尘/补给舱/回血
    for (const d of engine.drops) {
      const dx = d.x - p.x, dy = d.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > 480) continue;
      let w = d.kind === 'pod' ? 3.6 : d.kind === 'heal' ? (p.hp < p.maxHp * 0.7 ? 2.2 : 0.4)
        : d.kind === 'dust' ? 1.1 : 0.9;
      w *= Math.min(1.6, 1 + d.value / 12);
      const force = w / (1 + dist / 120);
      fx += (dx / dist) * force; fy += (dy / dist) * force;
    }

    // 4) 低威胁时向敌群靠拢，保持武器输出效率
    if (threat < 1.2) {
      const tgt = engine._nearestEnemy(p.x, p.y, 600);
      if (tgt) {
        const dx = tgt.x - p.x, dy = tgt.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        fx += (dx / d) * 0.45; fy += (dy / d) * 0.45;
      }
    }

    // 5) 软边界，避免无限远离战场原点
    const origin = Math.hypot(p.x, p.y);
    if (origin > 320) {
      const w = Math.min(2.5, (origin - 320) / 120);
      fx -= (p.x / origin) * w; fy -= (p.y / origin) * w;
    }

    // 平滑滤波，避免抖动
    const len = Math.hypot(fx, fy) || 1;
    const nx = fx / len, ny = fy / len;
    this.lastVector = {
      x: this.lastVector.x * 0.62 + nx * 0.38,
      y: this.lastVector.y * 0.62 + ny * 0.38,
    };
    const vLen = Math.hypot(this.lastVector.x, this.lastVector.y) || 1;
    this.threatRadius = Math.min(220, 90 + threat * 22);

    // 闪避：危险迫近且冷却就绪时向垂直方向脱离
    this.dodgeHold = Math.max(0, this.dodgeHold - dt);
    let dodge = false;
    if (dodgeDir && p.dodgeCd <= 0 && this.dodgeHold <= 0) {
      const perp = { x: -dodgeDir.y, y: dodgeDir.x };
      const dot = perp.x * nx + perp.y * ny;
      const sign = dot >= 0 ? 1 : -1;
      this.lastVector = { x: perp.x * sign, y: perp.y * sign };
      dodge = true;
      this.dodgeHold = 0.35;
    }
    return { x: this.lastVector.x / vLen, y: this.lastVector.y / vLen, dodge };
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
        engine._checkNewSynergies();
        return '已注入满级构筑 + 全武器进化 + 全连携';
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
      default: return '未知指令';
    }
  }

  telemetryText(engine, fps) {
    if (!engine) return '';
    const p = engine.player;
    const lines = [
      '◈ OBSERVER // TELEMETRY',
      `FPS ${Math.round(fps)}   T ${Math.floor(engine.time / 60)}:${String(Math.floor(engine.time % 60)).padStart(2, '0')}`,
      `ENT ${engine.enemies.length}  BUL ${engine.bullets.length}  EB ${engine.ebullets.length}`,
      `FX ${engine.effects.length}  DPS ~${engine.summary().dps}`,
      `POS ${Math.round(p.x)},${Math.round(p.y)}  SPD ${Math.round(engine.moveSpeed)}`,
      `VEC ${this.lastVector.x.toFixed(2)},${this.lastVector.y.toFixed(2)}  THR ${Math.round(this.threatRadius)}`,
      `SYN ${engine.activeSynergies.length}  BOON ${engine.boons.length}  PICK ${this.autoPicks}`,
      `ULT ${Math.round(engine.energy)}%  CTR ${engine.contracts.filter(c => c.done).length}/3  WAVE ${engine.waveIndex}`,
      `MODE ${this.flags.autoPilot ? 'AUTO' : 'MANUAL'} / ${this.flags.god ? 'GOD' : 'MORTAL'}`,
    ];
    return lines.join('\n');
  }
}
