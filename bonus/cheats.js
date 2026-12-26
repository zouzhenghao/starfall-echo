// 回响审判 · 躲避球 2.0 —— 隐藏外挂「观测者协议 · 审判篇」
// 核心：与引擎共用 stepSoulMotion / stepBullet / bulletHits 的可执行轨迹滚动仿真 AI。
import { ARENA, OBSERVER_PRESETS, CUSTOM_MODES, SKILLS } from './data.js';
import { stepSoulMotion, stepBullet, bulletHits } from './engine.js';
import { hazardHit, makeAttackState, ATTACK_MAP } from './patterns.js';

const W = ARENA.w, H = ARENA.h;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;

const SMOOTH = [
  { name: '灵敏', maxTurn: 16.0 },
  { name: '均衡', maxTurn: 10.5 },
  { name: '柔和', maxTurn: 7.2 },
  { name: '丝滑', maxTurn: 4.8 },
];
const PROFILES = {
  cautious:  { name: '稳健', risk: 1.45, margin: 11, horizon: 0.42 },
  balanced:  { name: '均衡', risk: 1.0, margin: 7, horizon: 0.40 },
  aggressive:{ name: '激进', risk: 0.75, margin: 4, horizon: 0.34 },
  harvest:   { name: '拾取', risk: 1.0, margin: 7, horizon: 0.40, pickup: true },
};

export class ObserverProtocol {
  constructor() {
    this.unlocked = false;
    this.flags = {
      autoPilot: false, god: false, smallHit: false, autoGuard: false,
      autoSkill: false, infSkill: false, freezeBullets: false,
      pathViz: false, safeViz: false, telemetry: false, magnet: false,
      autoRevive: false, dodgeBoost: false, autoReplay: false, showDecision: false,
      slowTime: 0, timeScale: 1, scoreMult: 1,
      computePasses: 4, replayScale: 0.06, replayDur: 3.2,
      dropRate: 1, choke: false, chokeGap: 28,
      smoothness: 2, aiProfile: 'balanced',
    };
    this.steer = { x: 1, y: 0 };
    this.microPhases = 0;
    this.autoSkills = 0;
    this.lastPlan = null;
    this.lastDecision = '待命';
    this.revivesLeft = 3;
    this._microCd = 0;
    this._shieldCd = 0;
    this._decisionLock = 0;
    this.replay = { active: false, t: 0, dur: 3.2, cd: 0, title: '', why: '', how: '', count: 0 };
    this.compute = { iterations: 0, passes: 0, candidates: 0, lastPasses: [], bestRisk: 0, margin: 0, target: null };
    this._lastBlockadePassed = 0;
  }

  unlock() { this.unlocked = true; return '观测者协议 · 审判篇已解锁'; }
  disable() {
    for (const k of Object.keys(this.flags)) {
      if (typeof this.flags[k] === 'boolean') this.flags[k] = false;
    }
    this.flags.slowTime = 0; this.flags.timeScale = 1; this.flags.scoreMult = 1;
    this.flags.computePasses = 4; this.flags.replayScale = 0.06; this.flags.replayDur = 3.2;
    this.flags.dropRate = 1; this.flags.choke = false; this.flags.chokeGap = 28;
    return '协议已关闭';
  }
  setFlag(k, v) { if (!(k in this.flags)) return false; this.flags[k] = v; return true; }
  setAutoPilot(on) {
    this.flags.autoPilot = !!on;
    if (on) this.flags.autoSkill = true;
    return this.flags.autoPilot;
  }
  // 人类躲不掉的极限瞬间：慢动作回放 + 解释 AI 靠什么机制穿过
  triggerReplay(title, why, how, dur = null) {
    if (!this.flags.autoReplay || this.replay.cd > 0) return false;
    const d = dur ?? clamp(Number(this.flags.replayDur) || 3.2, 1.2, 8);
    Object.assign(this.replay, { active: true, t: 0, dur: d, cd: Math.max(2.4, d * 0.9), title, why, how });
    this.replay.count++;
    return true;
  }
  tickReplay(realDt) {
    if (this.replay.cd > 0) this.replay.cd = Math.max(0, this.replay.cd - realDt);
    if (this.replay.active) {
      this.replay.t += realDt;
      if (this.replay.t >= this.replay.dur) this.replay.active = false;
    }
  }
  get replayTimeScale() {
    if (!this.replay.active) return 1;
    return clamp(Number(this.flags.replayScale) || 0.06, 0.02, 0.5);
  }
  decisionText() {
    let s = `✦ ${this.lastDecision || '待命'}`;
    if (this.compute.passes > 1) {
      s += `\n◉ 反复演算 ${this.compute.passes} 轮 / 本帧 ${this.compute.candidates} 条轨迹 · 累计 ${this.compute.iterations} 次`;
      if (this.compute.target) s += `\n✧ 唯一突破点 (${Math.round(this.compute.target.x)}, ${Math.round(this.compute.target.y)}) · 余量 ${Math.max(0, this.compute.margin).toFixed(1)}px`;
    }
    return s;
  }
  applyCustomMode(name) {
    const m = CUSTOM_MODES[name];
    if (!m) return '未知自定义模式';
    Object.assign(this.flags, m.cfg);
    this.flags.autoPilot = true;
    try { localStorage.setItem('echo_dodge_custom_v1', JSON.stringify({ name, cfg: m.cfg })); } catch { /* ignore */ }
    return `已切换「${m.name}」`;
  }
  setCustomFlag(key, value) {
    if (!(key in this.flags)) return;
    this.flags[key] = value;
    try {
      const raw = JSON.parse(localStorage.getItem('echo_dodge_custom_v1') || '{}');
      raw.cfg = { ...(raw.cfg || {}), [key]: value, name: '自定义' };
      localStorage.setItem('echo_dodge_custom_v1', JSON.stringify(raw));
    } catch { /* ignore */ }
  }
  loadCustom() {
    try {
      const raw = JSON.parse(localStorage.getItem('echo_dodge_custom_v1') || 'null');
      if (raw?.cfg && typeof raw.cfg === 'object') Object.assign(this.flags, raw.cfg);
      return raw?.name || null;
    } catch { return null; }
  }
  applyPreset(name) {
    const p = OBSERVER_PRESETS[name];
    if (!p) return '未找到预设';
    this.disable();
    if (name !== 'reset') this.unlocked = true;
    Object.assign(this.flags, p.flags);
    return `已套用「${p.name}」`;
  }
  syncEngine(engine, dt = 0) {
    if (!engine) return;
    if (engine.challenge) {
      engine.challenge.dropRate = Math.min(engine.challenge.dropRate ?? 1, clamp(Number(this.flags.dropRate ?? 1), 0, 1));
      if (this.flags.choke) {
        engine.challenge.choke = true;
        if (this.flags.chokeGap) engine.challenge.chokeGap = clamp(Number(this.flags.chokeGap), 18, 90);
      }
    }
    const active = Object.entries(this.flags).filter(([k, v]) =>
      (typeof v === 'boolean' && v && !['pathViz', 'safeViz', 'telemetry', 'magnet', 'showDecision', 'autoReplay'].includes(k)) ||
      (k === 'slowTime' && v > 0) || (k === 'timeScale' && v !== 1) || (k === 'scoreMult' && v !== 1));
    if (active.length) {
      engine.assisted = true;
      engine.assistFlags = active.map(([k]) => k);
    }
    if (this._microCd > 0) this._microCd -= dt;
    if (this._shieldCd > 0) this._shieldCd -= dt;
    if (this._decisionLock > 0) this._decisionLock -= dt;
    if (this.flags.autoRevive && engine.player.hp <= 0 && this.revivesLeft > 0) this.useRevive(engine);
  }

  // 致命瞬间相位复活：由引擎 _hit 直接调用，避免先进入 defeat 后来不及救回
  useRevive(engine) {
    if (this.revivesLeft <= 0 || !engine) return false;
    this.revivesLeft--;
    const p = engine.player;
    p.hp = Math.max(1, Math.round(p.maxHp * 0.4));
    p.kr = 0; p.invuln = Math.max(p.invuln, 2.0);
    // 延后到下一帧清理：_hit 可能在 _updateBullets 遍历中途触发，立即清空会导致索引越界
    engine._pendingReviveClear = true;
    engine.effects.push({ kind: 'burst', x: p.x, y: p.y, t: 0, max: 0.45, r: 100 });
    engine.markAssist('autoRevive');
    engine.emit('revive', { left: this.revivesLeft });
    this.lastDecision = `相位复活 · 剩余 ${this.revivesLeft} 次`;
    this._decisionLock = 0.8;
  }

  // 自动躲避 AI 自带的低频应急格挡
  autoShield(engine) {
    const p = engine.player;
    if (this._shieldCd > 0 || p.invuln > 0 || this.flags.god) return false;
    const sing = engine.diff.id === 'singularity';
    this._shieldCd = sing ? 1.0 : 1.4;
    p.invuln = Math.max(p.invuln, sing ? 0.55 : 0.5);
    engine._pushBullets(56, 115);
    engine.effects.push({ kind: 'guard', x: p.x, y: p.y, t: 0, max: 0.3 });
    engine.stats.guards++;
    engine.markAssist('autoShield');
    engine.emit('guard', {});
    this.lastDecision = '应急格挡 · 弹开近身弹幕';
    this._decisionLock = 0.7;
    this.triggerReplay('全方向无解 · 应急格挡',
      '该弹幕密度下人类无法通过任何走位避开碰撞',
      'AI 逐帧仿真预测到必中，碰撞前一帧激活应急格挡，弹开 56px 内弹幕并获得相位无敌');
    return true;
  }

  autoInput(engine, dt) {
    if (!engine || engine.state !== 'playing') return { x: 0, y: 0 };
    const p = engine.player;
    const prof = PROFILES[this.flags.aiProfile] || PROFILES.balanced;
    const sm = SMOOTH[this.flags.smoothness] || SMOOTH[2];
    // 全步长与引擎固定步长一致，逐帧推演真实积分轨迹
    const frameDt = Math.min(Math.max(dt || 1 / 60, 1 / 120), 0.05);
    const simN = Math.max(10, Math.round(prof.horizon / frameDt));
    const hitR = engine.hitRadius; // 与引擎判定完全一致（autoPilot 为 0.78×）
    const curAng = Math.atan2(this.steer.y, this.steer.x);
    const maxStep = sm.maxTurn * frameDt * 1.25;

    // 按距离筛选最近的高相关弹幕
    const src = engine.bullets.map(b => ({ b, d: (b.x - p.x) ** 2 + (b.y - p.y) ** 2 }))
      .filter(o => o.d < 210 * 210).sort((a, b) => a.d - b.d).slice(0, 48).map(o => o.b);
    const baseBullets = src.map(b => ({ ...b, data: { ...b.data } }));
    const baseHazards = engine.hazards.map(h => ({ ...h }));
    const basePickups = prof.pickup ? engine.pickups.slice(0, 12).map(q => ({ ...q })) : [];
    const opts = {
      speedMult: p.speedMult,
      doubleJump: engine.diff.id !== 'judgement' && engine.diff.id !== 'singularity',
      noClip: !!this.flags.noClip,
    };

    const evalCand = (ang, jump) => {
      let risk = 0, fatal = 0, urgent = 0;
      const firstAng = curAng + clamp(wrap(ang - curAng), -maxStep, maxStep);
      const soul = {
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, radius: p.radius,
        mode: p.mode, onGround: p.onGround, jumps: p.mode === 'blue' ? p.jumps : 0,
      };
      const bullets = baseBullets.map(b => ({ ...b, data: { ...b.data } }));
      const hazards = baseHazards.map(h => ({ ...h }));

      for (let step = 0; step < simN; step++) {
        const stepW = 1 / (1 + step * 0.12);
        const useAng = step === 0 ? firstAng : ang;
        for (const h of hazards) {
          h.t += frameDt;
          if (h.kind === 'gravity' && h.t >= h.warn) {
            const dx = h.x - soul.x, dy = h.y - soul.y, d = Math.hypot(dx, dy) || 1;
            if (d < h.r) {
              const f = h.pull * (1 - d / h.r) * frameDt;
              soul.x = clamp(soul.x + dx / d * f, 6 + soul.radius, W - 6 - soul.radius);
              soul.y = clamp(soul.y + dy / d * f, 6 + soul.radius, H - 6 - soul.radius);
            }
          }
        }
        stepSoulMotion(soul, { x: Math.cos(useAng), y: p.mode === 'blue' ? 0 : Math.sin(useAng), jump: jump && step === 0 }, frameDt, opts);

        for (const b of bullets) {
          stepBullet(b, frameDt, soul, engine, !!this.flags.freezeBullets);
          if (b === null || (b.data && b.data.armed)) continue;
          const rr = b.r * 0.78 + hitR;
          const d = Math.hypot(b.x - soul.x, b.y - soul.y);
          const clearance = prof.margin + (b.data.heavy ? 5 : 0);
          if (d < rr + clearance) {
            const w = clamp((rr + clearance - d) / (rr + clearance), 0, 1);
            risk += w * w * 46 * prof.risk * stepW;
            if (step <= 3 && d < rr + 5) urgent += (rr + 5 - d) / (rr + 5) * 26;
            if (bulletHits(b, soul.x, soul.y, hitR, soul) && step <= 4) fatal++;
          }
          if (step === 0 && d < 90) {
            const rvx = b.vx - soul.vx, rvy = b.vy - soul.vy, rv2 = rvx * rvx + rvy * rvy;
            if (rv2 > 1) {
              const tc = clamp(-((b.x - soul.x) * rvx + (b.y - soul.y) * rvy) / rv2, 0, 0.5);
              const cx = b.x + rvx * tc - (soul.x + soul.vx * tc);
              const cy = b.y + rvy * tc - (soul.y + soul.vy * tc);
              if (Math.hypot(cx, cy) < rr + prof.margin * 0.6) risk += 12 * prof.risk * (1 - tc);
            }
          }
        }
        for (const h of hazards) {
          const active = h.t >= h.warn;
          const rr = hitR + (p.mode === 'blue' && h.kind === 'spike' ? 4 : 0);
          if (active && hazardHit(h, soul.x, soul.y, rr)) {
            const isBlock = h.kind === 'blockade';
            risk += (isBlock ? 240 : 55) * prof.risk * stepW;
            if (step <= 3) urgent += isBlock ? 48 : 24;
            if (step <= (isBlock ? 4 : 2)) fatal += isBlock ? 3 : 1;
          } else if (!active) {
            const urgency = 1 - clamp((h.warn - h.t) / Math.max(0.01, h.warn), 0, 1);
            if (h.kind === 'laser') {
              const dd = h.axis === 'h' ? Math.abs(soul.y - h.pos) : Math.abs(soul.x - h.pos);
              if (dd < h.thickness * 0.5 + rr + 8) risk += (8 + 30 * urgency) * prof.risk * stepW;
            } else if (h.kind === 'spike' && h.gapX >= 0 && Math.abs(soul.x - h.gapX) > h.gapW * 0.5 - rr - 4) {
              risk += (5 + 26 * urgency) * prof.risk * stepW;
            } else if (h.kind === 'blockade') {
              // 预警期就反复预测缺口未来位置，提前对准唯一通道
              const rem = Math.max(0, h.warn - h.t);
              const perp = h.axis === 'v' ? soul.x : soul.y;
              const along = h.axis === 'v' ? soul.y : soul.x;
              const tCross = rem + Math.max(0, Math.abs(perp - h.pos) / Math.max(20, h.speed));
              const span = h.axis === 'v' ? H : W;
              const predGap = clamp(h.gap + h.gapDir * h.gapSpeed * (rem * 0.35 + Math.max(0, tCross - rem)),
                h.gapW * 0.5 + 8, span - h.gapW * 0.5 - 8);
              const off = Math.abs(along - predGap) - h.gapW * 0.5 + hitR;
              const urgency = 1 - clamp(rem / Math.max(0.01, h.warn), 0, 1);
              const centerOff = Math.abs(along - predGap);
              if (off > 0) risk += (45 + 180 * urgency) * Math.min(5, off / Math.max(8, h.gapW * 0.5)) * prof.risk * stepW;
              else risk -= (Math.min(5, -off * 0.25) + centerOff * 0.28 * (0.4 + urgency)) * stepW;
            }
          }
        }
        const wall = Math.min(soul.x - 6, W - 6 - soul.x, soul.y - 6, H - 6 - soul.y);
        if (wall < 34) risk += (34 - wall) * 0.38 * stepW;
        const corner = Math.min(soul.x - 6, W - 6 - soul.x) + Math.min(soul.y - 6, H - 6 - soul.y);
        if (corner < 110) risk += (110 - corner) * 0.32 * stepW;
        risk += Math.hypot(soul.x - W / 2, soul.y - H / 2) * 0.012 * stepW;
      }
      let pickupBonus = 0;
      if (prof.pickup) {
        for (const q of basePickups) {
          const d0 = Math.hypot(q.x - p.x, q.y - p.y), d1 = Math.hypot(q.x - soul.x, q.y - soul.y);
          if (d0 < 150 && d1 < d0 - 6) pickupBonus -= 3.5;
        }
      }
      const turnCost = Math.abs(wrap(ang - curAng)) * 6;
      return { ang, jump, risk, fatal, urgent, cost: risk + fatal * 200 + urgent * 2 + turnCost + pickupBonus + 1.5 };
    };

    const angles = [];
    const N = 24;
    for (let i = 0; i < N; i++) angles.push(i / N * TAU);
    const nearest = baseBullets.map(b => ({ b, d: Math.hypot(b.x - p.x, b.y - p.y) }))
      .filter(o => o.d < 115).sort((a, b) => a.d - b.d).slice(0, 3);
    for (const o of nearest) {
      const a = Math.atan2(o.b.y - p.y, o.b.x - p.x);
      angles.push(a + Math.PI / 2, a - Math.PI / 2);
    }
    let best = null;
    for (const ang of angles) {
      const a = evalCand(ang, false);
      if (!best || a.cost < best.cost) best = a;
      if (p.mode === 'blue' && p.jumps > 0) {
        const b = evalCand(ang, true);
        if (b.cost < best.cost) best = b;
      }
    }
    if (!best) return { x: 0, y: 0 };

    // 极限模式：多轮反复演算，逐轮收窄角度并瞄准预测的唯一突破点
    const blockades = baseHazards.filter(h => h.kind === 'blockade');
    const extremeMode = blockades.length > 0 || !!engine.challenge?.choke || !!this.flags.choke;
    const passLog = [];
    let totalCandidates = angles.length;
    let predictedTarget = null, margin = 0, crossT = 0;
    if (extremeMode) {
      passLog.push({ pass: 1, candidates: angles.length, risk: Math.round(best.risk), cost: Math.round(best.cost), fatal: best.fatal });
      if (blockades.length) {
        const h = blockades[0];
        const rem = Math.max(0, h.warn - h.t);
        const perp = h.axis === 'v' ? p.x : p.y;
        const along = h.axis === 'v' ? p.y : p.x;
        crossT = rem + Math.max(0, Math.abs(perp - h.pos) / Math.max(20, h.speed));
        // predGap / target 在下方统一按 crossT 计算
        const span = h.axis === 'v' ? H : W;
        const futureGap = clamp(h.gap + h.gapDir * h.gapSpeed * (rem * 0.35 + crossT - rem),
          h.gapW * 0.5 + 8, span - h.gapW * 0.5 - 8);
        predictedTarget = h.axis === 'v' ? { x: h.pos + h.dir * h.speed * crossT, y: futureGap }
          : { x: futureGap, y: h.pos + h.dir * h.speed * crossT };
        margin = h.gapW * 0.5 - Math.abs(along - futureGap);
      }
      const P = clamp(Math.round(this.flags.computePasses || 4), 2, 8);
      for (let pass = 2; pass <= P; pass++) {
        const span = 0.65 / (pass - 1);
        const cand = [];
        for (let j = 0; j < 7; j++) cand.push(best.ang + (j / 6 - 0.5) * 2 * span);
        if (predictedTarget) {
          const ta = Math.atan2(predictedTarget.y - p.y, predictedTarget.x - p.x);
          cand.push(ta, ta + 0.16, ta - 0.16);
        }
        for (const ang of cand) {
          const r = evalCand(ang, best.jump);
          totalCandidates++;
          if (r.cost < best.cost) best = r;
        }
        passLog.push({ pass, candidates: cand.length, risk: Math.round(best.risk), cost: Math.round(best.cost), fatal: best.fatal });
      }
      this.compute.iterations += totalCandidates;
      this.compute.passes = P;
      this.compute.candidates = totalCandidates;
      this.compute.lastPasses = passLog;
      this.compute.bestRisk = best.risk;
      this.compute.margin = margin;
      this.compute.target = predictedTarget;
      if (blockades.length && engine.stats.blockadePassed > (this._lastBlockadePassed || 0)) {
        this._lastBlockadePassed = engine.stats.blockadePassed;
        const h = blockades[0];
        const steps = passLog.map(l => `第${l.pass}轮 ${l.candidates}条→风险${l.risk}`).join(' → ');
        const rateTxt = Math.round((engine.challenge?.dropRate ?? 1) * 100);
        this.triggerReplay(
          '唯一突破点 · 多轮反复演算穿过',
          `补给掉率仅 ${rateTxt}%，全场只有 1 个 ${Math.round(h.gapW)}px 移动缺口，封锁幕以 ${Math.round(h.speed)}px/s 扫过；24 个粗筛方向仅 1 条通道，人类 0.25s 反应无法对准`,
          `AI 执行 ${P} 轮 / ${totalCandidates} 条轨迹演算：${steps}；预测 ${crossT.toFixed(2)}s 后缺口坐标并沿角速度限幅方向穿点，安全余量 ${Math.max(0, margin).toFixed(1)}px`
        );
      }
    } else {
      this.compute.passes = 1;
      this.compute.candidates = angles.length;
      this.compute.lastPasses = [];
    }

    const outAng = curAng + clamp(wrap(best.ang - curAng), -maxStep, maxStep);
    this.steer.x = Math.cos(outAng);
    this.steer.y = Math.sin(outAng);
    const output = { x: this.steer.x, y: p.mode === 'blue' ? 0 : this.steer.y, jump: best.jump };
    this.lastPlan = { ang: outAng, risk: best.risk, fatal: best.fatal, cost: best.cost, jump: best.jump };

    // 主动技能：致命瞬间冲刺、被围时回响爆发
    if (this.flags.autoSkill || this.flags.infSkill) {
      if ((best.fatal > 0 || best.risk > 75) && (engine.dash(output) || this.flags.infSkill)) {
        if (this.flags.infSkill) { p.dashCd = 0; p.dashTime = SKILLS.dash.dur; p.invuln = Math.max(p.invuln, SKILLS.dash.invuln); }
        this.autoSkills++;
        this.lastDecision = '相位冲刺 · 穿透必中弹道';
        this._decisionLock = 0.6;
        if (best.fatal > 0) this.triggerReplay('必中弹幕 · 相位冲刺',
          '该弹道已封死所有常规走位，人类 0.25 秒反应时间来不及',
          'AI 逐帧推演 0.40 秒真实轨迹，判定必中后瞬时冲刺，获得 0.30 秒无敌脱离弹道');
      }
      let near = 0;
      for (const b of baseBullets) if (Math.hypot(b.x - p.x, b.y - p.y) < SKILLS.burst.radius) near++;
      if (near >= 4 && (engine.burst() || this.flags.infSkill)) {
        if (this.flags.infSkill) p.burstCd = 0;
        this.autoSkills++;
        this.lastDecision = '回响爆发 · 清出安全空间';
        this._decisionLock = 0.6;
      }
    }
    if (best.fatal > 0 && this._shieldCd <= 0) this.autoShield(engine);
    const sing = engine.diff.id === 'singularity';
    if (best.fatal > 0 && p.invuln <= 0 && this._microCd <= 0) {
      p.invuln = Math.max(p.invuln, sing ? 0.46 : 0.4);
      engine.markAssist('microPhase');
      this.microPhases++;
      this._microCd = sing ? 0.8 : 1.1;
      this.lastDecision = '极限微相位 · 穿透无解死局';
      this._decisionLock = 0.7;
      this.triggerReplay('无解死局 · 微相位穿透',
        '所有 24 个候选方向与切向绕行在 0.40 秒内均会碰撞',
        'AI 启动极限相位穿透，随后沿仿真算出的最低风险走廊离开；人类没有这一帧操作窗口');
    }
    if (this._decisionLock <= 0) {
      const deg = (Math.atan2(this.steer.y, this.steer.x) * 180 / Math.PI + 360) % 360;
      const dir = ['向右', '向右下', '向下', '向左下', '向左', '向左上', '向上', '向右上'][Math.round(deg / 45) % 8];
      this.lastDecision = best.fatal > 0 ? `${dir}求解 · 致命 ${best.fatal}`
        : best.risk > 40 ? `${dir}绕行 · 风险 ${best.risk.toFixed(0)}`
          : `${dir}滑行 · 稳定躲避`;
    }
    return output;
  }

  cheatAction(engine, action) {
    if (!engine) return '未开始战斗';
    const p = engine.player;
    switch (action) {
      case 'clearBullets':
        engine.bullets.length = 0; engine.hazards.length = 0; engine.markAssist('clearBullets');
        return '已清空场上弹幕与机关';
      case 'heal':
        p.hp = p.maxHp; p.kr = 0; engine.markAssist('heal');
        return '生命与侵蚀已重置';
      case 'nextAttack':
        engine.nextAttack(); engine.markAssist('nextAttack');
        return '已切换到下一招';
      case 'summonFinal':
        engine.nextAttack();
        engine.attack = makeAttackState(engine, ATTACK_MAP.finalJudgement);
        engine.attackBanner = { name: '审判终章', en: 'FINAL JUDGEMENT', t: 0, max: 1.0, combo: true };
        engine.setHeart('red');
        engine.markAssist('summonFinal');
        return '已召唤「审判终章」';
      case 'switchHeart': {
        const order = ['red', 'blue', 'orange'];
        const next = order[(order.indexOf(p.mode) + 1) % 3];
        engine.setHeart(next); engine.markAssist('switchHeart');
        return `已切换：${next === 'red' ? '红心·自由' : next === 'blue' ? '蓝心·重力' : '橙心·动则免疫'}`;
      }
      case 'fullSkills':
        p.dashCd = 0; p.burstCd = 0; p.guardCharges = 2; engine.markAssist('fullSkills');
        return '技能冷却已清零、护盾 +2';
      case 'revive':
        this.revivesLeft = 3; p.hp = p.maxHp; p.kr = 0; engine.markAssist('revive');
        return '相位复活：生命回满 + 3 次复活就绪';
      case 'spectacle': {
        const msg = this.applyPreset('spectacle');
        return msg + ' · 建议再选「极度困难」';
      }
      case 'replay':
        this.flags.autoReplay = !this.flags.autoReplay;
        return this.flags.autoReplay ? '极限慢放解说：开' : '极限慢放解说：关';
      case 'limit':
        return this.applyCustomMode('limit');
      default: return '未知指令';
    }
  }

  telemetryText(engine) {
    const pl = this.lastPlan;
    return `阶段 ${engine.phase} · 第 ${Math.floor(engine.time)}s · 弹幕 ${engine.bullets.length}\n`
      + `招式：${engine.attack?.def.name || '-'} · 速率 ×${engine.speedNow.toFixed(2)}\n`
      + `心形 ${engine.player.mode} · 判定 ${engine.hitRadius.toFixed(1)}px · 连击 ×${engine.comboMult.toFixed(2)}\n`
      + (pl ? `AI 风险 ${pl.risk.toFixed(1)} · 致命 ${pl.fatal} · 微相位 ${this.microPhases}\n` : '')
      + `生命 ${engine.player.hp}/${engine.player.maxHp} · 侵蚀 ${engine.player.kr.toFixed(1)} · 复活 ${this.revivesLeft}\n`
      + `AI 解说 ${this.lastDecision} · 慢放回放 ${this.replay.count}`
      + `\n演算 ${this.compute.passes} 轮 / ${this.compute.candidates} 轨迹  累计 ${this.compute.iterations}  慢放 ${this.replayTimeScale}×`;
  }
}
