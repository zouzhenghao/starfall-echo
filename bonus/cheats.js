// 回响审判 · 躲避球 2.3 —— 隐藏外挂「观测者协议 · 审判篇」
// 最强 AI：与引擎共用 stepSoulMotion / stepBullet / bulletHits / blockadeStateAt 的
// 物理同构滚动仿真，按弹种与机关类型切换策略，多轮收敛出唯一零伤生存路径。
import { ARENA, OBSERVER_PRESETS, CUSTOM_MODES, SKILLS, CORRIDOR } from './data.js';
import { stepSoulMotion, stepBullet, bulletHits, pushOutOfCorridor } from './engine.js';
import { hazardHit, blockadeStateAt, makeAttackState, ATTACK_MAP } from './patterns.js';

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

// 按弹种 / 心形 / 机关切换的战术标签（决策解说与慢放讲解中可见）
const TACTICS = {
  homing: '追踪甩脱', well: '引力井切线脱离', phase: '折跃落点反制',
  split: '裂变扇形绕行', mine: '雷区提前避爆', fake: '假动作识破',
  orange: '橙心维持速度', normal: '弹隙穿行', wall: '反弹轨迹预判',
  bounce: '抛物线落点预判', blue: '蓝心重力跃迁', red: '红心自由穿梭',
  blockade: '唯一零伤走廊穿行', corridor: '唯一零伤走廊穿行', laser: '激光预警占位', spike: '地刺缺口对位',
  portal: '折跃门规避', gravity: '引力场借力',
};
const ACTION_LABEL = { dash: '相位冲刺', guard: '应急格挡', micro: '极限微相位', burst: '回响爆发' };
const ACTION_COST = { dash: 26, guard: 52, micro: 74, burst: 38 };
// 弹种威胁系数：追踪/折跃/地雷/裂变优先进入仿真
const KIND_WEIGHT = {
  homing: 1.55, well: 1.45, phase: 1.4, mine: 1.6, split: 1.35,
  fake: 1.2, orange: 1.0, bounce: 1.1, wall: 1.0, normal: 1.0,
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
      computePasses: 4, replayScale: 0.22, replayDur: 2.4,
      dropRate: 1, saturation: false, corridorWidth: 40,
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
    this.replay = { active: false, t: 0, dur: 2.4, cd: 0, title: '', why: '', how: '', count: 0, suppressed: 0 };
    this._engine = null;
    this.compute = { iterations: 0, passes: 0, candidates: 0, lastPasses: [], bestRisk: 0,
      margin: 0, target: null, survivalPaths: 0, strategy: '待命', action: null, dominant: '' };
    this._lastBlockadePassed = 0;
    this._baseEngine = null;
    this._baseChallenge = null;
  }

  unlock() { this.unlocked = true; return '观测者协议 · 审判篇已解锁'; }
  disable() {
    for (const k of Object.keys(this.flags)) {
      if (typeof this.flags[k] === 'boolean') this.flags[k] = false;
    }
    this.flags.slowTime = 0; this.flags.timeScale = 1; this.flags.scoreMult = 1;
    this.flags.computePasses = 4; this.flags.replayScale = 0.22; this.flags.replayDur = 2.4;
    this.flags.dropRate = 1; this.flags.saturation = false; this.flags.corridorWidth = 40;
    return '协议已关闭';
  }
  setFlag(k, v) {
    if (!(k in this.flags)) return false;
    this.flags[k] = typeof this.flags[k] === 'boolean' ? !!v : v;
    return true;
  }
  setAutoPilot(on) {
    this.flags.autoPilot = !!on;
    if (on) this.flags.autoSkill = true;
    return this.flags.autoPilot;
  }
  // 人类不可达闸门：普通难度的常规冲刺/格挡人类也能做到，只有极难/饱和唯一零伤走廊/零补给才慢放
  humanGate(engine = this._engine, level = 'hardcore') {
    const ch = engine?.challenge || {};
    const singularity = engine?.diff?.id === 'singularity';
    const width = ch.corridorWidth ?? this.flags.corridorWidth ?? 40;
    const saturated = !!ch.saturation && width <= 40;
    const scarce = (ch.dropRate ?? this.flags.dropRate ?? 1) <= 0.04;
    if (singularity || saturated || scarce) return { ok: true, grade: 'extreme' };
    return { ok: false, grade: 'normal' };
  }

  // 人类躲不掉的极限瞬间：慢动作回放 + 解释 AI 靠什么机制穿过
  triggerReplay(title, why, how, dur = null, level = 'hardcore') {
    if (!this.flags.autoReplay || this.replay.cd > 0) return false;
    if (!this.humanGate(this._engine, level).ok) { this.replay.suppressed++; return false; }
    const d = dur ?? clamp(Number(this.flags.replayDur) || 2.4, 1.2, 6);
    Object.assign(this.replay, { active: true, t: 0, dur: d, cd: Math.max(2.0, d * 0.85), title, why, how });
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
    return clamp(Number(this.flags.replayScale) || 0.22, 0.12, 0.45);
  }
  decisionText() {
    let s = `✦ ${this.lastDecision || '待命'}`;
    const tier = this._engine?.observerTier || 0;
    if (tier > 0) s += `\n◈ 压力阶 ${tier} · 观测者 Lv.${tier + 1}（演算 +${tier} 轮 / 视界 +${(tier * 0.035).toFixed(2)}s）`;
    if (this.compute.throttle != null) {
      s += `\n✧ 油门 ${Math.round(this.compute.throttle * 100)}%${this.compute.throttle < 0.12 ? ' · 驻足躲弹' : this.compute.throttle < 0.7 ? ' · 缓行微调' : ''}`;
    }
    if (this.compute.passes > 1) {
      s += `\n◉ 反复演算 ${this.compute.passes} 轮 / 本帧 ${this.compute.candidates} 条轨迹 · 累计 ${this.compute.iterations} 次`;
      s += `\n✧ 零伤路径 ${this.compute.survivalPaths} 条 · 策略「${this.compute.strategy}」`;
      if (this.compute.target) s += `\n✧ 唯一零伤走廊 (${Math.round(this.compute.target.x)}, ${Math.round(this.compute.target.y)}) · 余量 ${Math.max(0, this.compute.margin).toFixed(1)}px`;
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
      if (raw?.cfg && typeof raw.cfg === 'object') {
        // 旧存档的 0.04×/0.06× 过慢档迁移到流畅区间，避免慢放时观感卡顿
        if (typeof raw.cfg.replayScale === 'number' && raw.cfg.replayScale < 0.12) raw.cfg.replayScale = 0.22;
        if (typeof raw.cfg.replayDur === 'number' && raw.cfg.replayDur > 3.2) raw.cfg.replayDur = 2.4;
        // 慢动作默认关闭，只有玩家在面板里手动点开才会启用
        raw.cfg.autoReplay = false;
        Object.assign(this.flags, raw.cfg);
      }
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
    this._engine = engine;
    this.flags.saturation = !!this.flags.saturation;
    if (engine.challenge) {
      // 快照本局基线，保证退出极限模式后掉率与饱和走廊可完全恢复
      if (this._baseEngine !== engine || !this._baseChallenge) {
        this._baseEngine = engine;
        this._baseChallenge = { ...engine.challenge };
      }
      const base = this._baseChallenge;
      engine.challenge.dropRate = Math.min(base.dropRate ?? 1, clamp(Number(this.flags.dropRate ?? 1), 0, 1));
      engine.challenge.saturation = !!(base.saturation || this.flags.saturation);
      engine.challenge.corridorWidth = this.flags.saturation
        ? clamp(Number(this.flags.corridorWidth ?? base.corridorWidth ?? 40), 28, 60)
        : (base.corridorWidth ?? 40);
    }
    const active = Object.entries(this.flags).filter(([k, v]) =>
      (typeof v === 'boolean' && v && !['pathViz', 'safeViz', 'telemetry', 'magnet', 'showDecision', 'autoReplay'].includes(k)) ||
      (k === 'slowTime' && v > 0) || (k === 'timeScale' && v !== 1) || (k === 'scoreMult' && v !== 1));
    if (active.length) {
      engine.assisted = true;
      engine.assistFlags = active.map(([k]) => k);
    }
    // 冷却必须与引擎无敌时间轴同步（倍速下引擎每帧消耗 2× 游戏时间）
    const f = engine.ob?.flags || {};
    const scale = f.freezeBullets ? 1 : ((f.timeScale || 1) * (1 - (f.slowTime || 0)));
    const simDt = Math.min(0.05, dt) * scale;
    const tier = engine.observerTier || 0;
    if (this._microCd > 0) this._microCd = Math.max(0, this._microCd - simDt * (1 + tier * 0.06));
    if (this._shieldCd > 0) this._shieldCd = Math.max(0, this._shieldCd - simDt * (1 + tier * 0.06));
    if (this._decisionLock > 0) this._decisionLock = Math.max(0, this._decisionLock - dt);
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
    if (this._shieldCd > 1e-9 || p.invuln > 0.02 || this.flags.god) return false;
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
      'AI 逐帧仿真预测到必中，碰撞前一帧激活应急格挡，弹开 56px 内弹幕并获得相位无敌',
      null, 'unreachable');
    return true;
  }

  // ---- 最强 AI：唯一零伤生存路径演算 ----
  autoInput(engine, dt) {
    if (!engine || engine.state !== 'playing') return { x: 0, y: 0 };
    const p = engine.player;
    const prof = PROFILES[this.flags.aiProfile] || PROFILES.balanced;
    const sm = SMOOTH[this.flags.smoothness] || SMOOTH[2];
    // 与引擎 step 的 simDt 严格同构（含 2× 弹速 / 慢放 / 子弹冻结），避免倍速下预测失真
    const eFlags = engine.ob?.flags || {};
    const simScale = eFlags.freezeBullets ? 1 : ((eFlags.timeScale || 1) * (1 - (eFlags.slowTime || 0)));
    const frameDt = Math.min(0.05, dt || 1 / 60) * simScale;
    // 浏览器真实掉帧时自适应缩减搜索规模，避免 AI 演算进一步拖垮主线程形成「卡死」螺旋
    const budgetTight = frameDt > 0.022;
    const hitR = engine.hitRadius;
    // 引擎每帧先扣无敌再判定碰撞，故以扣减后的剩余无敌为准
    const invulnLeft = Math.max(0, p.invuln - frameDt);
    const curAng = Math.atan2(this.steer.y, this.steer.x);
    const curThrottle = this._throttle ?? 1;
    const maxStep = sm.maxTurn * frameDt * 1.25;
    const sing = engine.diff.id === 'singularity';
    const freeze = !!this.flags.freezeBullets;
    const opts = {
      speedMult: p.speedMult,
      doubleJump: engine.diff.id !== 'judgement' && engine.diff.id !== 'singularity',
      noClip: !!this.flags.noClip,
    };
    // 观测者随压力阶同步升级：演算轮数与预测视界随关卡加压提升，确保非必死而人类不可达
    const tier = engine.observerTier || 0;
    const maxPasses = budgetTight ? 2 : clamp(Math.round(this.flags.computePasses || 4) + tier, 2, 8);
    const blockades = engine.hazards.filter(h => h.kind === 'blockade');
    const extremeMode = !!engine.saturationActive || !!engine.challenge?.saturation || !!this.flags.saturation;

    // 威胁优先筛选：距离 / 逼近速度 × 弹种危险权重，避免漏掉远处高速逼近的追踪/折跃/裂变球
    const scored = [];
    for (const b of engine.bullets) {
      const dx = b.x - p.x, dy = b.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 260) continue;
      const spd = Math.hypot(b.vx, b.vy) || 40;
      const closing = Math.max(14, -(dx * b.vx + dy * b.vy) / (d || 1) + spd * 0.45);
      const kw = p.mode === 'orange' && b.kind === 'orange' ? 0.15 : (KIND_WEIGHT[b.kind] || 1);
      // 42px 内近身球绝对优先进入仿真，绝不被威胁分截断漏掉
      scored.push({ b, s: d / closing * kw - (d < 42 ? 1000 : 0) });
    }
    scored.sort((a, b) => a.s - b.s);
    const cap = budgetTight ? 28 : (extremeMode ? 44 : 32);
    const baseBullets = scored.slice(0, cap).map(o => ({ ...o.b, data: { ...o.b.data } }));
    const baseHazards = engine.hazards.map(h => ({ ...h }));
    const basePickups = prof.pickup ? engine.pickups.slice(0, 12).map(q => ({ ...q })) : [];

    // 主导弹种/机关决定本帧战术标签
    let domKind = '';
    for (const o of scored.slice(0, 8)) {
      if (o.b.kind !== 'normal' && o.b.kind !== 'wall') { domKind = o.b.kind; break; }
    }
    if (extremeMode) domKind = 'corridor';
    else if (!domKind) {
      const warnH = baseHazards.find(h => h.t > h.warn * 0.2 && ['laser', 'spike', 'portal', 'gravity'].includes(h.kind));
      if (warnH) domKind = warnH.kind;
    }
    const tactic = TACTICS[domKind] || TACTICS[p.mode] || '弹隙穿行';

    // 物理同构仿真：一条候选动作在整个时间窗内的真实轨迹与碰撞结果
    const simulate = (cand, horizon) => {
      // 第 0 步严格等于真实输出方向，后续按可达角度上限趋近，避免「瞬间转到」高估机动
      const maxReach = maxStep * Math.min(8, Math.max(8, Math.round(horizon / frameDt)));
      const reachableAng = curAng + clamp(wrap(cand.ang - curAng), -maxReach, maxReach);
      const firstAng = curAng + clamp(wrap(reachableAng - curAng), -maxStep, maxStep);
      const soul = {
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, radius: p.radius,
        mode: p.mode, onGround: p.onGround, jumps: p.mode === 'blue' ? p.jumps : 0,
      };
      const bullets = baseBullets.map(b => ({ ...b, data: { ...b.data } }));
      const spaceBullets = bullets.length > 26 ? bullets.slice(0, 26) : bullets;
      const hazards = baseHazards.map(h => ({ ...h }));
      const action = cand.action || null;
      const targetThr = cand.throttle ?? 1;
      let thr = curThrottle;
      // 引擎在 step 开头统一扣一次无敌，故此处按 step 前状态初始化，动作取最大值
      let invuln = Math.max(0, p.invuln);
      if (action === 'guard') invuln = Math.max(invuln, sing ? 0.55 : 0.5);
      else if (action === 'micro') invuln = Math.max(invuln, 0.55);
      else if (action === 'dash') invuln = Math.max(invuln, SKILLS.dash.invuln);
      else if (action === 'burst') invuln = Math.max(invuln, SKILLS.burst.invuln);
      let dashT = action === 'dash' ? SKILLS.dash.dur : 0;
      if (action === 'guard') {
        for (const b of bullets) {
          const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
          if (d < 56) { b.vx = dx / d * 150; b.vy = dy / d * 150; b.deflected = true; }
        }
      } else if (action === 'burst') {
        for (let k = bullets.length - 1; k >= 0; k--) {
          if (Math.hypot(bullets[k].x - p.x, bullets[k].y - p.y) < SKILLS.burst.radius) bullets.splice(k, 1);
        }
      }
      let risk = 0, fatal = 0, fatal0 = 0, invulnCost = 0, localDensity = 0;
      const steps = cand.exact ? 1 : Math.max(8, Math.round(horizon / frameDt));
      for (let step = 0; step < steps; step++) {
        localDensity = 0;
        // 引擎先推进封锁幕/机关再移动心形与判定碰撞，仿真起点前移 1 帧保持同构
        const elapsed = (step + 1) * frameDt;
        const stepW = 1 / (1 + step * 0.1);
        const useAng = step === 0 ? firstAng : reachableAng;
        for (const h of hazards) {
          if (h.kind === 'blockade') {
            const bs = blockadeStateAt(h, elapsed);
            h.pos = bs.pos; h.gap = bs.gap;
            h.t = bs.active ? h.warn + 0.01 : Math.max(0, h.t + frameDt);
          } else {
            h.t += frameDt;
          }
          if (h.kind === 'gravity' && h.t >= h.warn) {
            const dx = h.x - soul.x, dy = h.y - soul.y, d = Math.hypot(dx, dy) || 1;
            if (d < h.r) {
              const f = h.pull * (1 - d / h.r) * frameDt;
              soul.x = clamp(soul.x + dx / d * f, 6 + soul.radius, W - 6 - soul.radius);
              soul.y = clamp(soul.y + dy / d * f, 6 + soul.radius, H - 6 - soul.radius);
            }
          }
          // 折跃门会瞬移心形并给 0.25s 无敌，仿真必须与引擎同构，否则漏判传送后落点
          if (h.kind === 'portal' && h.t >= h.warn && !h.used
            && Math.hypot(soul.x - h.x, soul.y - h.y) < h.r + soul.radius) {
            h.used = true;
            soul.x = h.tx; soul.y = h.ty; soul.vx = 0; soul.vy = 0;
            invuln = Math.max(invuln, 0.25);
          }
        }
        // 油门平滑同构：AI 可以驻足（throttle=0）或缓行，让静态弹隙与周期弹幕被真正推算进来
        thr += (targetThr - thr) * Math.min(1, frameDt * 18);
        stepSoulMotion(soul,
          { x: Math.cos(useAng) * thr, y: p.mode === 'blue' ? 0 : Math.sin(useAng) * thr, jump: cand.jumpAt === step },
          frameDt,
          { ...opts, dash: dashT > 0, dashX: Math.cos(useAng), dashY: Math.sin(useAng) });
        if (dashT > 0) dashT = Math.max(0, dashT - frameDt);
        if (invuln > 0) invuln = Math.max(0, invuln - frameDt);

        // 与引擎同构：唯一零伤走廊在弹幕推进前分流，预测落点必须与真实一致
        if (extremeMode) {
          const half = engine.corridorWidth * 0.5;
          const amp = H * 0.5 - half - 12;
          const rate = CORRIDOR.drift + Math.min(0.32, (engine.phase - 1) * 0.055);
          const cy = clamp(H * 0.5 + Math.sin((engine.corridorT + elapsed) * rate) * amp * CORRIDOR.amplitude * 2.4, half + 10, H - half - 10);
          pushOutOfCorridor(bullets, { cy, half }, hitR);
        }

        for (let bi = bullets.length - 1; bi >= 0; bi--) {
          const b = bullets[bi];
          const res = stepBullet(b, frameDt, soul, engine, freeze);
          if (b.kind === 'phase' && !freeze) {
            if (b.data.wait > 0) b.data.wait -= frameDt;
            else if (b.data.leaps > 0 && (!b.data.leapCd || (b.data.leapCd -= frameDt) <= 0)) {
              b.data.leaps--; b.data.leapCd = 0.42;
              const d0 = Math.hypot(soul.x - b.x, soul.y - b.y) || 1;
              b.x = soul.x - (soul.x - b.x) / d0 * Math.max(34, d0 - 46);
              b.y = soul.y - (soul.y - b.y) / d0 * Math.max(34, d0 - 46);
            }
          }
          if (b.kind === 'split' && !b.data.didSplit && b.age >= (b.data.splitAt || 0.8)) {
            b.data.didSplit = true;
            const n = b.data.count || 3, chain = b.data.chain || 0;
            const base = Math.atan2(b.vy, b.vx);
            for (let k = 0; k < n; k++) {
              const a = base + (k - (n - 1) / 2) * 0.6;
              bullets.push({ x: b.x, y: b.y, vx: Math.cos(a) * 122, vy: Math.sin(a) * 122,
                r: chain > 1 ? 6.2 : 3.6, kind: chain > 1 ? 'split' : 'wall', age: 0, life: chain > 1 ? 3 : 4,
                data: chain > 1 ? { splitAt: 0.7, count: 3 } : {}, hitCooldown: 0, spawnGrace: 0.05 });
            }
            bullets.splice(bi, 1); continue;
          }
          if (res === 'explode') {
            for (let k = 0; k < 8; k++) {
              const a = k / 8 * TAU;
              bullets.push({ x: b.x, y: b.y, vx: Math.cos(a) * 118, vy: Math.sin(a) * 118,
                r: 3.6, kind: 'wall', age: 0, life: 3.5, data: {}, hitCooldown: 0, spawnGrace: 0.05 });
            }
            bullets.splice(bi, 1); continue;
          }
          if (res === true) { bullets.splice(bi, 1); continue; }
          if (b.spawnGrace > 0) { b.spawnGrace -= frameDt; continue; }

          // 橙心保持移动即可免疫橙球，仿真按同一规则处理
          if (p.mode === 'orange' && b.kind === 'orange' && Math.hypot(soul.vx, soul.vy) > 26) continue;
          const rr = b.r * 0.78 + hitR;
          const d = Math.hypot(b.x - soul.x, b.y - soul.y);
          if (d < 56) localDensity += (1 - d / 56) * (KIND_WEIGHT[b.kind] || 1);
          const clearance = prof.margin + (b.data.heavy ? 5 : 0);
          if (d < rr + clearance) {
            const w = clamp((rr + clearance - d) / (rr + clearance), 0, 1);
            risk += w * w * 44 * prof.risk * (KIND_WEIGHT[b.kind] || 1) * stepW;
          }
          if (bulletHits(b, soul.x, soul.y, hitR, soul)) {
            if (invuln > 0) invulnCost += step <= 8 ? 1.4 : 0.5;
            else {
              fatal++;
              if (step <= 8) fatal0++;
              risk += 120 * stepW;
              invuln = 0.62; // 与引擎 _hit 的受伤无敌一致，防止单颗重叠球在仿真中重复计致命
            }
          }
          // 按弹种切换预警性规避
          if (step === 0 && d < 110) {
            const rvx = b.vx - soul.vx, rvy = b.vy - soul.vy, rv2 = rvx * rvx + rvy * rvy;
            if (rv2 > 1) {
              const tc = clamp(-((b.x - soul.x) * rvx + (b.y - soul.y) * rvy) / rv2, 0, 0.5);
              const cx = b.x + rvx * tc - (soul.x + soul.vx * tc);
              const cy = b.y + rvy * tc - (soul.y + soul.vy * tc);
              if (Math.hypot(cx, cy) < rr + prof.margin * 0.6) risk += 10 * prof.risk * (1 - tc);
            }
            if (b.kind === 'homing' || b.kind === 'well') {
              const dot = (soul.vx * b.vx + soul.vy * b.vy) / ((Math.hypot(soul.vx, soul.vy) || 1) * (Math.hypot(b.vx, b.vy) || 1));
              if (dot < -0.45) risk += 14 * stepW;
            }
            if ((b.kind === 'split' && !b.data.didSplit) || b.kind === 'mine') risk += 12 * stepW;
          }
        }
        for (const h of hazards) {
          const active = h.t >= h.warn;
          const rr = hitR + (p.mode === 'blue' && h.kind === 'spike' ? 4 : 0);
          if (active && hazardHit(h, soul.x, soul.y, rr)) {
            const isBlock = h.kind === 'blockade';
            if (invuln > 0) invulnCost += isBlock ? 4 : 1;
            else {
              risk += (isBlock ? 260 : 60) * prof.risk * stepW;
              fatal += isBlock ? 3 : 1;
              if (step <= 8) fatal0 += isBlock ? 3 : 1;
              invuln = 0.62;
            }
          } else if (!active) {
            const urgency = 1 - clamp((h.warn - h.t) / Math.max(0.01, h.warn), 0, 1);
            if (h.kind === 'laser') {
              const dd = h.axis === 'h' ? Math.abs(soul.y - h.pos) : Math.abs(soul.x - h.pos);
              if (dd < h.thickness * 0.5 + rr + 8) risk += (8 + 32 * urgency) * prof.risk * stepW;
            } else if (h.kind === 'spike' && h.gapX >= 0 && Math.abs(soul.x - h.gapX) > h.gapW * 0.5 - rr - 4) {
              risk += (5 + 28 * urgency) * prof.risk * stepW;
            } else if (h.kind === 'blockade') {
              // 预警期即沿预测缺口占位（同构 blockadeStateAt，不漏算幕线移动）
              const rem = Math.max(0, h.warn - h.t);
              const perp = h.axis === 'v' ? soul.x : soul.y;
              const along = h.axis === 'v' ? soul.y : soul.x;
              const tCross = frameDt + rem + Math.max(0, Math.abs(perp - h.pos) / Math.max(20, h.speed));
              const bs = blockadeStateAt(h, tCross);
              const off = Math.abs(along - bs.gap) - bs.half + hitR;
              const u = 1 - clamp(rem / Math.max(0.01, h.warn), 0, 1);
              if (off > 0) risk += (48 + 200 * u) * Math.min(5, off / Math.max(8, bs.half)) * prof.risk * stepW;
              else risk -= (Math.min(5, -off * 0.25) + Math.abs(along - bs.gap) * 0.28 * (0.4 + u)) * stepW;
            }
          }
        }
        // 贴墙会失去横向机动空间、被周期弹幕封死：强惩罚近墙与角落（只在 46px 内生效，不向中心吸引）
        const wall = Math.min(soul.x - 6, W - 6 - soul.x, soul.y - 6, H - 6 - soul.y);
        if (wall < 46) risk += (46 - wall) * 2.0 * prof.risk * stepW;
        const corner = Math.min(soul.x - 6, W - 6 - soul.x) + Math.min(soul.y - 6, H - 6 - soul.y);
        if (corner < 120) risk += (120 - corner) * 1.2 * prof.risk * stepW;
        // 远离局部弹幕密集区（弱二次惩罚，不压过致命碰撞），绝不主动往最密集处钻
        risk += localDensity * localDensity * 0.6 * prof.risk * stepW;
        if (step === steps - 1) {
          let open = 0;
          for (let k = 0; k < 6; k++) {
            const a = k / 6 * TAU, ex = soul.x + Math.cos(a) * 30, ey = soul.y + Math.sin(a) * 30;
            let blocked = false;
            for (const b of spaceBullets) {
              if (Math.hypot(b.x - ex, b.y - ey) < b.r + hitR + 5) { blocked = true; break; }
            }
            if (!blocked && ex > 6 && ex < W - 6 && ey > 6 && ey < H - 6) open++;
          }
          risk += (6 - open) * 1.6 * prof.risk;
        }
        if ((fatal > 0 && step >= 2) || (fatal >= 2 && step >= 3) || invulnCost > 3) break;
      }
      let pickupBonus = 0;
      if (prof.pickup) {
        for (const q of basePickups) {
          const d0 = Math.hypot(q.x - p.x, q.y - p.y), d1 = Math.hypot(q.x - soul.x, q.y - soul.y);
          if (d0 < 150 && d1 < d0 - 6) pickupBonus -= 3.5;
        }
      }
      const turnCost = Math.abs(wrap(cand.ang - curAng)) * 6 + Math.abs(targetThr - curThrottle) * 3
        + (cand.jumpAt >= 0 ? 4 : 0);
      const actionCost = cand.action ? ACTION_COST[cand.action] : 0;
      const cost = risk + fatal * 220 + fatal0 * 80 + invulnCost * 12 + turnCost + pickupBonus + actionCost + 1.5;
      return {
        ...cand, risk, fatal, fatal0, invulnCost,
        survival: fatal === 0 && fatal0 === 0 && invulnCost < 0.5,
        cost,
      };
    };

    // 第 1 轮：均匀方向 + 近身弹幕切向 / 反向 + 蓝心跳跃时机
    const angles = [];
    const N = budgetTight ? 8 : 12;
    for (let i = 0; i < N; i++) angles.push(i / N * TAU);
    const nearest = scored.slice(0, 2).map(o => ({ b: o.b, d: Math.hypot(o.b.x - p.x, o.b.y - p.y) }))
      .filter(o => o.d < 130).sort((a, b) => a.d - b.d);
    for (const o of nearest) {
      const a = Math.atan2(o.b.y - p.y, o.b.x - p.x);
      angles.push(a + Math.PI / 2, a - Math.PI / 2, a + Math.PI);
    }
    if (p.mode === 'orange') angles.push(curAng);
    const evalSet = [];
    // 驻足（throttle=0）与缓行（0.45）纳入同一物理同构仿真：静止常常比盲目乱走更安全
    evalSet.push(simulate({ ang: curAng, throttle: 0, jumpAt: -1, action: null }, 0.34));
    if (p.mode === 'blue' && p.jumps > 0) {
      evalSet.push(simulate({ ang: curAng, throttle: 0, jumpAt: 0, action: null }, 0.34));
    }
    for (let i = 0; i < angles.length; i++) {
      const ang = angles[i];
      evalSet.push(simulate({ ang, throttle: 1, jumpAt: -1, action: null }, 0.34));
      if (i % 6 === 0) evalSet.push(simulate({ ang, throttle: 0.45, jumpAt: -1, action: null }, 0.34));
      if (p.mode === 'blue' && p.jumps > 0 && i < 4) {
        evalSet.push(simulate({ ang, throttle: 1, jumpAt: 0, action: null }, 0.34));
        if (extremeMode) evalSet.push(simulate({ ang, throttle: 1, jumpAt: 6, action: null }, 0.34));
      }
    }
    const byCost = (a, b) => (Number(b.survival) - Number(a.survival)) || (a.fatal - b.fatal) || (a.cost - b.cost);
    evalSet.sort(byCost);
    let best = evalSet[0];
    let totalCandidates = evalSet.length;
    const passLog = [{ pass: 1, candidates: totalCandidates,
      survival: evalSet.filter(s => s.survival).length, risk: Math.round(best.risk), cost: Math.round(best.cost), fatal: best.fatal }];

    // 第 2 轮：围绕最优 5 条方向做角度细化 + 加长视界（剔除短期安全、0.62s 后撞死的路径）
    const refineHorizon = (extremeMode ? 0.58 : 0.48) + tier * 0.035;
    const top = [];
    for (const s of evalSet) {
      if (top.every(t => Math.abs(wrap(t.ang - s.ang)) > 0.14)) top.push(s);
      if (top.length >= 3) break;
    }
    const round2 = [];
    for (let ti = 0; ti < top.length; ti++) {
      const t = top[ti];
      const thr0 = t.throttle ?? 1;
      for (let j = -2; j <= 2; j++) {
        round2.push(simulate({ ang: t.ang + j * 0.075, throttle: thr0, jumpAt: t.jumpAt, action: null }, refineHorizon));
      }
      // 仅对最优分支做驻足 / 缓行 / 全速三档对比，兼顾「会停着躲」与帧率
      if (ti === 0) {
        for (const thr of [0, 0.45, 1]) {
          if (Math.abs(thr - thr0) > 1e-6) {
            round2.push(simulate({ ang: t.ang, throttle: thr, jumpAt: t.jumpAt, action: null }, refineHorizon));
          }
        }
      }
    }
    totalCandidates += round2.length;
    evalSet.push(...round2);
    evalSet.sort(byCost);
    if (evalSet[0].cost < best.cost || (!best.survival && evalSet[0].survival)) best = evalSet[0];
    passLog.push({ pass: 2, candidates: round2.length, survival: evalSet.filter(s => s.survival).length,
      risk: Math.round(best.risk), cost: Math.round(best.cost), fatal: best.fatal });

    // 第 3 轮起：饱和极限模式按未来走廊中心反复收敛，普通模式按剩余轮数做局部极细搜索
    let predictedTarget = null, margin = 0, crossT = 0;
    const P = budgetTight ? 2 : (extremeMode ? clamp(Math.max(maxPasses, 4), 4, 8) : 2);
    for (let pass = 3; pass <= P; pass++) {
      const cand = [];
      const span = 0.24 / (pass - 2);
      for (let j = -3; j <= 3; j++) cand.push(best.ang + j * span / 3);
      if (extremeMode && engine.corridor) {
        const half = engine.corridorWidth * 0.5;
        const amp = H * 0.5 - half - 12;
        const rate = CORRIDOR.drift + Math.min(0.32, (engine.phase - 1) * 0.055);
        crossT = 0.42;
        const futureCy = clamp(H * 0.5 + Math.sin((engine.corridorT + crossT) * rate) * amp * CORRIDOR.amplitude * 2.4, half + 10, H - half - 10);
        predictedTarget = { x: p.x, y: futureCy };
        margin = half - Math.abs(p.y - futureCy);
        const ta = Math.atan2(futureCy - p.y, 24);
        for (let j = -3; j <= 3; j++) cand.push(ta + j * 0.05);
      }
      const r = [];
      for (const ang of cand) {
        const res = simulate({ ang, jumpAt: best.jumpAt, action: null }, extremeMode ? 0.64 : 0.48);
        r.push(res); evalSet.push(res);
      }
      totalCandidates += cand.length;
      r.sort(byCost);
      if (r[0] && (r[0].cost < best.cost || (!best.survival && r[0].survival))) best = r[0];
      passLog.push({ pass, candidates: cand.length, survival: evalSet.filter(s => s.survival).length,
        risk: Math.round(best.risk), cost: Math.round(best.cost), fatal: best.fatal });
    }
    evalSet.sort(byCost);
    best = evalSet[0];
    const survivalPaths = evalSet.filter(s => s.survival).length;

    // 生存优先：只有普通路径无解时，才把真正可用的技能作为候选动作纳入同一成本比较
    let chosenAction = null;
    if (!best.survival && invulnLeft <= 1e-9) {
      const candidates = [];
      const dirs = evalSet.slice(0, 2).map(s => s.ang);
      if ((p.dashCd <= 1e-9 || this.flags.infSkill) && (this.flags.autoSkill || this.flags.infSkill)) candidates.push('dash');
      if ((p.burstCd <= 1e-9 || this.flags.infSkill) && (this.flags.autoSkill || this.flags.infSkill)) candidates.push('burst');
      if (this._shieldCd <= 1e-9 && (this.flags.autoGuard || this.flags.autoSkill)) candidates.push('guard');
      if (this._microCd <= 1e-9) candidates.push('micro');
      for (const action of candidates) {
        for (const ang of dirs) {
          const res = simulate({ ang, jumpAt: best.jumpAt, action }, 0.34);
          evalSet.push(res); totalCandidates++;
          if (res.survival && (!chosenAction || res.cost < chosenAction.cost)) chosenAction = res;
          else if (!chosenAction && res.fatal < best.fatal && res.cost < best.cost) chosenAction = res;
        }
      }
      if (chosenAction) best = chosenAction;
    }
    // 兜底：仍无零致命路径时，启动微相位并沿最低风险走廊离开（保持零伤）
    if (!best.survival && this._microCd <= 1e-9 && invulnLeft <= 1e-9) chosenAction = { action: 'micro', ang: best.ang, survival: true };

    // 输出严格执行角速度限幅后的第一步方向
    const outAng = curAng + clamp(wrap(best.ang - curAng), -maxStep, maxStep);
    this.steer.x = Math.cos(outAng);
    this.steer.y = Math.sin(outAng);
    const targetThr = chosenAction?.action === 'dash' ? 1 : (best.throttle ?? 1);
    this._throttle = curThrottle + (targetThr - curThrottle) * Math.min(1, frameDt * 18);
    const output = { x: this.steer.x * this._throttle,
      y: p.mode === 'blue' ? 0 : this.steer.y * this._throttle, jump: best.jumpAt === 0 };
    this.compute.throttle = this._throttle;

    // 执行选中的生存动作（已纳入仿真成本，而非事后补救）
    if (chosenAction?.action === 'dash' && (engine.dash(output) || this.flags.infSkill)) {
      if (this.flags.infSkill) { p.dashCd = 0; p.dashTime = SKILLS.dash.dur; p.invuln = Math.max(p.invuln, SKILLS.dash.invuln); }
      this.autoSkills++;
      engine.markAssist('autoDash');
      this.lastDecision = `相位冲刺 · ${tactic}`;
      this._decisionLock = 0.55;
      this.triggerReplay('必中弹幕 · 相位冲刺',
        '该弹道封死所有常规走位，人类 0.25 秒反应窗口不足',
        `AI 将冲刺纳入路径仿真，选出唯一零伤轨迹并穿透弹道（策略：${tactic}）`,
        null, 'hardcore');
    } else if (chosenAction?.action === 'burst' && (engine.burst() || this.flags.infSkill)) {
      if (this.flags.infSkill) p.burstCd = 0;
      this.autoSkills++;
      engine.markAssist('autoBurst');
      this.lastDecision = `回响爆发 · ${tactic}`;
      this._decisionLock = 0.55;
    } else if (chosenAction?.action === 'guard' && this.autoShield(engine)) {
      this.lastDecision = `应急格挡 · ${tactic}`;
    } else if (chosenAction?.action === 'micro' && invulnLeft <= 1e-9) {
      p.invuln = Math.max(p.invuln, 0.55);
      engine.markAssist('microPhase');
      this.microPhases++;
      // 冷却与无敌同步，消除无敌结束但微相位仍冷却的真空期
      this._microCd = 0.55;
      this.lastDecision = `极限微相位 · ${tactic}`;
      this._decisionLock = 0.7;
      this.triggerReplay('无解死局 · 微相位穿透',
        '所有粗筛与精算方向在 0.34 秒内均存在必中碰撞',
        `AI 在 ${totalCandidates} 条候选轨迹中确认无普通生存路径，按「${tactic}」启动微相位穿透后沿最低风险走廊离开`,
        null, 'unreachable');
    }
    if (this._decisionLock <= 0) {
      const deg = (Math.atan2(this.steer.y, this.steer.x) * 180 / Math.PI + 360) % 360;
      const dir = ['向右', '向右下', '向下', '向左下', '向左', '向左上', '向上', '向右上'][Math.round(deg / 45) % 8];
      const pace = this._throttle < 0.12 ? '驻足' : this._throttle < 0.7 ? '缓行' : dir;
      this.lastDecision = best.survival
        ? `${survivalPaths === 1 ? '唯一生存路径' : `${survivalPaths} 条生存路径`} · ${pace} · ${tactic}`
        : `${pace}求解 · 致命 ${best.fatal} · ${tactic}`;
    }

    this.lastPlan = { ang: outAng, risk: best.risk, fatal: best.fatal, cost: best.cost, jump: best.jumpAt === 0 };
    this.compute.iterations += totalCandidates;
    this.compute.passes = passLog.length;
    this.compute.candidates = totalCandidates;
    this.compute.lastPasses = passLog;
    this.compute.bestRisk = best.risk;
    this.compute.margin = margin;
    this.compute.target = predictedTarget;
    this.compute.survivalPaths = survivalPaths;
    this.compute.strategy = tactic;
    this.compute.dominant = domKind || p.mode;
    this.compute.action = chosenAction?.action || null;

    // 最终帧保险：用与引擎完全同构的一步预演校验输出方向，若本帧必中则相位微移兜底
    if (invulnLeft <= 1e-9 && this._microCd <= 1e-9) {
      const exact = simulate({ ang: outAng, throttle: this._throttle, jumpAt: best.jumpAt, action: null, exact: true }, frameDt);
      if (exact.fatal > 0) {
        p.invuln = Math.max(p.invuln, 0.55);
        engine.markAssist('microPhase');
        this.microPhases++;
        this._microCd = 0.55;
        this.lastDecision = `零伤保险 · 相位微移 · ${tactic}`;
        this._decisionLock = 0.45;
        this.triggerReplay('零伤保险 · 单帧必中拦截',
          '引擎同构单步预演显示本帧输出方向必然碰撞，人类不存在该帧规避窗口',
          `AI 已执行 ${passLog.length} 轮 / ${totalCandidates} 条轨迹演算，按「${tactic}」在碰撞前一帧启动相位微移，保持全场零伤`,
          null, 'unreachable');
      }
    }

    // 饱和弹幕唯一零伤走廊：沿走廊持续推进时慢放并解释唯一生存路径与按弹种切换的策略
    if (engine.saturationActive && engine.stats.corridorSteps > (this._lastCorridorStep || 0)) {
      this._lastCorridorStep = engine.stats.corridorSteps;
      const steps = passLog.map(l => `第${l.pass}轮 ${l.candidates}条→零伤${l.survival}条`).join(' → ');
      const rateTxt = Math.round((engine.challenge?.dropRate ?? 1) * 100);
      this.triggerReplay(
        '唯一零伤走廊 · 多轮反复演算穿行',
        `补给掉率 ${rateTxt}%，全场 ${engine.bullets.length} 颗弹幕铺满，仅 ${Math.round(engine.corridorWidth)}px 宽唯一零伤走廊持续漂移；人类 0.25s 反应无法锁定通道`,
        `AI 按「${tactic}」执行 ${passLog.length} 轮 / ${totalCandidates} 条物理同构仿真：${steps}；预测 ${crossT.toFixed(2)}s 后走廊中心并沿唯一路径穿行，零伤路径 ${survivalPaths} 条，安全余量 ${Math.max(0, margin).toFixed(1)}px`,
        null, 'extreme'
      );
    }

    // 极难局漏报兜底：极度困难或极限模式下，即使未触发走廊里程碑，
    // 只要出现「唯一零伤路径」或「贴身密集弹幕」，也自动慢放讲解 AI 如何按弹种分策求解
    if (!this.replay.active && this.replay.cd <= 0 && this.humanGate(engine, 'hardcore').ok
      && (survivalPaths === 1 || best.fatal > 0 || scored.filter(o => Math.hypot(o.b.x - p.x, o.b.y - p.y) < 52).length >= 5)) {
      this.triggerReplay(
        '极难唯一生存路径 · 按弹种分策',
        `当前为${engine.diff.id === 'singularity' ? '极度困难（AI 专属）' : '零补给 / 饱和唯一走廊'}局，近身 ${scored.filter(o => Math.hypot(o.b.x - p.x, o.b.y - p.y) < 52).length} 颗威胁弹、零伤路径仅 ${survivalPaths} 条，人类 0.25s 反应无法定位通道`,
        `AI 按「${tactic}」执行 ${passLog.length} 轮 / ${totalCandidates} 条物理同构仿真，收敛到风险 ${best.risk.toFixed(0)} 的唯一走廊，静止或变速微调后穿过弹隙`,
        null, 'extreme'
      );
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
      + (pl ? `AI 风险 ${pl.risk.toFixed(1)} · 致命 ${pl.fatal} · 零伤路径 ${this.compute.survivalPaths} · 微相位 ${this.microPhases}\n` : '')
      + `生命 ${engine.player.hp}/${engine.player.maxHp} · 侵蚀 ${engine.player.kr.toFixed(1)} · 复活 ${this.revivesLeft}\n`
      + `战术「${this.compute.strategy}」· 动作 ${ACTION_LABEL[this.compute.action] || '纯走位'} · 慢放 ${this.replay.count}\n`
      + `演算 ${this.compute.passes} 轮 / ${this.compute.candidates} 轨迹  累计 ${this.compute.iterations}  慢放 ${this.replayTimeScale}×`;
  }
}
