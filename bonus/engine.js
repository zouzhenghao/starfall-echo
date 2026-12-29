// 回响审判 · 躲避球 2.0 —— 无剧情连续弹幕躲避引擎
// 心形运动与弹幕推进均为纯函数，供自动躲避 AI 逐帧共用。
import { RNG } from '../js/rng.js';
import { ARENA, SOUL_BASE, DIFFICULTY_MAP, SKILLS, PICKUPS, TRIALS, CHALLENGE_MODES } from './data.js';
import { ATTACKS, ATTACK_MAP, PRIMITIVES, spawnBall, spawnHazard, spawnPickup,
  hazardHit, blockadeStateAt, composeAttack, makeAttackState, runAttackState } from './patterns.js';

const W = ARENA.w, H = ARENA.h;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- 与 AI 共用的心形运动一步 ----
export function stepSoulMotion(s, input, dt, opts = {}) {
  const speed = SOUL_BASE.speed * (opts.speedMult || 1) * (opts.dash ? SKILLS.dash.speed : 1);
  const acc = opts.accel || (opts.dash ? 34 : 20);
  let ix = clamp(input.x || 0, -1, 1), iy = clamp(input.y || 0, -1, 1);
  const len = Math.hypot(ix, iy);
  if (len > 1) { ix /= len; iy /= len; }
  if (opts.dash) { ix = opts.dashX; iy = opts.dashY; }
  if (s.mode === 'blue') {
    const targetVx = ix * speed;
    s.vx += (targetVx - s.vx) * Math.min(1, dt * acc);
    s.vy = opts.dash ? opts.dashY * speed : s.vy + SOUL_BASE.gravity * dt;
    if (input.jump && s.jumps > 0 && !opts.dash) { s.vy = -SOUL_BASE.jump; s.jumps--; }
    s.onGround = false;
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (s.y >= H - 9 - s.radius) {
      s.y = H - 9 - s.radius; s.vy = 0; s.onGround = true;
      s.jumps = opts.doubleJump ? 2 : 1;
    }
  } else {
    s.vx += (ix * speed - s.vx) * Math.min(1, dt * acc);
    s.vy += (iy * speed - s.vy) * Math.min(1, dt * acc);
    s.x += s.vx * dt; s.y += s.vy * dt;
  }
  if (opts.noClip) return;
  s.x = clamp(s.x, 6 + s.radius, W - 6 - s.radius);
  s.y = clamp(s.y, 6 + s.radius, H - 6 - s.radius);
}

// ---- 与 AI 共用的弹幕推进一步 ----
export function stepBullet(b, dt, player, engine, freeze = false) {
  if (freeze) { b.age += dt; return false; }
  b.age += dt;
  if (b.kind === 'fake' && b.data.burstAt && !b.data.bursted && b.age >= b.data.burstAt) {
    b.data.bursted = true;
    b.vx *= b.data.burst || 1.8; b.vy *= b.data.burst || 1.8;
  }
  if (b.kind === 'homing' || b.kind === 'well') {
    const dx = player.x - b.x, dy = player.y - b.y, d = Math.hypot(dx, dy) || 1;
    const spd = Math.hypot(b.vx, b.vy) || 60;
    const turn = (b.data.turn || 1.1) * dt * (b.kind === 'well' ? 0.55 : 1);
    const nx = b.vx / spd + dx / d * turn, ny = b.vy / spd + dy / d * turn;
    const nl = Math.hypot(nx, ny) || 1;
    b.vx = nx / nl * spd; b.vy = ny / nl * spd;
    if (b.kind === 'well') {
      const cx = W / 2 - b.x, cy = H / 2 - b.y, cd = Math.hypot(cx, cy) || 1;
      b.vx += cx / cd * (b.data.grav || 60) * dt;
      b.vy += cy / cd * (b.data.grav || 60) * dt;
    }
  }
  if (b.kind === 'bounce') b.vy += (b.data.grav || 135) * dt;
  if (b.data.waveAmp) b.y = b.data.baseY + Math.sin(b.age * b.data.waveFreq + b.data.phase) * b.data.waveAmp;
  if (b.data.wobble) b.x += Math.sin(b.age * 3.2 + b.data.phase) * b.data.wobble * dt;
  b.x += b.vx * dt; b.y += b.vy * dt;

  let bounced = false;
  if (b.kind === 'bounce' || b.kind === 'wall') {
    if (b.x < 7 + b.r) { b.x = 7 + b.r; b.vx = Math.abs(b.vx); bounced = true; }
    else if (b.x > W - 7 - b.r) { b.x = W - 7 - b.r; b.vx = -Math.abs(b.vx); bounced = true; }
    if (b.kind === 'bounce') {
      if (b.y < 7 + b.r) { b.y = 7 + b.r; b.vy = Math.abs(b.vy) * 0.94; bounced = true; }
      if (b.y > H - 7 - b.r) {
        b.y = H - 7 - b.r; b.vy = -Math.abs(b.vy) * 0.88;
        if (Math.abs(b.vy) < 24) b.vy = -44;
        bounced = true;
      }
    } else if (b.y < -b.r * 3 || b.y > H + b.r * 3) return true;
    if (bounced) b.bounces++;
  }
  const pad = b.r * 3 + 16;
  if (b.age > b.life || b.x < -pad || b.x > W + pad || b.y < -pad || b.y > H + pad) return true;
  // 地雷靠近心形爆散
  if (b.kind === 'mine' && b.data.arm <= 0) {
    b.data.armed = true;
    b.data.arm = 99;
    return 'explode';
  }
  if (b.kind === 'mine' && b.data.arm < 90) b.data.arm -= dt;
  return false;
}

export function bulletHits(b, x, y, hitRadius, player = null) {
  const dx = b.x - x, dy = b.y - y;
  const rr = b.r * 0.78 + hitRadius;
  if (dx * dx + dy * dy > rr * rr) return false;
  // 橙心规则：保持移动即可穿过橙色弹幕
  if (b.kind === 'orange' && player?.mode === 'orange' && Math.hypot(player.vx, player.vy) > 26) return false;
  return true;
}

export class DodgeEngine {
  constructor({ difficulty = 'normal', seed = null, observer = null, challenge = null } = {}) {
    this.diff = DIFFICULTY_MAP[difficulty] || DIFFICULTY_MAP.normal;
    const cfg = typeof challenge === 'string' ? CHALLENGE_MODES[challenge] : challenge;
    this.challenge = { dropRate: 1, choke: false, chokeGap: 28, chokePeriod: 18, chokeSpeed: 95, gapSpeed: 70,
      ...(cfg && typeof cfg === 'object' ? cfg : {}) };
    this.chokeTimer = this.challenge.chokePeriod * 0.6;
    this.chokeCount = 0;
    this.rng = new RNG(seed ?? (Date.now() ^ 0x9e3779b9));
    this.ob = observer;
    this.maxBullets = this.diff.id === 'easy' ? 130 : 300;
    this.assisted = false;
    this.assistFlags = [];
    this.reset();
  }

  reset() {
    const d = this.diff;
    this.state = 'playing';
    this.time = 0;
    this.phase = 1;
    this.events = [];
    this.bullets = [];
    this.hazards = [];
    this.pickups = [];
    this.effects = [];
    this.attack = null;
    this.attackBanner = null;
    this.attackIdx = 0;
    this.attackHold = 0;
    this.attackElapsed = 0;
    this.recent = [];
    this.seenHearts = new Set(['red']);
    this.stats = {
      hits: 0, exposures: 0, perfectTime: 0, maxCombo: 0, dashes: 0, bursts: 0,
      guards: 0, stars: 0, pickups: 0, cleared: 0, portals: 0,
      blockades: 0, blockadePassed: 0, blockadeHits: 0,
      trials: 0, trialStars: 0,
    };
    this.trialIndex = 0;
    this.trialDone = false;
    this.stageTime = 0;
    this.stageStars = 0;
    this.stageSkills = 0;
    this.stageStreak = 0;
    this.player = {
      x: W / 2, y: H / 2, vx: 0, vy: 0,
      radius: SOUL_BASE.radius, hitRadius: SOUL_BASE.hitRadius * d.hitbox,
      mode: 'red', onGround: false, jumps: 1,
      hp: d.hp, maxHp: d.hp, kr: 0, krTick: 0,
      invuln: 0.6, guardCharges: 0, guardWindow: 0,
      dashCd: 0, dashTime: 0, dashX: 1, dashY: 0, burstCd: 0,
      speedMult: 1,
    };
    this.nextAttack(true);
  }

  markAssist(flag) {
    this.assisted = true;
    if (flag && !this.assistFlags.includes(flag)) this.assistFlags.push(flag);
  }
  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drainEvents() { const out = this.events; this.events = []; return out; }

  // 极度困难压力阶：每 30 秒升一阶（上限 4 阶），弹速/密度额外加压但保留唯一可解通道
  get observerTier() { return this.diff.id === 'singularity' ? Math.min(4, Math.floor(this.time / 30)) : 0; }
  get speedNow() {
    return this.diff.bulletSpeed * (1 + Math.min(1.15, this.time / 140 * this.diff.ramp))
      * (1 + (this.phase - 1) * 0.035) * (1 + this.observerTier * 0.08);
  }
  get densityNow() {
    return this.diff.density * (1 + Math.min(1.25, this.time / 120 * this.diff.ramp))
      * (1 + (this.phase - 1) * 0.04) * (1 + this.observerTier * 0.07);
  }
  get combo() { return Math.min(5, this.stats.maxCombo); }
  get comboMult() { return 1 + this.combo * 0.25; }
  get trial() { return TRIALS[this.trialIndex % TRIALS.length]; }
  get trialProgress() {
    const t = this.trial;
    if (this.trialDone) return t.goal;
    if (t.id === 'flawless') return Math.min(t.goal, this.stageStreak);
    if (t.id === 'collector') return Math.min(t.goal, this.stageStars);
    if (t.id === 'skill') return Math.min(t.goal, this.stageSkills);
    return Math.min(t.goal, this.stageTime);
  }
  get scoreNow() {
    const bonus = this.stats.trials * 80 + this.stats.trialStars * 12;
    return Math.round((this.time * 12 + this.stats.stars * 18 + this.stats.cleared * 4) * this.diff.scoreMult * this.comboMult + bonus * this.diff.scoreMult);
  }

  setHeart(mode) {
    const p = this.player;
    if (p.mode === mode) return;
    p.mode = mode;
    p.vy = 0;
    p.jumps = mode === 'blue' ? (this.diff.id === 'judgement' ? 1 : 2) : 0;
    this.seenHearts.add(mode);
    this.emit('heart', { mode });
  }

  nextAttack(first = false) {
    const d = this.diff;
    const hold = Math.max(3.1, 7.2 - (this.phase - 1) * 0.55) / (0.72 + d.ramp * 0.28);
    this.attackHold = hold;
    this.attackElapsed = 0;
    let def;
    if (!first && this.phase >= 2 && this.rng.chance(Math.min(0.65, 0.22 + this.phase * 0.08))) {
      def = composeAttack(this, this.phase);
    } else {
      const pool = this.time < 18
        ? ATTACKS.filter(a => !a.parts.some(([p]) => ['laserGrid', 'laserSweep', 'spikeFloor', 'spikeCeil', 'portal', 'gravityField', 'noEscape'].includes(p)))
        : ATTACKS.filter(a => a.id !== 'finalJudgement' || this.phase >= 3);
      const fresh = pool.filter(a => !this.recent.includes(a.id));
      const list = fresh.length ? fresh : pool;
      def = this.rng.pick(list);
    }
    this.recent.push(def.id);
    if (this.recent.length > 5) this.recent.shift();
    this.attack = makeAttackState(this, def);
    this.setHeart(def.heart || 'red');
    this.attackBanner = { name: def.name, en: def.en, t: 0, max: 0.95, combo: !!def.combo };
    // 只保留少量旧弹幕，避免切招瞬间突变
    if (!first) this.bullets = this.bullets.filter((_, i) => i % 4 === 0);
    this.emit('attack', { name: def.name, id: def.id, combo: !!def.combo });
  }

  dash(input = {}) {
    const p = this.player;
    if (this.state !== 'playing' || p.dashCd > 0) return false;
    let dx = input.x || 0, dy = input.y || 0;
    if (p.mode === 'blue') dy = 0;
    if (Math.hypot(dx, dy) < 0.12) { dx = p.vx; dy = p.vy; }
    const l = Math.hypot(dx, dy);
    if (l < 0.12) { dx = Math.cos(Math.atan2(p.vy, p.vx) || 0); dy = Math.sin(Math.atan2(p.vy, p.vx) || 0); }
    else { dx /= l; dy /= l; }
    p.dashX = dx; p.dashY = dy;
    p.dashTime = SKILLS.dash.dur;
    p.dashCd = SKILLS.dash.cd * this.diff.skillCd * (this.ob?.flags.dodgeBoost ? 0.5 : 1);
    p.invuln = Math.max(p.invuln, SKILLS.dash.invuln);
    this.stats.dashes++;
    this.stageSkills++;
    this.emit('dash', { x: p.x, y: p.y });
    return true;
  }

  burst() {
    const p = this.player;
    if (this.state !== 'playing' || p.burstCd > 0) return false;
    p.burstCd = SKILLS.burst.cd * this.diff.skillCd * (this.ob?.flags.dodgeBoost ? 0.5 : 1);
    p.invuln = Math.max(p.invuln, SKILLS.burst.invuln);
    const r = SKILLS.burst.radius;
    const keep = [];
    for (const b of this.bullets) {
      const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < r) { this.stats.cleared++; }
      else { b.vx += dx / d * 90; b.vy += dy / d * 90; keep.push(b); }
    }
    this.bullets = keep;
    this.hazards = this.hazards.filter(h => h.kind === 'portal' || h.kind === 'gravity' || Math.hypot(h.x - p.x, h.y - p.y) > r);
    this.stats.bursts++;
    this.stageSkills++;
    this.effects.push({ kind: 'burst', x: p.x, y: p.y, t: 0, max: 0.4, r });
    this.emit('burst', { x: p.x, y: p.y });
    return true;
  }

  triggerGuard() {
    const p = this.player;
    if (this.state !== 'playing' || p.guardCharges <= 0) return false;
    p.guardCharges--;
    p.guardWindow = 0.26;
    p.invuln = Math.max(p.invuln, 0.34);
    this.stats.guards++;
    this.stageSkills++;
    this._pushBullets(56, 130);
    this.effects.push({ kind: 'guard', x: p.x, y: p.y, t: 0, max: 0.32 });
    this.emit('guard', {});
    return true;
  }

  _pushBullets(radius, force) {
    const p = this.player;
    for (const b of this.bullets) {
      const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < radius) { b.vx += dx / d * force; b.vy += dy / d * force; b.deflected = true; }
    }
  }

  get hitRadius() {
    const ap = this.ob?.flags.autoPilot ? (this.diff.id === 'singularity' ? 0.62 : 0.72) : 1;
    return this.player.hitRadius * (this.ob?.flags.smallHit ? 0.68 : ap);
  }

  _hit(dmg = 1) {
    const p = this.player;
    if (p.invuln > 0 || this.ob?.flags.god) return false;
    p.hp -= dmg;
    p.invuln = 0.62;
    p.kr = Math.min(4, p.kr + this.diff.kr);
    this.stats.hits++;
    this.stats.perfectTime = 0;
    this.stats.maxCombo = 0;
    this.stageStreak = 0;
    this.effects.push({ kind: 'hit', x: p.x, y: p.y, t: 0, max: 0.4 });
    this.emit('hit', { hp: p.hp });
    if (p.hp <= 0 && this.ob?.flags.autoRevive && this.ob.revivesLeft > 0) {
      this.ob.useRevive(this);
    }
    if (p.hp <= 0) {
      p.hp = 0;
      this.state = 'defeat';
      this.emit('defeat', { score: this.scoreNow, time: this.time, stats: { ...this.stats } });
    }
    return true;
  }

  _updateBullets(dt) {
    const p = this.player;
    const hitR = this.hitRadius;
    const freeze = !!this.ob?.flags.freezeBullets;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (!b) continue;
      const wasSplit = b.kind === 'split' && !b.data.didSplit;
      const res = stepBullet(b, dt, p, this, freeze);
      if (wasSplit && b.age >= (b.data.splitAt || 0.8)) {
        b.data.didSplit = true;
        const n = b.data.count || 3;
        const chain = b.data.chain || 0;
        for (let k = 0; k < n; k++) {
          const a = Math.atan2(b.vy, b.vx) + (k - (n - 1) / 2) * 0.6;
          spawnBall(this, { x: b.x, y: b.y, vx: Math.cos(a) * 122, vy: Math.sin(a) * 122,
            r: chain > 1 ? 6.2 : 3.6, color: chain > 1 ? C_ORANGE : '#ffd166',
            kind: chain > 1 ? 'split' : 'wall', life: chain > 1 ? 3 : 4,
            data: chain > 1 ? { splitAt: 0.7, count: 3 } : {} });
        }
        this.bullets.splice(i, 1);
        continue;
      }
      if (res === 'explode') {
        const base = Math.atan2(b.vy, b.vx);
        for (let k = 0; k < 8; k++) {
          const a = base + k / 8 * Math.PI * 2;
          spawnBall(this, { x: b.x, y: b.y, vx: Math.cos(a) * 118, vy: Math.sin(a) * 118,
            r: 3.6, color: '#ff5f6d', kind: 'wall', life: 3.5 });
        }
        this.effects.push({ kind: 'burst', x: b.x, y: b.y, t: 0, max: 0.28, r: 30 });
        this.bullets.splice(i, 1);
        continue;
      }
      if (b.kind === 'phase' && !freeze) {
        if (b.data.wait > 0) b.data.wait -= dt;
        else if (b.data.leaps > 0 && (!b.data.leapCd || (b.data.leapCd -= dt) <= 0)) {
          b.data.leaps--; b.data.leapCd = 0.42;
          const d0 = Math.hypot(p.x - b.x, p.y - b.y) || 1;
          b.x = p.x - (p.x - b.x) / d0 * Math.max(34, d0 - 46);
          b.y = p.y - (p.y - b.y) / d0 * Math.max(34, d0 - 46);
          this.effects.push({ kind: 'phase', x: b.x, y: b.y, t: 0, max: 0.25 });
        }
      }
      if (res === true) { this.bullets.splice(i, 1); continue; }
      if (b.spawnGrace > 0) { b.spawnGrace -= dt; continue; }
      if (b.hitCooldown > 0) b.hitCooldown -= dt;
      if (b.hitCooldown > 0) continue;
      if (bulletHits(b, p.x, p.y, hitR, p)) {
        if (p.guardCharges > 0 && (this.ob?.flags.autoGuard || p.guardWindow > 0)) {
          if (!this.ob?.flags.autoGuard) p.guardCharges--;
          this._deflectBullet(b);
          this.stats.guards++;
          this.effects.push({ kind: 'guard', x: p.x, y: p.y, t: 0, max: 0.28 });
          this.emit('guard', {});
          continue;
        }
        this.stats.exposures++;
        if (this._hit(1)) {
          b.hitCooldown = 0.5;
          if (b.kind !== 'wall') this.bullets.splice(i, 1);
        }
      }
    }
  }

  _deflectBullet(b) {
    const dx = b.x - this.player.x, dy = b.y - this.player.y, d = Math.hypot(dx, dy) || 1;
    b.vx = dx / d * 150; b.vy = dy / d * 150; b.deflected = true;
  }

  // 唯一突破点：封锁幕横扫全场，只留 1 个窄缺口横向移动
  _updateBlockade(dt) {
    const ch = this.challenge;
    if (!ch || !ch.choke) return;
    const p = this.player;
    this.chokeTimer -= dt;
    if (this.chokeTimer <= 0 && !this.hazards.some(h => h.kind === 'blockade')) {
      this.chokeTimer = ch.chokePeriod ?? 18;
      this.chokeCount++;
      // 蓝心只能水平移动 + 跳跃，封锁幕改为横扫（缺口沿 x），保证通道靠演算可解而非靠运气
      const axis = p.mode === 'blue' ? 'h' : (this.chokeCount % 3 === 0 ? 'v' : 'h');
      const dir = this.chokeCount % 2 === 1 ? 1 : -1;
      const perpNow = axis === 'v' ? p.x : p.y;
      const alongNow = axis === 'v' ? p.y : p.x;
      const span = axis === 'v' ? H : W;
      const gapW = clamp(ch.chokeGap ?? 28, 18, 90);
      const gapStart = clamp(alongNow + this.rng.range(-72, 72), gapW * 0.5 + 8, span - gapW * 0.5 - 8);
      const h = {
        kind: 'blockade', axis, dir,
        pos: perpNow - dir * (axis === 'v' ? 130 : 86),
        gap: gapStart, gapDir: gapStart >= alongNow ? -1 : 1,
        gapW, thickness: 10,
        speed: ch.chokeSpeed ?? 95, gapSpeed: ch.gapSpeed ?? 70,
        warn: 0.65, active: 1.95, t: 0,
        passed: false,
      };
      this.hazards.push(h);
      this.stats.blockades++;
      this.emit('blockade', { gapW: h.gapW, axis });
    }
    for (const h of this.hazards) {
      if (h.kind !== 'blockade') continue;
      const active = h.t + dt >= h.warn;
      const span = h.axis === 'v' ? H : W;
      h.gap = clamp(h.gap + h.gapDir * h.gapSpeed * (active ? 1 : 0.35) * dt,
        h.gapW * 0.5 + 8, span - h.gapW * 0.5 - 8);
      if (active) h.pos += h.dir * h.speed * dt;
      h.t += dt; // 统一在此计时，_updateHazards 不再重复递增
      const perp = h.axis === 'v' ? p.x : p.y;
      if (active && !h.passed && (h.dir > 0 ? perp >= h.pos + 10 + p.hitRadius : perp <= h.pos - 10 - p.hitRadius)) {
        h.passed = true;
        this.stats.blockadePassed++;
        this.emit('blockadePassed', { count: this.stats.blockadePassed });
      }
    }
  }

  _updateHazards(dt) {
    const p = this.player;
    const hitR = this.hitRadius;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (h.hitCd > 0) h.hitCd -= dt;
      if (h.kind !== 'blockade') h.t += dt;
      if (h.t >= h.warn + h.active) { this.hazards.splice(i, 1); continue; }
      if (h.kind === 'portal' && h.t >= h.warn && !h.used) {
        if (Math.hypot(p.x - h.x, p.y - h.y) < h.r + p.radius) {
          h.used = true;
          p.x = h.tx; p.y = h.ty; p.vx = 0; p.vy = 0;
          p.invuln = Math.max(p.invuln, 0.25);
          this.stats.portals++;
          this.effects.push({ kind: 'phase', x: h.x, y: h.y, t: 0, max: 0.3 });
          this.effects.push({ kind: 'phase', x: h.tx, y: h.ty, t: 0, max: 0.3 });
          this.emit('portal', {});
        }
      }
      if (h.kind === 'gravity' && h.t >= h.warn) {
        const dx = h.x - p.x, dy = h.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d < h.r) {
          const f = h.pull * (1 - d / h.r) * dt;
          p.x = clamp(p.x + dx / d * f, 6 + p.radius, W - 6 - p.radius);
          p.y = clamp(p.y + dy / d * f, 6 + p.radius, H - 6 - p.radius);
        }
      }
      if (hazardHit(h, p.x, p.y, hitR + (p.mode === 'blue' && h.kind === 'spike' ? 4 : 0))) {
        if (p.guardCharges > 0 && (this.ob?.flags.autoGuard || p.guardWindow > 0)) {
          if (!this.ob?.flags.autoGuard) p.guardCharges--;
          this.stats.guards++;
          this.emit('guard', {});
          continue;
        }
        if ((h.hitCd || 0) <= 0) {
          h.hitCd = 0.6;
          this.stats.exposures++;
          if (h.kind === 'blockade' && this._hit(1)) this.stats.blockadeHits++;
        }
      }
    }
  }

  _updatePickups(dt) {
    const p = this.player;
    const rad = 78 * (1 + (this.ob?.flags.magnet ? 6 : 0));
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const q = this.pickups[i];
      q.age += dt;
      if (q.age > q.life) { this.pickups.splice(i, 1); continue; }
      const dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy) || 1;
      if (d < rad) { q.x += dx / d * 110 * dt; q.y += dy / d * 110 * dt; }
      if (d < p.radius + q.r + 3) {
        this.stats.pickups++;
        if (q.kind === 'star') { this.stats.stars++; this.stageStars++; }
        else if (q.kind === 'heart') p.hp = Math.min(p.maxHp, p.hp + 1);
        else if (q.kind === 'shield') p.guardCharges = Math.min(2, p.guardCharges + 1);
        else if (q.kind === 'energy') { p.dashCd = Math.max(0, p.dashCd - 2.4); p.burstCd = Math.max(0, p.burstCd - 3.5); }
        this.effects.push({ kind: 'pick', x: q.x, y: q.y, t: 0, max: 0.3, color: PICKUPS[q.kind].color });
        this.emit('pickup', { kind: q.kind });
        this.pickups.splice(i, 1);
      }
    }
  }

  _updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].t += dt;
      if (this.effects[i].t >= this.effects[i].max) this.effects.splice(i, 1);
    }
  }

  _startTrial(phase) {
    this.trialIndex = (phase - 1) % TRIALS.length;
    this.trialDone = false;
    this.stageTime = 0;
    this.stageStars = 0;
    this.stageSkills = 0;
    this.stageStreak = 0;
  }

  // 阶段试炼：达成即结算并锁定本阶段进度，零补给挑战只给分数奖励而不提供回复/护盾
  _updateTrial(dt) {
    const p = this.player;
    this.stageTime += dt;
    this.stageStreak += dt;
    if (this.trialDone) return;
    const t = this.trial;
    if (this.trialProgress < t.goal) return;
    this.trialDone = true;
    this.stats.trials++;
    const strict = (this.challenge.dropRate ?? 1) < 1;
    const r = strict ? { dust: t.reward.dust } : t.reward;
    if (r.shield) p.guardCharges = Math.min(2, p.guardCharges + r.shield);
    if (r.heal) p.hp = Math.min(p.maxHp, p.hp + r.heal);
    if (r.dust) this.stats.trialStars += r.dust;
    this.emit('trial', { trial: t, reward: r, count: this.stats.trials });
  }

  step(dt, input = {}) {
    if (this.state !== 'playing') return;
    if (this._pendingReviveClear) {
      this.bullets.length = 0; this.hazards.length = 0;
      this._pendingReviveClear = false;
    }
    const p = this.player;
    const flags = this.ob?.flags || {};
    const scale = flags.freezeBullets ? 1 : (flags.timeScale || 1) * (1 - (flags.slowTime || 0));
    const simDt = Math.min(0.05, dt) * scale;
    this.time += simDt;
    this.stats.perfectTime += simDt;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, Math.min(5, Math.floor(this.stats.perfectTime / 8)));
    const newPhase = 1 + Math.floor(this.time / 45);
    if (newPhase !== this.phase) {
      this.phase = newPhase;
      this._startTrial(newPhase);
      this.emit('phase', { phase: newPhase, trial: this.trial });
    }

    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - simDt);
    if (p.guardWindow > 0) p.guardWindow = Math.max(0, p.guardWindow - simDt);
    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - simDt);
    if (p.burstCd > 0) p.burstCd = Math.max(0, p.burstCd - simDt);
    if (p.dashTime > 0) p.dashTime = Math.max(0, p.dashTime - simDt);
    if (p.kr > 0) {
      p.krTick += simDt;
      if (p.krTick >= 0.75) {
        p.krTick = 0; p.kr = Math.max(0, p.kr - 1);
        if (p.hp > 1) { p.hp--; this.emit('krTick', { hp: p.hp }); }
      }
    }
    if (this.attackBanner) {
      this.attackBanner.t += dt;
      if (this.attackBanner.t >= this.attackBanner.max) this.attackBanner = null;
    }
    this.attackElapsed += simDt;
    if (this.attackElapsed >= this.attackHold) this.nextAttack();

    // 先更新唯一突破点封锁幕与危险物，再推进心形，保证物理一致
    this._updateBlockade(simDt);
    this._updateHazards(simDt);
    const opts = {
      speedMult: p.speedMult,
      doubleJump: this.diff.id !== 'judgement',
      noClip: !!flags.noClip,
      dash: p.dashTime > 0,
      dashX: p.dashX, dashY: p.dashY,
    };
    stepSoulMotion(p, input, simDt, opts);
    runAttackState(this, this.attack, simDt);
    this._updateBullets(simDt);
    this._updatePickups(simDt);
    this._updateEffects(simDt);
    this._updateTrial(simDt);
    if (p.hp <= 0 && this.state === 'playing') {
      this.state = 'defeat';
      this.emit('defeat', { score: this.scoreNow, time: this.time, stats: { ...this.stats } });
    }
  }
}

const C_ORANGE = '#ffae4d';
