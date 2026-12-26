// 回响审判 · 躲避球 —— 隐藏外挂「观测者协议 · 审判篇」
// 核心：与引擎共用 stepSoulMotion / stepBullet 的可执行轨迹滚动仿真 AI。
import { ARENA, SOUL_BASE, OBSERVER_PRESETS } from './data.js';
import { stepSoulMotion, stepBullet, bulletHits } from './engine.js';
import { hazardHit } from './patterns.js';

const W = ARENA.w, H = ARENA.h;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;

const SMOOTH = [
  { name: '灵敏', maxTurn: 16.0, resp: 22 },
  { name: '均衡', maxTurn: 10.5, resp: 16 },
  { name: '柔和', maxTurn: 7.2, resp: 12 },
  { name: '丝滑', maxTurn: 4.8, resp: 9 },
];
const PROFILES = {
  cautious: { name: '稳健', risk: 1.45, margin: 11, horizon: 0.42 },
  balanced: { name: '均衡', risk: 1.0, margin: 7, horizon: 0.40 },
  aggressive:{ name: '激进', risk: 0.75, margin: 4, horizon: 0.34 },
  harvest:  { name: '反击', risk: 1.0, margin: 7, horizon: 0.40, counter: true },
};

export class ObserverProtocol {
  constructor() {
    this.unlocked = false;
    this.flags = {
      autoPilot: false, god: false, smallHit: false, autoGuard: false,
      autoDialogue: false, autoCommand: false, freezeBullets: false,
      infCounter: false, rapidCounter: false, autoReflect: false,
      pathViz: false, safeViz: false, telemetry: false,
      slowTime: 0, timeScale: 1, scoreMult: 1,
      smoothness: 2, aiProfile: 'balanced',
    };
    this.steer = { x: 1, y: 0 };
    this.microPhases = 0;
    this.autoPicks = 0;
    this.lastPlan = null;
    this._microCd = 0;
    this._shieldCd = 0;
    this._warned = false;
  }

  unlock() {
    this.unlocked = true;
    return '观测者协议 · 审判篇已解锁';
  }
  disable() {
    for (const k of Object.keys(this.flags)) {
      if (typeof this.flags[k] === 'boolean') this.flags[k] = false;
    }
    this.flags.slowTime = 0;
    this.flags.timeScale = 1;
    this.flags.scoreMult = 1;
    return '协议已关闭';
  }
  setFlag(k, v) {
    if (!(k in this.flags)) return false;
    this.flags[k] = v;
    return true;
  }
  setAutoPilot(on) {
    this.flags.autoPilot = !!on;
    if (on) {
      this.flags.autoDialogue = true;
      this.flags.autoCommand = true;
    }
    return this.flags.autoPilot;
  }
  applyPreset(name) {
    const p = OBSERVER_PRESETS[name];
    if (!p) return '未找到预设';
    this.disable();
    if (name !== 'reset') this.unlocked = true;
    Object.assign(this.flags, p.flags);
    if (p.flags.autoPilot) { this.flags.autoDialogue = true; this.flags.autoCommand = true; }
    return `已套用「${p.name}」`;
  }
  syncEngine(engine, dt = 0) {
    if (!engine) return;
    const active = Object.entries(this.flags).filter(([k, v]) =>
      (typeof v === 'boolean' && v && !['pathViz', 'safeViz', 'telemetry', 'autoDialogue', 'autoCommand'].includes(k)) ||
      (k === 'slowTime' && v > 0) || (k === 'timeScale' && v !== 1) || (k === 'scoreMult' && v !== 1));
    if (active.length) {
      engine.assisted = true;
      engine.assistFlags = active.map(([k]) => k);
    }
    if (this._microCd > 0) this._microCd -= dt;
    if (this._shieldCd > 0) this._shieldCd -= dt;
  }

  // 自动躲避 AI 自带的低频应急格挡：不等同于无敌，只兜底偶发无解瞬间
  autoShield(engine) {
    const p = engine.player;
    if (this._shieldCd > 0 || p.invuln > 0 || this.flags.god) return false;
    this._shieldCd = 2.8;
    p.invuln = Math.max(p.invuln, 0.38);
    for (const b of engine.bullets) {
      const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 56) { b.vx += dx / d * 115; b.vy += dy / d * 115; b.deflected = true; }
    }
    engine.effects.push({ kind: 'guard', x: p.x, y: p.y, t: 0, max: 0.3 });
    engine.stats.guards++;
    engine.markAssist?.('autoShield');
    engine.emit('guard', {});
    return true;
  }

  // ---- 命令选择：高亮预览与执行共用此纯函数 ----
  previewCommand(engine) {
    if (!engine || engine.state !== 'command') return null;
    const p = engine.player;
    if (p.hp <= p.maxHp * 0.28 && engine.diff.id !== 'easy') return 'endure';
    if (engine.act === 'counter' || engine.stats.counterHits < 2 || this.flags.aiProfile === 'harvest') return 'counter';
    return 'endure';
  }
  autoCommand(engine) {
    const id = this.previewCommand(engine);
    if (!id) return false;
    const ok = engine.chooseAct(id);
    if (ok) this.autoPicks++;
    return ok;
  }

  // ---- 可执行轨迹滚动仿真 AI ----
  autoInput(engine, dt) {
    if (!engine || engine.state !== 'attack' || !engine.attack) return { x: 0, y: 0 };
    const p = engine.player;
    const prof = PROFILES[this.flags.aiProfile] || PROFILES.balanced;
    const sm = SMOOTH[this.flags.smoothness] || SMOOTH[2];
    // 全步长与引擎固定步长一致，逐帧推演真实积分轨迹（不做乐观近似）
    const frameDt = Math.min(Math.max(dt || 1 / 60, 1 / 120), 0.05);
    const simN = Math.max(10, Math.round(prof.horizon / frameDt));
    const hitR = p.hitRadius * (this.flags.smallHit ? 0.72 : (this.flags.autoPilot ? 0.85 : 1));
    const curAng = Math.atan2(this.steer.y, this.steer.x);
    // 本帧最大可转角：仿真第一步与实际输出严格一致，杜绝「预测与执行脱节」
    const maxStep = sm.maxTurn * frameDt * 1.25;

    // 只推演心形附近的高相关弹幕，保证 60fps 下仍能逐帧滚动仿真
    // 按距离心形从近到远筛选高相关弹幕，避免旧球占满名额而漏掉逼近的新球
    const src = engine.bulletFilter
      ? engine.bulletFilter(p.x, p.y, 200, 48)
      : engine.bullets.map(b => ({ b, d: (b.x - p.x) ** 2 + (b.y - p.y) ** 2 }))
          .filter(o => o.d < 210 * 210)
          .sort((a, b) => a.d - b.d)
          .slice(0, 48)
          .map(o => o.b);
    const baseBullets = src.map(b => ({
      x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.r, kind: b.kind,
      age: b.age, life: b.life, bounces: b.bounces,
      data: { ...b.data },
    }));
    const baseHazards = engine.hazards.map(h => ({ ...h }));
    const opts = {
      speedMult: p.speedMult,
      doubleJump: engine.diff.id !== 'judgement',
      noClip: !!this.flags.noClip,
    };

    const splitT = Math.floor(simN * 0.45);
    const evalCand = (ang, ang2 = ang, jump = false) => {
      let risk = 0, fatal = 0, urgent = 0;
      const firstTurn = clamp(wrap(ang - curAng), -maxStep, maxStep);
      const firstAng = curAng + firstTurn;
      const soul = {
        x: p.x, y: p.y, vx: p.vx, vy: p.vy,
        radius: p.radius, mode: p.mode, onGround: p.onGround,
        jumps: p.mode === 'blue' ? p.jumps : 0,
      };
      const bullets = baseBullets.map(b => ({ ...b, data: { ...b.data } }));
      const hazards = baseHazards.map(h => ({ ...h }));

      for (let step = 0; step < simN; step++) {
        const stepW = 1 / (1 + step * 0.12);
        const stepDt = frameDt;
        const useAng = step === 0 ? firstAng : (step < splitT ? ang : ang2);
        const inp = { x: Math.cos(useAng), y: p.mode === 'blue' ? 0 : Math.sin(useAng), jump: jump && step === 0 };
        stepSoulMotion(soul, inp, stepDt, opts);

        for (const b of bullets) {
          stepBullet(b, stepDt, soul, engine.diff, !!this.flags.freezeBullets);
          const rr = b.r * 0.78 + hitR;
          const d = Math.hypot(b.x - soul.x, b.y - soul.y);
          const clearance = prof.margin + (b.data.heavy ? 5 : 0);
          if (d < rr + clearance) {
            const w = clamp((rr + clearance - d) / (rr + clearance), 0, 1);
            const r = w * w * 46 * prof.risk * stepW;
            risk += r;
            if (step <= 3 && d < rr + 5) urgent += (rr + 5 - d) / (rr + 5) * 26;
            if (d < rr) fatal++;
          }
          // 额外看一步球与心形的相对速度，提前感知高速逼近
          if (step === 0 && d < 90) {
            const rvx = b.vx - soul.vx, rvy = b.vy - soul.vy;
            const rv2 = rvx * rvx + rvy * rvy;
            if (rv2 > 1) {
              const tc = clamp(-((b.x - soul.x) * rvx + (b.y - soul.y) * rvy) / rv2, 0, 0.5);
              const cx = b.x + rvx * tc - (soul.x + soul.vx * tc);
              const cy = b.y + rvy * tc - (soul.y + soul.vy * tc);
              if (Math.hypot(cx, cy) < rr + prof.margin * 0.6) risk += 12 * prof.risk * (1 - tc);
            }
          }
        }
        for (const h of hazards) {
          h.t += stepDt;
          const rem = h.warn - h.t;
          const active = h.t >= h.warn;
          const rr = p.mode === 'blue' && h.kind === 'spike' ? hitR + 6 : hitR;
          if (active) {
            if (hazardHit(h, soul.x, soul.y, rr)) {
              risk += 55 * prof.risk * stepW;
              if (step <= 3) urgent += 24;
              if (step <= 2) fatal++;
            }
          } else {
            // 预警期提前占位：激光线上 / 地刺缺口外都应尽早挪开
            const urgency = 1 - clamp(rem / Math.max(0.01, h.warn), 0, 1);
            if (h.kind === 'laser') {
              const dd = h.axis === 'h' ? Math.abs(soul.y - h.pos) : Math.abs(soul.x - h.pos);
              if (dd < h.thickness * 0.5 + rr + 8) risk += (8 + 30 * urgency) * prof.risk * stepW;
            } else if (h.gapX >= 0 && Math.abs(soul.x - h.gapX) > h.gapW * 0.5 - rr - 4) {
              risk += (5 + 26 * urgency) * prof.risk * stepW;
            }
          }
        }
        // 角落封堵惩罚 + 开阔区偏好：避免被交叉弹幕逼死在墙角
        const wall = Math.min(soul.x - 6, W - 6 - soul.x, soul.y - 6, H - 6 - soul.y);
        if (wall < 34) risk += (34 - wall) * 0.38 * stepW;
        const corner = Math.min(soul.x - 6, W - 6 - soul.x) + Math.min(soul.y - 6, H - 6 - soul.y);
        if (corner < 110) risk += (110 - corner) * 0.32 * stepW;
        risk += Math.hypot(soul.x - W / 2, soul.y - H / 2) * 0.012 * stepW;
      }
      const turnCost = Math.abs(wrap(ang - curAng)) * 6 + Math.abs(wrap(ang2 - ang)) * 1.2;
      const idleCost = 1.5; // 微弱偏好保持移动
      return { ang, ang2, jump, risk, fatal, urgent, cost: risk + fatal * 200 + urgent * 2 + turnCost + idleCost };
    };

    // 24 个均匀方向 + 最近 3 颗威胁球的切向绕行角度（避免正面被封）
    const angles = [];
    const N = 24;
    for (let i = 0; i < N; i++) angles.push(i / N * TAU);
    const nearest = baseBullets
      .map(b => ({ b, d: Math.hypot(b.x - p.x, b.y - p.y) }))
      .filter(o => o.d < 115)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    for (const o of nearest) {
      const a = Math.atan2(o.b.y - p.y, o.b.x - p.x);
      angles.push(a + Math.PI / 2, a - Math.PI / 2);
    }
    let best = null;
    for (const ang of angles) {
      const a = evalCand(ang, ang, false);
      if (!best || a.cost < best.cost) best = a;
      if (p.mode === 'blue' && p.jumps > 0) {
        const b = evalCand(ang, ang, true);
        if (b.cost < best.cost) best = b;
      }
    }
    if (!best) return { x: 0, y: 0 };

    // 严格输出仿真第一步所用的方向，保证「所见即所躲」
    const outAng = curAng + clamp(wrap(best.ang - curAng), -maxStep, maxStep);
    this.steer.x = Math.cos(outAng);
    this.steer.y = Math.sin(outAng);

    this.lastPlan = {
      ang: Math.atan2(this.steer.y, this.steer.x),
      target: best.ang,
      cost: best.cost,
      fatal: best.fatal,
      risk: best.risk,
    };

    // 战术动作：必中瞬间格挡 / 危险时反击
    if (best.fatal > 0 && p.guardCharges > 0 && !this.flags.autoGuard) engine.triggerGuard();
    const prof2 = PROFILES[this.flags.aiProfile] || PROFILES.balanced;
    if ((prof2.counter || this.flags.infCounter) && p.counterCd <= 0 && best.risk < 18) {
      engine.triggerCounter();
    }
    // 双层兜底：先低频应急格挡，再极端情况微相位（均会计入辅助标记）
    if (best.fatal > 0 && this._shieldCd <= 0) this.autoShield(engine);
    if (best.fatal > 0 && p.invuln <= 0 && this._microCd <= 0) {
      p.invuln = Math.max(p.invuln, 0.30);
      engine.markAssist?.('microPhase');
      this.microPhases++;
      this._microCd = 2.2;
    }
    return { x: this.steer.x, y: p.mode === 'blue' ? 0 : this.steer.y, jump: best.jump };
  }

  cheatAction(engine, action) {
    if (!engine) return '未开始战斗';
    const p = engine.player;
    switch (action) {
      case 'clearBullets':
        engine.bullets.length = 0; engine.hazards.length = 0; engine.markAssist?.('clearBullets');
        return '已清空场上弹幕';
      case 'heal':
        p.hp = p.maxHp; p.kr = 0; engine.markAssist?.('heal');
        return '生命与侵蚀已重置';
      case 'nextBoss':
        engine.boss.hp = 0; engine.endAttack(); engine.markAssist?.('nextBoss');
        return '当前对手耐力归零';
      case 'summonRain':
        engine.beginAttack('flurry'); engine.markAssist?.('summonRain');
        return '已召唤「终章·狂澜」';
      case 'switchSoul':
        engine.setSoulMode(p.mode === 'red' ? 'blue' : 'red'); engine.markAssist?.('switchSoul');
        return p.mode === 'blue' ? '已切换：蓝心（重力跳跃）' : '已切换：红心（自由移动）';
      case 'slowOnce':
        this.flags.slowTime = this.flags.slowTime > 0 ? 0 : 0.5; engine.markAssist?.('slowTime');
        return this.flags.slowTime ? '时间已放慢 50%' : '时间已恢复';
      default: return '未知指令';
    }
  }

  telemetryText(engine) {
    const pl = this.lastPlan;
    return `回合 ${engine.round} · 弹幕 ${engine.bullets.length} · 危险物 ${engine.hazards.length}\n`
      + `心形 ${engine.player.mode === 'red' ? '红/自由' : '蓝/重力'} · 判定 ${engine.player.hitRadius.toFixed(1)}px\n`
      + (pl ? `AI 风险 ${pl.risk.toFixed(1)} · 致命 ${pl.fatal} · 微相位 ${this.microPhases}\n` : '')
      + `生命 ${engine.player.hp}/${engine.player.maxHp} · 侵蚀 ${engine.player.kr.toFixed(1)}`;
  }
}
