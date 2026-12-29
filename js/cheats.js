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
function dist2sq(x, y) { return x * x + y * y; }

// 预测封锁幕在未来 tt 秒时的幕线位置与唯一缺口中心（与引擎推进规则一致）
export function blockadeStateAt(h, tt) {
  const activeNow = h.t >= h.warn;
  const remWarn = activeNow ? 0 : Math.max(0, h.warn - h.t);
  const gs = h.gapSpeed * (activeNow ? 1 : 0.35);
  const gap = h.gap + h.gapDir * gs * (remWarn * 0.35 + Math.max(0, tt - remWarn));
  const pos = h.pos + (activeNow ? h.dir * h.speed * tt : h.dir * h.speed * Math.max(0, tt - remWarn));
  const active = activeNow || tt >= remWarn;
  return { pos, gap, active, half: Math.max(6, h.gapWidth / 2 - 14 * 0.35) };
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

// 一键场景预设（界面文案全部使用通俗中文）
export const OBSERVER_PRESETS = {
  sightseeing: { name: '无敌观光', desc: '自动游玩 + 无敌 + 自动拾取 + 丝滑走位' },
  farming:     { name: '爽快刷尘', desc: '自动游玩 + 20× 伤害 + 4× 攻速 + 4× 速度' },
  stress:      { name: '极限压测', desc: '主动 AI + 8× 速度 + 调试信息' },
  cinematic:   { name: '电影镜头', desc: '敌人减速 + 丝滑 AI + 无敌' },
  spectacle:   { name: 'AI 观赏', desc: '纯 AI 极限走位 + 轨迹预测 + 危险热区 + 中文解说（慢放默认关闭，可手动开启）' },
  limit:       { name: 'AI 极限演算', desc: '零补给 + 唯一突破点 + 6 轮反复演算（慢放默认关闭，可手动开启）' },
  reset:       { name: '全部关闭', desc: '关闭全部辅助能力' },
};

// 辅助标记的用户可读名称
export const FLAG_LABELS = {
  god: '无敌', infDodge: '无限闪避', autoPilot: '自动游玩', autoUlt: '自动大招',
  telemetry: '调试信息', magnet: '自动拾取', critForce: '必暴击',
  timeFreeze: '敌人减速', shieldLoop: '无限护盾', microPhase: '极限闪避辅助',
  pathViz: '轨迹预测', dangerViz: '危险热区', showDecision: '决策解说',
  slowMo: '观赏慢放', autoRevive: '相位复活', perfectGuard: '自动格挡', autoReplay: '慢动作讲解（可选）',
  limitMode: 'AI 极限演算', chokeMode: '唯一突破点',
};

// 自定义模式：可反复调参，轨迹/热区/解说/慢放全部可单独开关
export const CUSTOM_MODES = {
  bridge: { name: '零补给 · 独木桥', desc: '掉率 4% · 44px 唯一缺口 · 4 轮演算',
    cfg: { dropRate: 0.04, choke: true, chokeGap: 44, computePasses: 4, replayScale: 0.22, replayDur: 2.4,
      pathViz: true, dangerViz: true, showDecision: true, autoReplay: false } },
  limit: { name: 'AI 极限演算', desc: '掉率 0% · 36px 窄缺口 · 6 轮演算（慢放可选）',
    cfg: { dropRate: 0, choke: true, chokeGap: 36, computePasses: 6, replayScale: 0.18, replayDur: 3.2,
      pathViz: true, dangerViz: true, showDecision: true, autoReplay: false } },
  pure: { name: '纯享 · 无轨迹', desc: '唯一突破点，不显示轨迹与热区，慢放可选',
    cfg: { dropRate: 0.04, choke: true, chokeGap: 44, computePasses: 4, replayScale: 0.22, replayDur: 2.4,
      pathViz: false, dangerViz: false, showDecision: true, autoReplay: false } },
  speedrun: { name: '极速演算', desc: '4× 战斗倍速，看高速下 AI 如何穿点',
    cfg: { dropRate: 0.04, choke: true, chokeGap: 44, computePasses: 6, replayScale: 0.18, replayDur: 3.2,
      speed: 4, pathViz: true, dangerViz: true, showDecision: true, autoReplay: false } },
};

export class ObserverProtocol {
  constructor({ onUnlock = () => {}, onToast = () => {} } = {}) {
    this.onUnlock = onUnlock;
    this.onToast = onToast;
    this.unlocked = false;
    // 仅当本会话主动启用极限/自定义规则时为真；刷新后恢复的参数不会污染正常游玩
    this._challengeArmed = false;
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
      pathViz: false,
      dangerViz: false,
      showDecision: false,
      slowMo: false,
      autoRevive: false,
      perfectGuard: false,
      autoReplay: false,
      // 自定义模式参数：轨迹/热区/解说由用户自由开关，慢放保持在流畅区间
      computePasses: 4,
      replayScale: 0.22,
      replayDur: 2.4,
      dropRate: 1,
      choke: false,
      chokeGap: 44,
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
    this.microPhases = 0;
    this.smoothnessMetric = 1;
    this.metrics = { turnDeg: 0, throttle: 0.6, jitter: 0, trail: 0 };
    this.predicted = [];
    this.revivesLeft = 3;
    this.replay = { active: false, t: 0, dur: 2.4, cd: 0, title: '', why: '', how: '', count: 0, suppressed: 0 };
    this.compute = { iterations: 0, passes: 0, candidates: 0, lastPasses: [], bestRisk: 0, margin: 0, target: null, totalMs: 0 };
    this._lastBlockadePassed = 0;
    this.lastDecision = '待命';
    this._perfectGuardCd = 0;
    this._baseEngine = null;
    this._baseChallenge = null;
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
      pathViz: false, dangerViz: false, showDecision: false, slowMo: false,
      autoRevive: false, perfectGuard: false, autoReplay: false,
      computePasses: 4, replayScale: 0.22, replayDur: 2.4, dropRate: 1, choke: false, chokeGap: 44,
      dmgMult: 1, fireRate: 1, speed: 1, aiProfile: 'balanced', smoothness: 2,
    };
    this._challengeArmed = false;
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
    if (key === 'choke' && value === true) this._challengeArmed = true;
    if (key === 'choke' && value === false && (this.flags.dropRate ?? 1) >= 1) this._challengeArmed = false;
    if (value && !['telemetry', 'speed', 'aiProfile', 'smoothness', 'pathViz', 'dangerViz', 'showDecision'].includes(key)
      && !(key === 'dmgMult' || key === 'fireRate') && !this.activeFlags.includes(key)) {
      this.activeFlags.push(key);
    }
  }

  resetRunFlags() {
    this._activeFlags = [];
    this.autoPicks = 0;
    this.microPhases = 0;
    this._microCd = 0;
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
    this.revivesLeft = 3;
    this.replay = { active: false, t: 0, dur: 2.4, cd: 0, title: '', why: '', how: '', count: 0, suppressed: 0 };
    this.compute = { iterations: 0, passes: 0, candidates: 0, lastPasses: [], bestRisk: 0, margin: 0, target: null, totalMs: 0 };
    this._lastBlockadePassed = 0;
    this.lastDecision = '待命';
    this._perfectGuardCd = 0;
    this._baseEngine = null;
    this._baseChallenge = null;
  }

  // 一键预设
  applyPreset(name) {
    const base = {
      god: false, infDodge: false, autoPilot: false, autoUlt: false, telemetry: false,
      magnet: false, critForce: false, timeFreeze: false, shieldLoop: false,
      pathViz: false, dangerViz: false, showDecision: false, slowMo: false,
      autoRevive: false, perfectGuard: false, autoReplay: false,
      computePasses: 4, replayScale: 0.22, replayDur: 2.4, dropRate: 1, choke: false, chokeGap: 44,
      dmgMult: 1, fireRate: 1, speed: 1, aiProfile: 'balanced', smoothness: 2,
    };
    const cfg = {
      sightseeing: { god: true, autoPilot: true, autoUlt: true, magnet: true, smoothness: 4, aiProfile: 'cautious', speed: 1 },
      farming: { god: true, autoPilot: true, autoUlt: true, magnet: true, critForce: true, shieldLoop: true, dmgMult: 20, fireRate: 4, speed: 4, smoothness: 3, aiProfile: 'harvest' },
      stress: { god: false, autoPilot: true, telemetry: true, dmgMult: 1, fireRate: 1, speed: 8, smoothness: 1, aiProfile: 'aggressive' },
      cinematic: { god: true, autoPilot: true, timeFreeze: true, smoothness: 4, aiProfile: 'balanced', speed: 1 },
      spectacle: { autoPilot: true, autoUlt: true, pathViz: true, dangerViz: true, showDecision: true,
        autoReplay: false, telemetry: true, smoothness: 3, aiProfile: 'cautious', speed: 1 },
      limit: { autoPilot: true, autoUlt: true, pathViz: true, dangerViz: true, showDecision: true,
        autoReplay: false, telemetry: true, smoothness: 3, aiProfile: 'cautious', speed: 1,
        dropRate: 0, choke: true, chokeGap: 36, computePasses: 6, replayScale: 0.18, replayDur: 3.2 },
      reset: {},
    }[name];
    if (!cfg) return '未知预设';
    Object.assign(this.flags, base, cfg);
    this._challengeArmed = (cfg.dropRate !== undefined && cfg.dropRate < 1) || cfg.choke === true;
    return `已套用「${OBSERVER_PRESETS[name].name}」预设`;
  }

  // 自定义模式：套用参数并写入本地配置，刷新后仍在
  applyCustomMode(name) {
    const m = CUSTOM_MODES[name];
    if (!m) return '未知自定义模式';
    Object.assign(this.flags, m.cfg);
    this._challengeArmed = true;
    this.setFlag('autoPilot', true);
    this.setFlag('autoUlt', true);
    try { localStorage.setItem('starfall_custom_mode_v1', JSON.stringify({ name, cfg: m.cfg })); } catch { /* ignore */ }
    return `已切换「${m.name}」`;
  }
  setCustomFlag(key, value) {
    if (!(key in this.flags)) return;
    this.flags[key] = value;
    if ((key === 'dropRate' && Number(value) < 1) || (key === 'choke' && value === true)) this._challengeArmed = true;
    if (key === 'dropRate' && Number(value) >= 1 && !this.flags.choke) this._challengeArmed = false;
    try {
      const raw = JSON.parse(localStorage.getItem('starfall_custom_mode_v1') || '{}');
      raw.cfg = { ...(raw.cfg || {}), [key]: value, name: '自定义' };
      localStorage.setItem('starfall_custom_mode_v1', JSON.stringify(raw));
    } catch { /* ignore */ }
  }
  loadCustom() {
    try {
      const raw = JSON.parse(localStorage.getItem('starfall_custom_mode_v1') || 'null');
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

  // 一键自动游玩：同时开关自动走位与自动大招，避免用户再找第二项
  setAutoPilot(on) {
    this.setFlag('autoPilot', !!on);
    this.setFlag('autoUlt', !!on);
    return on ? '自动游玩已开启（含自动选卡与自动大招，慢放默认关闭）' : '自动游玩已关闭';
  }

  // 人类不可达闸门：普通难度的常规闪避人类也能做到，只有极难/极限窄缺口/零补给/物理无解才慢放
  humanGate(engine = this._engine, level = 'hardcore') {
    const ch = engine?.challenge || {};
    const singularity = engine?.difficulty === 'singularity';
    const gap = ch.chokeGap ?? this.flags.chokeGap ?? 44;
    const narrow = !!ch.choke && gap <= 44;
    const scarce = (ch.dropRate ?? this.flags.dropRate ?? 1) <= 0.04;
    if (singularity || narrow || scarce) return { ok: true, grade: 'extreme' };
    return { ok: false, grade: 'normal' };
  }

  // 人类躲不掉的极限瞬间：自动慢动作回放，并说明 AI 靠什么机制通过
  triggerReplay(title, why, how, dur = null, level = 'hardcore') {
    if (!this.flags.autoReplay || this.replay.cd > 0) return false;
    if (!this.humanGate(this._engine, level).ok) { this.replay.suppressed++; return false; }
    const d = dur ?? clamp(Number(this.flags.replayDur) || 2.4, 1.2, 6);
    Object.assign(this.replay, { active: true, t: 0, dur: d, cd: Math.max(2.0, d * 0.85), title, why, how });
    this.replay.count++;
    this.onToast(`◉ ${title} · ${this.replayTimeScale}× 慢动作讲解`);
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

  // 自动游玩遇到星环商船时自行挑选性价比最高的一项并离场，避免托管卡在商店
  autoShop(engine) {
    if (!engine || engine.state !== 'shop' || !engine.shopChoices.length) return false;
    const best = this.previewChoice(engine);
    if (best >= 0) engine.buyShop(best);
    if (engine.state === 'shop') engine.closeShop();
    engine.markAssist('autoShop');
    return true;
  }

  // 每步注入引擎：所有生效能力都会为本局打上永久辅助标记
  syncEngine(engine, dt) {
    if (!engine) return;
    this._engine = engine;
    engine.observer = this;
    // 自定义/极限模式下把道具掉率与唯一突破点规则实时同步给引擎
    if (engine.challenge) {
      // 快照本局引擎基线，保证退出极限模式后掉率与封锁可逆（此前 Math.min 单向锁死）
      if (this._baseEngine !== engine || !this._baseChallenge) {
        this._baseEngine = engine;
        this._baseChallenge = { ...engine.challenge };
      }
      const base = this._baseChallenge;
      const dr = clamp(Number(this.flags.dropRate ?? 1), 0, 1);
      engine.challenge.dropRate = Math.min(base.dropRate ?? 1, dr);
      engine.challenge.choke = !!(base.choke || this.flags.choke);
      engine.challenge.chokeGap = this.flags.choke
        ? clamp(Number(this.flags.chokeGap ?? base.chokeGap ?? 44), 28, 140)
        : (base.chokeGap ?? 44);
    }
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
    // 极度困难为 AI 专属观赏难度：AI 启用观测者极限协议（3× 输出，不无敌、不冻结），
    // 让 AI 能在极限弹幕下推进星王进度并真正完成整局，而人类仍面对全部伤害与密度。
    const singularityAI = engine.difficulty === 'singularity' && this.flags.autoPilot;
    engine.cheatDamageMult = singularityAI ? Math.max(this.flags.dmgMult, 3) : this.flags.dmgMult;
    if (singularityAI) engine.markAssist('singularityProtocol');
    engine.cheatHaste = (this.flags.fireRate - 1) * 0.5;
    engine.cheatCrit = this.flags.critForce ? 1 : 0;
    engine.cheatCritDmg = this.flags.critForce ? 1.5 : 1;
    engine.cheatShieldReflect = !!this.flags.shieldLoop;
    engine.cheatMagnet = this.flags.magnet ? 48 : 0;
    engine.enemyTimeScale = this.flags.timeFreeze ? 0.12 : 1;
    // 完美闪避反击是手动操作的奖励，自动游玩 AI 不额外清屏，保持原有躲避手感与观赏性
    engine.allowPerfectDodge = !this.flags.autoPilot;
    if (this._perfectGuardCd > 0) this._perfectGuardCd = Math.max(0, this._perfectGuardCd - dt);
    // 相位复活：致命瞬间回血、短无敌并清退近身弹幕（每局 3 次）
    if (this.flags.autoRevive && p.hp <= 0 && this.revivesLeft > 0) {
      this.revivesLeft--;
      p.hp = Math.max(1, Math.round(p.maxHp * 0.35));
      p.invuln = Math.max(p.invuln, 2.0);
      for (const b of engine.ebullets) if (Math.hypot(b.x - p.x, b.y - p.y) < 260) b.life = 0;
      for (const h of engine.hazards) h.life = Math.min(h.life ?? 0, 0.01);
      engine._shake(12);
      engine.emit('revive', { left: this.revivesLeft });
      this.lastDecision = `相位复活 · 剩余 ${this.revivesLeft} 次`;
      this._decisionLock = 0.8;
    }
    // 自动格挡：近身必中弹幕瞬间弹开并给自己短暂相位
    if (this.flags.perfectGuard && p.invuln <= 0 && this._perfectGuardCd <= 0) {
      let danger = false;
      for (const b of engine.ebullets) if (b.life > 0 && Math.hypot(b.x - p.x, b.y - p.y) < 30) { danger = true; break; }
      if (danger) {
        this._perfectGuardCd = 3.0;
        p.invuln = Math.max(p.invuln, 0.45);
        for (const b of engine.ebullets) {
          if (Math.hypot(b.x - p.x, b.y - p.y) < 85) b.life = 0;
        }
        engine.emit('guard', {});
        this.lastDecision = '自动格挡 · 弹开近身弹幕';
        this._decisionLock = 0.8;
      }
    }
    for (const f of used) engine.markAssist(f);
    if (this.flags.autoPilot) engine.markAssist('autoPilot');
    if (this.flags.telemetry) engine.markAssist('telemetry');
  }

  // 返回 AI 在当前面板准备选择的序号（-1 表示跳过），供界面提前高亮展示
  previewChoice(engine) {
    if (!engine) return -1;
    if (engine.state === 'shop') {
      const priority = { buy_evolve: 100, buy_heal: engine.player.hp < engine.player.maxHp * 0.6 ? 95 : 40, buy_relic_epic: 82, buy_relic_rare: 70, buy_weapon: 65, buy_reroll: 35 };
      let best = -1, bestScore = -Infinity;
      for (let i = 0; i < engine.shopChoices.length; i++) {
        const o = engine.shopChoices[i];
        if (engine.stats.dust < o.price) continue;
        const score = (priority[o.id] || 50) - o.price * 0.18;
        if (score > bestScore) { bestScore = score; best = i; }
      }
      return best;
    }
    if (engine.state === 'eventChoice') {
      const list = engine.eventChoices || [];
      if (!list.length) return -1;
      // 优先保命与进化，其次稳定收益
      let best = -1, bestScore = -Infinity;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.dustCost && engine.stats.dust < c.dustCost) continue; // 零补给下绝不选买不起的项，避免卡死面板
        const score = (c.weight || 50) + (engine.player.hp / engine.player.maxHp < 0.4 && c.heal ? 60 : 0);
        if (score > bestScore) { bestScore = score; best = i; }
      }
      return best;
    }
    if (engine.state === 'levelup') {
      const list = engine.choices;
      if (!list.length) return -1;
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
      return best;
    }
    if (engine.state === 'boon') {
      const pref = { arsenal: 100, starheart: 92, chrono: 88, execute: 82, harvest: 74, phaseveil: 64 };
      let best = 0;
      for (let i = 1; i < engine.boonChoices.length; i++) {
        if ((pref[engine.boonChoices[i].id] || 0) > (pref[engine.boonChoices[best].id] || 0)) best = i;
      }
      return best;
    }
    return -1;
  }

  // 构筑感知选卡：进化 > 可凑连携 > 进化材料遗物 > 新武器 > 稀有度
  autoChoose(engine) {
    if (!engine) return false;
    if (engine.state === 'shop') return this.autoShop(engine);
    const best = this.previewChoice(engine);
    if (best < 0) return false;
    const ok = engine.state === 'eventChoice' ? engine.applyEventChoice(best)
      : engine.state === 'levelup' ? engine.applyChoice(best)
      : engine.state === 'boon' ? engine.applyBoon(best) : false;
    if (ok) this.autoPicks++;
    return ok;
  }

  // ---- 可执行轨迹滚动仿真 AI（Receding-Horizon + 角速度限幅） ----
  // 对每个候选方向按真实角速度/阻尼逐帧仿真 0.48s 轨迹，
  // 统计全过程弹幕与敌人碰撞风险，选出「转得过去且躲得开」的安全走廊。
  autoInput(engine, dt) {
    const p = engine.player;
    const prof = AI_PROFILES[this.flags.aiProfile] || AI_PROFILES.balanced;
    const sm = SMOOTH_LEVELS[clamp(Math.round(this.flags.smoothness), 0, SMOOTH_LEVELS.length - 1)] || SMOOTH_LEVELS[1];
    dt = clamp(dt || 1 / 60, 0.001, 0.05);
    const steerAngle = Math.atan2(this.steer.y, this.steer.x);
    const moveSpd = engine.moveSpeed;
    const pRad = p.radius;
    const invEscape = p.invuln > 0;

    // 粗筛附近威胁
    const bullets = [], foes = [], drops = [], hazards = [];
    for (const b of engine.ebullets) if (dist2sq(p.x - b.x, p.y - b.y) < 400 * 400) bullets.push(b);
    for (const e of engine.enemies) {
      if (!e.dead && e.hp > 0 && dist2sq(p.x - e.x, p.y - e.y) < 300 * 300) foes.push(e);
    }
    for (const d of engine.drops) if (dist2sq(p.x - d.x, p.y - d.y) < 480 * 480) drops.push(d);
    const blockades = [];
    for (const h of engine.hazards) {
      if (h.kind === 'meteorWarn' || h.kind === 'lava' || h.kind === 'stormCloud') hazards.push(h);
      else if (h.kind === 'blockade') blockades.push(h);
    }
    const extremeMode = blockades.length > 0 || !!engine.challenge?.choke || !!this.flags.choke;

    const CAND = 17;
    const SIM_STEP = 0.08;
    const SIM_N = 6;
    const HORIZON = SIM_STEP * SIM_N;
    const maxOmega = prof.maxOmega * (sm.omega / 3.6) * (invEscape ? 3.6 : 1.75);
    const response = sm.response * (invEscape ? 2.6 : 1.25);
    const omegaAlpha = 1 - Math.exp(-SIM_STEP * sm.spring);
    const thrAlpha = 1 - Math.exp(-SIM_STEP * sm.throttleResp);
    this.predicted.length = 0;

    let bestAngle = steerAngle, bestThr = 1, bestCost = Infinity, bestRisk = 0, bestUrgent = 0, bestFatal = 0;
    let currentRisk = 0, currentUrgent = 0, currentFatal = 0;

    // 方向 × 油门：驻足(thr=0) / 缓行(0.45) / 全速(1) 同构仿真，静止躲弹同样是真实可执行路径
    // 但有追击兵贴近时必须全速脱离，避免驻足被接触伤害（保持 ≤1% 容错率）
    const nearFoe = foes.some(e => dist2sq(p.x - e.x, p.y - e.y) < 95 * 95);
    const cands = [];
    for (let i = 0; i < CAND; i++) cands.push({ ang: steerAngle + ((i / (CAND - 1)) - 0.5) * TAU, thr: 1 });
    if (!nearFoe) {
      cands.push({ ang: steerAngle, thr: 0 });
      for (let i = 0; i < 4; i++) cands.push({ ang: steerAngle + (i / 4) * TAU, thr: 0.45 });
    }
    const curThr = this.throttle ?? 1;

    for (let i = 0; i < cands.length; i++) {
      const { ang: targetAngle, thr: targetThr } = cands[i];
      const turn = Math.abs(angleDiff(steerAngle, targetAngle));
      let cost = turn * turn * (invEscape ? 0.04 : 0.35) + Math.abs(targetThr - curThr) * 2.5;
      let risk = 0, urgent = 0, fatal = 0;
      let simAngle = steerAngle, simOmega = this.omega, simThr = curThr;
      let sx = p.x, sy = p.y;

      for (let step = 1; step <= SIM_N; step++) {
        const tt = step * SIM_STEP;
        const dAng = angleDiff(simAngle, targetAngle);
        const wantOmega = clamp(dAng * response, -maxOmega, maxOmega);
        simOmega += (wantOmega - simOmega) * omegaAlpha;
        simAngle += clamp(simOmega * SIM_STEP, -maxOmega * SIM_STEP, maxOmega * SIM_STEP);
        simThr += (targetThr - simThr) * thrAlpha;
        sx += Math.cos(simAngle) * moveSpd * simThr * SIM_STEP;
        sy += Math.sin(simAngle) * moveSpd * simThr * SIM_STEP;
        const stepW = 1 + (step / SIM_N) * 0.5; // 越近的碰撞越致命

        for (const b of bullets) {
          const bx = b.x + b.vx * tt, by = b.y + b.vy * tt;
          const safe = b.radius + pRad + 9;
          const d = Math.hypot(sx - bx, sy - by);
          if (d < safe + 18) {
            const w = smoothFalloff(d, safe, safe + 18);
            const r = w * w * 38 * stepW * (invEscape ? 1.5 : 1);
            risk += r; cost += r;
            if (step <= 3 && d < safe + 4) urgent += (safe + 4 - d) / (safe + 4) * 26;
            if (step <= 3 && d < b.radius + pRad) fatal++;
          }
          if (i === 0 && this.flags.telemetry && tt <= 0.5 && this.predicted.length < 16) {
            this.predicted.push({ x1: b.x, y1: b.y, x2: bx, y2: by, w: smoothFalloff(d, safe, safe + 18) });
          }
        }
        for (const e of foes) {
          const ex = e.x + (e.vx || 0) * tt, ey = e.y + (e.vy || 0) * tt;
          const dash = e.stateTimer > 0 ? 24 : 0;
          const safe = e.radius + pRad + 22 + dash + (e.isBoss ? 40 : 0);
          const d = Math.hypot(sx - ex, sy - ey);
          if (d < safe + 40) {
            const w = smoothFalloff(d, safe, safe + 40);
            const mass = e.isBoss ? 2.4 : e.elite ? 1.5 : 1.15;
            const r = w * w * 42 * mass * prof.threat * stepW * (invEscape ? 2.0 : 1);
            risk += r; cost += r;
            if (step <= 3 && d < e.radius + pRad + 12) urgent += (e.radius + pRad + 12 - d) / (e.radius + pRad + 12) * 28;
            if (step <= 3 && d < e.radius + pRad) fatal++;
          }
        }
        for (const h of hazards) {
          const d = Math.hypot(sx - h.x, sy - h.y);
          if (d < h.radius + pRad + 16) {
            const w = smoothFalloff(d, h.radius + pRad, h.radius + pRad + 16);
            cost += w * w * 14; risk += w * w * 14;
          }
        }
        for (const h of blockades) {
          const bs = blockadeStateAt(h, tt);
          const perp = h.axis === 'v' ? sx : sy;
          const along = h.axis === 'v' ? sy : sx;
          const wallDist = Math.abs(perp - bs.pos);
          const off = Math.abs(along - bs.gap) - bs.half;
          if (bs.active && wallDist <= 14 + pRad) {
            if (off > 0) {
              const r = (140 + off * 3) * stepW;
              risk += r; cost += r;
              if (step <= 4) fatal += 2;
            } else {
              cost -= Math.min(7, -off * 0.25); // 通道中心优先
            }
          } else if (wallDist < 180) {
            const near = (180 - wallDist) / 180;
            if (off > 0) { const r = near * off * 0.28 * stepW; risk += r; cost += r; }
          }
        }
        // 边界回拉
        const origin = Math.hypot(sx, sy);
        cost += smoothFalloff(origin, 300, 560) * 2.2;
      }

      // 目标吸引仅在低威胁且敌人稀少时启用
      if (risk < 4 && foes.length < 4 && !invEscape && drops.length) {
        let best = 480;
        for (const d of drops) {
          const dd = Math.hypot(d.x - sx, d.y - sy);
          if (dd < best) best = dd;
        }
        cost -= (1 - best / 480) * prof.pickup * 1.2;
      }
      if (i === 0) { currentRisk = risk; currentUrgent = urgent; currentFatal = fatal; }
      if (cost < bestCost) { bestCost = cost; bestAngle = targetAngle; bestThr = targetThr; bestRisk = risk; bestUrgent = urgent; bestFatal = fatal; }
    }

    // 极限模式：多轮反复演算，逐轮缩小角度窗口并瞄准预测的唯一突破点
    const passLog = [];
    let totalCandidates = CAND;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (extremeMode) {
      passLog.push({ pass: 1, candidates: CAND, risk: Math.round(bestRisk), cost: Math.round(bestCost), fatal: bestFatal });
      let tHit = 0;
      if (blockades.length) {
        const h = blockades[0];
        const perp = h.axis === 'v' ? p.x : p.y;
        const activeNow = h.t >= h.warn;
        const rem = activeNow ? 0 : Math.max(0, h.warn - h.t);
        tHit = activeNow
          ? Math.max(0, (perp - h.pos) * h.dir) / Math.max(40, h.speed)
          : rem + Math.max(0, (perp - h.pos) * h.dir) / Math.max(40, h.speed);
        const bs = blockadeStateAt(h, clamp(tHit, 0.05, 1.6));
        this.compute.target = h.axis === 'v' ? { x: bs.pos, y: bs.gap } : { x: bs.gap, y: bs.pos };
        this.compute.margin = bs.half - Math.abs((h.axis === 'v' ? p.y : p.x) - bs.gap);
      } else {
        this.compute.target = null;
        this.compute.margin = 0;
      }

      const evalRefined = (targetAngle, targetThr = 1) => {
        const turn = Math.abs(angleDiff(steerAngle, targetAngle));
        let cost = turn * turn * (invEscape ? 0.04 : 0.3) + Math.abs(targetThr - curThr) * 2.5;
        let risk = 0, urgent = 0, fatal = 0;
        let simAngle = steerAngle, simOmega = this.omega, simThr = curThr, sx = p.x, sy = p.y;
        for (let step = 1; step <= SIM_N; step++) {
          const tt = step * SIM_STEP;
          const wantOmega = clamp(angleDiff(simAngle, targetAngle) * response, -maxOmega * 1.5, maxOmega * 1.5);
          simOmega += (wantOmega - simOmega) * omegaAlpha;
          simAngle += clamp(simOmega * SIM_STEP, -maxOmega * 1.5 * SIM_STEP, maxOmega * 1.5 * SIM_STEP);
          simThr += (targetThr - simThr) * thrAlpha;
          sx += Math.cos(simAngle) * moveSpd * simThr * SIM_STEP;
          sy += Math.sin(simAngle) * moveSpd * simThr * SIM_STEP;
          const stepW = 1 + (step / SIM_N) * 0.5;
          for (const b of bullets) {
            const d = Math.hypot(sx - (b.x + b.vx * tt), sy - (b.y + b.vy * tt));
            const safe = b.radius + pRad + 9;
            if (d < safe + 18) {
              const w = smoothFalloff(d, safe, safe + 18);
              const r = w * w * 38 * stepW; risk += r; cost += r;
              if (step <= 3 && d < safe + 4) urgent += (safe + 4 - d) / (safe + 4) * 26;
              if (step <= 3 && d < b.radius + pRad) fatal++;
            }
          }
          for (const e of foes) {
            const d = Math.hypot(sx - (e.x + (e.vx || 0) * tt), sy - (e.y + (e.vy || 0) * tt));
            const safe = e.radius + pRad + 22 + (e.stateTimer > 0 ? 24 : 0) + (e.isBoss ? 40 : 0);
            if (d < safe + 40) {
              const w = smoothFalloff(d, safe, safe + 40);
              const r = w * w * 42 * (e.isBoss ? 2.4 : e.elite ? 1.5 : 1.15) * prof.threat * stepW;
              risk += r; cost += r;
              if (step <= 3 && d < e.radius + pRad) fatal++;
            }
          }
          for (const h of hazards) {
            const d = Math.hypot(sx - h.x, sy - h.y);
            if (d < h.radius + pRad + 16) {
              const w = smoothFalloff(d, h.radius + pRad, h.radius + pRad + 16);
              risk += w * w * 14; cost += w * w * 14;
            }
          }
          for (const h of blockades) {
            const bs = blockadeStateAt(h, tt);
            const wallDist = Math.abs((h.axis === 'v' ? sx : sy) - bs.pos);
            const off = Math.abs((h.axis === 'v' ? sy : sx) - bs.gap) - bs.half;
            if (bs.active && wallDist <= 14 + pRad) {
              if (off > 0) { const r = (140 + off * 3) * stepW; risk += r; cost += r; if (step <= 4) fatal += 2; }
              else cost -= Math.min(7, -off * 0.25);
            } else if (wallDist < 180 && off > 0) {
              const r = (180 - wallDist) / 180 * off * 0.28 * stepW; risk += r; cost += r;
            }
          }
          cost += smoothFalloff(Math.hypot(sx, sy), 300, 560) * 2.2;
        }
        return { ang: targetAngle, thr: targetThr, cost, risk, urgent, fatal };
      };

      // 观测者随压力阶同步升级：演算轮数 +tier（最高 8 轮），保持非必死而人类不可达
      const P = clamp(Math.round(this.flags.computePasses || 4) + (engine.observerTier || 0), 2, 8);
      for (let pass = 2; pass <= P; pass++) {
        const span = 0.58 / (pass - 1);
        const angles = [];
        for (let j = 0; j < 7; j++) angles.push(bestAngle + (j / 6 - 0.5) * 2 * span);
        if (this.compute.target) {
          const ta = Math.atan2(this.compute.target.y - p.y, this.compute.target.x - p.x);
          angles.push(ta, ta + 0.14, ta - 0.14);
        }
        for (let ai = 0; ai < angles.length; ai++) {
          const ang = angles[ai];
          const thrSet = (pass === 2 && ai < 2 && !nearFoe) ? [bestThr, 0, 0.45, 1] : [bestThr];
          for (const thr of thrSet) {
            const r = evalRefined(ang, thr);
            totalCandidates++;
            if (r.cost < bestCost) {
              bestCost = r.cost; bestAngle = r.ang; bestThr = r.thr;
              bestRisk = r.risk; bestUrgent = r.urgent; bestFatal = r.fatal;
            }
          }
        }
        passLog.push({ pass, candidates: angles.length, risk: Math.round(bestRisk), cost: Math.round(bestCost), fatal: bestFatal });
      }
      this.compute.iterations += totalCandidates;
      this.compute.passes = P;
      this.compute.candidates = totalCandidates;
      this.compute.lastPasses = passLog;
      this.compute.bestRisk = bestRisk;
      this.compute.totalMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;

      // 成功穿过唯一突破点：自动触发超慢动作并完整讲解反复演算过程
      if (blockades.length && engine.stats.blockadePassed > (this._lastBlockadePassed || 0)) {
        this._lastBlockadePassed = engine.stats.blockadePassed;
        const h = blockades[0];
        const steps = passLog.map(l => `第${l.pass}轮 ${l.candidates}条→风险${l.risk}`).join(' → ');
        const rateTxt = Math.round((engine.challenge?.dropRate ?? 1) * 100);
        this.triggerReplay(
          '唯一突破点 · 多轮反复演算穿过',
          `道具掉率仅 ${rateTxt}%，全场只有 1 个 ${Math.round(h.gapWidth)}px 移动缺口，封锁幕以 ${Math.round(h.speed)}px/s 扫过；17 个粗筛方向仅 1 条通道，人类 0.25s 反应不可能对准`,
          `AI 本帧执行 ${P} 轮 / ${totalCandidates} 条轨迹演算：${steps}；预测 ${tHit.toFixed(2)}s 后缺口坐标并沿角速度限幅方向穿点，余量 ${Math.max(0, this.compute.margin).toFixed(1)}px`,
          null, 'extreme'
        );
      }
    } else {
      this.compute.passes = 1;
      this.compute.candidates = CAND;
      this.compute.lastPasses = [];
    }

    // 期望方向 → 角速度限幅 + 阻尼响应（C1 连续）
    const diff = angleDiff(steerAngle, bestAngle);
    const omegaTarget = clamp(diff * response, -maxOmega, maxOmega);
    this.omega += (omegaTarget - this.omega) * (1 - Math.exp(-dt * sm.spring));
    const nextAngle = steerAngle + clamp(this.omega * dt, -maxOmega * dt, maxOmega * dt);
    this.steer = { x: Math.cos(nextAngle), y: Math.sin(nextAngle) };
    // 仿真与真实输出统一按同一油门平滑推进：驻足 / 缓行 / 全速都严格同构
    this.throttle += (bestThr - this.throttle) * (1 - Math.exp(-dt * sm.throttleResp));
    this.compute.throttle = this.throttle;

    // 精准紧急闪避：仅在必中风险迫近且存在更优安全方向时触发
    this.dodgeHold = Math.max(0, this.dodgeHold - dt);
    let nearFoeDist = Infinity;
    for (const e of foes) {
      const d = Math.hypot(e.x - p.x, e.y - p.y) - e.radius - pRad;
      if (d < nearFoeDist) nearFoeDist = d;
    }
    let dodge = false;
    if (p.dodgeCd <= 0 && p.invuln <= 0 && this.dodgeHold <= 0
      && (currentUrgent > 10 || nearFoeDist < 28 || (nearFoeDist < 52 && bestRisk < 120))
      && Math.abs(diff) > 0.1) {
      this.steer = { x: Math.cos(bestAngle), y: Math.sin(bestAngle) };
      this.dodgeBias = { x: Math.cos(bestAngle), y: Math.sin(bestAngle), t: 0.28, dur: 0.28 };
      dodge = true;
      this.dodgeHold = 0.2;
      this.throttle = 1;
      if (currentUrgent > 10) this.triggerReplay(
        '必中弹幕 · 极限闪避',
        '人类反应约 0.25 秒，且此时原方向已被弹道封死',
        'AI 逐帧滚动仿真 0.48 秒轨迹，提前识别危险窗口，沿角速度限幅方向瞬时闪避并获得 0.55 秒无敌脱离',
        null, 'hardcore'
      );
    }

    // 极限反射（观测者协议辅助能力）：仅当仿真确认所有方向在 0.24s 内均会命中、
    // 且闪避冷却未就绪时，触发短暂无敌微相位规避；极度困难下启用观测者极限接口。
    const singularity = engine.difficulty === 'singularity';
    this._microCd = Math.max(0, (this._microCd || 0) - dt * (1 + (engine.observerTier || 0) * 0.08));
    const microNeed = singularity ? 1 : 2;
    if (currentFatal >= microNeed && bestFatal >= microNeed && p.dodgeCd > 0 && p.invuln <= 0 && this._microCd <= 0) {
      this._microCd = singularity ? 3.0 : 8.0;
      p.invuln = Math.max(p.invuln, singularity ? 0.42 : 0.32);
      engine.markAssist('microPhase');
      this.microPhases++;
      this.lastDecision = singularity ? '观测者极限相位 · 穿透无解弹幕' : '极限微相位 · 全方向必中时穿透';
      this._decisionLock = 0.5;
      this.triggerReplay(
        singularity ? '观测者极限相位 · 穿透无解' : '全方向必中 · 极限微相位',
        '仿真确认所有候选方向在 0.24 秒内都会碰撞，且闪避冷却未就绪',
        `AI 在碰撞前一帧触发 ${singularity ? '0.42' : '0.32'} 秒极限相位穿透，随后立刻接回最安全的仿真轨迹；人类没有这一帧窗口`,
        null, 'unreachable'
      );
    }

    // 极难局漏报兜底：即使未遇到封锁穿点，只要极难条件成立且出现必中窗口/唯一可行方向，也自动慢放讲解
    if (!this.replay.active && this.replay.cd <= 0 && this.humanGate(engine, 'hardcore').ok
      && (currentFatal >= 1 || bestFatal >= 1 || currentUrgent > 10)) {
      this.triggerReplay(
        '极难唯一走廊 · 多轮演算求解',
        `当前处于${singularity ? '极度困难（AI 专属）' : '零补给 / 唯一突破点'}局，危险窗口 ${currentUrgent.toFixed(1)} 级、${currentFatal} 处必中碰撞，人类 0.25s 反应窗口不足`,
        `AI 执行 ${this.compute.passes} 轮 / ${this.compute.candidates} 条角速度限幅轨迹演算，收敛至风险 ${Math.round(bestRisk)} 的唯一走廊后平滑转向穿过`,
        null, 'extreme'
      );
    }

    const out = { x: this.steer.x * this.throttle, y: this.steer.y * this.throttle, dodge };
    this.lastVector = out;
    this.threatRadius = Math.min(240, 95 + currentRisk * 2.5);
    this.desired = { x: Math.cos(bestAngle), y: Math.sin(bestAngle) };
    if (this._decisionLock > 0) this._decisionLock -= dt;
    else {
      const deg = (Math.atan2(this.desired.y, this.desired.x) * 180 / Math.PI + 360) % 360;
      const dir = ['向右', '向右下', '向下', '向左下', '向左', '向左上', '向上', '向右上'][Math.round(deg / 45) % 8];
      this.lastDecision = dodge
        ? `${dir}闪避 · 脱离 ${Math.round(currentUrgent)} 级威胁`
        : currentRisk > 60 ? `${dir}绕行 · 风险 ${Math.round(currentRisk)}`
          : `${dir}滑行 · 稳定输出`;
    }
    this.metrics.turnDeg = Math.abs(this.omega) * 180 / Math.PI;
    this.metrics.throttle = this.throttle;
    this.metrics.jitter = this.metrics.jitter * 0.9 + Math.abs(diff) * 0.1;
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
      case 'revive':
        this.revivesLeft = 3;
    this.replay = { active: false, t: 0, dur: 1.6, cd: 0, title: '', why: '', how: '', count: 0 };
        engine.player.hp = engine.player.maxHp;
        engine.player.invuln = Math.max(engine.player.invuln, 1.5);
        return '相位复活：生命回满 + 3 次复活就绪';
      case 'spectacle': {
        const msg = this.applyPreset('spectacle');
        return msg + ' · 建议再选「极度困难」难度';
      }
      case 'slowMo':
        this.setFlag('slowMo', !this.flags.slowMo);
        return this.flags.slowMo ? '观赏慢放：0.5×' : '观赏慢放：关闭';
      case 'limit':
        return this.applyCustomMode('limit');
      default: return '未知指令';
    }
  }

  decisionText(engine) {
    if (!engine) return '';
    let s = `✦ ${this.lastDecision || '待命'}`;
    const tier = engine.observerTier || 0;
    if (tier > 0) s += `\n◈ 压力阶 ${tier} · 观测者 Lv.${tier + 1}（演算轮数 +${tier}，非必死可解）`;
    if (this.compute.passes > 1) {
      s += `\n◉ 反复演算 ${this.compute.passes} 轮 / 本帧 ${this.compute.candidates} 条轨迹 · 累计 ${this.compute.iterations} 次`;
      if (this.compute.target) s += `\n✧ 唯一突破点 (${Math.round(this.compute.target.x)}, ${Math.round(this.compute.target.y)}) · 安全余量 ${Math.max(0, this.compute.margin).toFixed(1)}px`;
    }
    return s;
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
      `PROFILE ${prof.name} / ${sm.name}  TRAIL ${this.trail.length}  THR_R ${Math.round(this.threatRadius)}  MICRO ${this.microPhases}`,
      `SYN ${engine.activeSynergies.length}  BOON ${engine.boons.length}  PICK ${this.autoPicks}`,
      `ULT ${Math.round(engine.energy)}%  CTR ${engine.contracts.filter(c => c.done).length}/3  WAVE ${engine.waveIndex}`,
      `FLAGS ${engine.assistFlags.length ? engine.assistFlags.slice(0, 5).join(',') : 'NONE'}`,
      `MODE ${this.flags.autoPilot ? 'AUTO' : 'MANUAL'} / ${this.flags.god ? 'GOD' : 'MORTAL'} / ${this.flags.timeFreeze ? 'FREEZE' : 'LIVE'}`,
      `AI 解说 ${this.lastDecision || '待命'}  复活 ${this.revivesLeft}  慢放回放 ${this.replay.count}`,
      `演算 ${this.compute.passes} 轮 / ${this.compute.candidates} 轨迹  累计 ${this.compute.iterations}  慢放 ${this.replayTimeScale}×`,
    ];
    return lines.join('\n');
  }
}
